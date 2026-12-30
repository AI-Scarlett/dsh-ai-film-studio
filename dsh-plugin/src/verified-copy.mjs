import {storyUtterances} from './story-utterances.mjs'

// The copy is made only in the normalized extraction, before precheck.
// No fuzzy lookup. Every outer quotation must occupy the same unique
// position in the source, approved body, ordered excerpts and speech.
export function verifiedCopy(original,story,events){
  if(typeof original!=='string' || story?.stage_review?.status!=='passed' ||
     !story.bio_version || story.locked?.length || typeof story.body!=='string' ||
     !Array.isArray(story.character_bios) || !Array.isArray(story.events) ||
     !Array.isArray(events) || events.length!==story.events.length)return
  const source=storyUtterances(original),body=storyUtterances(story.body)
  if(!source.turns.length || source.errors.length || body.errors.length ||
     source.turns.length!==body.turns.length)return
  let cursor=0,turn=0,copy
  for(const [event,e] of events.entries()){
    const excerpt=story.events[event]
    if(typeof excerpt!=='string'||!excerpt || e?.source_quote!==excerpt || !Array.isArray(e.speech))return
    const start=story.body.indexOf(excerpt)
    if(start<cursor || start!==story.body.lastIndexOf(excerpt))return
    cursor=start+excerpt.length
    const found=storyUtterances(excerpt)
    if(found.errors.length || found.turns.length!==e.speech.length)return
    for(const [line,q] of found.turns.entries()){
      const ref=source.turns[turn],now=body.turns[turn],row=e.speech[line]
      if(!ref || !now || ref.text!==q.text || now.text!==q.text || now.index!==start+q.index ||
         typeof row?.speaker!=='string' || !row.speaker.trim() || typeof row.text!=='string')return
      if(row.text!==q.text){
        const a=Array.from(q.text),b=Array.from(row.text)
        if(copy || a.length<20 || a.length!==b.length ||
           original.indexOf(q.text)!==original.lastIndexOf(q.text) ||
           story.body.indexOf(q.text)!==story.body.lastIndexOf(q.text) ||
           original.includes(row.text) || story.body.includes(row.text) ||
           story.character_bios.filter(bio=>bio?.name===row.speaker).length!==1 ||
           ![row.speaker+'说',row.speaker+'回答',row.speaker+'答',row.speaker+'道'].some(lead=>
             excerpt.slice(0,q.index)===lead+'：'))return
        const diff=a.flatMap((c,i)=>c===b[i]?[]:[i])
        if(diff.length!==1 || !/^\p{Script=Han}{2}$/u.test(a[diff[0]]+b[diff[0]]))return
        copy={event,line,turn}
      }
      turn++
    }
  }
  if(turn!==source.turns.length || !copy)return
  return {...copy,text:source.turns[copy.turn].text}
}
