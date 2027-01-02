// Record where each quotation occurs before matching voice cues. A phase
// gives an upper bound, never a measured recording or an exact in/out point.
import {speechBudget} from './dialogue-lines.mjs'
import {speechQuotes} from './speech-quotes.mjs'
import {timeValue,phaseWindows} from './import-units.mjs'
const os=/画外音|[（(]\s*画外(?:[·，,]|\s*[）)])|旁白|\bOS\b/iu
const cue=/(?<![\d.])(\d+(?::\d+)?(?:\.\d+)?(?:[ \t]*(?:s|秒))?)\s*[-–—~至]\s*(\d+(?::\d+)?(?:\.\d+)?(?:[ \t]*(?:s|秒))?)(?![\d.])/giu
const norm=t=>t.replace(/[\s，。！？、,.!?…]/gu,'')
function explicitRange(prefix,u){
  const m=[...prefix.matchAll(cue)].filter(m=>/[:秒s]/iu.test(m[0])).at(-1)
  if(!m)return
  const start=timeValue(m[1]),end=timeValue(m[2])
  if(!/(?:成片|全片|绝对时码)\s*[：:]?\s*$/u.test(prefix.slice(0,m.index)))return {start,end}
  const segment=u.segments?.find(s=>s.program[0]<=start && s.program[1]>=end)
  if(u.segments?.length && !segment)return {start:NaN,end:NaN}
  const offset=segment?segment.source[0]-segment.program[0]:-u.startSec
  return {start:Number((start+offset).toFixed(3)),end:Number((end+offset).toFixed(3))}
}
export function timedSpeech(u,turns,cast,add,script=[]){
  const windows=[]
  const phases=u.phases?.[0]?.offset!=null?u.phases:phaseWindows(u.prompt)
  const instructions=(u.metadata||'').replace(/[\x60*\\]/gu,'')
  const declared=[]
  for(const line of instructions.split('\n')){
    const row=line.match(/^\s*[-*]?\s*([\p{L}\p{N}·_]{0,20})\s*(\[(?:对白|OS(?:\/画外音)?|画外音|旁白)\])?\s*[（(]/iu)
    if(!row)continue
    for(const {text,index} of speechQuotes(line)){
      const range=explicitRange(line.slice(0,index),u)
      if(range)declared.push({speaker:row[1],voiceOver:os.test(row[2]||''),...range,text})
    }
  }
  const used=new Set(),shared=new Map()
  const candidates=[]
  let last=0
  for(const {text,index,end} of speechQuotes(u.prompt)){
    const phase=phases.find(p=>p.offset<=index && index<p.limit)
    const prefix=u.prompt.slice(Math.max(phase?.offset??0,last),index).split(/[\n。；]/u).at(-1)
    last=end
    if(/(?:\[(?:音效|SFX)|(?:音效|拟音|屏幕文案|字幕)[：:])/iu.test(prefix))continue
    const after=u.prompt.slice(end).match(/^[ \t]*[|｜][ \t]*(\d+(?:\.\d+)?(?:s|秒)?\s*[-–—~至]\s*\d+(?:\.\d+)?(?:s|秒))/iu)
    const before=explicitRange(prefix,u),suffix=after&&explicitRange(after[1],u)
    if(after)last+=after[0].length
    if(before && suffix && (before.start!==suffix.start||before.end!==suffix.end))add('speech_cue','同一句前后发声窗冲突')
    candidates.push({text,prefix,phase,range:before||suffix})
  }
  // The audio section can repeat a visual line or join two parts of a
  // single utterance across cuts. Match only overlapping, same-route text.
  const audio=candidates.filter(c=>!c.phase && c.range)
  for(const {text,prefix,phase,range} of candidates){
    if(phase && !range){
      const overlapping=audio.filter(c=>c.range.start<phase.end && c.range.end>phase.start &&
        os.test(c.prefix)===os.test(prefix))
      if(overlapping.some(c=>norm(c.text).includes(norm(text))))continue
      if(overlapping.length && /(?:说完?|喊道|问道|低语|对白)[：:\s]*$/u.test(prefix)){
        const locked=overlapping.some(c=>script.some(t=>t.locked && norm(t.text)===norm(c.text)))
        add('speech_conflict',phase.start+'s 动作段台词与'+(locked?'锁定':'')+'音轨原文不一致',locked?'blocker':'review')
      }
    }
    const turn=turns.find(t=>!used.has(t) && norm(t.text)===norm(text))
    const row=declared.find(t=>!t.used && norm(t.text)===norm(text))
    const voiceOver=os.test(prefix)||!!turn?.voiceOver
    if(!turn && !voiceOver && !row && !/\[对白|(?:说完?|喊道|问道|低语)[：:\s]*$/u.test(prefix))continue
    if(turn)used.add(turn)
    if(!turn && voiceOver)turns.push({text,speaker:row?.speaker||'',voiceOver:true})
    if(turn && voiceOver)turn.voiceOver=true
    const explicit=range||row
    if(!explicit && !phase){
      add('speech_window',(voiceOver?'画外音':'对白')+'「'+text.slice(0,24)+'」未找到发声时窗，请补充入出点','review')
      continue
    }
    const {start,end}=explicit||phase
    if(row){
      row.used=true
      if(row.start!==start || row.end!==end || voiceOver!==row.voiceOver)
        add('speech_cue','音轨表与正文的时窗或声源不一致 '+start+'–'+end+'s')
      if(turn && row.speaker && cast.has(turn.speaker) && row.speaker!==turn.speaker)
        add('speech_speaker','音轨表与投喂正文发言人不一致 '+start+'–'+end+'s')
      if(turn && row.speaker && !cast.has(turn.speaker) && /说|答|问|喊|淡回|画外音|旁白|嘟囔/u.test(turn.speaker))turn.speaker=row.speaker
    }
    const label=(voiceOver?'画外音':'对白')+' '+start+'–'+end+'s'
    if(!(start>=0 && end>start && end<=u.durationSec)){
      add('speech_window',label+' 发声时窗越界或逆序')
      continue
    }
    if(!explicit)add('speech_phase',label+' 仅按动作段估算，未指定逐句发声时窗，请核对实际入出点','review')
    const {minimum:min,message,extreme}=speechBudget(text,end-start,prefix)
    if(message)add('speech_budget',label+'，'+message,extreme && explicit?'blocker':'review')
    // An action beat is not a picture edit. An explicit cut may still
    // require an audio bridge, as may a gap between two retained takes.
    const cutAcrossTakes=u.segments?.some(({source:[a,b]},i)=>i>0 && a>start && a<end &&
      b>start && u.segments[i-1].source[1]>start && u.segments[i-1].source[1]<end &&
      Math.abs(a-u.segments[i-1].source[1])>.0005)
    if(cutAcrossTakes || phases.some((p,i)=>i>0 && p.start>start && p.start<end &&
       /^(?:硬切|切至|切到|切回|反打|转切|特写切入|cut to\b)/iu.test(p.body)))
      add('speech_cut',label+' 跨切点，请核对连续音轨','review')
    if(phase){
      if(!shared.has(phase))shared.set(phase,[])
      shared.get(phase).push({min,explicit})
    }
    const speaker=row?.speaker || (cast.has(turn?.speaker)?turn.speaker:'')
    windows.push({start,end,text,voiceOver,speaker,minimum:min,direction:prefix,source:explicit?'explicit':'phase'})
  }
  const tracks=new Map()
  for(const w of windows.filter(w=>w.source==='explicit').sort((a,b)=>a.start-b.start)){
    const key=(w.voiceOver?'画外音':'对白')+w.speaker
    const prev=tracks.get(key)
    if(prev && prev.end>w.start+.001)
      add('speech_overlap',key+' 发声时窗重叠 '+w.start+'–'+Math.min(prev.end,w.end)+'s，请核实声道与入出点','review')
    if(!prev || prev.end<w.end)tracks.set(key,w)
  }
  for(const [p,rows] of shared){
    if(rows.length>1 && rows.some(r=>!r.explicit) && rows.reduce((s,r)=>s+r.min,0)>p.end-p.start+.001)
      add('speech_budget',p.from+'–'+p.to+' 多句共用动作段，合计建议时长超出，请分句标记发声时窗','review')
  }
  for(const part of u.prompt.split(/[\n；]/u)){
    if(/(?:\[(?:对白|OS|旁白|画外音)|(?:对白|旁白|画外音)[：:])/iu.test(part) &&
        !/[“「『"]/u.test(part) && !/(?:无对白|无旁白|无画外音|[：:]\s*无\s*$)/u.test(part))
      add('speech_window','未能核验逐句发声时窗与原词，请用引号标明对白或画外音','review')
  }
  for(const row of declared)if(!row.used)add('speech_cue','音轨表 '+row.start+'–'+row.end+'s 未在投喂正文匹配，核对后配录音','review')
  return windows
}
