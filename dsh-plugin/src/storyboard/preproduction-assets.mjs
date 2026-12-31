import { compileBoundaryFrame, compileImagePrompt, frameResolver } from './image-prompt-compiler.mjs'
import { estimateDialogueTiming } from './timing.mjs'
import { localizeSpeakingRate, resolveFrameContinuity, resolveDialogueMode } from './prompt-linter.mjs'
import { resolveAudioMode } from './audio-policy.mjs'

const str = value => typeof value === 'string' ? value.trim() : ''
const oneLine = value => str(value).replace(/\s+/gu,' ')
const id = value => String(value ?? '').replace(/^@/,'').trim()
const array = value => Array.isArray(value) ? value.filter(Boolean) : []
const parts = value => (Array.isArray(value) ? value : [value]).map(oneLine).filter(Boolean)
const join = values => [...new Set(values.flatMap(parts))].join('，')
const sec = n => Math.round(n*1000)/1000
const shotId = (shot,index) => id(shot.shot_id || shot.id || `S${index+1}`)
const assetId = row => id(row.id || row.asset_id || row.character_id || row.scene_id || row.prop_id)
const kinds = {characters:'character',scenes:'scene',props:'prop'}
const labels = {character:'角色定妆',scene:'场景空镜',prop:'道具设定',start:'首帧',end:'尾帧',keyframe:'关键帧'}
const noCue = /^(?:无|无配乐|无背景音乐|静音|关闭|无音效|无对白|无台词|无音乐|none|off|silent|no music|no dialogue|n\/a)$/iu
const cue = value => noCue.test(oneLine(value)) ? '' : oneLine(value)

function variantsFor(asset, kind, shots) {
  const variants = []
  const add = (row, origin) => {
    if (!row) return
    const delta = join([str(row), row.state_delta || row.description || row.condition || row.state || row.lighting || row.outfit || row.costume, row.prompt || row.prompt_zh])
    if (!delta || /^(?:pristine|默认|同上|不变|无|完好)$/iu.test(delta)) return
    const prior = variants.find(item => item.delta === delta)
    if (prior) {
      if (origin && !prior.shot_ids.includes(origin)) prior.shot_ids.push(origin)
    } else variants.push({name: str(row.name || row.title) || `变体${variants.length+1}`, delta, shot_ids: origin ? [origin] : [], variant_id:id(row.variant_id || row.id)})
  }
  const collection = { character:'costume_variants', scene:'lighting_variants', prop:'state_variants' }[kind]
  for (const row of [...array(asset.variants),...array(asset[collection]),...array(asset.state_timeline)]) add(row,id(row.shot_id))
  const key = assetId(asset)
  if (!key) return variants
  for (const [index,shot] of shots.entries()) {
    const origin = shotId(shot,index)
    if (kind === 'prop') {
      for (const row of array(shot.prop_states)) if (id(row.prop_id || row.asset_id || row.id) === key) add(row.state_delta || row.condition || row.state,origin)
    }
    for (const state of [shot.start_state,shot.end_state]) {
      const person = state?.characters?.[key], prop = state?.props?.[key]
      if (kind === 'character' && person) add(person.costume_state || person.costume || person.outfit,origin)
      if (kind === 'prop' && prop) add(prop.state_delta || prop.condition || prop.state,origin)
      if (kind === 'scene' && id(shot.scene_id) === key) add(state?.lighting_variant || state?.weather,origin)
    }
  }
  return variants
}

