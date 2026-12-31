import {physicalBeats,stagePerformance} from '../storyboard/staging.mjs'

const clean=text=>text.replace(/^[，,。；;、\s]+|[，,。；;、\s]+$/gu,'')
const flat=text=>text.replace(/[，,。；;、\s]+/gu,'')
const order=beats=>JSON.stringify(beats.map(b=>[b.kind,b.verb,b.ms]))
const ms=n=>Math.round(n*1000)

// Search contiguous partitions, never permutations or a change in shot
// count. A state keeps the cheapest silent prefix at an original beat
// boundary. Only the last shot can own the uniquely anchored spoken turn.
export function fitSpokenGroups(groups,{event,action,speech,evidence,limit,max,cast,locate}){
  const count=groups.length
  if(!Number.isFinite(event?.startSec)||!Number.isFinite(event.endSec)||count<2||count>12||
    !speech || speech.line.mode!=='on_screen'||speech.dialogue!==speech.line.text||
    event.dialogueIds?.length!==1 || ![2,3].includes(limit))return groups
  const span=ms(event.endSec)-ms(event.startSec)
  if(span<=0 || span>count*ms(max))return groups
  const physical=text=>physicalBeats(text,'',evidence)
  const original=physical(action),n=original.length
  if(n<=count || n>count*limit || original[0].start!==0)return groups
  const expected=order(original),spoken=speech.clock.measure(speech.dialogue)
  const cost=(text,parts,before)=>{
    const speaking=!!before
    const stage=stagePerformance({action:text,evidence,maxActions:limit,windowSec:Math.min(max,speaking?Math.max(spoken,3):3),
      speaking,speechSec:speaking?spoken:0,speaker:speaking?speech.line.speaker:'',cast,beforeQuote:before})
    const need=Math.max(ms(stage.minimumSec),speaking?ms(spoken+speech.clock.bufferSec):500)
    if(!Number.isSafeInteger(need)||stage.timeline.length!==parts.length ||
      speaking && !(stage.speech?.startSec>=stage.timeline.at(-1).endSec))return
    return need
  }
  const measure=rows=>{
    const cue=locate(rows)
    if(cue?.index!==count-1||!cue.before||cue.tail||flat(rows.join(''))!==flat(action))return
    const parts=rows.map(physical)
    if(parts.some(p=>!p.length || p.length>limit)||order(parts.flat())!==expected)return
    const costs=rows.map((text,i)=>cost(text,parts[i],i===count-1?cue.before:undefined))
    if(costs.some(v=>v==null))return
    return costs.some(v=>v>ms(max))?Infinity:costs.reduce((a,b)=>a+b,0)
  }
  if(!(measure(groups)>span))return groups
  const segment=(i,j)=>clean(action.slice(original[i].start,original[j]?.start??action.length))
  let states=new Map([[0,{floor:0,rows:[]}]])
  for(let k=1;k<count;k++){
    const next=new Map()
    for(const [i,state] of states){
      for(let j=i+1;j<=Math.min(i+limit,n-(count-k));j++){
        if(n-j>(count-k)*limit)continue
        const text=segment(i,j),parts=physical(text)
        if(order(parts)!==order(original.slice(i,j)))continue
        const need=cost(text,parts)
        if(need==null || need>ms(max))continue
        const floor=state.floor+need
        if(floor<span && floor<(next.get(j)?.floor??Infinity))next.set(j,{floor,rows:[...state.rows,text]})
      }
    }
    states=next
  }
  let best=groups,min=span+1
  for(const [i,state] of states){
    const rows=[...state.rows,segment(i,n)]
    const need=measure(rows)
    if(need<min){best=rows;min=need}
  }
  return best
}

export const fitSpokenPair=fitSpokenGroups
