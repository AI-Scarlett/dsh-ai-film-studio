import {capabilityFor} from '../storyboard/vendor-capabilities.mjs'
import {supportsNativeAudio} from '../storyboard/audio-policy.mjs'

const text = v => typeof v === 'string' ? v.trim() : ''
const list = v => Array.isArray(v) ? v : []
const join = values => [...new Set(values.map(text).filter(Boolean))].join('；')
const cue = value => /^(?:无|无音效|无配乐|无音乐|none|off|silent|静音)$/iu.test(text(value)) ? '' : text(value)
const round = value => Math.round(value * 1000) / 1000

// Explicit spans such as 前30秒 are film time, never a fixed number of clips.
// Untimed musical changes are estimates, exposed for manual adjustment.
function scoreTimeline(brief,total,route,issues) {
  if (route==='none' || !total) return []
  const raw=cue(brief).replace(/^.*?(?:BGM|配乐)[（(:：]/iu,'').replace(/[）)。；]+$/u,'')
  const cues=raw.split(/→|->|⇒/u).map(cue).filter(Boolean)
  if (!cues.length) return []
  const segments=[]
  let startSec=0
  let estimated=false
  for (const [index,entry] of cues.entries()) {
    if (startSec>=total) {
      issues.push({severity:'warning',message:'配乐说明中的时长超过影片时间，请复核未安排的后续乐段。'})
      break
    }
    const span=entry.match(/^(?:前|开场|持续)\s*(\d+(?:\.\d+)?)\s*(秒|分钟|s)\s*[:：]?/iu)
    const duration=Number(span?.[1])*(span?.[2]==='分钟'?60:1)
    const remaining=cues.length-index
    const endSec=round(Math.min(total,startSec+(duration || (total-startSec)/remaining)))
    const music=entry.slice(span?.[0].length || 0).trim() || entry
    estimated ||= !duration && remaining>1
    segments.push({startSec,endSec,music,route,estimated})
    startSec=endSec
  }
  return segments
}

function voiceOf(person) {
  const profile=person.voice_profile || person.voiceProfile || {}
  const raw=text(person.text)
  return {
    id:person.id,name:text(person.name),
    timbre:text(profile.timbre || person.timbre) || raw.match(/(?:音色|声线)[：:]\s*([^；。\n]+)/u)?.[1] || '',
    accent:text(profile.accent || person.accent) || raw.match(/口音[：:]\s*([^；。\n]+)/u)?.[1] || '',
    rate:profile.speaking_rate ?? person.rate ?? '',
  }
}

function foley(action,brief) {
  const effects=[]
  const cues=text(brief).split(/[、，,；;]/u)
  if (/拖(?:着|动|行)?[^。；]{0,14}(?:麻袋|编织袋|尿素袋)/u.test(action)) effects.push(cues.find(x=>/拖.*袋/u.test(x)) || '拖袋摩擦声')
  if (/解开[^。；]{0,12}麻绳/u.test(action)) effects.push('麻绳摩擦声')
  if (/推[^。；]{0,14}自行车/u.test(action)) effects.push(cues.find(x=>x.includes('链条')) || '自行车链条声')
  if (/烤炉|烤肉炉|烤肉滋滋/u.test(action)) effects.push(cues.find(x=>x.includes('滋滋')) || '烤肉滋滋声')
  if (/夏夜|夜晚|夜色/u.test(action)) effects.push(cues.find(x=>x.includes('虫鸣')))
  if (/系好?鞋带/u.test(action)) effects.push('鞋带摩擦声')
  return join(effects)
}

