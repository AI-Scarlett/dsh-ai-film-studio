// These indices never create dialogue, a new cast member or a script line.
// Read only the signed event table and exact spans of the current draft.
import {literaryGuide} from './literary-review.mjs'
import {parseSource} from './source.mjs'
const list=x=>Array.isArray(x)?x:[]
const str=x=>typeof x==='string'?x.trim():''
const tuple=(...xs)=>JSON.stringify(xs)
function unique(rows,key){
  const map=new Map()
  for(const row of list(rows)){
    const k=key(row)
    if(k)map.set(k,map.has(k)?null:row)
  }
  return map
}
function visibleQuote(e){
  return (str(e?.source_quote)||str(e?.description)).replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"/gu,'\n')
}

// Restrict biography cues to a uniquely identifiable action. A biography's
// conclusion may be known to the author long before either actor knows it.
export function scriptBeats(bible,selected=bible?.visual_events){
  const events=list(bible?.visual_events),byId=unique(events,e=>e?.event_id)
  const characters=unique(bible?.world_and_assets?.characters,c=>c?.name)
  const bios=unique(bible?.character_bios,c=>c?.name)
  const active=new Set(list(selected).map(e=>e?.event_id)),moments=new Map()
  for(const [name,b] of bios){
    const id=characters.get(name)?.character_id,quote=str(b?.evidence)
    if(!id || !b || quote.length<3 || quote===name || !['A','B'].includes(b.tier))continue
    const found=events.filter(e=>list(e?.required_characters).includes(id) && visibleQuote(e).includes(quote))
    if(found.length!==1 || !active.has(found[0].event_id))continue
    if(!moments.has(found[0]))moments.set(found[0],[])
    moments.get(found[0]).push(name)
  }
  const beats=[],previous=new Map()
  let scene
  for(const e of events){
    if(!e?.scene_id || scene!==e.scene_id || !byId.get(e.event_id))previous.clear()
    scene=e?.scene_id
    if(!scene || !byId.get(e.event_id))continue
    const id=e.event_id,control=moments.get(e),back=[]
    for(const prop of new Set(list(e.required_props))){
      const last=previous.get(prop)
      if(last && active.has(last.event_id) && str(last.end_state?.[prop]) && last.end_state[prop]===e.preconditions?.[prop] &&
        !/不明|未知|待核|待定|未说明/u.test(last.end_state[prop]))back.push([prop,last.event_id])
      previous.set(prop,e)
    }
    if(!active.has(id))continue
    const speaks=list(e.speech).length>0
    const contrast=speaks && /却|反而|仍然|悄悄|偷偷|默默|没有回答|没接话/u.test(visibleQuote(e))
    if(control||back.length||contrast)beats.push({event:id,...(control?{bio:control}:{}),
      ...(back.length?{prop_from:back}:{}),...(contrast?{check_contrast:true}:{})})
  }
  return beats.length?beats.slice(0,32):undefined
}
export const sceneGuide='scene_focus 仅定位原文。bio 指小传 evidence 在本事件出现的人名，核对其压力下的选择如何被看见。prop_from 是道具与前次事件，沿用已达到的状态，核对物件这次对人物有何不同，勿重演取得过程。check_contrast 提醒对照所说与所做，允许以沉默、停手等原有表现保留言外之意。不能把小传结论说出口、提前揭示或为提示增添动作。'
export const voiceGuide='把角色姓名暂时遮住，按对方是谁、此刻知道什么、想得到或回避什么，检查称呼、措辞和应答是否能区分说话人。不要靠新加口头禅、口音或身世解释区分。锁定的原话与声源只读。'
export const readbackGuide=literaryGuide+'playable 指向当前 source.body 的一基行号。核对同场动作是否已传达台词信息，前后行只提供位置，不能据此推定听者或触发关系。复述也可能是掩饰、反问、回扣或故意重复。保留这些作用及必要的留白。心理概括要核实有无能让观众感知的原有声画依据。不得根据提示自动删戏。'

