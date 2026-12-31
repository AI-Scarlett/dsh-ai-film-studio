// An actor can pick something up from a named point without that point
// being a permanent neighbour in the fixed-slot graph.
import {isDeepStrictEqual as equal} from 'node:util'
import {layoutErrors} from '../production/scene-space.mjs'

const writable=x=>x && !x.approved && !x.locked && !x.field_decisions && !x.human_decision &&
  (!x.status || ['DRAFT','REVIEW'].includes(x.status))

function pickupSource(row,item,cast){
  if(!row.shot_id || row.character_ids?.length!==1 || typeof row.action!=='string')return false
  const actors=cast.filter(a=>(a?.character_id||a?.id)===row.character_ids[0])
  const actor=actors[0]?.name
  if(actors.length!==1 || !actor || cast.filter(a=>a?.name===actor).length!==1)return false
  const clause=row.action.trim().replace(/[。.]$/u,'')
  return clause.startsWith(actor) &&
    ['拿起','拾起','提起','端起'].some(verb=>['','左手','右手','用左手','用右手'].some(hand=>
      clause===actor+hand+verb+item))
}

// Called only after layout references have been expanded. Repair all
// copies together, or none. Keep the point, the object and its structure.
export function resolvePickupLinks(shots,batch,cast,receipts,history=[]){
  const changes=new Map()
  for(const scene of new Set(shots.map(s=>s?.scene_id).filter(Boolean))){
    const group=shots.filter(s=>s?.scene_id===scene)
    if(history.some(s=>s?.scene_id===scene && s.spatial_lock?.layout))continue
    const layout=group[0].spatial_lock?.layout,slot=layout?.slots?.[0]
    if(!Array.isArray(layout?.slots)||layout.slots.length!==1||!writable(slot)||
       typeof slot.adjacent!=='string'||slot.adjacent===slot.place||
       !Object.hasOwn(layout.points||{},slot.adjacent))continue
    const item=/^([\p{Script=Han}A-Za-z0-9]{1,18}?)(?:起放位|起始位|起点|初始位)$/u.exec(slot.adjacent)?.[1]
    if(!item || slot.item===item || !group.every(r=>{
      const lock=r.spatial_lock
      const plans=batch.filter(b=>b?.shot_id===r.shot_id)
      return r.shot_id && shots.filter(s=>s?.shot_id===r.shot_id).length===1 &&
        plans.length===1 && plans[0].scene_id===scene && !plans[0].spatial_lock &&
        writable(r) && writable(lock) && writable(lock.layout) && !lock.layout_ref && equal(lock.layout,layout)
    }))continue
    const sources=batch.filter(b=>group.some(r=>r.shot_id===b.shot_id) && pickupSource(b,item,cast))
    if(sources.length!==1)continue
    const {adjacent,...fixed}=slot
    const repaired={...layout,slots:[fixed]}
    if(layoutErrors(repaired).length)continue
    for(const row of group)changes.set(row,{...row,spatial_lock:{...row.spatial_lock,layout:structuredClone(repaired)}})
    receipts.push({scene,shots:group.map(r=>r.shot_id),place:slot.place,removed_adjacent:adjacent,
      pickup_shot:sources[0].shot_id,action:sources[0].action})
  }
  return changes.size?shots.map(r=>changes.get(r)||r):shots
}
