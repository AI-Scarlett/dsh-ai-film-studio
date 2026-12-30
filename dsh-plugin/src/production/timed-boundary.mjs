import {physicalBeats,stagePerformance} from '../storyboard/staging.mjs'

const clean=text=>text.replace(/^[，,。；;、\s]+|[，,。；;、\s]+$/gu,'')
const flat=text=>text.replace(/[，,。；;、\s]+/gu,'')
const order=beats=>JSON.stringify(beats.map(b=>[b.kind,b.verb,b.ms]))
const ms=n=>Math.round(n*1000)

// The visual planner scores cuts before dialogue is scheduled. If its
// preferred cut cannot fit a fixed row, try moving that internal boundary.
// Neither a neighbouring row nor a different count of shots is available.
export function fitSpokenPair(groups,{event,action,speech,evidence,limit,max,cast,locate}){
  if(!Number.isFinite(event?.startSec)||!Number.isFinite(event.endSec)||groups.length!==2||
    !speech || speech.line.mode!=='on_screen'||speech.dialogue!==speech.line.text||
    event.dialogueIds?.length!==1 || limit<2 || limit>3)return groups
  const span=ms(event.endSec)-ms(event.startSec)
  if(span<=0 || span>2*ms(max))return groups
  const physical=text=>physicalBeats(text,'',evidence)
  const original=physical(action)
  if(original.length<3 || original.length>2*limit || original[0].start!==0)return groups
  const expected=order(original),spoken=speech.clock.measure(speech.dialogue)
  const measure=pair=>{
    const cue=locate(pair)
    if(cue?.index!==1||!cue.before||cue.tail||flat(pair.join(''))!==flat(action))return
    const parts=pair.map(physical)
    if(parts.some(p=>!p.length || p.length>limit)||order(parts.flat())!==expected)return
    let floor=0
    for(const [i,text] of pair.entries()){
      const stage=stagePerformance({action:text,evidence,maxActions:limit,windowSec:i?Math.min(max,Math.max(spoken,3)):Math.min(max,3),
        speaking:!!i,speechSec:i?spoken:0,speaker:i?speech.line.speaker:'',cast,beforeQuote:i?cue.before:undefined})
      const need=Math.max(ms(stage.minimumSec),i?ms(spoken+speech.clock.bufferSec):0)
      if(!Number.isSafeInteger(need)||need>ms(max)||stage.timeline.length!==parts[i].length ||
        i && !(stage.speech?.startSec>=stage.timeline.at(-1).endSec))return
      floor+=need
    }
    return floor
  }
  if(!(measure(groups)>span))return groups
  let best=groups,min=span+1
  for(let i=1;i<original.length;i++){
    const cut=original[i].start
    const pair=[clean(action.slice(0,cut)),clean(action.slice(cut))]
    const need=measure(pair)
    if(need<min){best=pair;min=need}
  }
  return best
}