// Use registered speech records, not quotations taken from signs or titles.
// Deliberate repetition and offscreen narration require a separate reading.
export function playableLines(body,locked=[],parsed){
  if(!str(body))return
  const doc=parsed??parseSource(body),scenes=new Set(list(doc.scriptScenes).map(s=>s.line))
  const perLine=new Map(),actions=new Map(),samples=new Map(),result=[]
  for(const d of doc.dialogues)perLine.set(d.line,(perLine.get(d.line)||0)+1)
  let scene=0
  for(const e of doc.events){
    if(!e.line || list(e.dialogueIds).length || e.post || perLine.has(e.line) || scenes.has(e.line))continue
    const line=str(e.text)
    actions.set(e.line,line)
    if(/^[\p{Script=Han}]{1,8}(?:心里|内心|心中)(?:十分|无比|非常|感到|很)?(?:难过|矛盾|愧疚|感动|悲伤|痛苦|后悔|害怕|焦虑|欣慰|不安|委屈)[。！!…]*$/u.test(line))
      result.push({line:e.line,check:'心理概括'})
  }
  const breaks=[...scenes].sort((a,b)=>a-b)
  for(const d of doc.dialogues){
    while(scene<breaks.length && d.line>=breaks[scene])scene++
    if(!d.speaker || d.mode!=='on_screen' || perLine.get(d.line)!==1)continue
    const text=str(d.text),previous=actions.get(d.line-1),next=actions.get(d.line+1)
    const flags=[]
    const clause=text.replace(/^我/u,'').replace(/了?[。！!]?$/u,'')
    if(previous && clause.length>=3 && !/[？?]|没|不|别|哪|难道|怎么/u.test(text) &&
       previous.replace(/[。！!]$/u,'').replace(/了$/u,'')===d.speaker+clause)flags.push('对白复述相邻动作')
    const key=tuple(scene,text),prior=samples.get(key)
    if(text.length>=6 && prior && prior.speaker!==d.speaker)flags.push('不同人物同句')
    samples.set(key,d)
    if(!flags.length)continue
    const fixed=list(locked).some(l=>l?.text===d.text && [l.speaker,l.alias].includes(d.speaker))
    result.push({line:d.line,speaker:d.speaker,check:flags.join('、'),...(fixed?{locked:true}:{}),
      ...(previous?{before:d.line-1}:{}),...(next?{after:d.line+1}:{}),...(flags.includes('不同人物同句')?{same:prior.line}:{})})
  }
  return result.length?result.sort((a,b)=>a.line-b.line).slice(0,24):undefined
}

// A globally ordered line can still be staged on the wrong side of an event.
// Only check exact unique authorisations. A turn split between events, an
// alias collision or a repeated line must not be assigned by guessing.
export function misplacedLocks(events,locked,links,dialogues){
  if(!list(locked).length)return []
  const speech=list(events).flatMap(e=>list(e?.speech).map(d=>({...d,event:e.event_id})))
  const errors=[]
  for(const l of locked){
    if(!str(l?.speaker)||!str(l.text))continue
    const match=d=>d?.text===l.text && (d.speaker===l.speaker || !!l.alias && d.speaker===l.alias)
    const owner=speech.filter(match),said=list(dialogues).filter(match)
    if(owner.length!==1 || said.length!==1 || locked.filter(match).length!==1)continue
    const here=links.filter(r=>r.from<=said[0].line && r.to>=said[0].line)
    if(here.length!==1 || here[0].event_id===owner[0].event || !links.some(r=>r.event_id===owner[0].event))continue
    errors.push(here[0].event_id+' 的锁定发言“'+l.text+'”属于 '+owner[0].event+'。原话、发言人、声源与顺序不变，归回已审事件，勿挪到别场。')
  }
  return errors
}

// Link author -> approved event -> screenplay action -> the single shot
// that actually contains it. An event can span many shots. Neither its
// dialogue nor a future biography detail may be projected into a close-up.
function carries(text,cue){
  const line=visibleQuote({description:text})
  const at=line.indexOf(cue)
  return at>=0 && at===line.lastIndexOf(cue) &&
    !/未见|没看见|假如|假设|想象|以为|提到|讲述|回忆|画外|照片|画像|如果|梦见|希望|不让|避免|不要|并非|能否|是否/u.test(line.slice(0,at).split(/[。！？；]/u).at(-1)) &&
    !/^[？?]|^前|^之前|^的照片|^的画像/u.test(line.slice(at+cue.length))
}
export function markScriptMoments(bible,links,source,shots){
  const beats=scriptBeats(bible)
  if(!beats?.some(b=>b.bio))return
  const events=unique(links,l=>l?.event_id),owners=unique(list(links).flatMap(l=>list(l?.source_ids)),v=>v)
  const cast=unique(source?.characters,c=>c?.name)
  const bios=unique(bible.character_bios,c=>c?.name)
  const lines=unique(source?.events,e=>e?.id)
  for(const beat of beats){
    const link=events.get(beat.event)
    if(!link)continue
    for(const name of list(beat.bio)){
      const actor=cast.get(name)?.id,cue=str(bios.get(name)?.evidence).replace(/[。！？]$/u,'')
      if(!actor || cue.length<3 || !cue.includes(name))continue
      const refs=list(link.source_ids).filter(id=>{
        const e=lines.get(id)
        return owners.get(id) && e && !e.post && !list(e.dialogueIds).length && e.line>=link.from && e.line<=link.to &&
          carries(e.text,cue)
      })
      if(refs.length!==1)continue
      const hits=list(shots).filter(s=>list(s.event_ids).includes(refs[0]) && list(s.character_ids).includes(actor) &&
        carries(s.action,cue))
      if(hits.length!==1)continue
      const shot=hits[0]
      shot.script_moments=[...list(shot.script_moments),{event:beat.event,line:refs[0],actor,cue}]
    }
  }
}
export function momentBrief(batch){
  const rows=list(batch).flatMap(s=>list(s?.script_moments).map(m=>[s.shot_id,m.actor,m.cue]))
  return rows.length?'\n【人物选择的可见依据】镜号、人物编号与当前动作原词。核对取景与表演能否让观众读出这一步选择和后果。以本拍已分配的动作、发言与取景为限，勿添加解释、特写或新的反应。'+JSON.stringify(rows):''
}
