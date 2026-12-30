// Only act on corroborated background text in a locked dispatch scene.
// The source, scene, visual evidence and local cast must agree. Re-ask
// the writer before planning, never mutate a locked actor or layout.
export function dispatchBackground(original,world,events){
  const rows=new Map()
  if(typeof original!=='string' || !Array.isArray(world.core_scenes))return rows
  for(const e of events){
    if(!e.scene_id || e.speech?.length || !e.source_quote || !Array.isArray(e.required_actions) ||
      !Array.isArray(e.required_visual_evidence) || !Array.isArray(e.required_characters))continue
    const scenes=world.core_scenes.filter(s=>(s.scene_id||s.id)===e.scene_id)
    if(scenes.length!==1 || !/派人|遣人|遣使|差人/u.test(scenes[0].name) ||
      !e.required_actions.some(s=>/(?:派人|遣人|遣使|差人)(?:接连|先后)?(?:前往|前去|去往)/u.test(s)))continue
    const local=[e.source_quote,...e.required_actions,...e.required_visual_evidence].join('。')
    if(/抵达|到达|已至|到场|会面|相见|见到|同处|同行|接到|同框|一同|迎接|当面|回应|答复|若|假如|未派|不曾/u.test(local))continue
    const candidates=[]
    for(const {name,character_id,id} of world.characters){
      if(!e.required_characters.includes(character_id||id) || !/^\p{Script=Han}{2,8}$/u.test(name) ||
        !e.source_quote.startsWith(name) || world.characters.some(c=>c.name!==name && c.name?.includes(name)))continue
      const m=/^((?:客居|旅居|暂居|居住在)(\p{Script=Han}{2,8}?))时[，,]/u.exec(e.source_quote.slice(name.length))
      if(!m || ![m[1],'在'+m[2],'居'+m[2]].some(place=>original.includes(name+place)))continue
      const background=name+m[1]
      if(!scenes[0].name.includes(background+'为叙述背景') ||
        !e.required_visual_evidence.some(t=>[background+'这一叙述背景',background+'为叙述背景'].includes(t)))continue
      candidates.push({name,background})
    }
    if(candidates.length===1)rows.set(e.event_id,candidates[0])
  }
  return rows
}
export function dispatchIssue(fact,text){
  if(!fact || !text.includes(fact.name))return
  const intent=/(?:派|差|遣)[^，,。；;]{1,12}(?:前往|前去|去往)(?:敦促|邀请|请|劝|催|敦请|迎请)/u.exec(text)
  if(text.replace(/[。.]$/u,'')===fact.background ||
    intent && text.indexOf(fact.name)>intent.index && !/见到|相见|会面|抵达|当面|随后|然后/u.test(text.slice(intent.index))){
    return '“'+fact.background+'”是叙述背景。此处仅写有据的遣使行动和目的，受邀者未证实与差遣者同框。背景保留在场景说明，勿单列为现场动作；目的可用指向明确的代称，保留差遣者与使者的登记名，不能新增会面。'
  }
}