import {resolveWorldLock} from '../world-lock.mjs'
function imageTasks(shots,assets,meta,issue) {
  const images = []
  const world_defaults=resolveWorldLock(meta.world_defaults,meta.era_env_lock)
  const options = { assets, world_defaults, aspect:str(meta.aspect_ratio) || '16:9', imageModel:meta.image_model || meta.imageModel, toneStyle:world_defaults.tone_style || meta.tone_style || meta.visual_tone, language:meta.image_language || 'both' }
  const add = task => {
    images.push(task)
    if (task.status === 'blocked') issue('IMAGE_INPUT_MISSING',`${labels[task.kind]}「${task.name}」缺可用资料：${task.missing.join('、')}`,task.shot_id,task.asset_id,'blocker')
  }
  for (const [group,kind] of Object.entries(kinds)) {
    for (const [index,row] of array(assets[group]).entries()) {
      const asset = typeof row === 'string' ? {name:row} : row
      const key = assetId(asset) || `${kind}_${index+1}`
      const name = str(asset.name || asset.display_name) || key
      const details = kind === 'character' ? [asset.appearance,asset.hair,asset.wardrobe] : kind === 'scene' ? [asset.layout,asset.fixed_objects,asset.lighting_tag] : [asset.physical_material,asset.material,asset.dimensions,asset.state_delta]
      const anchors = asset.visual_specs?.[0]?.profile?[]:[...parts(asset.visual_anchors || asset.anchors),...details.flatMap(parts)]
      const base = compileImagePrompt({...asset,kind,asset_id:key,anchors,visual_anchors:anchors,style:asset.style || options.toneStyle},options)
      add({...base,asset_id:key,name})
      const variants=new Map()
      for(const shot of shots) {
        const current=shot.visual_specs?.find(r=>r.profile && r.kind===group && r.name===name)
        if(!current || current.zh===asset.visual_specs?.[0]?.zh) continue
        if(!variants.has(current.zh)) variants.set(current.zh,{current,shot,ids:[]})
        variants.get(current.zh).ids.push(shot.shot_id)
      }
      for(const {current,shot,ids} of variants.values()) {
        const variantId=`${key}_${shot.timeline_id}`
        const change=compileImagePrompt({kind,asset_id:variantId,prompt:current.zh,prompt_en:current.en,reference_asset_ids:[key],status:base.status==='blocked'?'rejected':'draft'},{...options,world_defaults:shot.world_defaults})
        add({...change,asset_id:key,variant_id:variantId,shot_ids:ids,name:`${name} · ${shot.story_date} ${shot.season}`})
      }
      for (const [n,variant] of variantsFor(asset,kind,shots).entries()) {
        const variantId = `${key}_variant_${n+1}`
        const description = `以${name}主参考图为基准，仅改变以下可见状态：${variant.delta}；保持其余${kind === 'character' ? '面部身份与身体比例' : kind === 'scene' ? '空间拓扑与固定陈设' : '造型、尺寸和材质'}一致`
        const change = compileImagePrompt({kind,ethnicity:asset.ethnicity,cultural_style:asset.cultural_style,asset_id:variantId,description,reference_asset_ids:[key],style:options.toneStyle,status:base.status === 'blocked' ? 'rejected' : 'draft'},options)
        add({...change,asset_id:key,variant_id:variant.variant_id || variantId,shot_ids:variant.shot_ids,name:`${name} · ${variant.name}`})
      }
    }
  }
  for (const [i,shot] of shots.entries()) {
    const key = shotId(shot,i)
    const frame = (kind,boundary,state,at) => {
      const item = compileBoundaryFrame({...shot,shot_id:key},boundary,{...options,world_defaults:shot.story_date?shot.world_defaults:options.world_defaults,state})
      add({...item,kind,name:key,at_sec:at})
    }
    frame('start','start',shot.start_state,0)
    const frames = array(shot.keyframes || shot.key_frames)
    const states = frames.length ? frames : array(shot.action_phases).slice(0,-1).filter(p=>p.state_after || p.end_state || p.keyframe_state)
    for (const [index,row] of states.entries()) {
      const state = row.state || row.keyframe_state || row.state_after || row.end_state || row.description || row
      const time = row.at_sec ?? row.time_sec ?? str(row.t).match(/[-–](\d+(?:\.\d+)?)s?$/u)?.[1]
      const at = time != null && Number.isFinite(Number(time)) ? Number(time) : null
      if (at != null && (at < 0 || at > Number(shot.duration_sec))) issue('KEYFRAME_OUT_OF_RANGE','关键帧时间超出镜头时长',key,undefined,'blocker')
      frame('keyframe',`key_${index+1}`,state,at)
    }
    frame('end','end',shot.end_state,shot.duration_sec ?? shot.duration_seconds)
  }
  return images
}

