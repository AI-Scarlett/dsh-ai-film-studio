import {exitSupported} from '../production/blocking-evidence.mjs'

// A cutaway can separate two views of one person carrying the same item.
// Use only explicit, attributed grips. Do not infer a hand from screen side.
const list=v=>Array.isArray(v)?v:[]
const keyOf=g=>JSON.stringify([g.actor,g.item])
const uncertain=/未|没|不|无须|无需|避免|禁止|别|假如|如果|可能|正要|准备|打算|试图|想要|是否|[?？]|机位|摄影机|镜头|目光|视线|台词|说道/u
const clauses=text=>String(text||'').replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"|‘[^’]*’|〈[^〉]*〉|《[^》]*》/gu,'。')
  .split(/[，,；;。！!\n]/u).map(c=>c.trim()).filter(c=>c&&!uncertain.test(c))

// A shortened name is usable only if its suffix belongs to exactly one actor.
function roster(cast){
  const ids=new Map()
  for(const c of list(cast)){
    const actor=c?.id||c?.character_id
    if(!actor)continue
    for(const label of [c.name,...list(c.aliases)]){
      if(typeof label!=='string')continue
      for(let n=2;n<=Math.min(8,label.length);n++){
        const name=label.slice(-n)
        ids.set(name,ids.has(name)&&ids.get(name)!==actor?null:actor)
      }
    }
  }
  return ids
}
function grips(parts,people,ids){
  const groups=new Map()
  for(const clause of parts){
    if(/画外|随后|再将|才将/u.test(clause))continue
    const direct=clause.match(/^([\p{Script=Han}]{2,8}?)([左右])手(始终|持续|一直|依旧|仍然|仍)?(?:拎|提|握|拿|持有?)(?:着|住)?(?:原有的?)?([\p{Script=Han}]{2,8})$/u)
    const reverse=clause.match(/^([\p{Script=Han}]{2,8}?)(仍然|仍|依旧|一直|始终|持续)?由([\p{Script=Han}]{2,8}?)([左右])手(?:拎|提|握|拿|持有?)(?:住|着|在.*)?$/u)
    if(!direct && !reverse)continue
    const [,name,hand,carry,item]=reverse?[null,reverse[3],reverse[4],reverse[2],reverse[1]]:direct
    const actor=ids.get(name)
    if(!actor || !people.some(p=>p?.character_id===actor && p.screen_side && p.screen_side!=='offscreen'))continue
    const grip={actor,name,hand,item,carry},key=keyOf(grip)
    if(!groups.has(key))groups.set(key,[])
    groups.get(key).push(grip)
  }
  return groups
}

const change=/换手|交接|(?:改用|换到|移到|转到)(?:另一只|左|右)手|松手|放下|接过|转交|递给|交给|交还|递还/u
const shared=/双手|两手|左右手|共同(?:拎|提|握|拿|持)|(?:两|二|2)[个件把只支本张条]/u
function mentions(text,item){
  const at=text.indexOf(item)
  return at>=0 && !/^[包袋盒箱套]/u.test(text.slice(at+item.length))
}
function subjects(part,ids){
  const actors=new Set()
  for(const [label,actor] of ids)if(part.includes(label))actors.add(actor)
  return actors
}
// Resolve against a single snapshot. Merely appearing in the same frame
// does not prove that someone put down their prop.
function transitions(parts,ids,known){
  const changed=new Map()
  for(const part of parts){
    if(!change.test(part)&&!shared.test(part))continue
    const actors=subjects(part,ids)
    const matching=[...known.values()].filter(g=>mentions(part,g.item))
    if(!matching.length){
      // "大娘换手" can refer to her only known prop, whereas
      // "大娘把雨伞换到左手" must not release her basket.
      const bare=part.match(/^([\p{Script=Han}]{2,8}?)(?:换手|松手|交接|换到[左右]手)$/u)
      if(!bare)continue
      const held=[...known.values()].filter(g=>g.actor===ids.get(bare[1]))
      if(held.length===1)matching.push(held[0])
    }
    const side=part.match(/(?:改用|换到|移到|转到)([左右])手/u)?.[1]
    const receives=/接过/u.test(part)
    const other=matching.filter(g=>!actors.has(g.actor))
    for(const g of matching){
      const named=actors.has(g.actor)
      if(!named && !(receives && other.length===1) && (actors.size || matching.length!==1))continue
      // Only an explicit destination may be re-established in this shot.
      changed.set(keyOf(g),receives && named ? 'received' : side)
    }
  }
  return changed
}
export function gripConflicts(shots,cast){
  const problems=[],recent=new Map(),ids=roster(cast)
  for(const [index,row] of list(shots).entries()){
    if(!row?.shot_id || !row.scene_id){recent.clear();continue}
    const actions=clauses(row.action),parts=clauses(row.prop_handoff),all=[...actions,...parts]
    if(all.some(c=>/另一(?:天|日)|次日|翌日|多年后|闪回/u.test(c)))recent.clear()
    for(const [key,v] of recent)if(index-v.index>8)recent.delete(key)
    const people=list(row.spatial_lock?.positions)
    const groups=grips(parts,people,ids)
    const known=new Map([...recent.values()].map(g=>[keyOf(g),g]))
    for(const [key,group] of groups)known.set(key,group[0])
    const changed=transitions(all,ids,known),gone=new Set(people.filter(p=>exitSupported(row,p,cast)).map(p=>p.character_id))
    for(const [key,v] of recent)if(changed.has(keyOf(v))||gone.has(v.actor))recent.delete(key)
    for(const [itemKey,group] of groups){
      const grip=group.find(g=>g.carry)||group[0]
      if(gone.has(grip.actor))continue
      if(changed.has(itemKey)){
        const target=changed.get(itemKey)
        if(group.some(g=>g.hand!==grip.hand) || (target!=='received' && target!==grip.hand))continue
      }
      const key=JSON.stringify([row.scene_id,grip.actor,grip.item])
      const prior=recent.get(key)
      const report=(previousId,message)=>problems.push({shotId:row.shot_id,previousId,field:'prop_handoff',message})
      if(group.some(g=>g.hand!==grip.hand)){
        if(group.some(g=>g.carry && g.hand!==grip.hand)){
          report(row.shot_id,row.shot_id+' '+grip.name+'的'+grip.item+'在同镜分别写为左手和右手持续持有。核对原文是否双手共持、分持两件或发生交接，不补造换手。')
        }
        recent.delete(key)
        continue
      }
      if(prior && prior.hand!==grip.hand && grip.carry){
        report(prior.id,row.shot_id+' '+grip.name+'的'+grip.item+'写为'+grip.hand+'手持续持有，与'+prior.id+'的'+prior.hand+'手持物记录冲突。核对原文和交接，不补造换手。')
      }
      recent.set(key,{...grip,index,id:row.shot_id})
    }
  }
  return problems
}

