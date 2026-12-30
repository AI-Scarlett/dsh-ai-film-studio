// A silent action can be split mid-sentence. Resume only a demonstrated
// physical action, never all the assets of the preceding shot.
const only=rows=>Array.isArray(rows) && rows.length===1?rows[0]:undefined
const bare=t=>String(t||'').trim().replace(/[。.]$/u,'')
const excluded=/空镜|画外|不入画|离场|未|不|无意|没有|拒绝|禁止|假如|如果|似乎|准备|打算|想要|可能|假装|试图|想象|画中|照片|[“”「」『』"。；;！？?]/u
const start=/(?:送|放|纳|塞|含|投)(?:入|进)(?:口中|嘴里)$/u
const finish=/^(?:(?:随后|接着|然后|随即|再)?(?:啮破|咬破|嚼碎|咬碎|咀嚼)(?:后|即|便|随即|再)?|随即|接着|然后|再)?(?:吐出|吐掉|咽下|吞下)$/u

// The first action after a scene heading can carry two source IDs. Only
// the matching heading is metadata. Never drop a second action or speaker.
function splitEvent(plan,p,c,block){
  if(only(c.eventIds))return only(p.eventIds)===c.eventIds[0]?c.eventIds[0]:undefined
  if(!Array.isArray(c.eventIds) || !Array.isArray(p.eventIds) || c.eventIds.length!==2 || p.eventIds.length!==2 ||
    !c.eventIds.every((id,i)=>p.eventIds[i]===id && block.event_ids?.includes(id)))return
  const [heading,key]=c.eventIds
  const h=only(plan.source.events.filter(e=>e.id===heading))
  if(!h || h.post || h.dialogueIds?.length || !/^场景[:：]\S/u.test(h.text) || h.text.slice(3)!==block.scene_name ||
    h.sceneLine!==c.sceneLine || h.line+1!==c.actionLine || h.locationId!==block.scene_id ||
    only(plan.source.events.filter(e=>e.line===h.line))!==h)return
  return key
}

function workAndRest(p,c,block){
  const travel=only(p.staging?.timeline),beats=c.staging?.timeline
  const destination=/^(?:入|进入|走入|走进|来到|到达)(\p{Script=Han}{1,20})$/u.exec(travel?.cue)?.[1]
  if(travel?.kind!=='travel' || !destination || destination!==block.scene_name ||
    !Array.isArray(beats) || beats.length!==2 || excluded.test(c.action))return
  const [work,rest]=beats
  if(work?.kind!=='precision' || !/^[\p{Script=Han}]{2,8}$/u.test(work.cue) ||
    rest?.kind!=='posture' || !/^(?:躺下|坐下|卧下|靠坐)$/u.test(rest.cue))return
  const parts=c.action.match(/^([\p{Script=Han}]+)[，,](?:力倦|疲倦|疲惫|累了|累得|随后|然后)?(躺下|坐下|卧下|靠坐)(?:睡去|休息|歇息|入睡|歇脚)?$/u)
  if(parts && parts[1]===work.cue && parts[2]===rest.cue)return travel.cue
}

// A pronoun can resume a pair only within one split sentence, with
// independent confirmation of who takes whom away in the accepted event.
function carriedPair(p,c,block,handoff,actors,e,action){
  const pair=rows=>Array.isArray(rows) && rows.length===2 && rows[0]!==rows[1] && rows.every(Boolean)
  const ids=p.spatial.people
  const same=rows=>pair(rows) && ids.every(id=>rows.includes(id))
  if(!pair(ids) || !same(p.bindings.filter(a=>a.kind==='character').map(a=>a.id)) ||
    !same(block.visible_ids) || !same(block.characters) || block.scene_id!==e.locationId || !block.scene_block_id ||
    !Array.isArray(block.voice_only_ids) || block.voice_only_ids.length || block.prop_ids?.length ||
    !only(block.action_and_dialogue?.filter(r=>r.type==='action' && typeof r.content==='string' && !/画外|出画|空镜|不入画|特写/u.test(r.content) &&
      r.content.split('。')[0]===action)))return
  const people=ids.map(id=>only(actors.filter(a=>a.id===id)))
  if(people.some(a=>!a?.name || a.name.length<2 ||
    actors.some(b=>a!==b && (a.name===b.name || b.aliases?.includes(a.name)))))return
  const subject=only(people.filter(a=>p.action.startsWith(a.name)))
  const object=only(people.filter(a=>p.action.endsWith(a.name)))
  if(!subject || !object || subject===object ||
    !/^(?:以鼻)?(?:摄起|卷起|抱起|扶起|拉起|背起|搀起|扛起)$/u.test(p.action.slice(subject.name.length,-object.name.length)))return
  const link=only(handoff.links?.filter(l=>l.source_ids?.includes(e.id)))
  if(!link?.event_id || !Number.isInteger(link.from) || !Number.isInteger(link.to) || link.from>e.line || link.to<e.line)return
  const event=only(handoff.events?.filter(v=>v.event_id===link.event_id))
  const world=people.map(a=>only(handoff.world?.characters?.filter(w=>w.name===a.name))?.character_id)
  if(!pair(world) || !pair(event?.required_characters) || !world.every(id=>event.required_characters.includes(id)) ||
    event.speech?.length || event.required_props?.length || !Array.isArray(event.required_actions))return
  const names=[subject.name]
  const short=subject.name.replace(/^群(?=.)/u,'')
  if(short!==subject.name && !actors.some(a=>a!==subject && (a.name===short || a.aliases?.includes(short))))
    names.push(short)
  if(!event.required_actions.some(t=>names.some(n=>t===n+'带'+object.name+'离开')))return
  return ids.map(id=>({id,action:c.action,line:e.line,block:block.scene_block_id,event:event.event_id,previous:p.id,
    reason:'同句携人离开，前镜、编剧出镜与事件双方一致'}))
}

// The second half of a travel sentence may name the person being taken
// and the destination, omitting the subject. Keep the two rosters distinct.
function travelingPair(p,c,block,handoff,actors,e,action){
  const ids=shot=>shot.bindings.filter(a=>a.kind==='character').map(a=>a.id)
  const pair=v=>Array.isArray(v) && v.length===2 && v[0] && v[1] && v[0]!==v[1]
  const same=(a,b)=>pair(a) && pair(b) && a.every(id=>b.includes(id))
  const prior=ids(p),next=ids(c)
  if(!same(prior,p.spatial.people) || !same(next,c.spatial.people) || !same(prior,block.visible_ids) ||
    !same(prior,block.characters) || !block.scene_block_id || block.scene_id!==e.locationId ||
    !Array.isArray(block.voice_only_ids) || block.voice_only_ids.length ||
    c.bindings.some(b=>!['scene','character'].includes(b.kind)) || c.visualState?.length ||
    p.bindings.some(b=>!['scene','character','prop'].includes(b.kind)) ||
    c.family || p.family || c.continuingActor || p.continuingActor)return
  const travel=only(c.staging?.timeline)
  const line=only(block.action_and_dialogue)
  if(travel?.kind!=='travel' || travel.cue!==c.action || line?.type!=='action' || bare(line.content)!==action)return
  const actor=id=>only(actors.filter(a=>a.id===id))
  const leader=actor(only(prior.filter(id=>!next.includes(id))))
  const traveler=actor(only(prior.filter(id=>next.includes(id))))
  const receiver=actor(only(next.filter(id=>!prior.includes(id))))
  if([leader,traveler,receiver].some(a=>!a?.name || a.name.length<2 ||
    actors.some(b=>b!==a && (b.name===a.name || b.aliases?.includes(a.name)))))return
  const who=leader.name,person=traveler.name,dest=receiver.name
  if(!p.action.startsWith(who) || !p.action.includes(person) || p.action.includes(dest) ||
    !['送往','带往','押往','前往'].some(v=>c.action==='带'+person+v+dest+'处') ||
    !bare(block.beat_result).endsWith('往'+dest+'处') || excluded.test(bare(block.beat_result)))return
  const link=only(handoff.links?.filter(l=>l.source_ids?.includes(e.id)))
  if(!link?.event_id || link.from!==e.line || link.to!==e.line || only(link.source_ids)!==e.id)return
  const v=only(handoff.events?.filter(t=>t.event_id===link.event_id))
  const world=[who,person].map(n=>only(handoff.world?.characters?.filter(t=>t.name===n))?.character_id)
  if(!Array.isArray(v?.required_actions))return
  const movement=only(v.required_actions.filter(t=>typeof t==='string' && t.includes(dest)))
  if(!same(world,v?.required_characters) || v.speech?.length || !movement?.startsWith(who) ||
    !movement.includes(person) || !['往'+dest,'往'+dest+'处'].some(s=>bare(movement).endsWith(s)) ||
    excluded.test(bare(movement)))return
  const proof={line:e.line,block:block.scene_block_id,event:link.event_id,previous:p.id}
  const rows=[{...proof,id:leader.id,action:c.action,reason:'同句出行的同行者由已审出镜表和视觉事件共同确认'},
    {...proof,id:receiver.id,mentionOnly:true,visibleId:traveler.id,reason:'只指去向，没有抵达或接应的画面依据'}]
  const props=p.bindings.filter(a=>a.kind==='prop')
  if(!props.length && !v.required_props?.length && !block.prop_ids?.length && !p.visualState?.length)return rows
  // Never infer a prop's visibility solely from the previous shot.
  const prop=only(props),end=only(v.required_props),state=only(p.visualState)
  if(!prop?.name || !Array.isArray(handoff.world?.core_props) || only(block.prop_ids)!==prop.id || state?.id!==prop.id || state.visible!==true || !end ||
    only(handoff.world?.core_props?.filter(r=>r.name===prop.name))?.prop_id!==end)return
  const fixed=['系在','绑在','缚在','固定在'].map(verb=>verb+person+'身上')
  if(!fixed.some(t=>p.action===who+'将'+prop.name+t && String(only(block.prop_states)).split(/[。；]/u)[0]===prop.name+t &&
     String(v.end_state?.[end]).split(/[。；]/u)[0]===t))return
  rows.push({...proof,id:prop.id,action:p.action,reason:'同句随行物件在前镜可见，已审场景和事件末态均确认固定于同一人身上'})
  return rows
}

export function splitCast(plan,i,block,reading,edits,handoff,actors){
  const c=plan.clips[i],p=plan.clips[i-1]
  if(!handoff || !p || !Array.isArray(plan.source.events) || !c.masterId || p.masterId!==c.masterId || !c.sceneLine ||
    p.cutPlan?.part!==1 || c.cutPlan?.part!==2 ||
    excluded.test(p.action) || p.modality!==c.modality)return
  const journey=!excluded.test(c.action) && /^带\p{Script=Han}{2,8}(?:送往|带往|押往|前往)\p{Script=Han}{2,8}处$/u.test(c.action)
  if(!journey && (c.bindings.some(a=>a.kind!=='scene') || c.spatial?.people?.length))return
  const mouth=finish.test(c.action) && start.test(p.action)
  const arrival=mouth?undefined:workAndRest(p,c,block)
  const carry=!excluded.test(c.action) && !/画面|镜头|视野|出画|特写/u.test(c.action) && /^带[他她]离开\p{Script=Han}{0,12}$/u.test(c.action)
  if(!mouth && !arrival && !carry && !journey)return
  const key=splitEvent(plan,p,c,block)
  if(!key || !c.actionLine || plan.clips.some(x=>x!==c && x!==p && x.eventIds?.includes(key)))return
  const e=only(plan.source.events.filter(v=>v.id===key))
  const action=p.action+(carry||journey?'，':'')+c.action
  if(!e?.locationId || e.post || e.line!==c.actionLine || e.sceneLine!==c.sceneLine || bare(e.text)!==action ||
    e.dialogueIds?.length || reading.shots?.some(r=>r.line===e.line) || reading.turns?.some(r=>r.line===e.line))return
  for(const shot of [p,c]){
    if(shot.sourceShotId || shot.cutPlan.total!==2 || shot.actionLine!==e.line || shot.sceneLine!==e.sceneLine ||
      shot.mode!=='none' || shot.dialogue || shot.dialogueIds?.length || shot.speaker || shot.camera || shot.refs?.length ||
      edits[shot.id] || shot.spatial?.sceneId!==e.locationId || shot.spatial.camera || shot.spatial.lock ||
      shot.spatial.blocked || shot.spatial.offscreenIds?.length || mouth && !shot.staging?.timeline?.some(r=>r.kind==='mouth'))return
  }
  if(journey)return travelingPair(p,c,block,handoff,actors,e,action)
  if(carry)return carriedPair(p,c,block,handoff,actors,e,action)
  const id=only(p.spatial.people)
  if(!id || !block.scene_block_id || only(p.bindings.filter(a=>a.kind==='character'))?.id!==id || block.scene_id!==e.locationId ||
    only(block.characters)!==id || only(block.visible_ids)!==id || !Array.isArray(block.voice_only_ids) ||
    block.voice_only_ids.length || !only(block.action_and_dialogue?.filter(r=>r.type==='action' && bare(r.content)===action)))return
  const actor=only(actors.filter(a=>a.id===id))
  if(!actor?.name || actor.name.length<2 || !action.startsWith(actor.name) || /^(?:和|与|同|、|跟|们)/u.test(action.slice(actor.name.length)) ||
    actors.some(a=>a!==actor && [a.name,...(a.aliases||[])].some(n=>n && action.includes(n))))return
  if(arrival && p.action!==actor.name+arrival)return
  const link=only(handoff.links?.filter(l=>l.source_ids?.includes(key)))
  if(!link?.event_id || link.from!==e.line || link.to!==e.line || only(link.source_ids)!==key)return
  const event=only(handoff.events?.filter(v=>v.event_id===link.event_id))
  const who=only(handoff.world?.characters?.filter(a=>a.name===actor.name))
  if(!who?.character_id || only(event?.required_characters)!==who.character_id || event.speech?.length)return
  return [{id,action:c.action,line:e.line,block:block.scene_block_id,event:event.event_id,previous:p.id,
    reason:mouth?'同一原句的口部动作分镜，已审编剧与事件共同确认唯一出镜人':'同一原句的到达、劳作与休息分镜，已审编剧与事件共同确认唯一出镜人'}]
}
