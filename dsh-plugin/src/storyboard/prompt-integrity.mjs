import {mapPromptQuotes,promptQuotes,visualQuote,hasVisualCue} from './prompt-quotes.mjs'
import {spatialBodyErrors} from '../production/scene-space.mjs'
import { contentHash, PROMPT_COMPILER_VERSION, PRODUCTION_RULES_VERSION } from '../production-spec.mjs'
import { dialogueContent, forbiddenBody, resolver, deliveryOptics, voiceTone } from './prompt-body.mjs'
import { lintCompiledPrompt, resolveDialogueMode, localizeSpeakingRate } from './prompt-linter.mjs'
import {readStyle} from './style-lock.mjs'
import {boardOpticsFields,photographyOmissions} from '../production/optics.mjs'
import {describeLock} from '../production/spatial-fields.mjs'
import { promptDialectFor, checkPromptLimit } from './prompt-dialect.mjs'
import { lintPromptPackSegment } from '../exporters/final-prompt.mjs'

// Exclude generated artifacts, timestamps and review records: saving an accepted
// prompt cannot change the very signature that decides whether it is reusable.
export function shotFacts(shot = {}) {
  const keys = ['shot_id','event_id','beat_id','scene_id','duration_sec','shot_size','angle','camera','camera_motion',
    'composition','image_description','action','actions','action_phases','handoff','subjects','start_state','end_state',
    'staging','edit_sec','edit_start_sec','edit_end_sec','speech_window',
    'spatial_lock','spatial_topology_locked','scene_reference_sha256',...boardOpticsFields,'camera_angle','camera_spec','shot_camera_specs',
    'dialogue','dialogue_mode','dialogue_speaker','speaker','voice_over','voice_profile','tone','vocal_direction','native_audio','expression',
    'performance','lighting','global_env_lock','sfx','music','tone_style','global_style','script_anchor','character_ids',
    'prop_ids','refs','prev_shot_id','start_frame_ref','end_frame_ref','first_frame_sha256','last_frame_sha256',
    'post_masks','text_in_frame','text_delivery','negative_prompt','facial_orientation','speech_rate','source_version']
  return Object.fromEntries(keys.filter(k => shot[k] !== undefined).map(k=>[k,shot[k]]))
}

export function rewriteFingerprint(shot, draft, context) {
  return contentHash({compiler:PROMPT_COMPILER_VERSION, rules:PRODUCTION_RULES_VERSION, facts:shotFacts(shot), draft, context})
}