// An accepted event can name the person being summoned without showing
// them. Keep an exact script-to-event trace for the asset planner.
export function dispatchLines({original,bible,script}){
  const rows=new Map(),world=bible?.world_and_assets,events=bible?.visual_events
  if(script?.stage_review?.status!=='passed' || !Array.isArray(script.links) ||
    !Array.isArray(world?.characters) || !Array.isArray(events))return rows
  const lines=script.body.split(/\r?\n/u)
  for(const [id,fact] of dispatchBackground(original,world,events)){
    const matches=events.filter(e=>e.event_id===id),links=script.links.filter(l=>l.event_id===id)
    if(matches.length!==1 || links.length!==1)continue
    const [e]=matches,[link]=links,{from,to,source_ids:ids}=link
    if(!Number.isInteger(from) || !Number.isInteger(to) || from<3 || to>lines.length || to<from ||
      !Array.isArray(ids) || ids.length!==to-from+1 || new Set(ids).size!==ids.length ||
      script.links.some(l=>l!==link && (l.from<=to && l.to>=from || l.source_ids?.some(i=>ids.includes(i)))))continue
    const scene=world.core_scenes.find(s=>(s.scene_id||s.id)===e.scene_id)
    if(lines[from-2]!=='场景：'+scene.name || !/^第[一二三四五六七八九十百千\d]+场$/u.test(lines[from-3]))continue
    const cast=world.characters.filter(c=>e.required_characters.includes(c.character_id||c.id))
    const senders=cast.filter(c=>c.name!==fact.name && e.required_actions.some(t=>t.startsWith(c.name) &&
      /^(?:派人|遣人|遣使|差人)(?:接连|先后)?(?:前往|前去|去往)/u.test(t.slice(c.name.length))))
    if(senders.length!==1 || cast.length!==3 || new Set(cast.map(c=>c.name)).size!==3)continue
    const sender=senders[0].name,messenger=cast.find(c=>c.name!==sender && c.name!==fact.name)?.name
    const names=[sender,messenger,fact.name]
    if(names.some(n=>!/^\p{Script=Han}{2,8}$/u.test(n) || world.characters.filter(c=>
      [c.name,...(c.aliases||[])].some(a=>a && (a.includes(n) || n.includes(a)))).length!==1))continue
    for(let i=from;i<=to;i++){
      const text=lines[i-1],parts=text.split(fact.name)
      if(parts.length!==2 || !parts[0].startsWith(sender) || !/^(?:归|回|返回)(?:乡|郡|家|故里|故乡|本郡)[。.]?$/u.test(parts[1]))continue
      const prefix=parts[0].slice(sender.length)
      const hope=/^(?:任\p{Script=Han}{1,8}[，,])?(?:盼|盼望|希望|期盼)$/u.test(prefix)
      const pair=prefix.split(messenger)
      const summon=pair.length===2 && /^(?:先后|接连)?(?:派|遣|差遣|派遣)$/u.test(pair[0]) &&
        /^(?:前往|前去|去往)[，,]?(?:敦促|邀请|请|劝|催|敦请|迎请)$/u.test(pair[1])
      if(hope || summon)rows.set(i,{text,scene:from-2,event:ids[i-from],sender,name:fact.name,messenger:summon?messenger:null})
    }
  }
  return rows
}

// Only remove name-based references. Explicit direction and independently
// reviewed continuity decisions always take precedence.
export function dispatchBindings(rows,source,clips,edits,continuity){
  if(!rows?.size || source.shots.length || source.intent.locks.camera)return continuity
  const merged=new Map(continuity)
  for(const c of clips){
    const row=rows.get(c.actionLine)
    if(!row || edits[c.id] || c.spatial.lock || c.spatial.camera || c.refs?.length || c.speaker ||
      c.sceneLine!==row.scene || c.action!==row.text.replace(/[。.]$/u,'') ||
      !c.eventIds.includes(row.event) || c.continuingActor || c.family)continue
    const events=source.events.filter(e=>c.eventIds.includes(e.id))
    if(events.length!==c.eventIds.length || !events.every(e=>e.sceneLine===row.scene &&
      !e.direction && !e.dialogueIds.length && (e.id===row.event?
        e.text===row.text && e.line===c.actionLine:e.line===row.scene+1 && e.text.startsWith('场景：'))))continue
    const find=name=>{
      const people=source.characters.filter(a=>a.aliases.some(n=>n && (n.includes(name)||name.includes(n))))
      return people.length===1 && people[0].name===name?people[0].id:null
    }
    const id=find(row.name),visibleId=find(row.sender)
    if(!id || !visibleId || row.messenger && !find(row.messenger))continue
    const prior=merged.get(c.id)||[]
    if(prior.some(r=>r.id===id || r.visibleId===id || r.id===visibleId && r.mentionOnly))continue
    merged.set(c.id,[...prior,{id,visibleId,mentionOnly:true}])
  }
  return merged
}