/** Plan only. No files, generation calls, or automatic consent to move dialogue. */
export function planAudio(source={},clips=[],options={}) {
  const issues=[]
  const voices=list(source.characters).map(voiceOf)
  const bySpeaker=new Map(voices.flatMap(v=>[[v.id,v],[v.name,v]]))
  const voiceBrief=text(source.voiceBrief)
  const accent=voiceBrief.match(/(?:建议带|带有|口音[：:])([^，。；）]*(?:口语感|口音))/u)?.[1]
  for (const voice of voices) {
    voice.accent ||= accent || ''
    const cues=voiceBrief.split(/[（），。；]/u)
    const direction=cues.find(s=>s.includes('需') && voice.name.endsWith(s.split('需')[0]))
    if (direction) voice.direction=direction.split('需')[1]
  }
  for (const {speaker,characterId} of list(source.dialogues)) {
    if (speaker && characterId && bySpeaker.has(characterId)) bySpeaker.set(speaker,bySpeaker.get(characterId))
  }
  const dialogues=new Map(list(source.dialogues).map(row=>[row.id,row]))
  const events=new Map(list(source.events).map(row=>[row.id,row]))
  const vendor=options.vendor || clips?.[0]?.vendor || 'minimax-h3@api'
  const profile=capabilityFor(vendor)
  if (!profile) issues.push({severity:'error',message:'无法确认目标模型的原生声音能力。'})
  const nativeSound=supportsNativeAudio(profile,false)
  const nativeSpeech=supportsNativeAudio(profile,true)
  const muted=options.audioMode==='mute'
  const post=['post','silent_for_dubbing'].includes(options.audioMode)
  if (!nativeSpeech && !muted && !post && list(clips).some(c=>c.dialogue && (options.audioMode || c.audioMode || 'native_sync')==='native_sync')) {
    issues.push({severity:'error',message:`${vendor} 不支持原生对白，请更换模型或确认后期配音`})
  }
  if (muted && list(clips).some(c=>c.dialogue)) issues.push({severity:'error',message:'完全静音会遗漏原稿对白，请明确授权或改为后期配音'})
  const musicRoute=muted || options.musicMode==='none' ? 'none' : options.musicMode==='native' && !post && nativeSound ? 'native' : 'post'
  if (!muted && options.musicMode==='native' && musicRoute!=='native') issues.push({severity:'warning',message:'当前视频为静音输出，配乐仅列为后期任务。'})
  let cursor=0
  const tracks=list(clips).map(clip=>{
    const startSec=Number(clip.startSec ?? cursor)
    const endSec=Number(clip.endSec ?? round(startSec+Number(clip.durationSec)))
    const report=(message,severity='error')=>issues.push({severity,clipId:clip.id,message:`${clip.id}：${message}`})
    if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || startSec<0 || endSec<=startSec) report('音轨缺少有效起止时间')
    else cursor=Math.max(cursor,endSec)
    const dialogueIds=list(clip.dialogueIds)
    const rows=dialogueIds.map(id=>dialogues.get(id)).filter(Boolean)
    if (rows.length!==dialogueIds.length) report('无法匹配原始对白编号')
    const row=rows[0] || {}
    // The planner owns exact fragments. Never reinsert the entire source
    // utterance into each clip when a long line has been split.
    const dialogue=text(clip.dialogue)
    const speaker=text(clip.speaker || row.speaker)
    const voice=bySpeaker.get(speaker)
    if (dialogue && !speaker) report('对白缺少说话人')
    if (!dialogue && rows.length) report('有原始对白编号但片段缺少实际发声文本')
    if (rows.some(r=>r.speaker && r.speaker!==speaker && (!voice || voice!==bySpeaker.get(r.speaker)))) report('说话人与原稿不符，需核实或分轨')
    const sourceMode=!dialogue ? 'none' : [row.mode,clip.mode].includes('voice_over') ? 'voice_over' : 'on_screen'
    const isMute=muted || (!options.audioMode && clip.audioMode==='mute')
    const isPost=post || (!options.audioMode && ['post','silent_for_dubbing'].includes(clip.audioMode))
    if (dialogue && !muted && isMute) report('完全静音会遗漏原稿对白，请明确授权或改为后期配音')
    const mode=isMute ? 'mute' : !dialogue ? 'ambience' : isPost ? 'post' : sourceMode
    const speechRoute=!dialogue || isMute ? 'none' : isPost ? 'post' : nativeSpeech ? 'native' : 'none'
    const action=text(clip.action) || join(list(clip.eventIds).map(id=>events.get(id)?.text))
    const sfx=isMute ? '' : cue(clip.sfx ?? foley(action,source.sfxBrief))
    const direction=text(row.direction)
    const tone=text(clip.tone || row.tone) || join(direction.split(/[，。；,]/u).filter(x=>/声音|语气|哭腔|哽咽|抽噎|轻声|喊|喝道|低声|结巴|语速|颤声|嘀咕|叮嘱|音调/u.test(x)))
    return {clipId:clip.id,masterId:clip.masterId,dialogueIds:[...dialogueIds],mode,sourceMode,speechRoute,
      speaker,dialogue,voiceId:voice?.id || '',timbre:voice?.timbre || text(row.timbre),accent:voice?.accent || '',tone,direction,
      rate:clip.clocks?.rate || clip.rate || row.rate || voice?.rate || '',startSec,endSec,
      sfx,sfxRoute:!sfx ? 'none' : nativeSound && !isPost ? 'native' : 'post',music:'',musicRoute:'none'}
  })
  const musicTimeline=scoreTimeline(source.musicBrief,cursor,musicRoute,issues)
  for (const [index,track] of tracks.entries()) {
    if (track.mode==='mute' || musicRoute==='none') continue
    const spans=musicTimeline.filter(segment=>segment.startSec<track.endSec && segment.endSec>track.startSec)
    track.music=cue(clips[index].music ?? join(spans.map(s=>s.music)))
    if (track.music) track.musicRoute=track.mode==='post' ? 'post' : musicRoute
  }
  return {voices,tracks,musicTimeline,issues,voiceBrief,sfxBrief:text(source.sfxBrief)}
}