function dialogueRows(shot) {
  const raw = shot.dialogues?.length ? shot.dialogues : shot.dialogue || (typeof shot.voice_over !== 'boolean' ? shot.voice_over : '')
  const rows = []
  for (const row of Array.isArray(raw) ? raw : [raw]) {
    const speaker = str(row?.speaker || row?.character_id || shot.dialogue_speaker || shot.speaker)
    const line = str(row?.line ?? row?.text ?? row)
    for (const phrase of line.split(/\r?\n|[｜|](?=[^：:｜|]{1,20}[：:])/u)) {
      const prefix = phrase.match(/^\s*([^：:，。？！“”\n]{1,20})[：:]\s*(.+)$/u)
      const body = cue(prefix ? prefix[2] : phrase)
      if (!body) continue
      const voiceOver = resolveDialogueMode({...shot,dialogue:phrase,dialogue_mode:row?.mode || shot.dialogue_mode,dialogue_speaker:speaker,tone:row?.tone || shot.tone}) === 'voice_over'
      rows.push({line:body, speaker:prefix ? prefix[1].trim() : speaker || (voiceOver ? '旁白' : ''),mode:voiceOver ? 'voice_over' : 'on_screen',profile:row?.voice_profile, tone:row?.tone, rate:row?.speech_rate})
    }
  }
  return rows
}

function voiceDirection(model) {
  if (/elevenlabs/iu.test(model)) return '固定同一声线，靠标点和短暂停顿控制语气'
  if (/minimax/iu.test(model)) return '锁定基础音色，语速与情绪分别调节，保留句末气息'
  if (/fish/iu.test(model)) return '沿用已确认的参考音色，气息和重音随语境自然变化'
  if (/cosyvoice/iu.test(model)) return '沿用授权参考音频的音色和口音，保留自然断句'
  return '同一角色沿用同一声线，不读角色名和表演指令'
}

