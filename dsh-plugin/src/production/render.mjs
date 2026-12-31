import {purposeCue,purposeFor} from '../storyboard/prompt-facts.mjs'
import {spatialBodyErrors,spaceErrors,screenText,views} from './scene-space.mjs'
import { capabilityFor, normalizeModality } from '../storyboard/vendor-capabilities.mjs'
import {movementOf,takeInstruction} from '../storyboard/staging.mjs'
import {fitsEdit,speechWindow} from './speech-clock.mjs'
import {partitionAction} from '../storyboard/phase-text.mjs'
import {cameraInstructions,photographyOmissions} from './optics.mjs'
import {buildShotMaster,masterCameraText,scheduledTone} from './shot-master.mjs'
import { promptDialectFor, checkPromptLimit } from '../storyboard/prompt-dialect.mjs'
import { resolveDuration } from '../storyboard/prompt-measure.mjs'
import { localizeSpeakingRate } from '../storyboard/prompt-linter.mjs'
import { supportsNativeAudio } from '../storyboard/audio-policy.mjs'
import { lintPromptPackSegment, PROMPT_PACK_SLOT, PROMPT_PACK_SLOT_EN } from '../exporters/final-prompt.mjs'

const list = value => Array.isArray(value) ? value : []
const clean = value => typeof value==='string' || typeof value==='number' ? String(value).replace(/\s+/gu,' ').trim() : ''
const prose = value => clean(value).replace(/[，,；;。.]+$/u,'')
const unique = values => [...new Set(values.map(prose).filter(Boolean))]
const han = /\p{Script=Han}/u
const quote = /“([^”]*)”|「([^」]*)」|"([^"\n]*)"/gu
// Keep exactly one spoken channel. Performance notes, continuity slates and
// printed labels can quote words, but must never create extra spoken cues.
export function nonSpeech(value,dialogue='') {
  const original=clean(value)
  if(!original)return ''
  let s=original.replace(/(?:完整)?(?:说出|说完|念出|复述)?(?:原台词|原对白|对白原文|原句|台词原文)\s*[：:]?\s*[“「『"][^”」』"\n]+[”」』"]/gu,'')
  s=s.replace(/[“「『"]([^”」』"\n]+)[”」』"]/gu,(_,word)=>dialogue && dialogue.includes(word)?'':word)
  if(dialogue && dialogue.length>1)s=s.replaceAll(dialogue,'')
  return s.replace(/^[，。；：\s]+|[，。；：\s]+$/gu,'').replace(/。；|。，/gu,'；').replace(/朝朝/gu,'朝').replace(/身体朝(?=坐|站|蹲|跪|背对|面向)/gu,'身体').replace(/(?:保持|沿)?[LCPE]\d{3}(?:_[CLP]\d{3})?(?:-[CLP]\d{3})?[^。；，]{0,8}轴[AB]侧/gu,'保持同侧取景')
}

// Action belongs to this clip, not to the entire director shot. In particular,
// never replay the source's full dialogue when a sentence spans several clips.
export function visibleAction(raw, line) {
  let text=String(raw || '').replace(/(?:字幕|场记|剪辑备注|制作备注|旁注)[：:]\s*(?:“[^”]*”|「[^」]*」|"[^"]*"|[^。；\n）]*)[。；]?/gu,'')
    .replace(/(?:^|\n)\s*(?:对白|台词|参考资产|景别与运镜)[：:][^\n]*/gu,'')
    .replace(/^(?:⚬|[-*•])?\s*(?:画面动作|画面与动作|画面|动作|视频提示词|全景收尾|后景家人反应|一家四口反应|父母反应)[：:]\s*/u,'')
    .replace(/(?:[：:]\s*)?(?:“([^”]*)”|「([^」]*)」|"([^"\n]*)")/gu,(all,a,b,c,index,source)=>{
      const value=a??b??c
      // Quoted dialogue can contain the only sentence break between
      // the speaker's delivery and the listener's next action.
      if(value && value===line && /[。！？.!?…]$/u.test(value) &&
        /(?:说|说出|说完|说着|说道|问|问道|答|答道|喊|喊道|回答|念道)$/u.test(source.slice(0,index)) &&
        /^\s*[\p{Script=Han}A-Za-z]/u.test(source.slice(index+all.length)) &&
        !/^\s*(?:时|后|前|的|着|地|完)/u.test(source.slice(index+all.length)))return '；'
      return /[：:]/u.test(all) || value===line ? '' : value
    })
    .replace(/(?:镜头)?(?:切至|切到|反切至|硬切至|正反打)/gu,'')
    .replace(/(?:中全景|中景|近景|特写)切(?=近景|特写|中景|面部)/gu,'')
    .replace(/（\s*）/gu,'').replace(/（([^）]*)）/gu,'，$1').replace(/^[（(]|[）)]$/gu,'').replace(/^(?:镜头|画面动作)[：:]/u,'')
    .replace(/，(?:制造二次紧张反转|反差感拉满)(?=[。；，]|$)/gu,'')
    .replace(/一双温柔的手蹲下帮/u,'有人蹲下，双手轻轻帮')
  if (line && clean(line).length>2) text=text.replaceAll(line,'')
  return prose(text).replace(/^[，。；：\s]+/u,'')
}

// Resolve ambiguous sentence-end shorthand only with an exact timed
// cue from the sole listener. Never infer the order from facial emotion.
export function timedListenerAction(action,clip){
  const end=clip.staging?.speech?.endSec
  if(!Number.isFinite(end) || end<=0 || !clip.speaker || !clip.audio?.voiceId || !action.includes('句末'))return action
  const listeners=list(clip.performances).filter(r=>r.character_id && r.character_id!==clip.audio.voiceId)
  if(listeners.length!==1)return action
  const prefix=clip.speaker+'说完后，'
  const matches=list(listeners[0].micro_timeline).flatMap(row=>{
    const t=String(row.time).match(/^(\d+(?:\.\d+)?)\s*(?:s|秒)?\s*[-–—至]\s*(\d+(?:\.\d+)?)\s*(?:s|秒)?$/u)
    if(!t || +t[1]!==end || +t[2]<=end || !row.action?.startsWith?.(prefix))return []
    const cue=row.action.slice(prefix.length).split(/[。；，]/u)[0]
    if(!/^[\p{Script=Han}]{3,16}$/u.test(cue) || /不|未|若|无|没|避免/u.test(cue))return []
    const hit=action.match(new RegExp('(?:^|[，。；])句末'+cue+'(?=[，。；]|$)','gu'))
    return hit?.length===1?[cue]:[]
  })
  return matches.length===1?action.replace('句末'+matches[0],prefix+matches[0]):action
}

function chooseMode(profile,clip,options,bindings,issue) {
  const frames=bindings.filter(b=>b.kind==='keyframe')
  const requested=options.modality || clip.modality
  const modes=profile.modes
  let mode=normalizeModality(requested)
  if (requested && !mode) issue('unknown_modality','无法识别生成模态')
  if (mode==='start_end') {
    if (bindings.length!==2 || frames.length!==2 || frames[0].boundary!=='start' || frames[1].boundary!=='end' || !frames[0].id || !frames[1].id || frames[0].id===frames[1].id)
      issue('missing_frames','首尾帧模式须依次绑定本镜首帧、尾帧，禁止混入普通参考图')
    if (clip.spatial?.lock?.cuts?.length) issue('frame_conflict','首尾帧对不能跨镜内切换机位')
  } else if (frames.length) {
    if(frames[0].boundary==='end' || (options.modality && mode!=='i2v')) issue('frame_conflict','帧输入与选定生成模式不符')
    if (bindings.length!==1) issue('frame_conflict','首帧必须独立使用，不与其他参考素材混传')
    mode='i2v'
  }
  if (!mode) mode=(bindings.length && ['ref_video','multi_ref'].find(m=>modes.includes(m))) || (modes.includes('t2v')?'t2v':modes[0])
  if (!modes.includes(mode)) issue('unsupported_modality',`${profile.id} 不支持 ${mode}`)
  if (mode==='i2v' && !frames.length) issue('missing_keyframe','图生视频缺少首帧，不能将角色设定图当成首帧')
  if (mode==='t2v' && bindings.length) issue('text_only','文生视频仅保留可见描述，不发送参考图片','warning')
  if (['ref_video','multi_ref','multi_shot'].includes(mode) && !bindings.length) issue('missing_reference','未绑定该模式所需的参考素材')
  return mode
}

function prepareRefs(bindings,profile,mode,dialect,issue) {
  if (['t2v','i2v','start_end'].includes(mode)) return []
  const en=dialect.lang==='en',slots=en?PROMPT_PACK_SLOT_EN:PROMPT_PACK_SLOT
  const seen=new Set(), subjects=new Set()
  if (bindings.length>profile.max_reference_images) issue('reference_limit',`挂图数量超出模型上限 ${profile.max_reference_images}`)
  return bindings.map((b,i)=>{
    const n=i+1
    const character=b.kind==='character'
    const name=clean(b.name).replace(/^CLIP_\d+\s*/iu,'').replace(quote,(_,a,c,d)=>a??c??d)
    if (!b.id || !name || seen.has(b.id) || (b.picture!=null && Number(b.picture)!==n)) issue('invalid_binding',`第 ${n} 张参考图身份缺失、重复或顺序错误`)
    seen.add(b.id)
    const subject=character ? Number(b.subject ?? subjects.size+1) : null
    if (character) {
      if (!Number.isSafeInteger(subject) || subject<1 || subjects.has(subject)) issue('invalid_subject',`${name} 的主体编号无效或重复`)
      subjects.add(subject)
    }
    const template=profile.reference_label_template || (dialect.multiline?'<Picture {n}>':'@Image{n}')
    const slot=dialect.named_references ? `@image${n}` : dialect.numbered_references ? template.replaceAll('{n}',String(n)) : character ? slots.character : slots.asset
    const prompt_name=en && han.test(name) ? `Reference ${n}` : name
    const kind=character?'characters':b.kind==='scene'?'scenes':b.kind==='layout'?'layout':'props'
    const purpose=purposeFor(b)
    if(purpose==='voice')issue('invalid_binding','声音参考不得挂在图片槽位')
    return {id:b.id,name,kind,slot,label:slot,prompt_name,subject,picture:n,...(purpose?{purpose}:{})}
  })
}

function cameraFor(action,shot,person,en) {
  if (person) return en ? `Eye-level medium close-up on ${person}, keep the face and lips visible` : `平视中近景，以${person}为焦点，保持正面或前侧脸清晰入画`
  const hint=shot?.text?.match(/景别与运镜[：:]\s*([^。\n]+)/u)?.[1] || ''
  if (en) return /close[- ]?up|wide shot|medium shot|tracking/i.test(action) ? '' : 'A continuous shot following the visible action'
  if (/脚趾|脚背|赤脚特写|鞋带|套进.*鞋/u.test(action)) return '贴近地面取景，焦点落在脚部接触细节'
  if (/双手|手指|解开|绳结|牵住/u.test(action) && /特写/u.test(hint)) return '手部近景，焦点跟随接触位置'
  if (/站起|起身|走向|推着|上前|跑出/u.test(action)) return '中景跟随人物移动，保留前进方向的空间'
  if (hint && !/切|正反打|转|蒙太奇/u.test(hint)) return hint
  return /围坐|远山|群山/u.test(action) ? '中全景交代空间关系，稳定构图' : '中景平视，机位稳定'
}

// Some source directions mix physical beats with vocal delivery. A later
// continuation of the same line must not replay a turn, step, or gesture.
function splitDelivery(action,track) {
  const tones=[]
  for (const part of clean(track.tone).split(/[；;]/u).filter(Boolean)) {
    const speech=part.match(/(?:语气.+|声音.+|[大高低轻]声喊道?|大喊一声|喝道|嘀咕|结巴道|哽咽笑道|笑着喊|带着哭腔连连推辞|抽噎着仰头回答)$/u)?.[0] || part
    const visual=speech==='抽噎着仰头回答'?'仰头':speech==='笑着喊'?'微笑':''
    const delivery=speech.replace('仰头','')
    if (speech!==part || /^(?:声音|语气|大喊|哽咽|带着哭腔|抽噎)/u.test(part)) {
      const kept=part.slice(0,part.length-speech.length).replace(/冲着屋里$/u,'望向屋内').replace(/扭头朝妻子$/u,'转头望向妻子')+visual
      if (action.replace(part,kept).replace(/[，。；\s]/gu,'')) action=action.replace(part,kept)
    }
    tones.push(delivery)
  }
  const visible=prose(action.replace(/，{2,}/gu,'，').replace(/[、，\s]+$/u,''))
  return {action:visible===track.speaker && track.dialogue && track.sourceMode==='on_screen'?visible+'开口说话':visible,tone:tones.join('，')}
}

function audioFor(track,profile,en,issue,clip) {
  const muted=track.mode==='mute' || !supportsNativeAudio(profile,false)
  const native=!muted && track.speechRoute==='native' && !['post','ambience'].includes(track.mode) && supportsNativeAudio(profile,true)
  const line=String(track.dialogue || '').trim(), speaker=clean(track.speaker)
  if (track.speechRoute==='native' && !native && line) issue('speech_route','本镜不能原生发声，请核对配音策略')
  if (native && (!line || !speaker)) issue('speech_missing','原生对白需明确说话人及逐字台词')
  const vo=track.mode==='voice_over'
  const rate=Number(track.rate)>0 ? (en?`${track.rate} characters per second`:`每秒约${track.rate}字`) : localizeSpeakingRate(track.rate,en?'en':'zh')
  const voice=unique([track.timbre,track.accent,scheduledTone(track.tone,track.rate),rate].map(v=>nonSpeech(v,line))).join(en?', ':'，')
  // Keep speech independent of camera/action ranges. Estimated speech
  // duration is not a deadline. Only emit bounds that constrain this take.
  const span=native && line && speechWindow(clip)
  const bounds=span && [
    span.startSec>0 && (en?'begin at '+span.startSec+'s':'第'+span.startSec+'秒起声'),
    span.endSec<(clip.editSec??clip.durationSec) && (en?'finish by '+span.endSec+'s':'第'+span.endSec+'秒前收声')
  ].filter(Boolean).join(en?', ':'，')
  // The route, speaker, optional timbre, rate and quote form a single
  // protected translation unit. A time cue may not split that unit.
  const lead=en && bounds?'Speech timing: '+bounds+'. ':''
  const direction=en?voice:[bounds,voice].filter(Boolean).join('，')
  const speech=native && line ? (en
    ? `${lead}${vo?'Off-screen voice of ':'On-screen dialogue with synchronized lips by '}${speaker}${direction?`, ${direction}`:''}: "${line}"`
    : `${speaker}${vo?'画外音，画内人物不驱动对白口型':'画内发声，口型与对白同步'}${direction?'，'+direction:''}：“${line}”`) : ''
  const sfx=!muted && track.sfxRoute==='native' ? prose(track.sfx).replace(/^(?:环境音|音效|Ambient sound)[:：]\s*/iu,'') : ''
  const music=!muted && track.musicRoute==='native' ? prose(track.music).replace(/^(?:配乐|Music)[:：]\s*/iu,'') : ''
  const sound=[speech,sfx && (en?'Ambient sound: ':'环境音：')+sfx].filter(Boolean).join(en?'. ':'。')
  return {sound,music,person:native && !vo ? speaker : ''}
}

function actorsFor(source,bindings,action,person,implied) {
  const visible=new Set(bindings.flatMap(b=>[b.id,...list(b.componentIds)]))
  return list(source.characters).filter(c=>{
    if (visible.size && !visible.has(c.id)) return false
    const binding=bindings.find(b=>b.id===c.id)
    return c.id===implied || [c.name,...list(c.aliases),...list(binding?.aliases)].some(n=>n && (n===person || action.includes(n)))
  })
}

// Carry immutable features, not the entire costume sheet (which may describe
// an earlier state such as muddy feet before putting on shoes).
function identity(actor,hasRef) {
  const parts=clean(actor.text).split(/[，。；,;]/u).map(s=>s.replace(quote,(_,a,b,c)=>a??b??c))
  const anchors=parts.filter(s=>/纹身|胎记|伤疤|发型|马尾|寸头|板寸|卷发|短发|长发|tattoo|hair|scar/iu.test(s) && s.length<52 && !/背景|参考图|视图|禁止|衣服/u.test(s))
  const permanent=anchors.find(s=>/纹身|胎记|伤疤|花臂|tattoo|scar/iu.test(s))
  return (hasRef && permanent ? [permanent] : anchors.slice(0,hasRef?1:2)).join(han.test(actor.name)?'，':', ')
}

export function displayConstraint(source,en){
  const notes=list(source?.continuityNotes)
  const clear=notes.some(n=>/^(?:全片|全程)?无画面文字$/u.test(n))
  const silent=notes.some(n=>/^(?:全片|全程)?(?:无字幕|不加字幕)$/u.test(n))
  if(clear)return en?'No on-screen text or subtitles':'无画面文字，不加字幕'
  if(silent)return en?'No subtitles':'无字幕'
  return ''
}
export function renderClip(source={},clip={},options={}) {
  const issues=[]
  const issue=(code,message,severity='error')=>issues.push({code,severity,message,clipId:clip.id})
  const vendor=options.vendor || clip.vendor || 'seedance25@vercel-gateway'
  const profile=capabilityFor(vendor)
  if (!profile) {
    issue('unknown_vendor',`未知模型档案：${vendor}`)
    return {prompt:'',modality:'',dialect:null,referenceList:[],issues,toneStyle:''}
  }
  const bindings=list(clip.bindings).filter(Boolean)
  const modality=chooseMode(profile,clip,options,bindings,issue)
  const dialect=promptDialectFor(profile,modality)
  if(options.referenceStyle==='manual' && profile.id==='seedance25@vercel-gateway') {
    dialect.numbered_references=false
    dialect.reference_syntax='@（人物参考图） / @（资产参考图）'
    dialect.rules=dialect.rules.filter(s=>!/参考图语法|\[Image|\[Video/u.test(s)).concat('手动选择图片，保持原文每个 @（人物参考图）或 @（资产参考图）和对应名称。')
    dialect.summary=`手动挂图 · ${dialect.reference_syntax} · 连续时间轴`
  }
  const en=dialect.lang==='en'
  const referenceList=prepareRefs(bindings,profile,modality,dialect,issue)
  const duration=resolveDuration(profile,modality,clip.durationSec)
  if (!duration.ok || !duration.seconds) issue('duration',`请为 ${vendor} 指定合法的整数秒数：${clip.durationSec}`)
  const shotMaster=buildShotMaster(source,clip,options,dialect.lang)
  const track=shotMaster.sound
  if (track.dialogue && !track.speechRoute) issue('speech_route','对白尚未分配原生或后期音轨')
  const shot=list(source.shots).find(s=>s.id===(clip.sourceShotId || clip.masterId))
  const event=list(source.events).find(e=>list(clip.eventIds).includes(e.id))
  const delivery=splitDelivery(visibleAction(shotMaster.action || event?.text || shot?.text,track.dialogue || clip.dialogue),track)
  // Structured crew performances already isolate vocal direction from
  // action. Splitting on an embedded 语气/声音 loses its preceding modifier.
  const tone=clip.shotIR && track.tone ? track.tone : delivery.tone
  const action=clip.shotIR ? timedListenerAction(delivery.action,clip).replace(/(?:(?:镜头焦距|焦段|焦距)[：:]?\s*)?(\d+(?:\.\d+)?)\s*(?:mm|毫米)\s*[、，,]\s*(?:光圈[：:]?)?f\s*\/\s*(\d+(?:\.\d+)?)\s*[、，,]?/giu,(raw,lens,iris)=>{
    const lockedLens=String(shotMaster.camera.focal_length || '').match(/(\d+(?:\.\d+)?)\s*(?:mm|毫米)/iu)?.[1]
    const lockedIris=String(shotMaster.camera.aperture || '').match(/f\s*\/\s*(\d+(?:\.\d+)?)/iu)?.[1]
    if(!lockedLens || !lockedIris)return raw
    if(+lockedLens!==+lens || +lockedIris!==+iris)issue('camera_conflict','动作描述与摄影岗焦距或光圈不同，保留05号决定并退回11核对')
    return ''
  }).replace(/(^|[，,。；;])(?:承接|延续)前镜[，,]/gu,'$1'):delivery.action
  shotMaster.action=action
  const {sound,music,person}=audioFor({...track,tone},profile,en,issue,clip)
  if (!action) issue('action_missing','本片段缺少可见动作，不能仅用对白代替画面')
  const spatial=clip.spatial
  const lock=spatial?.lock, optics=lock?.optics || clip.shotIR?.camera
  const continuityText=spatial?.continuity || ''
  const planned=clip.staging?.camera
  const stagedView=planned && !en && !movementOf(spatial?.camera)
    ?unique([spatial?.camera,planned.label,planned.frame]).join('，'):''
  const camera=clip.shotIR ? masterCameraText(shotMaster,clip,dialect.lang) : optics ? unique([cameraInstructions(optics,{...lock,camera_anchor:continuityText.includes(lock?.camera_anchor)?'':lock?.camera_anchor,camera_facing:continuityText.includes(lock?.camera_facing)?'':lock?.camera_facing},dialect.lang),continuityText || spatial?.camera]).join(en?'; ':'；') : stagedView || spatial?.camera || cameraFor(action,shot,person,en)
  const toneStyle=shotMaster.style
  const actors=actorsFor(source,bindings,action,person,clip.family?.id)
  const refs=referenceList.map(r=>{
    const actor=list(source.characters).find(a=>a.id===r.id)
    const anchor=actor && (!r.purpose || r.purpose==='identity') && identity(actor,true)
    const label=[r.slot,dialect.multiline && r.subject ? `<Subject ${r.subject}>`:'',r.prompt_name].filter(Boolean).join(dialect.multiline || dialect.numbered_references || dialect.named_references?' ':'')
    const use=label+purposeCue(r,en)
    return anchor && !action.includes(anchor) ? use+(en?': ':'：')+anchor : use
  }).join(en?'; ':'；')
  const cast=modality==='t2v' ? actors.map(a=>[a.name,identity(a,false)].filter(Boolean).join(en?': ':'：')).join(en?'; ':'；') : ''
  const subjects=referenceList.filter(r=>r.subject).map(r=>r.name)
  const location=referenceList.find(r=>r.kind==='scenes')?.name
  const continuity=bindings.some(b=>b.kind==='layout')?'按合成图保持人物站位与身份对应':modality==='i2v'?'承接首帧的构图与接触关系':'保持人物朝向、物体位置与光线连续'
  const time=dialect.timeline_required ? (dialect.timeline_style==='bracket'?`[0s-${clip.durationSec}s] `:`0-${clip.durationSec}s `) : ''
  const stop=en?'. ':'。'
  const window=clip.editSec!=null && clip.editSec<clip.durationSec && fitsEdit(clip)
    ? takeInstruction(clip.editSec,track.dialogue,en):''
  const resolve=id=>bindings.find(b=>b.id===id)?.name||shotMaster.actors.find(a=>a.character_id===id)?.name||id
  // Motion-first image-to-video inherits the opening appearance. Do
  // not reorder camera or clip-boundary cues on an authored timeline.
  const motionFirst=(modality==='i2v'||modality==='start_end') &&
    !lock?.cuts?.length && !dialect.timeline_required && !dialect.multiline
  let visual=unique((motionFirst?[action,camera,window]:[camera,action,window]).filter(Boolean).map(v=>nonSpeech(v,track.dialogue))).join(stop)
  let timed=''
  const director=clip.shotIR?.director||clip
  const phases=list(director.action_phases)
  const range=(from,to)=>dialect.timeline_style==='bracket'?'['+from+'s-'+to+'s]':from+'-'+to+'s'
  // An existing timed camera plan has its own clock. Do not overlay a
  // second set of ranges or stretch a short edit to fill generated media.
  const usable=clip.editSec??clip.durationSec
  const parts=dialect.timeline_required && (usable===clip.durationSec || !!window) && !/\d\s*(?:s|秒)?\s*[-–—~至]\s*[\d.]+\s*(?:s|秒)/iu.test(camera) &&
    partitionAction(nonSpeech(action,track.dialogue),phases,usable,resolve)
  if(lock?.cuts?.length){
    const problems=spaceErrors({...director,spatial_lock:lock,duration_sec:clip.durationSec,scene_id:director.scene_id||spatial.sceneId},undefined,resolve)
    if(!dialect.timeline_required || dialect.multiline || dialect.template==='directing')problems.push('当前投喂格式不能分段换机位，须按切点拆镜')
    if(problems.length){
      for(const message of problems)issues.push({code:'scene_geometry',severity:'error',clipId:clip.id,responsible_agent:'04',message})
    }else{
      const sequence=views(lock)
      if(!parts || !sequence.every((view,i)=>parts.some(p=>p.from===(i?view.at:0)))){
        // Never paste a conflicting director cue after the reviewed action.
        issue('action_timing','切点与动作正文无法逐段对应，须对齐动作阶段及机位后再交付')
        timed=sequence.map((view,i)=>range(i?view.at:0,sequence[i+1]?.at??clip.durationSec)+' '+screenText(lock,resolve,view)).join(stop)
      }
    }
  }
  if(parts && !issues.some(i=>i.code==='action_timing' || i.code==='scene_geometry')){
    visual=[nonSpeech(camera,track.dialogue),window].filter(Boolean).join(stop)
    // Keep the approved beat inside the edit. Any generated tail is a
    // hold only, never a license to stretch motion or dialogue past the cut.
    if(window)parts.push({from:usable,to:clip.durationSec,body:en?'Hold the final pose':'保持落幅'})
    timed=parts.map(({from,to,body})=>{
      const view=lock?.cuts?.length && (from===0?lock.view:lock.cuts.find(v=>v.at===from))
      return range(from,to)+' '+[view && screenText(lock,resolve,view),body].filter(Boolean).join('，')
    }).join(stop)
  }
  const silence=!track.dialogue && track.mode!=='mute' && supportsNativeAudio(profile,false) && (en?'No dialogue':'无对白')
  // Never collapse whitespace within the locked spoken line.
  const audio=[sound,silence,music && (en?'Music: ':'配乐：')+music].filter(Boolean).join(stop)
  const slots=en?PROMPT_PACK_SLOT_EN:PROMPT_PACK_SLOT
  const frameCue=modality==='i2v'?slots.start_frame:modality==='start_end'?
    (en?'From '+slots.start_frame+' move to '+slots.end_frame+'. ':'从'+slots.start_frame+'按动作过程到达'+slots.end_frame+'。'):''
  const display=displayConstraint(source,en)
  let prompt
  if (dialect.multiline) {
    const focus=person || (subjects.length===1 ? subjects[0] : '')
    const overview=unique([location,!person && focus ? `聚焦${focus}` : '',camera]).join('，')
    prompt=[`subject_definitions: ${refs || cast || (modality==='i2v'?'沿用首帧中的主体':modality==='start_end'?'沿用首尾帧中的主体':focus || '以本镜动作中的主体为准')}`,
      `summary: ${overview}。影调风格：${toneStyle}。`,
      `retention_analysis: ${continuity}，单一连续镜头，无字幕、水印和新增画面文字。`,
      `detailed_description: ${frameCue}${[action,window].filter(Boolean).join('。')}。`,
      `overall_soundscape: ${sound || 'none'}`,
      `non_diegetic_music: ${music || 'none'}`].join('\n')
  } else if (dialect.template==='directing') {
    prompt=`【世界观】${location || '遵循参考空间的时代与环境'}。【人物】${refs || person || '延续本镜主体'}。【风格】${toneStyle}。【场景】${camera}。【完整脚本】${frameCue}${[action,window,audio,display].filter(Boolean).join('。')}。【负面清单】不新增人物、字幕或水印。`
  } else {
    const style=(en?'Tone & Style: ':'影调风格：')+toneStyle
    const start=modality==='i2v'?(en?'Continue from the supplied first frame':'承接首帧构图'):''
    prompt=frameCue+[...unique([refs,cast,start,timed?visual:time+visual,timed]),audio,display,style].filter(Boolean).join(stop)+(en?'.':'。')
  }
  if(clip.shotIR && !en)for(const problem of photographyOmissions(prompt,shotMaster.camera,{resolve:v=>nonSpeech(v,clip.dialogue)}))issue('camera_conflict',problem)
  if(!lock?.cuts?.length || timed)for(const msg of spatialBodyErrors(prompt,lock,resolve,dialect.lang))issue('scene_geometry',msg)
  const translate=en && han.test(prompt.replace(quote,''))
  if (translate) issue('translation_required','英文档案的中文画面或声音指令需翻译并复审，原声台词保持原文')
  const check=lintPromptPackSegment({mode:modality,duration_sec:clip.durationSec,compiled_prompt:prompt,reference_list:referenceList,prompt_dialect:dialect,prompt_measure:checkPromptLimit(prompt,profile,modality),tone_style:toneStyle},track)
  for (const message of check.errors) if (!(translate && /英文厂商指令中仍有中文/u.test(message))) issue('format',message)
  for (const message of check.warnings) issue('format',message,'warning')
  return {prompt,modality,dialect,referenceList,issues,toneStyle,shotMaster}
}
