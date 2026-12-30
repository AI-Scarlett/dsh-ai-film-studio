// Only reverse an inferred name match. A missing cast entry on its own
// proves nothing. The reviewed writer, source line and locked visual event
// must independently support the same single visible actor.
const list=v=>Array.isArray(v)?v:[]
const only=v=>v.length===1?v[0]:undefined
const single=(v,id)=>Array.isArray(v) && v.length===1 && v[0]===id
const bare=s=>String(s||'').trim().replace(/[。.]$/u,'')
const absent=(text,name)=>typeof text==='string' && !/[“”「」『』"？?]|如果|假如|是否|或许|可能|据说|未必|不确定|待核/u.test(text) &&
  text.split(/[；;。\n]/u).some(t=>
  [name+'不在场',name+'未在场',name+'并不在场',name+'未出场'].includes(t.trim()))

// The last name in “leave A to visit someone in B” describes the
// destination. Require independent evidence before undoing a name match.
function outboundVisit(block,actor,host,action,visual){
  const route=/(?:前往|至|去往)([\p{Script=Han}]{2,8}?)的?途中(?:（[^（）]*未载）)?$/u.exec(block.scene_name)
  if(!route || actor.length<2)return false
  const place=route[1]
  const [start,end,...rest]=action.slice(actor.length,-host.length).split(/[，,]/u)
  if(rest.length || !/^离开[\p{Script=Han}]{2,8}$/u.test(start) || start.slice(2)===place ||
     !['前往'+place+'投','前往'+place+'投奔','前去投奔在'+place+'的'].includes(end))return false
  const travel=['前往'+place+'投'+host,'前往'+place+'投奔'+host]
  const result=bare(block.beat_result)
  const lines=list(block.action_and_dialogue)
  const actions=list(visual.required_actions)
  const shared=/相遇|会合|会面|同行|陪同|携手|并肩|同往|迎接|相迎|接应|抵达|到达|已经|赶来|未能|没有|假如|尚未|可能|不曾|[「」“”]/u
  if(!travel.some(t=>result.endsWith(t)) || result.split(host).length!==2 ||
      [result,action,...lines.map(a=>a.content),...actions].some(t=>typeof t!=='string' || shared.test(t)))return false
  if(!result.includes(actor) || !result.includes(start) || lines.some(a=>a.type!=='action'))return false
  const passage=only(lines.filter(a=>a.content.includes(host)))?.content
  if(!passage || passage.split(host).length!==2)return false
  if(bare(passage)!==action){
    // A reviewed block may describe departure with a pronoun after
    // naming its sole actor. Require the same origin and destination.
    const clauses=passage.split(/[；;。]/u)
    const n=clauses.findIndex(t=>t.includes(host))
    const subjects=[actor]
    if(n>0 && clauses[n-1].includes(actor))subjects.push('他','她')
    if(!subjects.some(person=>travel.some(move=>clauses[n]===person+start+'，踏上'+move+'的行程')))return false
  }
  const movement=only(actions.filter(t=>t.includes(host)))
  return !!movement && [...travel,'前去投奔'+host].some(t=>bare(movement)===t || bare(movement)===actor+t)
}

export function absentCast({clip:c,event:e,script,reading,handoff,actors}){
  if(!handoff || !c.spatial || !c.sceneLine || !e?.line || !single(c.eventIds,e.id) || e.sceneLine!==c.sceneLine ||
    e.line!==c.actionLine || e.locationId!==c.spatial?.sceneId || !e.locationId || c.spatial.lock ||
    c.spatial.blocked || c.spatial.offscreenIds?.length || c.refs?.length || c.continuingActor || c.family ||
    c.cutPlan || c.camera || c.spatial.camera || c.mode!=='none' || c.dialogue || c.speaker ||
    c.dialogueIds?.length || c.visualState?.length || c.bindings.some(b=>!['character','scene'].includes(b.kind)) ||
    list(reading.shots).some(r=>r.line===e.line) || list(reading.turns).some(r=>r.line===e.line))return
  const b=only(script.scene_blocks.filter(row=>list(row.event_ids).includes(e.id)))
  const present=only(list(b?.visible_ids))
  if(!present || !single(b.characters,present) || !Array.isArray(b.voice_only_ids) || b.voice_only_ids.length ||
    !b.scene_block_id || b.scene_id!==e.locationId || list(b.prop_ids).length)return
  const bound=c.bindings.filter(a=>a.kind==='character')
  if(bound.length!==2 || !bound.some(a=>a.id===present))return
  const id=only(bound.filter(a=>a.id!==present))?.id
  const actor=only(actors.filter(a=>a.id===present)),other=only(actors.filter(a=>a.id===id))
  if(!actor?.name || !other?.name || other.name.length<2 ||
    actors.some(a=>a!==other && [a.name,...list(a.aliases)].some(n=>n && (n.includes(other.name)||other.name.includes(n)))))return

  // A plan, thought or mention with a terminal object. Reject physical
  // interactions, added actions, quoted speech and uncertain absence.
  const action=bare(e.text)
  if(action!==bare(c.action) || !action.startsWith(actor.name) || !action.endsWith(other.name) ||
    action.split(other.name).length!==2 || /[“”「」『』"。；;]|同框|在场|入画|站在|走近|面对|递给|拉住|抓住|看向|望向|身旁|照片|画像|回忆|闪回/u.test(action))return
  const clause=action.slice(actor.name.length,-other.name.length).split(/[，,]/u).at(-1)
  const stated=absent(b.beat_result,other.name) && /^(?:提起|提及|谈及|念及|说起|(?:拟|打算|计划|准备|想要|意欲|欲)(?:顷覆|倾覆|对付|弹劾|罢免|陷害|举荐|寻找|拜访|请来))(?:[^，,]{1,14}的)?$/u.test(clause)
  const lines=list(b.action_and_dialogue).filter(a=>a.type==='action' && bare(a.content)===action)
  if(stated && lines.length!==1)return
  const link=only(list(handoff.links).filter(l=>list(l.source_ids).includes(e.id)))
  if(!link?.event_id || !(link.from<=e.line && link.to>=e.line))return
  const visual=only(list(handoff.events).filter(v=>v.event_id===link.event_id))
  const who=only(list(handoff.world?.characters).filter(a=>a.name===actor.name))
  if(!who?.character_id || !single(visual?.required_characters,who.character_id) ||
    list(visual.required_props).length || list(visual.speech).length)return
  if(!stated && !outboundVisit(b,actor.name,other.name,action,visual))return
  return {id,mentionOnly:true,visibleId:present,line:e.line,block:b.scene_block_id,event:link.event_id,
    reason:!stated?'出发投奔的对象仅指去向，出镜表与视觉事件共同确认唯一行路人':'原动作仅提及，编剧明确不在场，出镜表与视觉事件共同确认唯一行动者'}
}

// A possessive can identify a group without putting its owner in frame.
// Require agreement across the action, reviewed block and locked event.
// Never infer a group from a direction such as “望向他的左右”.
export function attendantCast({clip:c,event:e,script,reading,handoff,actors,events}){
  if(!handoff || !c.sceneLine || !e?.line || e.line!==c.actionLine || e.sceneLine!==c.sceneLine ||
    !e.locationId || e.locationId!==c.spatial?.sceneId || c.spatial.lock || c.spatial.blocked ||
    c.spatial.offscreenIds?.length || c.refs?.length || c.continuingActor || c.family || c.cutPlan ||
    c.camera || c.spatial.camera || c.mode!=='none' || c.dialogue || c.speaker || c.dialogueIds?.length ||
    c.visualState?.length || c.bindings.some(b=>!['character','scene'].includes(b.kind)) ||
    list(reading.shots).some(r=>r.line===e.line) || list(reading.turns).some(r=>r.line===e.line))return
  const action=bare(e.text)
  const match=/^([^，。；、]{1,24}?)(?:驱赶|驱逐|赶走|遣走)([^，。；、]{1,24})的(左右|随从|侍从|随员)(?:出门|离开|出去)?$/u.exec(action)
  if(!match || action!==bare(c.action))return
  const ids=c.eventIds
  if(ids.length===2){
    const heading=only(list(events).filter(r=>r.id===ids[0]))
    if(!heading || heading.line!==e.line-1 || heading.sceneLine!==c.sceneLine || heading.locationId!==e.locationId ||
      heading.post || heading.dialogueIds?.length || !/^场景[:：]/u.test(heading.text))return
  }else if(ids.length!==1)return
  if(ids.at(-1)!==e.id)return
  const b=only(script.scene_blocks.filter(row=>list(row.event_ids).some(id=>ids.includes(id))))
  if(!b?.scene_block_id || b.scene_id!==e.locationId || b.event_ids.length!==ids.length ||
    !ids.every((id,i)=>b.event_ids[i]===id) || !Array.isArray(b.voice_only_ids) || b.voice_only_ids.length ||
    list(b.prop_ids).length || bare(b.beat_result)!==action || list(b.action_and_dialogue).length!==1 ||
    b.action_and_dialogue[0]?.type!=='action' || bare(b.action_and_dialogue[0].content).split(/[；;]/u)[0]!==action)return
  const bound=c.bindings.filter(a=>a.kind==='character').map(a=>a.id)
  const visible=list(b.visible_ids)
  if(bound.length!==2 || visible.length!==2 || list(b.characters).length!==2 || !visible.every(id=>b.characters.includes(id)))return
  const byId=id=>only(actors.filter(a=>a.id===id))
  const actor=byId(only(bound.filter(id=>visible.includes(id))))
  const owner=byId(only(bound.filter(id=>!visible.includes(id))))
  const group=byId(only(visible.filter(id=>!bound.includes(id))))
  if(actor?.name!==match[1] || owner?.name!==match[2] || !group?.name ||
    ![owner.name+match[3],owner.name+'的'+match[3]].includes(group.name) ||
    [actor,owner,group].some(a=>actors.some(t=>t!==a && (t.name===a.name || list(t.aliases).includes(a.name)))))return
  const link=only(list(handoff.links).filter(l=>list(l.source_ids).includes(e.id)))
  if(!link?.event_id || link.from!==e.line || link.to!==e.line || !single(link.source_ids,e.id))return
  const visual=only(list(handoff.events).filter(v=>v.event_id===link.event_id))
  const world=[actor,group].map(a=>only(list(handoff.world?.characters).filter(t=>t.name===a.name))?.character_id)
  if(!visual || !world.every(Boolean) || world[0]===world[1] || list(visual.required_characters).length!==2 ||
    !world.every(id=>visual.required_characters.includes(id)) || list(visual.speech).length || list(visual.required_props).length ||
    ![action,actor.name+'随即'+action.slice(actor.name.length)].includes(bare(visual.description)))return
  const evidence={block:b.scene_block_id,event:link.event_id,line:e.line,reason:'原文动作、已审出镜表及视觉事件均指向具名随从，所属人仅在称谓中出现'}
  return [{...evidence,id:group.id},{...evidence,id:owner.id,mentionOnly:true,visibleId:group.id}]
}

// A destination in a travel clause can cause a third name match and an
// inferred layout. Require both independent rosters and the action itself.
// A reported death or the parent portion of a registered relative's name
// can cause a literal asset hit. Both reviewed rosters and actions must
// agree before withdrawing this one inferred binding.
function indirectName(c,e,script,handoff,actors,events,action){
  const ids=list(c.eventIds)
  if(ids.at(-1)!==e.id || ids.length>2)return
  if(ids.length===2){
    const heading=only(list(events).filter(x=>x.id===ids[0]))
    if(heading?.line!==e.line-1 || heading.locationId!==e.locationId || !/^场景[:：]/u.test(heading.text))return
  }
  const b=only(script.scene_blocks.filter(row=>list(row.event_ids).includes(e.id)))
  const link=only(list(handoff.links).filter(l=>list(l.source_ids).includes(e.id)))
  if(!b?.scene_block_id || b.scene_id!==e.locationId || !link?.event_id || link.from!==e.line ||
    !ids.every(x=>list(b.event_ids).includes(x)) || list(b.voice_only_ids).length)return
  const v=only(list(handoff.events).filter(t=>t.event_id===link.event_id))
  if(!v || list(v.speech).length)return
  const present=list(b.visible_ids),bound=c.bindings.filter(x=>x.kind==='character').map(x=>x.id)
  const same=(xs,ys)=>ys.length===list(xs).length && new Set(ys).size===ys.length && ys.every(y=>xs.includes(y))
  if(![1,2].includes(present.length) || bound.length!==present.length+1 || !same(c.spatial.people,bound) ||
    c.bindings.some(x=>x.kind==='layout'?!same(x.componentIds,bound):!['character','scene'].includes(x.kind)))return
  const id=only(bound.filter(x=>!present.includes(x)))
  if(!id || !present.every(x=>bound.includes(x)))return
  const [name,...names]=[id,...present].map(k=>only(actors.filter(a=>a.id===k))?.name)
  if([name,...names].some(n=>!n || n.length<2 || actors.filter(a=>[a.name,...list(a.aliases)].includes(n)).length!==1) ||
    !same(b.characters,names) && !same(b.characters,present))return
  const world=names.map(n=>only(list(handoff.world?.characters).filter(x=>x.name===n))?.character_id)
  if(!world.every(Boolean) || !same(v.required_characters,world))return
  const lines=list(b.action_and_dialogue)
  if(!lines.length || lines.some(t=>t?.type!=='action' || typeof t.content!=='string'))return
  const acts=list(v.required_actions).join('。'),scriptText=lines.map(t=>t.content).join('。')
  const texts=[action,acts,scriptText]
  if(texts.some(t=>/据说|或许|如果|未必|相见|遗像|遗体|尸身|回忆|梦见|闪回|现身|[“「？?]/u.test(t)))return
  if(names.length===1){
    const report='得知'+name+'已去世'
    if(!action.startsWith(names[0]) || !texts.every(t=>t.split(name).length===3 &&
      t.includes('探访'+name) && t.includes(report) && t.includes(names[0])))return
  }else{
    const child=only(names.filter(n=>[name+'之子',name+'之女',name+'的儿子',name+'的女儿'].includes(n)))
    const actor=names.find(n=>n!==child)
    if(!child || !actor || !action.startsWith(actor) || !texts.every(t=>!t.replaceAll(child,'').includes(name) &&
       ['署','任命','任用','举荐'].some(verb=>t.includes(actor+verb+child+'为'))))return
  }
  return {id,mentionOnly:true,visibleId:present[0],line:e.line,block:b.scene_block_id,event:link.event_id,
    reason:'原句仅在死讯或亲属称谓中指向该人，场次和视觉事件均未将其列为出镜者'}
}

export function destinationCast({clip:c,event:e,script,reading,handoff,actors,events}){
  if(!handoff || !e?.line || e.line!==c.actionLine || !e.sceneLine || e.sceneLine!==c.sceneLine ||
    !e.locationId || c.spatial?.sceneId!==e.locationId || c.spatial.lock || c.spatial.blocked ||
    c.spatial.offscreenIds?.length || c.refs?.length || c.continuingActor || c.family || c.cutPlan ||
    c.camera || c.spatial.camera || c.mode!=='none' || c.dialogue || c.speaker || c.dialogueIds?.length ||
    c.visualState?.length || list(reading.shots).some(r=>r.line===e.line) || list(reading.turns).some(r=>r.line===e.line))return
  const action=bare(c.action)
  if(action===bare(e.text) && /听闻|听说|得知|获悉|恢复与/u.test(action)){
    const reported=reportedRelation(c,e,script,handoff,actors,events)
    if(reported)return reported
  }
  if(action===bare(e.text) && /(?:探访.+已去世|(?:之[子女]|的儿子|的女儿)为)/u.test(action))
    return indirectName(c,e,script,handoff,actors,events,action)
  if(action===bare(e.text) && /(?:转告|告诉)/u.test(action) && /的(?:话|叮嘱|嘱咐|告诫|提醒)/u.test(action)){
    const block=only(script.scene_blocks.filter(row=>list(row.event_ids).includes(e.id)))
    return reportedAdvice(c,e,block,handoff,actors,events)
  }
  if(action!==bare(e.text) || !/[，,](?:带|送|押|护送)往[\p{Script=Han}]{2,8}处$/u.test(action) ||
    /未|不|没|将要|准备|打算|欲|假如|如果|已经|抵达|到达|[“”「」『』"。；;]/u.test(action))return
  const ids=list(c.eventIds)
  if(ids.at(-1)!==e.id || ids.length>2)return
  if(ids.length===2){
    const heading=only(list(events).filter(r=>r.id===ids[0]))
    if(!heading || heading.line!==e.line-1 || heading.sceneLine!==c.sceneLine || heading.locationId!==e.locationId ||
      heading.post || heading.dialogueIds?.length || !/^场景[:：]/u.test(heading.text))return
  }
  const b=only(script.scene_blocks.filter(row=>list(row.event_ids).some(id=>ids.includes(id))))
  if(!b?.scene_block_id || b.scene_id!==e.locationId || b.event_ids.length!==ids.length ||
    !ids.every((id,i)=>b.event_ids[i]===id) || !Array.isArray(b.voice_only_ids) || b.voice_only_ids.length ||
    list(b.prop_ids).length || list(b.action_and_dialogue).length!==1 || b.action_and_dialogue[0]?.type!=='action')return
  const bound=c.bindings.filter(r=>r.kind==='character').map(r=>r.id)
  const same=(a,ids)=>list(a).length===ids.length && ids.every(id=>a.includes(id))
  const visible=list(b.visible_ids)
  if(bound.length!==3 || new Set(bound).size!==3 || !same(c.spatial.people,bound) ||
    c.bindings.some(r=>r.kind==='layout'?!same(r.componentIds,bound):!['character','scene'].includes(r.kind)) ||
    visible.length!==2 || visible[0]===visible[1] || !same(b.characters,visible) || !visible.every(id=>bound.includes(id)))return
  const id=only(bound.filter(k=>!visible.includes(k)))
  const names=[id,...visible].map(k=>only(actors.filter(a=>a.id===k))?.name)
  if(names.some(name=>!name || name.length<2 || actors.filter(a=>[a.name,...list(a.aliases)].includes(name)).length!==1 ||
    action.split(name).length!==2))return
  const [dest,...present]=names
  const [start,end]=action.split(/[，,]/u)
  const result=String(b.beat_result || '').split(dest+'处')
  if(!['带往','送往','押往','护送往'].some(v=>end===v+dest+'处') || !present.every(n=>start.includes(n)) ||
    !present.some(n=>start.startsWith(n)) || result.length!==2 ||
    !/(?:带|送|押|前|护送)往$/u.test(result[0]) || result.some(t=>t.includes(dest)))return
  const parts=String(b.action_and_dialogue[0].content).split(/[。；;\n]/u).filter(Boolean)
  if(parts.filter(t=>t===action).length!==1 || parts.some(t=>t!==action && t.includes(dest)))return
  const link=only(list(handoff.links).filter(l=>list(l.source_ids).includes(e.id)))
  if(!link?.event_id || link.from!==e.line || link.to!==e.line || !single(link.source_ids,e.id))return
  const visual=only(list(handoff.events).filter(v=>v.event_id===link.event_id))
  const world=present.map(name=>only(list(handoff.world?.characters).filter(t=>t.name===name))?.character_id)
  if(!world.every(Boolean) || world[0]===world[1] || !same(visual?.required_characters,world) ||
    list(visual.speech).length || list(visual.required_props).length)return
  const travel=only(list(visual.required_actions).filter(t=>typeof t==='string' && t.includes(dest)))
  if(!travel || !present.every(n=>travel.includes(n)) || !['带往','送往','押往','护送往'].some(v=>bare(travel).endsWith(v+dest)))return
  return {id,mentionOnly:true,visibleId:visible[0],line:e.line,block:b.scene_block_id,event:link.event_id,
    reason:'原动作只指去向，已审出镜表和对应视觉事件均只登记同行两人'}
}

// A report can name the original speaker without bringing them on set.
// Only reverse a plain name match, with two independently reviewed rosters.
function reportedAdvice(c,e,b,handoff,actors,events){
  if(!single(c.eventIds,e.id) || !b?.scene_block_id || b.scene_id!==e.locationId ||
    !Array.isArray(b.voice_only_ids) || b.voice_only_ids.length || e.post || e.dialogueIds?.length ||
    e.ledgerCast || e.refs?.length || c.sourceShotId || !Array.isArray(c.bindings))return
  const visible=list(b.visible_ids)
  const same=(a,ids)=>list(a).length===ids.length && ids.every(id=>a.includes(id))
  if(visible.length!==2 || visible[0]===visible[1] || !same(b.characters,visible))return
  const ids=c.bindings.filter(r=>r.kind==='character').map(a=>a.id)
  if(ids.length!==3 || new Set(ids).size!==3 || !same(c.spatial.people,ids) || !visible.every(k=>ids.includes(k)) ||
    c.bindings.some(r=>r.kind==='layout'?!same(r.componentIds,ids):!['character','scene'].includes(r.kind)))return
  const id=only(ids.filter(k=>!visible.includes(k)))
  const names=[id,...visible].map(k=>only(actors.filter(a=>a.id===k))?.name)
  const action=bare(e.text)
  if(names.some(n=>!n || n.length<2 || action.split(n).length!==2 ||
    actors.filter(a=>[a.name,...list(a.aliases)].some(alias=>alias && (alias.includes(n)||n.includes(alias)))).length!==1))return
  const [original,...pair]=names
  const speaker=pair.findIndex(n=>action.startsWith(n))
  if(speaker<0)return
  const from=pair[speaker],to=pair[1-speaker]
  const words=reportedWords(action,from,to,original)
  if(!words)return
  const lines=list(b.action_and_dialogue)
  if(lines.length!==1 || lines[0]?.type!=='action')return
  const result=String(b.beat_result||'').split(/[。；;\n]/u).filter(t=>t.includes(original))
  if(result.length && (result.length!==1 || !result[0].startsWith(from) ||
    !['转述','如实转述'].some(verb=>['叮嘱','提醒','告诫','嘱咐'].some(noun=>
      result[0]===from+verb+original+'的'+noun))))return
  const clause=only(String(lines[0].content).split(/[。；;\n]/u).filter(t=>t.includes(original)))
  if(!clause || reportedWords(clause,from,to,original)!==words)return
  if(list(events).some(row=>row.sceneLine===e.sceneLine && row.id!==e.id && String(row.text).includes(original)))return
  const link=only(list(handoff.links).filter(l=>list(l.source_ids).includes(e.id)))
  if(!link?.event_id || !Number.isInteger(link.from) || !Number.isInteger(link.to) ||
    link.from>e.line || link.to<e.line || link.source_ids.filter(k=>k===e.id).length!==1)return
  const v=only(list(handoff.events).filter(row=>row.event_id===link.event_id))
  const world=names.map(name=>only(list(handoff.world?.characters).filter(a=>a.name===name))?.character_id)
  if(!world.every(Boolean) || new Set(world).size!==3 || !same(v?.required_characters,world.slice(1)) ||
    list(v.speech).length || list(v.required_props).length)return
  const proof=only(list(v.required_actions).filter(t=>typeof t==='string' && t.includes(original)))
  if(!proof || (![from+'说明'+words,from+'转述'+words].includes(bare(proof)) &&
    reportedWords(bare(proof),from,to,original)!==words))return
  return {id,mentionOnly:true,visibleId:visible[speaker],line:e.line,block:b.scene_block_id,event:link.event_id,
    reason:'剧本仅转述第三人先前所言，当前场次和视觉事件均只登记转述者与接收者'}
}

// Parse just the bounded report clause. Never strip arbitrary adverbs,
// negation or nearby actions when comparing the two reviewed records.
function reportedWords(text,from,to,original){
  if(!text.startsWith(from))return
  const rest=text.slice(from.length).replace(/^如实/u,'')
  const noun=/^(?:的(?:叮嘱|嘱咐|告诫|提醒)|(?:教|嘱咐|告诉)[他她]的话)$/u
  if(rest.startsWith('把'+original) && rest.endsWith(to)){
    const core=rest.slice(1+original.length,-to.length)
    const match=/(?:一一|原样|如实)?(?:告诉|转告)(?:了|给)?$/u.exec(core)
    if(match && noun.test(core.slice(0,match.index)))return original+core.slice(0,match.index)
  }
  const subject=rest.replace(/^(?:告诉|转告)(?:了|给)?/u,'')
  if(subject!==rest && subject.startsWith(to+original) && noun.test(subject.slice(to.length+original.length)))
    return subject.slice(to.length)
}

// A report followed by an order to reconcile names three people. The
// subject of the report is not a third participant in the conversation.
// Only undo an inferred binding when both signed rosters and both lines agree.
function reportedRelation(c,e,script,handoff,actors,events){
  const block=only(script.scene_blocks.filter(b=>list(b.event_ids).includes(e.id)))
  const visible=list(block?.visible_ids)
  const same=(a,b)=>Array.isArray(a) && a.length===b.length && new Set(a).size===b.length && b.every(id=>a.includes(id))
  if(!block?.scene_block_id || block.scene_id!==e.locationId || visible.length!==2 ||
     /在场|到场|在旁|出现|现身|同框|当面|走来|走入|站在|出面|在座|会面|商议/u.test(
       [block.beat_result,block.scene_name,...list(block.action_and_dialogue).map(r=>r?.content)].join(' ')) ||
     !same(block.characters,visible) || !same(block.voice_only_ids,[]) || list(block.prop_ids).length ||
     c.sourceShotId || !Array.isArray(c.bindings) || !Array.isArray(events))return
  const ids=c.bindings.filter(a=>a.kind==='character').map(a=>a.id)
  if(ids.length!==3 || !same(c.spatial.people,ids) || !visible.every(id=>ids.includes(id)) ||
     c.bindings.some(a=>a.kind==='layout'?!same(a.componentIds,ids):!['character','scene'].includes(a.kind)))return
  const id=only(ids.filter(k=>!visible.includes(k)))
  const rows=events.filter(r=>r.sceneLine===e.sceneLine)
  if(rows.length!==3 || !/^场景[：:]/u.test(rows[0].text) || !same(block.event_ids,rows.map(r=>r.id)) ||
     rows.some(r=>r.locationId!==e.locationId || r.post || r.ledgerCast || r.refs?.length || r.dialogueIds?.length) ||
     !c.eventIds?.includes(e.id) || c.eventIds.some(k=>k!==e.id && k!==rows[0].id))return
  const [,a,b]=rows
  const link=only(list(handoff.links).filter(l=>list(l.source_ids).some(k=>k===a.id || k===b.id)))
  if(!link?.event_id || link.from!==a.line || link.to!==b.line || !same(link.source_ids,[a.id,b.id]) ||
     link.source_ids[0]!==a.id || a.line+1!==b.line)return
  const v=only(list(handoff.events).filter(row=>row.event_id===link.event_id))
  const names=[id,...visible].map(k=>only(actors.filter(r=>r.id===k))?.name)
  if(names.some(n=>!n || n.length<2 || actors.filter(r=>[r.name,...list(r.aliases)].some(t=>t && (t.includes(n)||n.includes(t)))).length!==1))return
  const world=names.map(n=>only(list(handoff.world?.characters).filter(r=>r.name===n))?.character_id)
  if(!world.every(Boolean) || new Set(world).size!==3 || !same(v?.required_characters,world.slice(1)) ||
     !same(v.speech,[]) || !same(v.required_props,[]))return
  const [other,...pair]=names,heard=bare(a.text),order=bare(b.text)
  const who=pair.findIndex(n=>heard.startsWith(n))
  if(who<0)return
  const from=pair[who],to=pair[1-who]
  const news=heard.slice(from.length),command=order.slice(from.length)
  if(!order.startsWith(from) || !['听闻','听说','得知','获悉'].some(verb=>news.startsWith(verb+to)) ||
    !news.includes(other) || !['命','命令','要求','嘱咐'].some(verb=>command.startsWith(verb+to+'恢复与'+other)) ||
    !/^(?:的)?(?:君臣之好|关系|友谊|交情)$/u.test(command.split(other)[1]||'') ||
    [heard,order].some(t=>names.some(n=>t.split(n).length!==2) || /[，。；「“]|在场|到场|现身|面前|在旁/u.test(t)) ||
    !list(v.required_actions).some(t=>bare(t)===order) || !v.source_quote?.includes(command) ||
    !block.beat_result?.includes(heard) || !block.beat_result.includes(command))return
  return {id,mentionOnly:true,visibleId:visible[who],line:e.line,block:block.scene_block_id,event:v.event_id,
    reason:'听闻往事与恢复关系的命令提到第三人，两份已审名单只登记下令人和受命者'}
}
