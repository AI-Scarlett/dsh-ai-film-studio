import {performanceRange} from '../production/performance-time.mjs'

// The director owns time, the approved action owns wording. Timing can
// subdivide that wording but must never add a missing gesture or actor.
export function partitionAction(text, phases, seconds, resolve){
  if(!Array.isArray(phases) || phases.length<2 || !text || /[〈〉“”「」『』"]|[0-9]\s*(?:s|秒)?\s*[-–—~至]\s*[0-9.]+\s*(?:s|秒)/iu.test(text))return
  const rows=[]
  let offset=0,last=0
  for(const p of phases){
    const interval=performanceRange(String(p?.t||'').trim().replace(/^\[(.+)\]$/u,'$1'))
    if(!interval || interval.start!==last || interval.end<=last)return
    last=interval.end
    if(typeof p.motion!=='string')return
    const name=key=>resolve(key.replace(/^@/u,'')) || key
    const cue=p.motion.trim().replace(/@?[CLP]\d{3}(?!\d)/gu,name).replace(/[，,。；;.\s]+$/u,'')
    if(!cue)return
    const actor=typeof p.actor==='string'?name(p.actor):''
    const tail=text.slice(offset)
    const candidate=[cue,...(actor?[actor+cue,actor+' '+cue]:[])].find(c=>tail.startsWith(c) && /^(?:[，,。；;]|$)/u.test(tail.slice(c.length)))
    if(!candidate)return
    const boundary=tail.slice(candidate.length).match(/^[，,。；;\s]*/u)[0]
    offset+=candidate.length+boundary.length
    rows.push({from:interval.start/1000,to:interval.end/1000,body:candidate})
  }
  if(offset===text.length && last===Math.round(seconds*1000))return rows
}
