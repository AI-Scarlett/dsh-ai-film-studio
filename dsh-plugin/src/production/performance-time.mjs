import {sourceSeconds} from './dialogue-lines.mjs'

// One local interval per performance row. Keep reversed bounds for the
// caller's diagnostic. A numeric prefix of a broken timestamp is not a cue.
export function performanceRange(time){
  if(typeof time!=='string')return
  const m=/^\s*([\d:：.]+)\s*(?:秒|s)?\s*[-–—至到~～]\s*([\d:：.]+)\s*(?:秒|s)?\s*$/iu.exec(time)
  if(!m)return
  const start=Math.round(sourceSeconds(m[1])*1000),end=Math.round(sourceSeconds(m[2])*1000)
  if(Number.isSafeInteger(start) && Number.isSafeInteger(end))return {start,end}
}

// Intervals are local to one actor and one utterance. Keep the farthest
// end of every connected span so nested cues cannot double-count speech.
export function speechCoverage(runs,window){
  const start=Math.round(window.startSec*1000),end=Math.round(window.endSec*1000)
  const breath=Math.round((window.breathSec??0)*1000)
  if(![start,end,breath].every(Number.isSafeInteger) || start<0 || end<=start || breath<0 || breath>=end-start)return
  let cursor=start,missing=0
  const gaps=[]
  for(const r of [...runs].sort((a,b)=>a.start-b.start)){
    if(r.end<=r.start)return
    const left=Math.max(start,r.start),right=Math.min(end,r.end)
    if(right<=left)continue
    if(left>cursor){
      gaps.push([cursor,left])
      missing+=left-cursor
    }
    cursor=Math.max(cursor,right)
  }
  if(cursor<end){gaps.push([cursor,end]);missing+=end-cursor}
  return {gaps,missing,breath,deficit:Math.max(0,missing-breath)}
}

// The caller isolates the visible speaker. Measure only explicitly
// timed articulation, never a listener's reaction or a guessed pause.
export function speechIntervalError(rows,window,editSec){
  if(!Array.isArray(rows) || !Number.isFinite(window?.startSec) || !Number.isFinite(window?.endSec))return
  const runs=[]
  let ambiguous=false
  // endSec estimates the line's length. Only the edit and a reserved
  // following action impose a deadline on a longer take.
  const limits=[window.limitSec,editSec].filter(Number.isFinite)
  const deadline=limits.length?Math.min(...limits):window.endSec
  const span=window.startSec+'–'+window.endSec+' 秒'
  for(const [i,row] of rows.entries()){
    const body=String(row?.action||row?.motion||'')
    if(/不说话|不发声|不再|尚未|开口前|说话前|发声前|说完后|说完了|发声结束|对白结束|闭口|声音落下|说话结束|准备开口|听.{0,10}说话/u.test(body))continue
    if(!/(?<!不|无|未|没有|无需|避免|禁止)(?:说话|开口(?:说|道)|说出|说完整句|发声并行|同步发声|(?:口型|唇形)(?:与|跟随|随|和)?(?:画内|本镜|原声)?(?:对白|声音|台词|发言)?(?:保持)?同步)/u.test(body))continue
    const range=performanceRange(row.time)
    const where='micro_timeline['+i+'].time'
    if(!range){
      if(/^\s*\d/u.test(row.time))return where+' 发声时码格式无效，请逐段写明起止秒数或分秒，核实发声窗 '+span
      ambiguous=true
      continue
    }
    if(range.end<=range.start)return where+' 发声段倒置或时长为零，请核实发声窗 '+span
    if(range.start<Math.round(window.startSec*1000)-50 || range.end>Math.round(deadline*1000)+(limits.length?0:50))
      return where+' 明确发声段超出发声窗 '+window.startSec+'–'+deadline+' 秒，请分开标明准备、发声和收势，不改变对白或预排。'
    runs.push(range)
  }
  if(!runs.length || ambiguous)return
  const coverage=speechCoverage(runs,window)
  if(coverage?.deficit>50){
    const gaps=coverage.gaps.slice(0,4).map(([a,b])=>a/1000+'–'+b/1000).join('、')
    return '明确说话段未覆盖本镜发声窗 '+span+'，缺口 '+gaps+' 秒，扣除预留换气后仍缺 '+coverage.deficit/1000+' 秒。请按已分配时窗逐段落实口型，勿缩短台词或擅改预排。'
  }
}