function soundtrack(shots,assets,meta,issue) {
  const audio = { voices:[],dialogues:[],ambience:[],foley:[],music:[] }
  const editing = []
  const requestedMode = meta.audio_mode || meta.audioMode
  const modeFor = shot => resolveAudioMode(shot,meta.vendors?.[0],requestedMode)
  const voiceModel = shots.length && shots.every(shot=>modeFor(shot)==='silent_for_dubbing') ? str(meta.audio_model || meta.voice_model) || '通用' : '视频模型原生音频'
  const musicModel = str(meta.music_model) || '通用'
  const voices = new Map()
  const cast = array(assets.characters)
  function voiceFor(name,profile,shotKey,resolvedVoice) {
    const person = cast.find(row=>assetId(row)===id(name) || row.name===name)
    const speaker = str(person?.name) || name
    const key = (assetId(person || {}) || speaker || `${shotKey}_未标注`) + (resolvedVoice && resolvedVoice!==person?.voice_profile?.timbre?`:${resolvedVoice}`:'')
    const source = resolvedVoice?{timbre:resolvedVoice}:person?.voice_profile || {}
    const timbre = join([str(source) || source.timbre || str(profile) || profile?.timbre, source.pitch || profile?.pitch,source.accent || profile?.accent])
    const previous = voices.get(key)
    if (previous) {
      if (timbre && previous.timbre && previous.timbre !== timbre) issue('VOICE_CONFLICT',`${speaker}的音色与已登记声线冲突，沿用已登记声线`,shotKey,key)
      if (previous.timbre || !timbre) return previous
    }
    const voice = {voice_id:previous?.voice_id || id(source.voice_id || profile?.voice_id || person?.voice_id) || `VOICE_${voices.size+1}`,speaker, target_model:voiceModel, timbre, rate:source.speaking_rate || profile?.speaking_rate, prompt:join([timbre,voiceDirection(voiceModel),'保持人声清晰，音色前后一致'])}
    voices.set(key,voice)
    return voice
  }
  for (const row of cast) if (row.voice_profile && row.name) voiceFor(row.name,row.voice_profile)
  let cursor = 0
  for (const [i,shot] of shots.entries()) {
    const key = shotId(shot,i), resolve = frameResolver(shot,assets)
    const generated = Number(shot.duration_sec ?? shot.duration_seconds)
    const duration = shot.edit_sec ?? generated
    const valid = Number.isFinite(generated) && Number.isFinite(duration) && duration > 0 && duration<=generated+.0005
    if(shot.edit_start_sec!=null && cursor!=null && (!Number.isFinite(shot.edit_start_sec) || Math.abs(shot.edit_start_sec-cursor)>.0005))
      issue('EDIT_START_MISMATCH','剪入起点与上一段落点不符，请核对独立插入段',key,undefined,'blocker')
    if (!valid) issue('INVALID_SHOT_DURATION','缺有效时长，暂不推算本镜及后续镜头的绝对时间',key,undefined,'blocker')
    const end = valid && cursor !== null ? sec(cursor+duration) : null
    const location = resolve(shot.scene_name || shot.scene || shot.scene_id)
    const segment = {shot_id:key,start_sec:cursor,end_sec:end,duration_sec:valid ? duration : null}
    const mute = (requestedMode || shot.audio_mode)==='mute'
    const rows = dialogueRows(shot)
    if (mute) {
      if (rows.length) issue('MUTED_DIALOGUE','完全静音与原稿对白冲突，请保留后期配音或审核删减',key,undefined,'blocker')
      editing.push({...segment,scene:location,previous_shot_id:i ? shotId(shots[i-1],i-1) : '',next_shot_id:shots[i+1] ? shotId(shots[i+1],i+1) : '',prompt:join([shot.camera,shot.transition,'完全静音，不添加人声、环境音或配乐'])})
      cursor=end
      continue
    }
    const audioMode = modeFor(shot)
    const native = audioMode === 'native_sync'
    const target = native ? '视频模型原生音频' : str(meta.audio_model || meta.voice_model) || '后期配音'
    let elapsed = 0
    for (const [index,row] of rows.entries()) {
      const speaker = resolve(row.speaker)
      if (!speaker) issue('UNKNOWN_SPEAKER','需确认台词说话人；不自动指定演员',key,undefined,'blocker')
      const profile = row.profile || (rows.length === 1 || resolve(shot.dialogue_speaker) === speaker ? shot.voice_profile : null)
      const resolved=shot.visual_specs?.find(r=>r.kind==='characters' && r.name===speaker)?.voice
      const voice = voiceFor(speaker,profile,key,resolved)
      const rate = row.rate || shot.speech_rate || profile?.speaking_rate || voice.rate || 'normal'
      const tone = row.tone || shot.speech_tone || profile?.tone || shot.tone || shot.emotion
      const timing = estimateDialogueTiming(row.line,{tone,rate,speaker,isOS:row.mode === 'voice_over'})
      const start = elapsed
      elapsed = sec(start+timing.total_seconds)
      const instruction = join([native ? '原生发声' : '后期配音',voice.timbre, row.mode === 'voice_over' ? '画外音，不驱动口型' : native ? '贴合画面人物口型' : '按镜头时长配音',tone,localizeSpeakingRate(rate,'zh'),timing.total_seconds > 0 ? `预计${timing.total_seconds}秒` : '', '逐字读原句，不读角色名和指令'])
      audio.dialogues.push({shot_id:key,line_index:index+1,voice_id:voice.voice_id,speaker,mode:row.mode,audio_mode:audioMode,target_model:target,line:row.line,prompt:row.line,direction:instruction,estimated_start_sec:start,estimated_end_sec:elapsed})
    }
    if (valid && elapsed > duration) issue('DIALOGUE_OVERFLOW',`对白估计${elapsed}秒，超过镜头${duration}秒；保留原句，调整时长或拆镜`,key,undefined,'blocker')
    const ambient = cue(shot.audio_mood?.ambient || shot.ambient || shot.ambience || shot.environment_sound)
    if (ambient || (!shot.audio_mood?.ambient && location)) audio.ambience.push({...segment,target_model:str(meta.sfx_model)||'通用',prompt:join([location,ambient || '低电平现场空间底噪','连续平稳，可无缝循环，独立声轨，不含对白、拟音或音乐'])})
    for (const fx of parts(shot.foley || shot.sfx).map(cue).filter(Boolean)) {
      if (fx !== ambient) audio.foley.push({...segment,target_model:str(meta.sfx_model)||'通用',prompt:join([resolve(fx), '对齐可见动作接触点，保留瞬态和自然衰减，仅输出音效'])})
    }
    const bgm = (meta.music_mode || meta.musicMode)==='none' ? '' : cue(shot.audio_mood?.bgm_cue ?? shot.bgm_cue ?? shot.music ?? meta.music_brief)
    if (bgm) audio.music.push({...segment,target_model:musicModel,prompt:join([/suno|udio/iu.test(musicModel) ? 'Instrumental, no vocals' : '纯器乐',bgm,shot.emotion,rows.length ? '给对白留出频段和动态空间' : '', '自然收尾，不含对白及拟音'])})
    const continuity = resolveFrameContinuity(shot,{prevShot:shots[i-1],modality:shot.ai_mode})
    editing.push({...segment,scene:location,previous_shot_id:i ? shotId(shots[i-1],i-1) : '',next_shot_id:shots[i+1] ? shotId(shots[i+1],i+1) : '',
      prompt:join([shot.editing_transition?.in_cut || (i ? '' : '起片'),continuity.mode === 'continue_prev_end_frame' ? '核对上一镜尾帧与本镜首帧衔接' : '独立起幅',shot.camera,shot.editing_transition?.out_cut || shot.transition,rows.length && (native ? '核对原生音频起止，避免重复叠加人声' : '静音画面，核对后期配音起止'),native && rows.some(row=>row.mode==='on_screen') && '核对画内对白口型',bgm ? '按配乐提示衔接' : '不额外加配乐'])})
    cursor=end
  }
  audio.voices=[...voices.values()]
  for (const voice of audio.voices) if (!voice.timbre) issue('VOICE_UNSPECIFIED',`${voice.speaker || '未标注角色'}缺少明确音色，请先试听并锁定声线`)
  return {audio,editing}
}

