// No shot ID: one filmed event, one original action line and one take.
// Setting, speech and post-production rows may share that take.
const list=x=>Array.isArray(x)?x:[]
const only=rows=>rows.length===1?rows[0]:undefined
const excluded=/画外|未入画|不在场|没有出现|空镜|照片|画像|画中|只闻|离场|离开画面|单人近景|特写|画面仅|局部|假如|仿佛|想象|回忆中/u
const embrace=/母[子女](?:俩|两人)?[^。；]{0,46}(?:相拥|拥抱|抱在一起)/u
const contact=/(?:拦在|挡在|护在)(?:妈妈|母亲)(?:的)?(?:身前|面前|前面)|(?:贴在|靠在)(?:妈妈|母亲)(?:的)?(?:胸口|怀里)/u
const denied=/没能|没有|并未|不能|不愿|无法|拒绝|不再|未曾|准备|试图|想要|似乎|即将/u
const strip=t=>String(t||'').replace(/“[^”]*”|「[^」]*」|"[^"]*"/gu,'')
const familyAction=t=>!denied.test(t) && (embrace.test(t) || contact.test(t))

// A writer may use the confirmed parent's name in place of a kinship term.
// Keep the child, action and recipient in the same sentence. Do not accept
// another adult merely because they appear in the same scene.
function namedContact(action,child,names){
  const start=action.indexOf(child)
  if(start<0)return false
  const target=action.slice(start+child.length).match(/(?:拦在|挡在|护在)(?:(?:半跪|跪着|蹲着|站着|倒地)的)?([^，。；、]{1,24}?)(?:的)?(?:身前|面前|前面)/u)
  return target && names.includes(target[1])
}

export function plainFrames(source,clips){
  const frames=new Map()
  if(source.oii || source.episodes?.length || source.shots?.length)return frames
  const events=new Map(list(source.events).map(e=>[e.id,e])),seen=new Set()
  const repeated=new Set()
  for(const c of clips){
    if(c.sourceShotId)continue
    const event=only(list(c.eventIds).map(id=>events.get(id)).filter(e=>e && !e.post && !e.dialogueIds?.length && !/^场景[:：]/u.test(e.text)))
    if(!event || !event.line || c.actionLine && c.actionLine!==event.line)continue
    if(seen.has(event.line))repeated.add(event.line)
    seen.add(event.line)
    frames.set(c.id,event)
  }
  for(const [id,e] of frames)if(repeated.has(e.line))frames.delete(id)
  return frames
}

// The parent must have addressed this named child as their own in an
// adjacent turn, with a supporting action. Never infer kinship from sex.
export function familyEvidence(source,event){
  if(!event || event.dialogueIds?.length || event.post)return
  const action=strip(event?.action||event?.text)
  if(!familyAction(action) || excluded.test(action+' '+(event?.camera||'')))return
  const byId=new Map(list(source.dialogues).map(d=>[d.id,d]))
  const pairs=new Map()
  for(const [i,row] of source.events.entries()){
    const d=byId.get(only(list(row.dialogueIds)))
    const before=source.events[i-1]
    if(!d || d.mode!=='on_screen' || !before || before.dialogueIds?.length || before.sceneLine!==row.sceneLine ||
      !/妈妈(?:不|在|会|没|来|给|陪|抱|爱)/u.test(d.text) || !/儿子|女儿/u.test(before.text))continue
    const parent=source.characters.find(a=>a.id===d.characterId)
    const child=only(source.characters.filter(a=>a!==parent && d.text.startsWith(a.name) && before.text.includes(a.name) && action.includes(a.name)))
    if(!parent || !child || !before.text.includes(parent.name) || action.includes(parent.name) ||
      excluded.test(before.text) || denied.test(before.text) || source.characters.some(a=>a!==parent && a!==child && before.text.includes(a.name)))continue
    pairs.set(parent.id+'|'+child.id,{id:parent.id,child:child.name,line:before.line})
  }
  return only([...pairs.values()])
}