// A planned result ("把…留在…") can follow a completed action across a
// reaction shot. Link by an explicit object and performer, not by proximity.
const pickup=/拿起|拾起|接过|接住|取下|摘下|取回|抓住|扶住|握住|重新接|再次取|换手/u
const release=/(?:松手|松开(?:了)?(?:手指|手|指尖)|放开手)(?!后已|之前|前|时机)/u
function placementOf(text){
  for(const c of clauses(text)){
    const m=c.match(/([\p{Script=Han}]{1,8}?)(?:轻轻|缓缓|慢慢)?(?:把|将)([\p{Script=Han}]{2,12}?)(?:轻轻|缓缓|慢慢)?(挂在|挂到|挂上|放在|放到|放上|搁在|摆在|留在)([\p{Script=Han}]{2,16})$/u)
    if(m)return {actor:m[1],item:m[2],verb:m[3],place:m[4]}
  }
}
export function releaseConflicts(shots,original){
  const settled=new Map(),issues=[]
  let scene
  for(const [i,row] of list(shots).entries()){
    const fact=original.get(row?.shot_id)
    const source=fact?.action || row?.action
    const parts=clauses(row?.action).concat(clauses(row?.prop_handoff))
    if(!row?.scene_id || scene!==row.scene_id || row.discontinuity_reason ||
      /次日|翌日|闪回|多年后|转场|回放/u.test([source,...parts].join(' ')))settled.clear()
    scene=row?.scene_id
    if(!scene)continue
    for(const [item,prev] of settled){
      if(i-prev.i>8 || [...parts,...clauses(source)].some(c=>c.includes(item) && pickup.test(c)))settled.delete(item)
    }
    const move=placementOf(source) || (!fact && placementOf(row.prop_handoff))
    if(!move || !parts.some(c=>{
      if(!release.test(c) || /已(?:经)?(?:松|放开)|此前|上镜|前镜|仍保持|原先|之后|^松手后/u.test(c))return false
      const prefix=c.split(release)[0]
      return !prefix || prefix.includes(move.actor) || prefix.includes(move.item) ||
        /^(?:手指|指尖|[左右]手|确认|挂稳|放稳|挂好|随即|随后|轻轻|缓缓|慢慢|便|再|又|再次|才|并|后|时)+$/u.test(prefix)
    }))continue
    const prev=settled.get(move.item)
    if(prev && prev.actor===move.actor && prev.place===move.place && move.verb==='留在' &&
       !clauses(source).some(c=>release.test(c)||pickup.test(c))){
      if(fact)issues.push(row.shot_id+' '+prev.id+' 已将'+move.item+'放稳并松手。本镜仅延续留在原位的结果，核对 action、prop_handoff 与收幅，不能重复松手或补造重新拿起。')
    }else if(move.verb!=='留在')settled.set(move.item,{...move,i,id:row.shot_id})
  }
  return issues
}
