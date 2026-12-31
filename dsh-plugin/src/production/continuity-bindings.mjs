// Derive candidate references from the reviewed screenplay, never from ticket
// prose. Only the asset planner may allocate slots or alter the visual ledger.
import {splitCast} from './split-cast.mjs'
import {absentCast,attendantCast,destinationCast} from './absent-cast.mjs'
import {plainFrames,plainCast,aliasCast} from './plain-cast.mjs'
const list=x=>Array.isArray(x)?x:[]
const names=row=>[...new Set([row.name,...list(row.aliases)].filter(n=>typeof n==='string' && n.length>=2))]
const negated=/没有|没再|不|未|禁止|假如|仿佛|如果|可能|画外|画中|照片[中里]|只闻|离场|离开画面|背后传来|画面外|出画|待核/u
const handles=/提|拎|拿|握|抓|捧|扶|托|护|抱|攥|挎|推|拉|支稳|停到|递|交还|放下|接稳|收起/u
const motion=/站|走|跟|坐|蹲|起身|点头|抬|转|笑|回头|弯腰|跑|伸手|牵|陪|看向|望向|迈|挽/u

function uniqueNames(row,rows){
  return names(row).filter(n=>rows.every(r=>r.id===row.id || !names(r).includes(n)))
}

// A multi-event scene is not a licence to copy every prop into every clip.
// Anchor actions to the matching dialogue, including the final exit action.
function localActions(block,clip){
  const rows=list(block.action_and_dialogue)
  let selected=rows
  if(list(block.event_ids).length>1){
    const matches=rows.flatMap((a,i)=>a.type==='dialogue' && clip.dialogue && a.line===clip.dialogue?[i]:[])
    if(matches.length!==1)return []
    const at=matches[0], before=rows.slice(0,at).findLastIndex(a=>a.type==='dialogue')
    const next=rows.findIndex((a,i)=>i>at && a.type==='dialogue')
    const anchored=a=>a.after_dialogue_id && list(clip.dialogueIds).includes(a.after_dialogue_id)
    selected=rows.slice(before+1,next<0?rows.length:next).filter((a,i)=>before+1+i<=at || next<0 || anchored(a))
  }
  return selected.filter(a=>a.type==='action' && typeof a.content==='string')
    .flatMap(a=>a.content.replace(/“[^”]*”|「[^」]*」|"[^"]*"/gu,'').split(/[。！？；;\n]/u))
    .filter(a=>a && !negated.test(a.replace(/确认(?:车身|物件|箱体|物体)不再(?:倾动|倾倒|晃动|滑动|移动)(?=[，,]|后|才)/gu,'确认稳固').replace(/确认不会[^，,。；]{1,8}才(?=松手|松开手)/gu,'才')))
}

function placedAndReleased(sentences,aliases,others,terms){
  return sentences.find(t=>{
    if(!aliases.some(n=>t.includes(n)) || others.some(n=>t.includes(n)))return false
    const parts=t.match(/(?:将|把)([^，,]{1,16}?)(?:停到|放到|放回|搁在|支稳|停稳|靠稳)/u)
    if(!parts || !terms.some(n=>parts[1].includes(n)) ||
      !aliases.some(n=>t.indexOf(n)<parts.index) || !handles.test(t.slice(0,parts.index)))return false
    const tail=t.slice(parts.index+parts[0].length)
    return /^.{0,32}?(?:松开(?:双|两只)?手|松手|(?:先)?(?:撤|松|放开|松开)([左右])手[，,、]?(?:再|随后)?(?:撤|松|放开|松开)(?!\1)[左右]手)/u.test(tail)
  })
}

// Resolve the subject within one clause. A mention of a listener or a second
// actor lifting an object does not establish a grip by the first actor.
function actorActions(lines,aliases,others){
  return lines.flatMap(t=>{
    const name=aliases.find(n=>t.includes(n))
    if(!name)return []
    if(/(?:朝|向|对)(?:着)?$/u.test(t.slice(0,t.indexOf(name))))return []
    const tail=t.slice(t.indexOf(name)+name.length)
    if(!tail || /^(?:的|身旁|身后|面前|旁边)/u.test(tail))return []
    // In “甲朝乙点头” the gesture belongs to 甲. Only return the gesture,
    // never a later object's or listener's action.
    if(/^(?:朝|向|对)(?:着)?/u.test(tail)){
      const rest=tail.replace(/^(?:朝|向|对)(?:着)?/u,'')
      const receiver=others.find(n=>rest.startsWith(n))
      const gesture=receiver && rest.slice(receiver.length).match(/^(?:微笑着?|笑着)?(?:点(?:了点|点)?头|挥(?:了挥|挥)?手)$/u)
      if(gesture)return [gesture[0]]
    }
    const end=Math.min(tail.length,...others.map(n=>tail.indexOf(n)).filter(i=>i>=0))
    const part=tail.slice(0,end)
    return handles.test(part)||motion.test(part)?[part]:[]
  })
}

// A ledger change needs an explicit offer in the source, receipt and release
// in the reviewed script and the same stale holder on both sides of the cut.
function receivedProps(previous,clip,block,cast,propNames,available){
  if(!previous || !previous.spatial?.sceneId || previous.spatial.sceneId!==clip.spatial?.sceneId ||
    previous.spatial.lock || !previous.sourceShotId || previous.sourceShotId!==clip.sourceShotId ||
    !list(previous.eventIds).some(id=>list(block.event_ids).includes(id)))return []
  const offer=previous.action||''
  if(negated.test(offer)||/准备|打算|试图|想要|收回/u.test(offer))return []
  const targets=[...cast].filter(([id,ns])=>available.has(id)&&ns.some(n=>['递给','交给','递向'].some(v=>offer.includes(v+n))))
  if(targets.length!==1)return []
  const [[holder,names]]=targets
  const hidden=new Set(list(previous.spatial.offscreenIds))
  if(hidden.has(holder))return []
  const sentences=localActions(block,previous)
  const intent=/准备|打算|试图|想要|正要|即将|计划|似乎|假装|等到.+再/u
  const result=[]
  for(const state of list(previous.visualState)){
    const {id,holderId:from}=state,terms=propNames.get(id),giver=cast.get(from)
    if(!terms || !giver || !available.has(from) || hidden.has(from) || holder===from || !state.visible || state.visibleQuantity===0 ||
      !list(block.prop_ids).includes(id) || !terms.some(n=>offer.includes(n)) || !giver.some(n=>offer.includes(n)) ||
      !list(clip.visualState).some(v=>v.id===id && v.holderId===from && v.visible && v.visibleQuantity!==0))continue
    const receive=sentences.findIndex(t=>names.some(n=>t.startsWith(n)) &&
      /接稳|接住|接过|托住|托稳|捧住|捧稳/u.test(t) && terms.some(n=>t.includes(n)))
    const release=sentences[receive+1]
    if(receive<0 || !release || !giver.some(n=>release.startsWith(n)) ||
      intent.test(sentences[receive]) || intent.test(release) ||
      !/(?:接稳|托稳|捧稳|接住)(?:后|了)?[，,]?(?:随后|才|再)?(?:慢慢|缓缓)?(?:撤开|松开|收回)(?:了)?(?:双|两只)?手$/u.test(release) ||
      /递还|放下|转交|取回|接回|拿回|收走/u.test([clip.action,...sentences.slice(receive)].join('')))continue
    result.push({id,holder,from,previous:previous.id,action:sentences[receive]+'。'+release,reason:'原稿递交与编剧接稳、撤手动作一致'})
  }
  // A single release cannot authorize several independent objects.
  return result.length===1?result:[]
}

// A standalone line of dialogue may have a short action immediately
// before it. Do not copy the scene's prop list: require a unique turn,
// an earlier view in this scene, both visible actors and an explicit,
// quantified handover corroborated by the writer's prop ledger.
function turnHandover(plan,i,reading,block,cast,prior,bound,hidden,edits){
  const clip=plan.clips[i]
  if(!clip.sceneLine || !clip.actionLine || clip.eventIds.length!==1 || clip.dialogueIds?.length!==1 ||
    !clip.dialogue || clip.mode!=='on_screen' || !block)return []
  const turns=list(reading.turns).filter(r=>r.line===clip.actionLine)
  if(turns.length!==1 || turns[0].mode!==clip.mode || turns[0].text!==clip.dialogue || turns[0].speaker!==clip.speaker ||
    plan.clips.some(c=>c!==clip && c.actionLine===clip.actionLine))return []
  const participants=[...cast].filter(([id,names])=>bound.has(id) && !hidden.has(id) &&
    list(block.visible_ids).includes(id) && !list(block.voice_only_ids).includes(id) &&
    names.some(n=>clip.speaker===n || clip.action?.includes(n)))
  if(participants.length!==2)return []
  const sentences=localActions(block,clip)
  const changes=[]
  for(const item of list(block.prop_states)){
    const id=item.prop_id,prev=plan.clips[prior.get(id)]
    const state=list(plan.timeline[i]?.states).find(v=>v.id===id)
    if(!prev || prev.sceneLine!==clip.sceneLine || edits[prev.id] || prev.spatial?.lock ||
      bound.has(id) || hidden.has(id) || !list(block.prop_ids).includes(id) ||
      !state || state.visibleQuantity===0 || !state.unit || !(state.quantity>0) ||
      typeof item.action!=='string' || negated.test(item.action))continue
    const source=participants.filter(([,names])=>names.some(n=>item.from?.startsWith(n)))
    const dest=participants.filter(([,names])=>names.some(n=>item.to?.startsWith(n)))
    if(source.length!==1 || dest.length!==1 || source[0]===dest[0] ||
      state.holderId && ![source[0][0],dest[0][0]].includes(state.holderId))continue
    const token=state.quantity+state.unit+state.name
    const precise=s=>s.includes(token) && !/\d$/u.test(s.slice(0,s.indexOf(token)))
    const receipts=sentences.filter(t=>precise(t) && source[0][1].some(n=>t.startsWith(n)) &&
      dest[0][1].some(n=>t.includes(n+'掌心') && item.action.includes(n+'掌心')) &&
      /落入|交到|倾入/u.test(t) && /收回手|松手|松开/u.test(t))
    if(receipts.length!==1 || !precise(item.action))continue
    const finish=sentences[sentences.indexOf(receipts[0])+1]
    if(!finish || !precise(finish) || !dest[0][1].some(n=>finish.startsWith(n)) ||
      !/放入|收进|装入|收好/u.test(finish) || !/收纳|放入|收进|装入|收好/u.test(item.action))continue
    changes.push({id,previous:prev.id,action:receipts[0]+'。'+finish,line:clip.actionLine,
      visibleQuantity:state.quantity,block:block.scene_block_id,reason:'台词前交接、同场道具台账及原镜数量一致'})
  }
  return changes.length===1?changes:[]
}

export function continuityBindings(plan,reading,script,edits={},handoff){
  const result=new Map()
  if(plan.source.oii || !reading?.ok || !script?.scene_blocks?.length)return result
  const actors=plan.assets.filter(a=>a.kind==='character'),props=plan.assets.filter(a=>a.kind==='prop')
  const actions=new Map()
  for(const b of script.scene_blocks)for(const id of list(b.event_ids))actions.set(id,b)
  const frames=new Map(plan.source.shots.map(r=>[r.id,r]))
  const plain=plainFrames(plan.source,plan.clips)
  const cast=new Map(actors.map(a=>[a.id,uniqueNames(a,actors)]))
  const propNames=new Map(props.map(p=>[p.id,uniqueNames(p,props)]))
  const lastVisible=new Map(),released=new Set()
  for(const [i,clip] of plan.clips.entries()){
    const prior=new Map(lastVisible)
    for(const v of list(clip.visualState))if(v.visible){lastVisible.set(v.id,i);released.delete(v.id)}
    const frame=frames.get(clip.sourceShotId) || plain.get(clip.id)
    if(edits[clip.id] || clip.spatial?.lock || clip.modality!=='ref_video' && clip.modality!=='multi_ref')continue
    if(/空镜|局部特写|手部特写|面部特写|只保留|画面仅|大特写|单人近景/u.test([clip.camera,clip.spatial?.camera,clip.action].join(' ')))continue
    const hidden=new Set(list(clip.spatial?.offscreenIds))
    const bound=new Set(clip.bindings.flatMap(b=>[b.id,b.parentId,...list(b.componentIds)]))
    if(!frame){
      if(!clip.sourceShotId && !plan.source.shots.length && !plan.source.episodes?.length){
        const blocks=script.scene_blocks.filter(b=>list(b.event_ids).includes(clip.eventIds?.[0]))
        if(blocks.length===1){
          const unique=clip.eventIds?.every(id=>script.scene_blocks.every(b=>b===blocks[0] || !list(b.event_ids).includes(id)))
          const resumed=unique && splitCast(plan,i,blocks[0],reading,edits,handoff,actors)
          if(resumed){result.set(clip.id,resumed);continue}
          const changes=turnHandover(plan,i,reading,blocks[0],cast,prior,bound,hidden,edits)
          if(changes.length)result.set(clip.id,changes)
        }
      }
      continue
    }
    if(handoff && !clip.sourceShotId){
      const group=attendantCast({clip,event:frame,script,reading,handoff,actors,events:plan.source.events})
      if(group){result.set(clip.id,group);continue}
      const mention=destinationCast({clip,event:frame,script,reading,handoff,actors,events:plan.source.events}) || absentCast({clip,event:frame,script,reading,handoff,actors})
      if(mention){result.set(clip.id,[mention]);continue}
      const alias=aliasCast(clip,frame,handoff,actors,script,reading)
      if(alias){result.set(clip.id,[alias]);continue}
    }
    const matches=list(reading.shots).filter(r=>r.line===frame.line)
    if(matches.length!==1)continue
    const read=matches[0],excluded=new Set([...list(read.voiceOnly),...list(read.depicted)])
    if(!clip.sourceShotId){
      const neighbor=c=>c && !edits[c.id] && !c.spatial?.lock ? c : undefined
      const changes=plainCast({event:frame,clip,script,read,actors,cast,bound,hidden,
        previous:neighbor(plan.clips[i-1]),next:neighbor(plan.clips[i+1])})
      if(changes.length)result.set(clip.id,changes)
      continue
    }
    const blocks=new Set(clip.eventIds.map(id=>actions.get(id)).filter(Boolean))
    if(blocks.size!==1)continue
    const [block]=blocks,sentences=localActions(block,clip)
    const lines=sentences.flatMap(a=>a.split(/[，,：:]/u))
    const changes=[]
    const available=new Set(),previous=plan.clips[i-1]
    for(const actor of actors){
      const aliases=cast.get(actor.id)
      if(hidden.has(actor.id) || names(actor).some(n=>excluded.has(n)) ||
        !aliases.some(n=>list(read.visible).includes(n)))continue
      if(bound.has(actor.id))available.add(actor.id)
      const others=[...cast].filter(([id])=>id!==actor.id).flatMap(([,a])=>a)
      const local=actorActions(lines,aliases,others)
      if(!local.length && !bound.has(actor.id))continue
      if(!bound.has(actor.id)){
        if(!aliases.some(n=>String(frame.text||frame.action||'').includes(n)))continue
        changes.push({id:actor.id,reason:'原镜出镜与本场动作一致',action:local[0],line:frame.line,block:block.scene_block_id})
        available.add(actor.id)
      }
      // Neither a later reveal nor a mere catalogue mention is sufficient.
      for(const state of list(plan.timeline[i]?.states)){
        const id=state.id
        if(released.has(id) || !propNames.has(id) || hidden.has(id) || bound.has(id) || state.holderId!==actor.id ||
          state.visibleQuantity===0 || !prior.has(id) || !list(block.prop_ids).includes(id))continue
        const next=plan.clips[i+1]
        const adjacent=prior.get(id)===i-1 && plan.clips[i-1].spatial?.sceneId===clip.spatial?.sceneId
        const continued=next?.sourceShotId===clip.sourceShotId && next.visualState.some(v=>v.id===id && v.holderId===actor.id)
        const terms=propNames.get(id)
        // A parked or put-down object may reappear after several cuts. Require
        // the holder, named object, placement and release in the same action.
        const release=placedAndReleased(sentences,aliases,others,terms)
        if(!adjacent && !continued && !release)continue
        const short=terms.map(n=>n.at(-1)).filter(ch=>/\p{Script=Han}/u.test(ch) &&
          props.every(p=>p.id===id||!names(p).some(n=>n.endsWith(ch))))
        // A one-character reference needs a confirmed adjacent holder and grip.
        const grip=local.find(t=>adjacent && short.some(ch=>new RegExp('[提拎捧托护抱拿握](?:起|住|着)?(?:那双|这双|一双)?'+ch+'(?=起身|站|走|跟|向|到|在|$)','u').test(t)))
        const follow=sentences.find(t=>{
          const [actor,verb,extra]=t.split(/[，,]/u)
          if(others.some(n=>actor.includes(n) && !['前方','后方','身边','身旁','身后','旁边'].some(pos=>actor.endsWith(n+pos))))return false
          return adjacent && !extra && aliases.some(n=>actor.startsWith(n)) &&
            /^(?:仍|还|继续|依旧)[提拎捧托护抱拿握]/u.test(verb) &&
            !others.some(n=>verb.includes(n)) && terms.some(n=>verb.includes(n))
        })
        const carried=adjacent && !edits[previous.id] && !previous.spatial?.lock && previous.sourceShotId===clip.sourceShotId &&
          result.get(previous.id)?.find(r=>r.id===id && r.holder===actor.id && !r.release && !r.carried && !r.from)
        const carry=carried && ![clip.action,...sentences].some(t=>t &&
          /松开|放下|收起|交给|递给|脱下|穿上|移出|离开/u.test(t) && [...aliases,...terms].some(n=>t.includes(n))) &&
          terms.some(n=>carried.action.includes(n))
        const linked=continued && !edits[next.id] && !next.spatial?.lock && sentences.find(t=>{
          const line=t.replace(/^(?:【衔接提案】|衔接提案[：:])/u,'')
          return aliases.some(n=>line.startsWith(n)) && !others.some(n=>line.includes(n)) &&
            !/放下|松手|松开|收纳|交给|递给|准备|试图/u.test(line) &&
            line.split(/[，,]/u).some(part=>handles.test(part) && terms.some(n=>part.includes(n)))
        })
        const action=grip || follow || linked || local.find(t=>handles.test(t) && (terms.some(n=>t.includes(n)) ||
          continued && terms.some(n=>String(frame.text||frame.action||'').includes(n)) &&
          short.some(ch=>new RegExp('[提拎捧托护抱拿握](?:起|住|着)?'+ch+'(?:$|[向到在])','u').test(t))))
        if(action||release||carry)changes.push({id,holder:actor.id,release:!!release,action:release||action||carried.action,previous:plan.clips[prior.get(id)].id,
          ...(!action&&!release&&{carried:true}),reason:release?'持有人安放后明确松手':action?'前镜持有记录与编剧持物动作一致':'同一原镜相邻片持有人继续出镜',line:frame.line,block:block.scene_block_id})
      }
    }
    if(previous && !edits[previous.id]){
      for(const move of receivedProps(previous,clip,block,cast,propNames,available)){
        if(bound.has(move.id) && !hidden.has(move.id))changes.push({...move,line:frame.line,block:block.scene_block_id})
      }
    }
    for(const entry of changes)if(entry.holder){
      if(entry.release)released.add(entry.id)
      else lastVisible.set(entry.id,i)
    }
    if(changes.length)result.set(clip.id,changes)
  }
  if(!plan.source.shots.length && !plan.source.episodes?.length){
    bindPropNames(plan,script,edits,props,result)
    bindPlacedResult(plan,script,edits,props,result)
    bindPlainTransfers(plan,script,edits,cast,props,result)
    bindContinuingCalls(plan,script,edits,cast,props,result)
    if(handoff){
      bindEventProps(plan,script,edits,handoff,props,result)
      bindReviewedCarry(plan,script,edits,handoff,result)
    }
  }
  return result
}

// A final offscreen reaction may be split into a cause and a sound tail.
// There is no following shot to prove continuity. Require the complete
// audited ending, the writer's offscreen instruction and a named onstage
// roster in the last visible shot. Never infer a cast from a scene alone.
function soundEnding(plan,handoff,block,cast,eligible,has){
  const end=plan.clips.slice(-3)
  if(end.length!==3 || !cast.length || cast.length!==list(block.visible_ids).length ||
    !end.every(c=>eligible(c) && c.spatial.sceneId===block.scene_id && c.eventIds?.length===1 &&
      list(block.event_ids).includes(c.eventIds[0])) || new Set(end.map(c=>c.eventIds[0])).size!==3)return
  const [base,cause,tail]=end
  if(![cause,tail].every(c=>c.bindings.every(b=>b.kind==='scene') && !list(c.spatial.people).length &&
    !list(c.spatial.offscreenIds).length) || !cast.every(a=>has(base,a.id) && base.action.includes(a.name)))return
  const events=list(handoff.events).slice(-3)
  if(events.length!==3 || !events[0]?.scene_id || events.slice(1).some(e=>list(e?.required_characters).length || list(e?.required_props).length) ||
    events.some((e,i)=>e?.scene_id!==events[0].scene_id ||
    !e.source_quote || !handoff.story?.includes(e.source_quote) ||
    !list(handoff.links).some(l=>l.event_id===e.event_id && l.source_ids?.length===1 && l.source_ids[0]===end[i].eventIds[0])))return
  const roster=base.action.split(/[，,；;。]/u).find(t=>/^(?:舞?台上|场内|现场|室内)(?:只有|仅有)/u.test(t))
  if(!roster || !events[0].source_quote.includes(roster) ||
    !['和','与','、'].some(sep=>roster.replace(/^(?:舞?台上|场内|现场|室内)(?:只有|仅有)/u,'')===cast.map(a=>a.name).join(sep)))return
  const rows=list(block.action_and_dialogue).slice(-2)
  // A dedicated sound cue can carry the final beat when the writer
  // groups the visible actions and crowd boundary into one action row.
  const splitCue=rows.length===1 && rows[0]?.type==='action' && typeof rows[0].content==='string' &&
    rows[0].content.includes(roster) && rows[0].content.indexOf(cause.action)>rows[0].content.indexOf(roster) &&
    typeof block.sfx_cue==='string' && block.sfx_cue.trim().replace(/。$/u,'')===tail.action
  if(splitCue)rows.push({type:'action',content:block.sfx_cue})
  if(!/^台下(?:约?[\d一二三四五六七八九十百千万两]+[名位]?)?(?:观众|听众)(?:起立)?鼓掌$/u.test(cause.action) ||
    !/^画外(?:观众|听众)的?掌声(?:传上舞台|传来|响起|持续|延续)$/u.test(tail.action) ||
    events[1].source_quote.replace(/。$/u,'')!==cause.action ||
    !/^(?:观众|听众)(?:始终)?在画外，掌声(?:传上舞台|传来|响起|持续|延续)。?$/u.test(events[2].source_quote) ||
    rows.length!==2 || rows.some((r,i)=>r?.type!=='action' || !r.content?.includes(end[i+1].action)) ||
    !/(?:观众|听众)(?:保持|始终在|在)画外/u.test(rows[0].content) ||
    /离场|离开|走下|退场|出画|空镜|切走|闪回|不在画外|改为入画|观众入画|转向观众席|切至观众席|切到观众席|退出画面/u.test([base.action,block.sfx_cue,...rows.map(r=>r.content)].join(' ')))return
  return {base,proof:events[2].source_quote}
}

// A writer-confirmed worn item follows its wearer. A hand prop additionally
// needs an adjacent visible origin in the same scene. Never infer a transfer.
export function bindReviewedCarry(plan,script,edits,handoff,result){
  const one=xs=>xs.length===1?xs[0]:undefined
  const actors=plan.assets.filter(a=>a.kind==='character'),props=plan.assets.filter(a=>a.kind==='prop')
  const eligible=c=>c && !c.dialogue && !edits[c.id] && !c.sourceShotId && !c.spatial?.lock &&
    !c.discontinuity_reason && !c.approved && !c.locked && !c.refs?.length &&
    ['ref_video','multi_ref'].includes(c.modality) && c.spatial?.sceneId &&
    !/空镜|特写|只拍|仅拍|单人|闪回|转场|切走|离场|离开画面|次日/u.test([c.action,c.camera,c.spatial.camera].join(' '))
  const has=(c,id)=>!list(c.spatial.offscreenIds).includes(id) &&
    [...c.bindings,...list(result.get(c.id))].some(a=>a.id===id && !a.mentionOnly)
  // For silent cuts, two reviewed event states can name a grip even when
  // the event's short source quote describes a simultaneous action.
  const grip=(text,name,prop)=>typeof text==='string' &&
    text.split(/[，,。；;]/u).some(s=>['手持','手中拿着','手里拿着','手里已有','手中已有','用一只手握着','一只手握着']
      .some(v=>s.trim()===name+v+prop))
  const broken=/放下|交给|取下|递给|松手|松开|换手|离手|扔掉|丢下|掉落|脱落|收进|收起|塞进|藏起|遮住|不可见|不再|离开画面|转交|易手|被夺|画外持有/u
  const origin=new Map()
  for(const [i,c] of plan.clips.entries()){
    const prev=plan.clips[i-1],next=plan.clips[i+1]
    const block=one(script.scene_blocks.filter(b=>b.scene_id===c.spatial?.sceneId &&
      list(c.eventIds).some(id=>list(b.event_ids).includes(id))))
    const link=one(list(handoff.links).filter(l=>list(l.source_ids).some(id=>list(c.eventIds).includes(id))))
    const event=link && one(list(handoff.events).filter(e=>e.event_id===link.event_id))
    if(!eligible(c) || !block || !event?.source_quote || !handoff.story?.includes(event.source_quote)){
      origin.clear();continue
    }
    const add=(id,reason,action,extra={})=>{
      if(has(c,id) || list(c.spatial.offscreenIds).includes(id) || list(result.get(c.id)).some(a=>a.id===id))return
      result.set(c.id,[...list(result.get(c.id)),{id,reason,action,block:block.scene_block_id,line:c.actionLine,...extra}])
    }
    const cast=actors.filter(a=>list(block.visible_ids).includes(a.id) && !list(block.voice_only_ids).includes(a.id))
    if(i>=plan.clips.length-2 && !result.has(c.id) && !list(event.required_characters).length && !list(event.required_props).length){
      const ending=soundEnding(plan,handoff,block,cast,eligible,has)
      if(ending && cast.every(a=>has(prev,a.id)))for(const a of cast)
        add(a.id,'末段画外声延续，保留已审现场人物及原站位，不拍声源',ending.proof,{previous:prev.id,origin:ending.base.id})
    }
    // A sound bridge is not a cut to the offscreen crowd.
    if(/^画外[，,：:]/u.test(c.action) && /掌声/u.test(c.action) && /画外/u.test(event.source_quote) &&
      /掌声/u.test(event.source_quote) && !actors.some(a=>has(c,a.id)) &&
      [prev,next].every(v=>eligible(v) && v.spatial.sceneId===c.spatial.sceneId &&
        list(v.eventIds).some(id=>block.event_ids.includes(id))) &&
      list(block.action_and_dialogue).some(a=>a.type==='action' && a.content?.includes(c.action))){
      for(const a of cast)if(has(prev,a.id) && has(next,a.id) && !c.action.includes(a.name))
        add(a.id,'画外声桥前后同场同人，保持台上人物，不拍画外声源',c.action)
    }
    for(const p of props){
      const records=list(block.prop_states).filter(t=>typeof t==='string' && t.includes(p.name))
      const parts=one(records)?.split(/[；;。]/u).map(t=>t.trim()).filter(Boolean)
      // Isolate only independently named clauses. A bare “随后摘下”
      // or an ambiguous pronoun must still invalidate the whole record.
      const row=parts && parts.every(t=>props.filter(a=>t.includes(a.name)).length===1 &&
        !/两者|一起|一并|同时收|均已|它|前者|后者|另一个|随后摘/u.test(t))?
        one(parts.filter(t=>t.includes(p.name))):one(records)
      const prior=origin.get(p.id)
      const wearer=prior?.worn && cast.find(a=>a.id===prior.actor)
      // A continuous entrance is not a costume change. Require the same
      // wearer and an explicit walk in the story, script and writer's block.
      if(!records.length && wearer && !list(block.prop_ids).includes(p.id) && eligible(prev) &&
         has(prev,p.id) && has(prev,wearer.id) && has(c,wearer.id) && !has(c,p.id) &&
         !list(c.visualState).some(v=>v.id===p.id) && !list(c.spatial.offscreenIds).includes(p.id) &&
         ![c.action,event.source_quote,block.beat_result,...list(block.action_and_dialogue).map(r=>r.content)]
          .some(t=>t?.includes(p.name)||/换装|换衣|换帽|脱下|摘下|取下|脱落|掉落|遮住|不戴|次日|后来|翌日|多年后|闪回|回忆|转场/u.test(t))){
        const walk=wearer.name+'走'
        const entered=t=>typeof t==='string' && ['进','上','入','到'].some(v=>t.includes(walk+v)) && !negated.test(t)
        const cross=prev.spatial.sceneId!==c.spatial.sceneId
        if((cross && !prior.entry && entered(c.action) && entered(event.source_quote) &&
           list(block.action_and_dialogue).some(r=>r.type==='action' && entered(r.content))) ||
           (!cross && prior.entry && prior.entry===block.scene_block_id)){
          prior.entry=block.scene_block_id
          add(p.id,'上场穿戴有据，同人连续步行入场，未登记换装，须经构图复核',prior.row,{previous:prev.id})
          continue
        }
      }
      if(!row || !list(block.prop_ids).includes(p.id) || /未戴|没戴|并非|不戴|未明|不详|没有|可能|放下|交给|递给|收起|收进|脱下|摘下|藏入|衣袋|口袋|离手|取下|移交|不再/u.test(row) ||
        /摘下|脱下|放下|交给|取下|松手|脱落|扔掉|夺走|掉落/u.test(c.action) ||
        list(c.spatial.offscreenIds).includes(p.id)){origin.delete(p.id);continue}
      const itemId=one(list(handoff.world?.core_props).filter(r=>r.name===p.name))?.prop_id
      const held=one(cast.filter(a=>grip(row,a.name,p.name) && has(c,a.id)))
      if(held && itemId && eligible(prev) && prev.spatial.sceneId===c.spatial.sceneId &&
        !has(c,p.id) && !list(c.visualState).some(v=>v.id===p.id) && !c.action.includes(p.name) &&
        has(prev,held.id) && has(prev,p.id) && grip(prev.action,held.name,p.name) &&
        list(prev.visualState).some(v=>v.id===p.id && v.visible===true && v.visibleQuantity!==0 && (!v.holderId||v.holderId===held.id)) &&
        list(event.required_props).includes(itemId) && grip(event.preconditions?.[itemId],held.name,p.name) &&
        grip(event.end_state?.[itemId],held.name,p.name) &&
        !broken.test([row,c.action,prev.action,event.preconditions[itemId],event.end_state[itemId]].join(' '))){
        const prevLink=one(list(handoff.links).filter(l=>list(l.source_ids).some(id=>list(prev.eventIds).includes(id))))
        const before=prevLink && one(list(handoff.events).filter(e=>e.event_id===prevLink.event_id))
        if(before && before!==event && before.source_quote && handoff.story.includes(before.source_quote) &&
          list(before.required_props).includes(itemId) && grip(before.end_state?.[itemId],held.name,p.name) &&
          !broken.test(before.end_state[itemId]) && list(prev.eventIds).some(id=>block.event_ids.includes(id))){
          add(p.id,'前镜可见持物、本场台账及相邻事件起落持有人一致',row,
            {previous:prev.id,holder:held.id,continuing:true})
          continue
        }
      }
      const actor=one(cast.filter(a=>row.includes(a.name) && has(c,a.id) &&
        [p.name+'戴在'+a.name+'头上',a.name+'戴着'+p.name,a.name+'手中已有'+p.name,a.name+'手中拿着'+p.name].some(t=>row.includes(t))))
      if(!actor){origin.delete(p.id);continue}
      const worn=row.includes(p.name+'戴在'+actor.name+'头上') || row.includes(actor.name+'戴着'+p.name)
      const old=origin.get(p.id)
      if(has(c,p.id)){
        const item=one(list(handoff.world?.core_props).filter(r=>r.name===p.name))
        if(item && list(event.required_props).includes(item.prop_id) && event.source_quote.includes(actor.name) &&
          event.source_quote.includes(p.name) && c.action.includes(actor.name) && c.action.includes(p.name) &&
          !negated.test(c.action) && (worn?c.action.includes('戴着'+p.name):c.action.includes('手中拿着'+p.name)||grip(c.action,actor.name,p.name)) &&
          list(c.visualState).some(v=>v.id===p.id && v.visible && (!v.holderId || v.holderId===actor.id)))
          origin.set(p.id,{actor:actor.id,worn,row})
        else origin.delete(p.id)
        continue
      }
      if(!old || old.actor!==actor.id || old.worn!==worn || !prev || !has(prev,p.id) ||
        !worn && prev.spatial.sceneId!==c.spatial.sceneId ||
        c.action.includes(p.name) || /换装|换衣|换帽|其他人|遮住|藏起/u.test(c.action)){
        origin.delete(p.id);continue
      }
      add(p.id,worn?'已审穿戴动作及本场穿戴台账一致':'前镜手持与本场持物记录一致',row,
        {previous:prev.id,...(!worn?{holder:actor.id,continuing:true}:{})})
    }
  }
}

// A call may cut from the establishing action to a matching spoken line.
// Require the actual line, the prop ledger, the adjacent visible device and
// a continuing on-screen grip. A quoted phone call alone proves nothing.
function bindContinuingCalls(plan,script,edits,cast,props,result){
  for(const [i,c] of plan.clips.entries()){
    const prev=plan.clips[i-1]
    if(!prev || !c.dialogue || c.mode!=='on_screen' || !c.sceneLine || prev.sceneLine!==c.sceneLine ||
      !c.spatial?.sceneId || prev.spatial?.sceneId!==c.spatial.sceneId ||
      !['ref_video','multi_ref'].includes(c.modality) || [c,prev].some(v=>edits[v.id] || v.spatial?.lock) ||
      !/(?:打电话|接听电话|接电话|拨通|通话)/u.test(prev.action) || negated.test(prev.action) ||
      /挂断|挂掉|放下|收起|收好|松手|免提|耳机|画外|递给|离场|出画/u.test(prev.action+c.action))continue
    const blocks=script.scene_blocks.filter(b=>[c,prev].every(v=>list(v.eventIds).some(e=>list(b.event_ids).includes(e))))
    if(blocks.length!==1)continue
    const [b]=blocks
    const lines=list(b.action_and_dialogue).filter(a=>a.type==='dialogue' && a.line===c.dialogue && a.speaker===c.speaker)
    if(lines.length!==1 || !/(?:电话|听筒|手机).{0,6}贴.{0,4}耳/u.test(lines[0].emotion_cue) ||
      negated.test(lines[0].emotion_cue) || /挂断|收起|放下|免提|耳机/u.test(lines[0].emotion_cue))continue
    const actors=[...cast].filter(([id,aliases])=>aliases.includes(c.speaker) && list(b.visible_ids).includes(id) &&
      !list(b.voice_only_ids).includes(id) && [prev,c].every(v=>v.bindings.some(a=>a.id===id) && !list(v.spatial?.offscreenIds).includes(id)))
    const devices=props.filter(p=>list(b.prop_ids).includes(p.id) && /(?:电话|听筒|手机)$/u.test(p.name))
    if(actors.length!==1 || devices.length!==1)continue
    const [[holder,aliases]]=actors,[{id}]=devices
    const states=list(b.prop_states).filter(p=>p.prop_id===id)
    if(states.length!==1 || !aliases.some(n=>[n+'右手',n+'左手'].includes(states[0].to)) ||
      !/手持(?:着)?(?:电话|听筒|手机)/u.test(b.beat_result) ||
      [prev,c].some(v=>list(v.spatial?.offscreenIds).includes(id)) ||
      ![...prev.bindings,...result.get(prev.id)||[]].some(r=>r.id===id) ||
      [...c.bindings,...result.get(c.id)||[]].some(r=>r.id===id))continue
    const rows=result.get(c.id)||[]
    rows.push({id,holder,continuing:true,previous:prev.id,block:b.scene_block_id,action:lines[0].emotion_cue,reason:'同场通话持物、原句及耳侧动作一致'})
    result.set(c.id,rows)
  }
}

// For an unnumbered screenplay, the scene can cover many shots. An offer
// alone never transfers custody. Require a unique verbatim action, its
// immediate receipt and release, and matching endpoints in the prop ledger.
function bindPlainTransfers(plan,script,edits,cast,props,result){
  for(const [i,clip] of plan.clips.entries()){
    const offer=typeof clip.action==='string' && clip.action.replace(/[。！]$/u,'')
    if(!i || !clip.sceneLine || !offer || !/递到|递给|交给|交到/u.test(offer) ||
      negated.test(offer) || /准备|想要|打算|试图|正要|收回|[“”「」"]/u.test(offer) ||
      !['ref_video','multi_ref'].includes(clip.modality) || edits[clip.id] || clip.spatial?.lock)continue
    const blocks=script.scene_blocks.filter(b=>list(b.event_ids).some(e=>list(clip.eventIds).includes(e)))
    if(blocks.length!==1)continue
    const [block]=blocks
    const actions=list(block.action_and_dialogue).filter(a=>a?.type==='action' && typeof a.content==='string' && a.content.startsWith(offer+'。'))
    if(actions.length!==1)continue
    const follow=actions[0].content.slice(offer.length+1).replace(/^衔接提案[：:]/u,'').replace(/。$/u,'')
    const parts=follow.split(/[，,]/u)
    if(parts.length!==2 || negated.test(follow) || /准备|打算|试图|想要|正要|即将|画外|[“”「」"]/u.test(follow))continue
    const [receipt,release]=parts
    const bound=new Set(clip.bindings.map(b=>b.id))
    const actor=text=>[...cast].filter(([id,names])=>bound.has(id) && list(block.visible_ids).includes(id) &&
      !list(block.voice_only_ids).includes(id) && !list(clip.spatial?.offscreenIds).includes(id) &&
      names.some(n=>typeof text==='string' && text.startsWith(n)))
    const changes=[]
    for(const {id,name} of props){
      if(!name || !bound.has(id) || !offer.includes(name) || !list(block.prop_ids).includes(id) ||
        list(clip.spatial?.offscreenIds).includes(id) || result.get(clip.id)?.some(r=>r.id===id))continue
      const entries=list(block.prop_states).filter(p=>(p.prop_id??p.id)===id)
      if(entries.length!==1)continue
      const [row]=entries,senders=actor(row.from),receivers=actor(row.to)
      if(senders.length!==1 || receivers.length!==1)continue
      const [[from,giver]]=senders,[[holder,taker]]=receivers
      if(from===holder || !giver.some(n=>offer.startsWith(n) && release.startsWith(n) &&
        /^(?:再|才|随后)?(?:松开|撤回|收回)(?:双|右|左)?手$/u.test(release.slice(n.length))) ||
        !taker.some(n=>receipt.startsWith(n) && ['递到','递给','交到','交给'].some(v=>offer.includes(v+n))) ||
        !['接稳','接过','接住','托稳'].some(v=>receipt.endsWith(v+name)))continue
      if(!list(plan.timeline?.[i-1]?.states).some(v=>v.id===id && v.holderId===from) ||
        !list(clip.visualState).some(v=>v.id===id && v.holderId===from && v.visible && v.visibleQuantity!==0))continue
      changes.push({id,from,holder,block:block.scene_block_id,action:actions[0].content,reason:'原动作、接稳松手及分场道具转移一致'})
    }
    if(changes.length===1)result.set(clip.id,[...result.get(clip.id)||[],...changes])
  }
}

// A cast list alone is insufficient. A short name must occur both in
// this action and in the matching writer's prop register, with one owner.
function bindPropNames(plan,script,edits,props,result){
  for(const clip of plan.clips){
    if(!clip.sceneLine || edits[clip.id] || clip.spatial?.lock || !['ref_video','multi_ref'].includes(clip.modality))continue
    const text=String(clip.action||'').replace(/“[^”]*”|「[^」]*」|"[^"]*"/gu,'')
    if(!text || /画外|提及|想起|想象|画中|照片|准备|打算/u.test(text))continue
    const blocks=script.scene_blocks.filter(b=>list(b.event_ids).some(id=>list(clip.eventIds).includes(id)))
    if(blocks.length!==1)continue
    const [block]=blocks,existing=result.get(clip.id)||[]
    const bound=new Set([...existing,...clip.bindings].flatMap(b=>[b.id,b.parentId,...list(b.componentIds)]))
    const local=props.filter(p=>list(block.prop_ids).includes(p.id))
    const clauses=text.split(/[，,；;。]/u).filter(t=>!/不在|没有|不见|未见|未拿|空无|看不到|不再|禁止|避免|不碰|不要/u.test(t))
    for(const {id,name} of local){
      if(bound.has(id) || list(clip.spatial?.offscreenIds).includes(id) || !name || name.length<3)continue
      const rows=list(block.prop_states).filter(r=>(r?.prop_id??r?.id)===id)
      if(rows.length!==1)continue
      const [state]=rows,ledger=[state.action,state.state,state.note].filter(t=>typeof t==='string').join('。')
      const story=[ledger,...list(block.action_and_dialogue).filter(a=>a.type==='action').map(a=>a.content)].join('。')
      const terms=[]
      for(let n=Math.min(name.length-1,12);n>=2;n--)terms.push(name.slice(-n))
      // Counted goods often lose a modifier or a unit after the first cut.
      // A printed title or a named denomination needs corroboration too.
      const goods=name.match(/[一二两三四五六七八九十\d]+([盒份瓶袋包杯碗])([\p{Script=Han}]{1,8})$/u)
      if(goods && !local.some(p=>p.id!==id && p.name.includes(goods[1]))){
        const unit=goods[1],noun=goods[2].replace(/^(?:热|冷|鲜)/u,'').replace(/饭菜$/u,'饭')
        if(noun && text.includes(unit) && text.includes(noun)){
          for(const t of [unit+noun,unit+'热'+noun,unit+'吃起'+noun])if(text.includes(t))terms.push(t)
        }
      }
      if(/告示|招牌|标牌|牌匾/u.test(name)){
        const title=name.replace(/(?:告示|招牌|标牌|牌匾)$/u,'')
        if(title.length>=3 && ['〈','“','「','"'].some(l=>text.includes(l+title)))terms.push(title)
      }
      if(/零钱|现金|钱款/u.test(name) && !local.some(p=>p.id!==id && /钱|币|钞/u.test(p.name))){
        for(const word of ['纸币','硬币','钞票'])if(ledger.includes(word))terms.push(word)
      }
      for(const term of terms){
        if(!/^[\p{Script=Han}]+$/u.test(term) || /^(?:的|里|内|着)/u.test(term) ||
          !clauses.some(t=>t.includes(term)) || !story.includes(term) || local.some(p=>p.id!==id && p.name.includes(term)))continue
        if(/(?:没有|不|没|未|别|禁止|避免|不再|不要|放弃|并无)(?:再|能|去|要|拿|碰|拿起|使用|接触|把|握住|持有|打)?$/u.test(text.slice(0,text.indexOf(term))))continue
        const at=text.indexOf(term)
        if(/装[满着有][^，。；]{0,10}$/u.test(text.slice(0,at)) && /^[^，。；]{0,4}的[^，。；]{0,8}(?:袋|箱|包|盒)/u.test(text.slice(at+term.length)) &&
          !/透明|可见|露出|透出/u.test(text))continue
        existing.push({id,block:block.scene_block_id,action:text,term,reason:'分场道具状态与原动作简称唯一对应'})
        break
      }
    }
    if(existing.length)result.set(clip.id,existing)
  }
}

// Event props and plan props use different ID spaces. A unique name plus
// the reviewed action, dialogue and block must all agree. This grants a
// reference only: no implied hand, position, quantity or transfer.
function bindEventProps(plan,script,edits,handoff,props,result){
  const one=xs=>xs.length===1?xs[0]:undefined
  const links=list(handoff.links)
  const stop=/放下|放回|收好|收起|搁下|丢弃|递给|交还|移交|交给|脱手|转手|松开|松手|藏起|掉落|离开|出画|画外|仅拍|空镜|特写|之后|随后|次日|转场|闪回|梦中|醒来|此前已|不再/u
  const known=end=>end.replace(/(?:随后|之后|后续)的?(?:具体)?(?:位置|所在|去向)(?:及持有人)?(?:未载|未明|不详|未知)/gu,'')
  const active=/(?:照|握|拿|持|捧|拎|扶|举|抱|托|提|戴|背|端|使用|操作)(?:着|住|起)?(?:这|那|一)?(?:把|只|个|张|本|面|部)?$/u
  for(const [i,c] of plan.clips.entries()){
    const prev=plan.clips[i-1]
    if(!prev || !c.sceneLine || prev.sceneLine!==c.sceneLine || !c.spatial?.sceneId ||
      c.spatial.sceneId!==prev.spatial?.sceneId || c.mode!=='on_screen' || !c.dialogue || !c.speaker ||
      !['ref_video','multi_ref'].includes(c.modality) || c.modality!==prev.modality ||
      [prev,c].some(v=>v.sourceShotId||edits[v.id]||v.spatial?.lock||v.discontinuity_reason||
        stop.test([v.camera,v.action,v.spatial?.camera].join(' '))) ||
      typeof c.action!=='string' || typeof prev.action!=='string' || negated.test(prev.action))continue
    // A location prefix before the actor is not a second action. It must
    // occur verbatim in the reviewed event; never infer an omitted actor.
    const action=prev.action.startsWith(c.speaker)?prev.action:prev.action.replace(/^(?:在)?[\p{Script=Han}]{1,8}?(?:中|内|里|旁|边|外|前|下|上)[，,]/u,'')
    if(!action.startsWith(c.speaker))continue
    const actors=plan.assets.filter(a=>a.kind==='character' && (a.name===c.speaker||list(a.aliases).includes(c.speaker)))
    const actor=one(actors)
    if(!actor || [prev,c].some(x=>!x.bindings.some(a=>a.id===actor.id) || list(x.spatial.offscreenIds).includes(actor.id)))continue
    const linked=v=>one(links.filter(l=>list(l.source_ids).some(id=>list(v.eventIds).includes(id))))
    const link=linked(c)
    if(!link?.event_id || linked(prev)!==link)continue
    const e=one(list(handoff.events).filter(e=>e.event_id===link.event_id))
    const b=one(script.scene_blocks.filter(b=>b.scene_id===c.spatial.sceneId &&
      [prev,c].every(v=>list(v.eventIds).some(id=>list(b.event_ids).includes(id)))))
    if(!e || !b || !list(b.visible_ids).includes(actor.id) || !list(e.required_props).length ||
      !one(list(e.speech).filter(d=>d.speaker===c.speaker && d.text===c.dialogue)))continue
    const rows=list(b.action_and_dialogue)
    const turn=one(rows.filter(d=>d?.type==='dialogue' && [actor.id,c.speaker].includes(d.speaker) && d.line===c.dialogue))
    if(!turn)continue
    const at=rows.indexOf(turn)
    const cue=typeof turn.emotion_cue==='string'?turn.emotion_cue.replace(/[。.]$/u,''):''
    if(c.action!==c.speaker+'开口说话' &&
      !(c.action===c.speaker+cue && /^(?:语气|情绪|声调)(?:未明|未载|不详|未说明)$/u.test(cue)))continue
    if(at<1 || rows[at-1].type!=='action' || !rows[at-1].content?.includes(prev.action))continue
    const location=/^([\p{Script=Han}]{1,8}?(?:中|内|里|旁|边|外|前|下|上))[，,]/u.exec(e.source_quote||'')
    const prefix=c.speaker+'在'+(location?.[1]||'')
    const plain=location && action.startsWith(prefix)?c.speaker+action.slice(prefix.length):action
    const cited=plain!==action?location[0]+plain:prev.action
    const inSource=typeof e.source_quote==='string' && typeof handoff.story==='string' &&
      handoff.story.includes(e.source_quote) && handoff.story.indexOf(e.source_quote)===handoff.story.lastIndexOf(e.source_quote) &&
      e.source_quote.startsWith(cited)
    if(action!==prev.action && !inSource || list(e.required_actions).some(a=>typeof a==='string' && stop.test(a)))continue
    for(const key of e.required_props){
      const catalog=list(handoff.world?.core_props)
      const item=one(catalog.filter(p=>p.prop_id===key))
      if(!item?.name || !one(catalog.filter(p=>p.name===item.name)))continue
      const asset=one(props.filter(p=>p.name===item.name || list(p.aliases).includes(item.name)))
      if(!asset || !list(b.prop_ids).includes(asset.id) || !prev.bindings.some(p=>p.id===asset.id) ||
        [...c.bindings,...result.get(c.id)||[]].some(p=>p.id===asset.id || p.parentId===asset.id) ||
        [prev,c].some(s=>list(s.spatial.offscreenIds).includes(asset.id)) ||
        !list(prev.visualState).some(v=>v.id===asset.id && v.visible && v.visibleQuantity!==0 && (!v.holderId || v.holderId===actor.id)))continue
      const end=e.end_state?.[key],pos=action.lastIndexOf(item.name)
      const noun=action.slice(pos)
      const verb=action.slice(c.speaker.length,pos)
      const exact=e.source_quote?.slice?.(cited.length)
      const simultaneous=inSource && /着$/u.test(verb) && /^(?:[，,])?(?:对[\p{Script=Han}]{1,6})?(?:说|道|问|答)[：:「“]/u.test(exact) &&
        exact.includes(c.dialogue) && !stop.test(e.source_quote.split(/[「“]/u)[0])
      if(action!==prev.action && !simultaneous)continue
      const short=c.speaker+verb.replace(/着$/u,'')+item.name
      // Both serialized writer formats use an exact asset ID. Do not
      // accept a prefix such as P1 for P10 or choose between two states.
      const state=one(list(b.prop_states).flatMap(p=>{
        if(typeof p!=='string')return p?.prop_id===asset.id?[p.state]:[]
        const pair=/^([^：:]+)[：:](.+)$/u.exec(p)
        return pair?.[1].trim()===asset.id?[pair[2].trim()]:[]
      }))
      if(pos<0 || ![item.name,item.name+'子'].includes(noun) ||
        props.some(p=>p!==asset && (p.name===noun || list(p.aliases).includes(noun))) ||
        typeof end!=='string' || !end.includes(c.speaker) || !end.includes(noun) ||
        !active.test(verb) ||
        stop.test(known(end)) || /未曾|没有|并未|打算|准备|试图|假如|可能|并非|想要|停止/u.test(end) ||
        !list(e.required_actions).some(t=>typeof t==='string'&& t.startsWith(c.speaker)&&t.includes(item.name)&&!stop.test(t)&&!negated.test(t)) ||
        typeof state!=='string' || stop.test(known(state)) || /没有|并未|未曾|打算|准备|试图|假如|可能|并非|想要|停止/u.test(state) ||
        !(state.includes(prev.action) || simultaneous && (state.startsWith(short)||state.startsWith(plain))))continue
      result.set(c.id,[...result.get(c.id)||[],{id:asset.id,reason:'同一已审事件的动作与发言拆镜，延续道具参考',
        event:link.event_id,from:prev.id,action:prev.action,block:b.scene_block_id,line:c.actionLine}])
    }
  }
}

// An explicit placement, a pointing line, then a close view of the same
// object on its support. Require the reviewed script to confirm all three
// cuts. Never infer a transfer or copy all of the previous shot's props.
export function bindPlacedResult(plan,script,edits,props,result){
  for(let i=1;i<plan.clips.length-1;i++){
    const trio=plan.clips.slice(i-1,i+2),[a,b,c]=trio
    if(!b.speaker || !['开口说话','说话','开口','说'].some(v=>b.action===b.speaker+v) ||
       b.mode!=='on_screen' || !/^这(?:个|件|朵|份|只|枚|张|本|枝|支|块|盏)(?:就)?(?:留给|送给|给)你[。！!]?$/u.test(b.dialogue) ||
       !b.spatial?.sceneId || !b.sceneLine || trio.some(r=>edits[r.id] || r.spatial?.lock ||
         !['ref_video','multi_ref'].includes(r.modality) || r.sourceShotId || r.sceneLine!==b.sceneLine ||
         r.spatial?.sceneId!==b.spatial.sceneId || list(r.eventIds).length!==1 || negated.test(r.action) ||
         /闪回|次日|特写脸|只拍|仅见|跳切|想象|准备|打算|假装/u.test(r.action)))continue
    const blocks=script.scene_blocks.filter(s=>trio.every(r=>list(s.event_ids).includes(r.eventIds[0])))
    if(blocks.length!==1 || blocks[0].scene_id!==b.spatial.sceneId)continue
    const block=blocks[0],rows=list(block.action_and_dialogue)
    const hits=rows.flatMap((r,j)=>r.type==='dialogue' && r.speaker===b.speaker && r.line===b.dialogue?[j]:[])
    const anchored=(r,x)=>r?.type==='action' && typeof r.content==='string' && r.content.replace(/[。！!]$/u,'')===x.action
    if(hits.length!==1 || !anchored(rows[hits[0]-1],a) || !anchored(rows[hits[0]+1],c))continue
    const origin=a.action.startsWith(b.speaker) && a.action.slice(b.speaker.length).match(/^(?:把|将)(.{2,16}?)(?:留在|挂在|放在|搁在)(.{2,16})$/u)
    if(!origin)continue
    const on=c.action.match(/(?:看着|望着|看向|盯着|注视)(.{2,12}?)(?:上|旁|边沿|里面)的([\p{Script=Han}]{2,12})$/u)
    if(!on || !origin[2].startsWith(on[1]))continue
    const items=props.filter(p=>p.name?.includes(on[2]))
    const anchors=props.filter(p=>p.name && p.name.length>=2 && on[1].endsWith(p.name))
    if(items.length!==1 || anchors.length!==1 || items[0].name!==origin[1] || items[0]===anchors[0])continue
    const pair=[items[0],anchors[0]]
    if(pair.some(p=>!list(block.prop_ids).includes(p.id) || !a.bindings.some(r=>r.id===p.id) ||
      trio.some(s=>list(s.spatial.offscreenIds).includes(p.id))) || !c.bindings.some(r=>r.id===anchors[0].id))continue
    // A later confirmation can prove a previous placement across one
    // reaction cut. End custody at that placement, never on a dialogue cue.
    const item=items[0],actor=b.speaker,place=origin[2]
    const holder=list(plan.assets).filter(v=>v.kind==='character' && names(v).includes(actor))
    const eligible=r=>r && !edits[r.id] && !r.sourceShotId && r.sceneLine===b.sceneLine &&
      r.spatial?.sceneId===b.spatial.sceneId && !r.spatial.lock && !r.locked && !r.approved && !r.human_decision &&
      !r.propStates?.length && !r.prop_states?.length && !list(r.spatial.offscreenIds).includes(item.id) &&
      !list(result.get(r.id)).some(v=>v.id===item.id && (v.holder || v.release))
    const matches=r=>{
      const state=list(r?.visualState).filter(v=>v.id===item.id)
      return state.length===1 && state[0].holderId===holder[0]?.id && state[0].holder===actor &&
        state[0].visible && state[0].visibleQuantity!==0 && !(state[0].quantity>1)
    }
    const register=(shot,why)=>{
      const existing=result.get(shot.id)||[]
      if(existing.some(v=>v.id===item.id))return
      result.set(shot.id,[...existing,{id:item.id,holder:holder[0].id,release:true,block:block.scene_block_id,
        action:shot.action,confirmation:a.action,reason:why}])
    }
    if(!item.locked && !item.approved && holder.length===1 && trio.every(eligible) && matches(a) &&
      ['把','将'].some(pre=>a.action===actor+pre+item.name+'留在'+place) && !/手|怀里|身上|口袋|衣袋|掌心/u.test(place) &&
      !list(block.prop_states).some(v=>typeof v==='string' && v.includes(item.name) && /拿回|重新|仍持|不松|未松|握住|接过/u.test(v))){
      const first=plan.clips[i-3],reaction=plan.clips[i-2]
      const placement=first?.action?.slice(actor.length).replace(/^(?:轻轻|缓缓|小心地)/u,'')
      if(eligible(first) && eligible(reaction) && matches(first) && first.action.startsWith(actor) &&
         ['把','将'].some(pre=>['挂在','放在','搁在'].some(verb=>placement===pre+item.name+verb+place)) &&
         anchored(rows[hits[0]-3],first) && anchored(rows[hits[0]-2],reaction) &&
         [first,reaction].every(r=>list(r.eventIds).length===1 && block.event_ids.includes(r.eventIds[0])) &&
         /看着|望着|看向|注视|盯着/u.test(reaction.action) && !negated.test(reaction.action) &&
         !/拿|取|接过|接住|捏|触|握|抓|提起|收回|松开|松手|伸手|递|扶|托|闪回|次日|跳切/u.test(reaction.action) &&
         !reaction.action.includes(item.name) && !/交给|还给|塞给|推走|放下|带走|捧|抱|抢|夺|还在|依旧|仍然/u.test(reaction.action) && !list(reaction.visualState).some(v=>v.id===item.id)){
        register(first,'已审放置动作、相邻观察镜、同物原位确认及后镜回看一致，收幅结束持有，不重复演松手')
      }
    }
    for(const shot of [b,c]){
      const existing=result.get(shot.id)||[]
      const additions=pair.filter(p=>![...shot.bindings,...existing].some(r=>r.id===p.id ||
        r.parentId===p.id || list(r.componentIds).includes(p.id))).map(p=>({id:p.id,from:a.id,block:block.scene_block_id,
          action:a.action,reason:'同场放置、指示性对白和后镜原位物件由连续三行已审剧本印证'}))
      if(additions.length)result.set(shot.id,[...existing,...additions])
    }
  }
}