// A composition label alone never establishes identity. A parent can stay
// visible across a three-person beat only between the cited parent/child
// shot and its confirmed family action, with a matching writer placement.
function familyPlacement({clip,previous,next,block,actions,read,actors,cast,bound,id}){
  const pair=next?.family
  if(!pair || pair.id!==id || !pair.line || previous?.actionLine!==pair.line ||
    !clip.sceneLine || next.sceneLine!==clip.sceneLine || previous.sceneLine!==clip.sceneLine ||
    !/三角构图|三人同框|三人中景/u.test(clip.camera) || list(read.visible).length!==3 ||
    ![previous,next].every(c=>list(c.eventIds).some(k=>list(block.event_ids).includes(k))))return
  const people=actors.filter(a=>cast.get(a.id).some(n=>read.visible.includes(n)))
  const child=people.find(a=>cast.get(a.id).includes(pair.child))
  if(!child || people.length!==3 || !people.every(a=>a.id===id || bound.has(a.id)) ||
    ![id,child.id].every(k=>previous.bindings.some(b=>b.id===k || list(b.componentIds).includes(k))))return
  const third=people.find(a=>a.id!==id && a!==child)
  if(!third || !clip.action.includes(pair.child))return
  return only(actions.filter(t=>t.includes(clip.camera) && t.includes(pair.child) &&
    cast.get(third.id).some(n=>t.includes(n) && clip.action.includes(n)) &&
    /(?:在|向|靠近)母[子女](?:俩)?(?:身旁|身边|旁边|面前|身前)/u.test(t)))
}

export function plainCast({event,clip,script,read,actors,cast,bound,hidden,previous,next}){
  const block=only(script.scene_blocks.filter(b=>list(b.event_ids).includes(event.id)))
  const text=strip(clip.action)
  if(!block || excluded.test(text+' '+(clip.camera||'')) || denied.test(text) ||
    block.scene_id && event.locationId && /^L\d+$/u.test(block.scene_id) && block.scene_id!==event.locationId)return []
  const actions=list(block.action_and_dialogue).filter(a=>a.type==='action').flatMap(a=>strip(a.content).split(/[。；\n]/u))
    .filter(s=>s && !excluded.test(s) && !denied.test(s))
  const family=clip.family
  const changes=[]
  for(const {id} of actors){
    const names=cast.get(id)
    const banned=[...list(read.voiceOnly),...list(read.depicted)]
    if(bound.has(id) || hidden.has(id) || list(block.visible_ids).filter(v=>v===id).length!==1 || list(block.voice_only_ids).includes(id) ||
      banned.includes(id) || names.some(n=>banned.includes(n)) || list(read.visible).filter(n=>names.includes(n)).length!==1)continue
    const named=names.find(n=>text.includes(n) && event.text.includes(n))
    const active=s=>/牵住|伸手|站起|点头|微笑|抬手|转身|搂进|拥抱|走进|迎上|起身|跑向|蹲下/u.test(s)
    let evidence=named && active(text.slice(text.indexOf(named)+named.length).split(/[。，；]/u)[0]) &&
      actions.find(s=>s.startsWith(named) && active(s.slice(named.length).split(/[，,]/u)[0]))
    if(family?.id===id && familyAction(text)){
      evidence=actions.find(s=>s.includes(family.child) && contact.test(s) ||
        contact.test(text) && namedContact(s,family.child,names) ||
        names.some(n=>s.startsWith(n)) && /儿子|女儿/u.test(s) && /搂进|抱住|搂住|拥抱/u.test(s))
    }
    evidence ||= familyPlacement({clip,previous,next,block,actions,read,actors,cast,bound,id})
    if(evidence)changes.push({id,reason:'原稿动作行、联合读稿与编剧出镜一致',action:evidence,line:event.line,block:block.scene_block_id})
  }
  return changes
}