const compact = value => String(value ?? '').normalize('NFKC').replace(/[\s。.,，；;、]+/gu,'').toLowerCase()
function lockedContent(text, shot, segment, dialect, assets) {
  const {lang}=dialect
  const errors = []
  const line = dialogueContent(shot)
  const silent = silentMode(shot,segment,dialect)
  const {spans} = promptQuotes(text)
  const lines = spans.filter(span=>!visualQuote(text,span,shot))
  if(lines.some(span=>hasVisualCue(text,span)))errors.push('画面文字必须逐字匹配已带字首帧，后期叠字不进入投喂正文')
  const visual = mapPromptQuotes(text,undefined,undefined,spans)
  const render = resolver(shot,assets,lang)
  const translated = word => lang === 'en' && /\p{Script=Han}/u.test(word)
  if (line && !silent) {
    if (lines.length !== 1 || lines[0].body !== line) errors.push('对白必须逐字保留且不得增加或重复说话内容')
    const speaker = render(shot.dialogue_speaker || shot.speaker || shot.dialogue?.speaker)
    if (speaker && !translated(speaker) && !mapPromptQuotes(text.slice(0,lines[0]?.start ?? 0)).includes(speaker)) errors.push('对白缺失原说话人')
    if (resolveDialogueMode(shot)==='voice_over' || shot.voice_over) {
      if (!/画外音|旁白|voice[- ]?over|off[- ]?screen/iu.test(visual)) errors.push('画外音标记丢失')
      if (/嘴唇微动|嘴唇翕动|嘴唇张合|张嘴说话/u.test(visual)) errors.push('画外音与画面人物口型动作冲突')
    } else if (!/口型|唇|开口|说|问|喊|lip|speak|says?|asks?|whispers?/iu.test(visual)) errors.push('画内对白缺失说话动作')
  } else if (lines.length || (line && visual.includes(line)) || /开口说|张嘴说|说道|\bsays?\b/iu.test(visual)) errors.push('无对白或后期配音镜头不得添加对白')
  const tone = segment.tone_style || shot.tone_style
  if(shot.spatial_lock) for(const value of [describeLock(shot.spatial_lock,render,{omitCamera:true}),shot.focal_length,shot.aperture,shot.camera_height,shot.framing_must_include].map(render)) {
    if(value && !translated(value) && !compact(visual).includes(compact(value))) errors.push('改写丢失已锁定的摄影参数或空间接点')
  }
  errors.push(...spatialBodyErrors(text,shot.spatial_lock,render,lang))
  const optics=deliveryOptics(shot,lang)
  if(optics.focal_length)errors.push(...photographyOmissions(text,optics,{lang,resolve:render}))
  errors.push(...audioLockErrors(text,shot,segment,dialect,assets))
  if (tone && !translated(tone) && compact(readStyle(text))!==compact(tone)) errors.push('改写改变了锁定影调风格')
  const body = compact(visual.replace(/(?:影调风格|Tone & Style)[：:].*/giu,''))
  return errors.concat(actionErrors(shot,segment,body,visual,render,translated))
}

const silentMode = (shot,segment,dialect) => ['mute','post','silent_for_dubbing'].includes(segment.audio_mode || shot.audio_mode) || (dialect.vendor_id && dialect.supports_audio===false)
export function audioLockErrors(text,shot,segment,dialect,assets={}) {
  const {lang}=dialect
  const errors=[]
  const render=resolver(shot,assets,lang)
  const translated = word => lang === 'en' && /\p{Script=Han}/u.test(word)
  const silent=silentMode(shot,segment,dialect)
  const line=dialogueContent(shot)
  const script = dialect.template==='directing' ? text.match(/【完整脚本】([\s\S]*)【负面清单】/u)?.[1] || '' : text
  const sound = dialect.multiline ? text.match(/^overall_soundscape:(.*)$/mu)?.[1] || '' : script
  const score = dialect.multiline ? text.match(/^non_diegetic_music:(.*)$/mu)?.[1]?.trim() || '' : script
  const scene = [shot.action,shot.image_description,mapPromptQuotes(script)].join(' ')
  if ((silent || !line || resolveDialogueMode(shot)==='voice_over') && /张嘴|张开嘴|咬下|大口吃|喝水|开怀大笑|\b(?:bites?|drinks?|laughs?|opens? (?:her|his|their) mouth)\b/iu.test(scene)
    && /(?:人物|全程|始终|保持)闭口|mouths? (?:remain |stay )?closed/iu.test(mapPromptQuotes(script))) errors.push('闭口指令与自然嘴部动作冲突，无对白不等于闭口')
  const requireSound = (field, value, section=sound)=>{
    const target=render(value)
    if (!target || translated(target)) return
    const actual=mapPromptQuotes(section).replace(/(?:影调风格|Tone & Style)[：:].*/giu,'')
    const present = lang==='en' ? new RegExp('(?<![a-z])'+target.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?![a-z])','iu').test(actual) : compact(actual).includes(compact(target))
    if (!present) errors.push(`改写遗漏指定${field}：${target}`)
  }
  if (!silent) {
    if (line) {
      if (!promptQuotes(sound).spans.some(span=>span.body===line && !visualQuote(sound,span,shot))) errors.push('对白未放入模板规定的声音或脚本段')
      requireSound('音色',(lang==='en' && shot.voice_profile?.timbre_en) || shot.voice_profile?.timbre)
      requireSound('语气',voiceTone(shot))
      requireSound('发声指导',shot.vocal_direction)
      requireSound('语速',localizeSpeakingRate(shot.voice_profile?.speaking_rate || shot.speech_rate,lang))
    }
    requireSound('环境音',shot.sfx)
    requireSound('配乐',shot.music,score)
  } else {
    const soundText=mapPromptQuotes(sound).replace(/(?:影调风格|Tone & Style)[：:].*/giu,'').replace(/无配乐|无音乐|无音效|no (?:music|sound effects)/giu,'')
    if (/(?:配乐|背景音乐|音效|响起|钢琴声|\b(?:soundtrack|music|sfx|sound effects?)\b)/iu.test(soundText) || (dialect.multiline && !/^(?:none|无|无配乐|无音乐)[。.]?$/iu.test(score))) errors.push('静音镜头不得加入音效或配乐')
  }
  return errors
}

