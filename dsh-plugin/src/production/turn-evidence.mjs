import {storyUtterances,sourceSegments} from '../story-utterances.mjs'
import {sourceWindows} from './repair-scope.mjs'

const list=v=>Array.isArray(v)?v:[]
const named=(cast,name)=>cast.filter(c=>c?.name===name || list(c?.aliases).includes(name))

// Return a complete address book or none. Equality of dialogue alone does
// not identify a turn. Verify offsets against the outer quotes in the body.
export function turnEvidence(story,cast,events){
  if(!Array.isArray(story?.events) || !story.events.length || story.events.some(s=>typeof s!=='string') || typeof story.body!=='string' ||
    story.locked?.length || events && events.length!==story.events.length)return
  const full=storyUtterances(story.body)
  if(full.errors.length || !full.turns.length)return
  const windows=sourceWindows(story.body,story.events)
  if(windows.length!==story.events.length)return
  const narrative=sourceSegments(story.body).filter(s=>s.kind==='narrative')
  const rows=[]
  for(const {index:event,start,end} of windows){
    const quote=story.events[event]
    if(event && start<windows[event-1].end || typeof quote!=='string' ||
      events && (events[event]?.source_quote!==quote || !Array.isArray(events[event]?.speech)))return
    const local=storyUtterances(quote)
    if(local.errors.length)return
    for(const [line,q] of local.turns.entries()){
      const turn=rows.length,ref=full.turns[turn],at=start+q.index
      if(!ref || ref.index!==at || ref.text!==q.text || at+q.text.length+2>end)return
      const row={turn:turn+1,event,line,start:at,end:at+q.text.length+2}
      // Never infer a name from the words, a reported speaker, a pronoun
      // or a mention inside an inscription. Require the whole lead-in.
      const before=story.body.slice(Math.max(0,at-48),at)
      const lead=/(?:^|[。！？；\n])\s*([\p{Script=Han}]{1,12}?)(说|说道|问|问道|答|答道|回答|道|曰|云)[：:]\s*$/u.exec(before)
      const leadAt=lead && at-lead[0].replace(/^[。！？；\n]?\s*/u,'').length
      if(lead && !(lead.index===0 && at>48) && leadAt>=start &&
        narrative.some(n=>n.end===at && n.start<=leadAt)){
        const name=lead[1],hits=named(list(cast),name),bios=named(list(story.character_bios),name)
        if(!/^(?:他|她|它|其|众人|有人|旁人|咸|皆|俱|一人|那人|大家|某人|我|你|他们|她们)$/u.test(name) &&
          hits.length===1 && hits[0].name===name && bios.length===1 && bios[0].name===name)
          row.name=name
      }
      rows.push(row)
    }
  }
  return rows.length===full.turns.length?rows:undefined
}

// Multiple complete omissions are independent only if every other event
// still has the exact original turns. Never synthesize speech or a voice.
export function missingTurnEvents(rows,story,events){
  if(!rows?.length)return
  const missing=[]
  for(const [i,event] of events.entries()){
    const expected=rows.filter(r=>r.event===i)
    if(!event.speech.length && expected.length && expected.every(r=>r.name)){
      missing.push(i)
      continue
    }
    if(event.speech.length!==expected.length || expected.some((r,j)=>
      story.body.slice(r.start+1,r.end-1)!==event.speech[j]?.text ||
      r.name && r.name!==event.speech[j].speaker))return
  }
  return missing.length && missing.length<events.length?missing:undefined
}
