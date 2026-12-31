import {voiceValue} from './voice-cues.mjs'
import {capabilityFor} from '../storyboard/vendor-capabilities.mjs'
import {supportsNativeAudio} from '../storyboard/audio-policy.mjs'
import {speechWindow} from './speech-clock.mjs'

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
  const spans=cues.map(v=>v.match(/^(\d{1,3}):(\d{2}(?:\.\d+)?)\s*[-–—~至]\s*(\d{1,3}):(\d{2}(?:\.\d+)?)\s*[:：]\s*(.+)$/u))
  if(spans.some(Boolean)){
    for(const span of spans){
      const start=span?round(Number(span[1])*60+Number(span[2])):NaN
      const end=span?round(Number(span[3])*60+Number(span[4])):NaN
      if(!span||Number(span[2])>=60||Number(span[4])>=60||start<(segments.at(-1)?.endSec??0)||end<=start||end>total){
        issues.push({severity:'error',code:'music_timecode',message:'配乐时间范围混用、重叠或超出成片；保留原文待核，不自动均分。'})
        return []
      }
      segments.push({startSec:start,endSec:end,music:span[5],route,estimated:false})
    }
    return segments
  }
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
    timbre:voiceValue(text(profile.timbre || person.timbre) || raw.match(/(?:音色|声线)[：:]\s*([^；。\n]+)/u)?.[1] || ''),
    accent:voiceValue(text(profile.accent || person.accent) || raw.match(/口音[：:]\s*([^；。\n]+)/u)?.[1] || ''),
    rate:voiceValue(profile.speaking_rate ?? person.rate ?? ''),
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

// Propose, never execute, J/L cuts for offscreen dubbing. Reserve neighbouring
// speech in full; a silent image is not evidence that its sound may be erased.
export function voiceWindows(clips,tracks){
  const scene=c=>c?.spatial?.sceneId || c?.bindings?.find(b=>b.kind==='scene')?.id
  const free=tracks.map(t=>t.dialogue?null:[t.startSec,t.endSec])
  for(const [i,t] of tracks.entries()){
    const c=clips[i],need=c.clocks?.spokenSec
    const window=speechWindow(c)
    const availableSec=window?round(window.endSec-window.startSec):window===null?0:c.editSec
    if(!t.dialogue || availableSec==null || !(need>availableSec))continue
    const deficitSec=round(need-availableSec)
    const takeSec=Number(c.durationSec)
    t.speechReview={needSec:need,availableSec,status:'需试读',deficitSec,
      strategy:t.sourceMode==='on_screen'?'动作与开口同步，保留完整口型和句尾，试读后核算剪辑点。':'核对画外音入点、尾音与前后发声窗口。',
      // A longer generated take is not spare time on the edit timeline.
      nextStep:takeSec>=need?'若试读超窗，提交同场剪辑重排，不直接延长成片。':'若试读超窗，退回时长规划拆镜，禁止截词或强行加速。'}
    if(t.speechRoute!=='post'||t.sourceMode!=='voice_over'||!scene(c)||availableSec!==c.editSec)continue
    const adjacent=j=>free[j] && scene(clips[j])===scene(c)
    const before=adjacent(i-1)&&free[i-1][1]===t.startSec?round(t.startSec-free[i-1][0]):0
    const after=adjacent(i+1)&&free[i+1][0]===t.endSec?round(free[i+1][1]-t.endSec):0
    const extra=round(need-c.editSec)
    if(round(before+after)<extra)continue
    const tail=Math.min(extra,after),head=round(extra-tail)
    const startSec=round(t.startSec-head),endSec=round(t.endSec+tail)
    if(head)free[i-1][1]=startSec
    if(tail)free[i+1][0]=endSec
    t.speechReview.proposal={startSec,endSec,kind:head&&tail?'J+L':head?'J':'L',approved:false}
  }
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
      speaker,dialogue,voiceId:voice?.id || '',timbre:voice?.timbre || voiceValue(text(row.timbre)),accent:voice?.accent || '',tone,direction,
      rate:clip.clocks?.rate || clip.rate || voiceValue(row.rate) || voice?.rate || '',startSec,endSec,
      sfx,sfxRoute:!sfx ? 'none' : nativeSound && !isPost ? 'native' : 'post',music:'',musicRoute:'none'}
  })
  voiceWindows(clips,tracks)
  proposeEditWindows(clips,tracks,source.intent?.locks?.shotDuration===true)
  const musicTimeline=scoreTimeline(source.musicBrief,cursor,musicRoute,issues)
  for (const [index,track] of tracks.entries()) {
    if (track.mode==='mute' || musicRoute==='none') continue
    const spans=musicTimeline.filter(segment=>segment.startSec<track.endSec && segment.endSec>track.startSec)
    track.music=cue(clips[index].music ?? join(spans.map(s=>s.music)))
    if (track.music) track.musicRoute=track.mode==='post' ? 'post' : musicRoute
  }
  return {voices,tracks,musicTimeline,issues,voiceBrief,sfxBrief:text(source.sfxBrief)}
}

// Estimate a *joint* recut. Only contiguous shots of the same scene can lend
// time. Preserve action, camera, speech and buffer floors on every donor.
// Never change the cut, locked timecodes, model length or approval in place.
export function proposeEditWindows(clips,tracks,locked){
  if(locked)return
  const ms=v=>Math.round(v*1000)
  const usable=(c,i)=>c?.spatial?.sceneId && c.editSec>0 && c.durationSec>=c.editSec &&
    Number.isFinite(c.startSec) && Number.isFinite(c.endSec) && ms(c.endSec)-ms(c.startSec)===ms(c.editSec) &&
    tracks[i]?.speechRoute==='native' && tracks[i]?.sourceMode==='on_screen' && c.clocks?.spokenSec>0
  for(let i=0;i<clips.length;){
    const start=i++
    if(!usable(clips[start],start))continue
    while(usable(clips[i],i)&&clips[i].spatial.sceneId===clips[start].spatial.sceneId&&ms(clips[i-1].endSec)===ms(clips[i].startSec))i++
    const group=clips.slice(start,i)
    if(group.length<2 || !group.some((_,j)=>tracks[start+j].speechReview))continue
    const floor=group.map(({clocks:t})=>ms(Math.max(t.actionSec||0,t.cameraSec||0,t.spokenSec)+(t.bufferSec||0)))
    if(floor.some((v,j)=>!Number.isFinite(v)||v>ms(group[j].durationSec)))continue
    const lengths=group.map(c=>ms(c.editSec))
    let needed=lengths.reduce((n,v,j)=>n+Math.max(0,floor[j]-v),0)
    for(let j=0;j<lengths.length;j++){
      const give=Math.min(needed,Math.max(0,lengths[j]-floor[j]))
      lengths[j]=Math.max(lengths[j],floor[j])-give;needed-=give
    }
    if(needed)continue
    let cursor=ms(group[0].startSec)
    lengths.forEach((v,j)=>{
      const end=cursor+v,c=group[j]
      if(cursor!==ms(c.startSec)||end!==ms(c.endSec))tracks[start+j].recut={startSec:cursor/1000,endSec:end/1000,approved:false,group:group[0].id}
      cursor=end
    })
  }
}