function actionErrors(shot,segment,body,visual,render,translated) {
  const errors=[]
  // Keep checking English anchors even if a different field needs translation.
  // Cross-language facts are compared in the separate semantic review.
  {
    for (const subject of shot.subjects || []) {
      if (subject.kind==='voice' || !subject.name || translated(subject.name)) continue
      const ref = (segment.reference_list || []).find(r=>r.id===subject.asset_id)
      if (!body.includes(compact(subject.name)) && !(ref?.slot && visual.includes(ref.slot))) errors.push(`主体丢失：${subject.name}`)
    }
    let cursor = 0
    for (const action of shot.actions || []) {
      const verb = compact(render(action?.verb || action))
      if (!translated(verb)) {
        const index = body.indexOf(verb,cursor)
        if (index<0) errors.push(`关键动作缺失或乱序：${verb}`)
        else cursor=index+verb.length
      }
      for (const key of ['body_part','target_id']) {
        const anchor = compact(render(action?.[key]))
        if (anchor && !translated(anchor) && !body.includes(anchor)) errors.push(`关键动作对象或部位丢失：${anchor}`)
      }
    }
    for (const id of shot.prop_ids || []) if (!translated(render(id)) && !body.includes(compact(render(id)))) errors.push(`道具丢失：${render(id)}`)
  }
  if (shot.camera_motion?.primary==='static' && /推近|横摇|拉远|跟拍|环绕|dolly|pan left|push[- ]in|zoom in/iu.test(visual)) errors.push('固定机位被改成运动镜头')
  return errors
}

import {countErrors} from '../prop-counts.mjs'
import {checkWorldRewrite} from './visual-world.mjs'
import {shotTerms} from '../visual-lock.mjs'
export function validateRewrittenPrompt({text,segment={},capability={},dialect,modality,shot=segment,assets={}}={}) {
  const value = String(text ?? '').trim()
  if (!value) return {ok:false,errors:['改写结果为空']}
  const mode = modality || segment.mode || segment.modality || shot.ai_mode
  const d = dialect || segment.prompt_dialect || promptDialectFor(capability,mode)
  const measure = checkPromptLimit(value,capability,mode)
  const format = lintPromptPackSegment({...segment,mode,duration_sec:segment.duration_sec ?? shot.duration_sec,compiled_prompt:value,prompt_measure:measure,prompt_dialect:d})
  const lint = lintCompiledPrompt(value,shot,{lang:d.lang})
  const errors = [...new Set([...format.errors,...lint.errors,...forbiddenBody(mapPromptQuotes(value)),...lockedContent(value,shot,segment,d,assets)])]
  errors.push(...countErrors(value,segment.prop_counts || shot.prop_counts,d.lang))
  errors.push(...checkWorldRewrite(value,segment.world_defaults || shot.world_defaults,d.lang))
  for(const term of shotTerms(shot,d.lang==='en')) if(!value.includes(term)) errors.push(`改写丢失视觉设定：${term}`)
  return {ok:!errors.length,errors,format_check:format,prompt_lint:lint,prompt_measure:measure}
}
