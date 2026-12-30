import {isDeepStrictEqual} from 'node:util'
import {eventScopeTargets} from './event-scope.mjs'

// A failed extraction alone never licenses a caption. The next two
// decisions belong to the author and an independent read-only review.
export function cardOption(flow,development,limit){
  const targets=eventScopeTargets(flow,development,limit)
  if(targets?.length!==1 || !targets[0] || flow.story.narrativeCard)return
  const index=targets[0],rows=development.bible.visual_events
  const row=rows[index],prior=rows[index-1],quote=row.source_quote,anchor=flow.story.events[index-1]
  if(!prior || prior.source_quote!==anchor || !Array.isArray(prior.speech) || prior.speech.length ||
     !Array.isArray(prior.required_actions) || !prior.required_actions.some(s=>typeof s==='string' && s.trim()) ||
     !anchor || flow.story.body.indexOf(anchor)!==flow.story.body.lastIndexOf(anchor) ||
     flow.story.body.indexOf(anchor)<0 || flow.story.body.indexOf(anchor)+anchor.length>flow.story.body.indexOf(quote) ||
     Array.from(quote).length>40 || /[\r\n\0#`*|<>\[\]：:]/u.test(quote) ||
     quote.trim()!==quote || !Array.isArray(row.required_actions) || row.required_actions.length)return
  const reported=/^(?:听说|据说|传说|相传|据传)/u.test(quote) && /(?:也?能|可使|可以|据说|相传).{1,18}[。！]$/u.test(quote) &&
    /听闻|听说|传闻|传说|据说|相传|据传/u.test(row.description)
  const reputation=/(?:名声|声名|名气|声誉).{0,6}(?:传遍|传开|远扬|大振|传到)/u.test(quote) &&
    /未(?:载|记载|说明|交代|明确).{0,20}(?:过程|现场|方式|细节)/u.test(row.description)
  if(!reported && !reputation)return
  return {index,quote,anchor,start:flow.story.body.indexOf(quote),end:flow.story.body.indexOf(quote)+quote.length}
}
export function selectCard(story,option,answer){
  const r=answer?.rows?.[0]
  if(!option || !Array.isArray(answer?.rows) || answer.rows.length!==1 || Object.keys(answer).length!==1 ||
     r?.kind!=='post' || Object.keys(r).length!==3 || r.index!==option.index || r.quote!==option.quote ||
     story.events[r.index]!==r.quote || story.events[r.index-1]!==option.anchor)return
  return {title:story.title,body:story.body,ending:story.ending,character_bios:structuredClone(story.character_bios),
    events:story.events.filter((_,i)=>i!==r.index)}
}
export function cardError(story){
  const card=story.narrativeCard
  if(!card)return
  const {anchor,quote,index}=card
  const pos=story.body.indexOf(quote)
  if(!Number.isSafeInteger(index) || index<1 || story.events[index-1]!==anchor ||
     !quote || pos!==card.start || pos+quote.length!==card.end || pos<0 || pos!==story.body.lastIndexOf(quote) ||
     story.body.indexOf(anchor)<0 || story.body.indexOf(anchor)+anchor.length>pos ||
     story.events.some(e=>e.includes(quote)) ||
     (story.events[index] && story.body.indexOf(story.events[index],pos+quote.length)<0))
    return '叙事字幕与已审正文或前后事件不符，保留原稿重新核对'
}
export const cardGuide='叙事字幕由程序在前项动作后逐字加入后期表。核对其归属、上下文和结局，不把该叙述改成现场、表演、发言或旁白，不得自行另加文字。'

// A cast correction has no authority to move a signed caption, even when
// the reviewer returns a fresh story object without production metadata.
export function retainCard(previous,next){
  if(!previous?.narrativeCard)return next
  const result={...next,narrativeCard:structuredClone(previous.narrativeCard)}
  if(previous.stage_review?.status!=='passed' || next?.stage_review?.status!=='passed' ||
     ['title','body','ending'].some(k=>previous[k]!==next[k]) ||
     !Array.isArray(next.events) || JSON.stringify(previous.events)!==JSON.stringify(next.events) ||
     cardError(result))throw Object.assign(new Error('小传修订改变了已审正文或叙事字幕，保留原稿'),{code:'UPSTREAM_BLOCKED'})
  return result
}

// Gate0 needs the same read-only caption as extraction. Keep it separate
// from the event list and never accept extra fields from the caption object.
export function reviewCard(story,events){
  const card=story?.narrativeCard
  if(!card || story.stage_review?.status!=='passed' || typeof story.body!=='string' ||
     !Array.isArray(story.events) || !Array.isArray(events) || events.length!==story.events.length ||
     typeof card.quote!=='string' || typeof card.anchor!=='string' || !card.anchor ||
     story.events.some((s,i)=>typeof s!=='string' || events[i]?.source_quote!==s) || cardError(story))return
  return {after_event:events[card.index-1].event_id,anchor:card.anchor,quote:card.quote}
}

// A previous caption decision does not license a rewrite. The only
// remaining operation is a lossless two-clause split *after* the caption,
// checked by an author and a separate read-only reviewer.
export function afterCardSplit(flow,development,limit){
  const story=flow?.story,card=story?.narrativeCard
  const history=flow?.revisions
  if(!card || !Array.isArray(history) || history.length!==1 || !(limit>=2) ||
    !flow.eventScopeReview || flow.mode!=='faithful' || flow.inputKind!=='prose' ||
    flow.scope || flow.locked?.length || story.stage_review?.status!=='passed' || !story.bio_version ||
    development?.status!=='ABORTED' || development.reason!=='GATE0' ||
    !Array.isArray(development.failed_items) || development.failed_items.length!==1)return
  const prior=history[0],original=prior?.story
  if(prior?.sceneSplit || original?.stage_review?.status!=='passed' || original.narrativeCard ||
     !Array.isArray(original.events) || original.events[card.index]!==card.quote ||
     !Array.isArray(prior.eventScope) || prior.eventScope.length!==1 || prior.eventScope[0]!==card.index ||
     ['title','ending','body','character_bios'].some(k=>!isDeepStrictEqual(original[k],story[k])) ||
     !isDeepStrictEqual(original.events.filter((_,i)=>i!==card.index),story.events))return
  const rows=development.bible?.visual_events
  if(!reviewCard(story,rows))return
  const [issue]=development.failed_items
  const path=/^visual_events(?:\[(0|[1-9]\d*)\]|\.(0|[1-9]\d*))\.scene_id$/u.exec(issue?.field)
  if(!path || issue.rule_id!=='AI_MATERIAL_LOGIC_ERR' || issue.status!=='FAIL' || issue.review_gap ||
     (issue.related!=null && (!Array.isArray(issue.related) || issue.related.length)) ||
     typeof issue.fix_instruction!=='string' || !/^(?:请|须|需要|应)?(?:拆分|分拆)/u.test(issue.fix_instruction) ||
     /禁止|不拆|不要拆|无需拆|不得拆/u.test(issue.fix_instruction))return
  const index=Number(path[1]??path[2]),text=story.events[index]
  if(index<card.index || !text || !Array.isArray(rows[index]?.speech) || rows[index].speech.length ||
     story.body.indexOf(text)<card.end || story.body.indexOf(text)!==story.body.lastIndexOf(text) ||
     /[「」『』“”〈〉《》"\r\n]/u.test(text))return
  const parts=text.split('；')
  if(parts.length!==2 || !parts[0] || !/^(?:再后来|后来|次日|翌日|此后|随后|数日后)/u.test(parts[1]) ||
     ![text,parts[1]].includes(issue.evidence) || story.body.indexOf(parts[1])!==story.body.lastIndexOf(parts[1]))return
  return {targets:[index],parts:[parts[0]+'；',parts[1]]}
}