export function buildPreproductionAssets({shots=[],assets={},meta={}}={}) {
  const list = array(shots), issues=[]
  const issue = (code,message,shot_id,asset_id,severity='warning') => issues.push({code,message,severity,...(shot_id ? {shot_id}:{}),...(asset_id ? {asset_id}:{})})
  const images = imageTasks(list,assets || {},meta || {},issue)
  const {audio,editing} = soundtrack(list,assets || {},meta || {},issue)
  return {images,audio,editing,issues}
}

function block(value) {
  const fence = '`'.repeat(Math.max(3,...[...value.matchAll(/`+/gu)].map(m=>m[0].length+1)))
  return `${fence}text\n${value}\n${fence}`
}
export function renderPreproductionAssets(result={},section='') {
  const lines=[]
  if (!section || section==='images') {
    lines.push('## 五、图片生产提示词','先锁定基础资产，再按变体或关键帧任务挂图。缺少目标语种的稿件需单独翻译。')
    for (const item of array(result.images)) {
      lines.push(`### ${labels[item.kind]}｜${oneLine(item.name)}${item.at_sec != null ? ` · ${item.at_sec} 秒` : ''}`,
        `模型：${item.target_model} ｜ 画幅：${item.aspect_ratio}${item.source_asset_ids?.length ? ` ｜ 参考：${item.source_asset_ids.join('、')}` : ''}${item.shot_ids?.length ? ` ｜ 适用镜头：${item.shot_ids.join('、')}` : ''}`)
      if (item.status === 'blocked') { lines.push(`待补资料：${item.missing.join('、')}`); continue }
      if (item.prompt_zh) lines.push('中文',block(item.prompt_zh))
      if (item.prompt_en) lines.push('English',block(item.prompt_en))
      if (item.negative_prompt && (item.mode === 'asset' || /sdxl|stable.?diffusion/iu.test(item.target_model))) lines.push('负面词',block(item.negative_prompt))
      if (item.prompt_en && item.negative_prompt_en) lines.push('Negative prompt',block(item.negative_prompt_en))
    }
  }
  if (!section || section==='audio') {
    lines.push('## 六、声音生产提示词','按逐句标注的声音模式制作，原生音频由视频模型直接生成，不重复叠加人声。对白框仅含原句，表演指令不要朗读。时间为估计值，合成后复核。')
    for (const [k,title] of Object.entries({voices:'声音设定',dialogues:'逐句配音',ambience:'环境声',foley:'拟音与音效',music:'配乐'})) {
      lines.push(`### ${title}`)
      const rows=array(result.audio?.[k])
      if (!rows.length) lines.push(k==='music' ? '未指定配乐，默认不添加。' : '未指定。')
      for (const item of rows) {
        const info=[item.shot_id,item.voice_id,item.speaker,item.target_model,item.duration_sec ? `${item.duration_sec} 秒` : '',item.direction].filter(Boolean).join(' ｜ ')
        lines.push(info,block(item.prompt))
      }
    }
  }
  if (!section || section==='editing') {
    lines.push('## 七、剪辑说明')
    for (const row of array(result.editing)) lines.push(`- ${row.shot_id} ｜ ${row.end_sec == null ? '时间待定' : `${row.start_sec}–${row.end_sec} 秒`} ｜ ${row.prompt}`)
  }
  if (!section && result.issues?.length) lines.push('### 前置资料待核项',...result.issues.map(i=>`- ${i.shot_id || i.asset_id || ''} ${i.message}`))
  return lines.join('\n\n')+'\n'
}
