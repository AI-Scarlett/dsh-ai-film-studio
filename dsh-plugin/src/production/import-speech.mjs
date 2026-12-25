// Explicit audio cues are local to a whole U, not to the visual cut that
// happens to contain the start. Never promote a cue sheet to audible speech.
import {computeDialogueMinDuration} from '../storyboard/prompt-linter.mjs'
import {speechLength} from './dialogue-lines.mjs'
const os=/画外音|旁白|\bOS\b/iu
const cue=/(\d+(?:\.\d+)?)s?\s*[-–—~至]\s*(\d+(?:\.\d+)?)s[^\n「“"；\[]{0,110}[“「"]([^」”"\n]+)[」”"]/giu
const norm=t=>t.replace(/[\s，。！？、,.!?…]/gu,'')
export function timedSpeech(u,turns,cast,add){
  const windows=[]
  const instructions=u.metadata.replace(/[\x60*\\]/gu,'')
  const declared=[]
  for(const line of instructions.split('\n')){
    const row=line.match(/^\s*[-*]?\s*([\p{L}\p{N}·_]{0,20})\s*(\[(?:对白|OS(?:\/画外音)?|画外音|旁白)\])?\s*[（(]/iu)
    if(!row)continue
    for(const m of line.matchAll(cue))declared.push({speaker:row[1],voiceOver:os.test(row[2]||''),start:+m[1],end:+m[2],text:m[3]})
  }
  const used=new Set()
  const audio=u.prompt.replace(/\[\d[\d.:s]*\s*[-–—~至]\s*[\d.:s]+\]/giu,m=>' '.repeat(m.length))
  for(const m of audio.matchAll(cue)){
    const start=+m[1],end=+m[2],text=m[3]
    const prefix=u.prompt.slice(Math.max(0,m.index-32),m.index).split(/[\n。；]/u).at(-1)
    if(/\[(?:音效|SFX)\s*$/iu.test(prefix) || !/(?:[：:]|声|说|喊|语音)/u.test(m[0].slice(0,-text.length-1)))continue
    const voiceOver=os.test(prefix+m[0].slice(0,-text.length-1))
    const turn=turns.find(t=>!used.has(t) && norm(t.text)===norm(text))
    const row=declared.find(t=>!t.used && norm(t.text)===norm(text))
    if(!turn && !voiceOver && !row)continue
    if(turn)used.add(turn)
    if(row){
      row.used=true
      if(row.start!==start || row.end!==end || voiceOver!==row.voiceOver)
        add('speech_cue','音轨表与正文的时窗或声源不一致 '+start+'–'+end+'s')
      if(turn && row.speaker && cast.has(turn.speaker) && row.speaker!==turn.speaker)
        add('speech_speaker','音轨表与投喂正文发言人不一致 '+start+'–'+end+'s')
      if(turn && row.speaker && !cast.has(turn.speaker) && /说|答|问|喊|画外音|旁白|嘟囔/u.test(turn.speaker))turn.speaker=row.speaker
    }
    if(!turn && voiceOver)turns.push({text,speaker:row?.speaker||'',voiceOver:true})
    if(turn && voiceOver)turn.voiceOver=true
    const label=(voiceOver?'画外音':'对白')+' '+start+'–'+end+'s'
    if(!(start>=0 && end>start && end<=u.durationSec))add('speech_window',label+' 发声时窗越界或逆序')
    else {
      const n=speechLength(text),span=end-start
      const slow=/慢拍|放慢|缓慢|慢速|慢半拍|童声|低语/u.test(m[0].slice(0,-text.length-1))
      const min=computeDialogueMinDuration({dialogue:'发言：'+text,speech_rate:slow?'slow':'normal'}).min_duration_sec
      if(min>span+.001)
        add('speech_budget',label+'，'+n+' 字 / '+(n/span).toFixed(2)+' 字每秒，建议预留 '+min+' 秒，请试读并核对停顿','review')
      if(u.phases.some(p=>p.end>start && p.end<end))
        add('speech_cut',label+' 跨切点，请核对连续音轨','review')
    }
    windows.push({start,end,text,voiceOver})
  }
  for(const row of declared)if(!row.used)add('speech_cue','音轨表 '+row.start+'–'+row.end+'s 未在投喂正文匹配，核对后配录音','review')
  return windows
}
