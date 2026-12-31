import {layoutErrors} from '../production/scene-space.mjs'

// Move a single valid, misplaced plan before layout references are resolved.
// Never choose between two plans or fill in a missing plan from context.
export function nestedLayout(row,batch,receipts){
  const lock=row?.spatial_lock,plan=row?.layout
  if(!open(row)||!open(lock)||!open(plan)||typeof lock!=='object'||Array.isArray(lock)||
    !row.shot_id||!row.scene_id||!Array.isArray(batch)||Object.hasOwn(lock,'layout')||
    Object.hasOwn(lock,'layout_ref')||Object.hasOwn(row,'layout_ref'))return row
  const matches=batch.filter(s=>s?.shot_id===row.shot_id)
  if(matches.length!==1||matches[0].scene_id!==row.scene_id||layoutErrors(plan).length)return row
  const {layout,...rest}=row
  receipts.push({shot:row.shot_id,from:'layout',field:'spatial_lock.layout'})
  return {...rest,spatial_lock:{...lock,layout}}
}

// Compact a mechanically split inventory before the independent director
// review. Distinct facings, shared coordinates or additional fields carry
// meaning and must remain visible to the reviewer as authored.
const open=x=>x && !x.approved && !x.locked && !x.human_decision && !x.field_decisions &&
  (!x.status || ['REVIEW','DRAFT'].includes(x.status))
const finite=v=>Number.isFinite(v) && Math.abs(v)<=1e5
function inventory(layout){
  if(!open(layout) || !Array.isArray(layout.furniture) || !layout.points)return layout
  const grouped=new Map(),occupied=new Set()
  for(const item of layout.furniture){
    if(!item || !['name','facing'].every(k=>typeof item[k]==='string' && item[k].trim()) ||
      Object.keys(item).some(k=>!['name','places','count','facing'].includes(k)) ||
      !Array.isArray(item.places) || !item.places.length || item.count!==item.places.length)return layout
    for(const id of item.places){
      if(typeof id!=='string'||!Object.hasOwn(layout.points,id))return layout
      const point=layout.points[id]
      if(!Array.isArray(point)||point.length!==2||!point.every(finite)||occupied.has(String(point)))return layout
      occupied.add(String(point))
    }
    const previous=grouped.get(item.name)
    if(!previous)grouped.set(item.name,item)
    else if(previous.facing!==item.facing)return layout
    else grouped.set(item.name,{...previous,count:previous.count+item.count,places:[...previous.places,...item.places]})
  }
  return grouped.size===layout.furniture.length?layout:{...layout,furniture:[...grouped.values()]}
}
export function planarDraft(row){
  const lock=row?.spatial_lock
  if(!open(row)||!open(lock))return row
  const layout=inventory(lock.layout)
  let view=lock.view
  if(open(view))for(const k of ['eye','target']){
    const p=view[k]
    if(Array.isArray(p) && p.length===3 && p[2]===0 && p.every(finite))view={...view,[k]:p.slice(0,2)}
  }
  if(view===lock.view && layout===lock.layout)return row
  return {...row,spatial_lock:{...lock,...(view && {view}),...(layout && {layout})}}
}

// Only a redundant prop row at a confirmed actor's mark may be omitted.
// Keep all actual reference bindings, action and handoff evidence unchanged.
export function actorPositions(row,batch,receipts){
  const lock=row?.spatial_lock,positions=lock?.positions
  if(!open(row)||!open(lock)||!Array.isArray(positions)||!positions.every(open)||
    !Array.isArray(batch)||!Array.isArray(lock.reference_ids))return row
  const matches=batch.filter(s=>s?.shot_id===row.shot_id)
  if(matches.length!==1)return row
  const {prop_ids:props,character_ids:cast,visual_specs:specs}=matches[0]
  if(![cast,props,specs].every(Array.isArray)||!cast.length||positions.length!==cast.length+1||
    new Set(cast).size!==cast.length||cast.some(id=>props.includes(id)||positions.filter(p=>p.character_id===id).length!==1))return row
  const extra=positions.find(p=>!cast.includes(p.character_id)),id=extra?.character_id
  if(!id||!props.includes(id)||!lock.reference_ids.includes(id)||!extra.world_mark||
    specs.filter(v=>v.id===id).length!==1||!specs.some(v=>v.id===id&&v.kind==='prop')||
    extra.move_evidence||extra.exit_evidence||extra.action||extra.handoff)return row
  const actors=positions.filter(p=>p!==extra)
  const same=actors.filter(p=>p.world_mark===extra.world_mark)
  if(same.length!==1||!Object.hasOwn(lock.layout?.points||{},extra.world_mark)||
    extra.screen_side && !['auto',same[0].screen_side].includes(extra.screen_side))return row
  receipts.push({shot:row.shot_id,field:'positions',reference:id,mark:extra.world_mark,actor:same[0].character_id,original:extra})
  return {...row,spatial_lock:{...lock,positions:actors}}
}

// Match a missing standing-mark suffix only against one registered point
// corroborated by the same actor in an adjacent shot of the same scene.
export function standingMarks(shots,receipts,batch=[]){
  return shots.map((row,i)=>{
    const lock=row?.spatial_lock,points=lock?.layout?.points
    if(!open(row)||!open(lock)||!open(lock.layout)||!row.scene_id||!points||!Array.isArray(lock.positions)||
      /走|移步|挪|迈|换位|离开|离场|起身|退后|上前|出画/u.test(row.action))return row
    let changed=false
    const positions=lock.positions.map(p=>{
      const mark=p?.world_mark
      if(!open(p)||!p.character_id||p.move_evidence||p.exit_evidence||typeof mark!=='string'||
        !/^.{1,24}站位点?$/u.test(mark)||Object.hasOwn(points,mark))return p
      let name=mark.endsWith('点')?mark.slice(0,-1):mark+'点'
      const prior=shots[i-1],prev=prior?.spatial_lock
      const priorPos=Array.isArray(prev?.positions)?prev.positions.filter(a=>a?.character_id===p.character_id):[]
      const last=priorPos.length===1?priorPos[0]:null
      const fact=batch.find(s=>s?.shot_id===row.shot_id)
      const actor=fact?.visual_specs?.find(v=>v?.kind==='character' && v.id===p.character_id)
      if(actor?.name && mark===actor.name+'站位' && prior?.scene_id===row.scene_id && last && !last.exit_evidence &&
        !/走|移步|换位|离开|离场|出画|转场|闪回/u.test(fact.action) &&
        !Object.hasOwn(points,name) && Object.keys(points).filter(k=>k.startsWith(actor.name) && /站位点?$/u.test(k)).length===1 &&
        last.world_mark?.startsWith(actor.name) && /站位点?$/u.test(last.world_mark) &&
        JSON.stringify(prev.layout?.points?.[last.world_mark])===JSON.stringify(points[last.world_mark]))name=last.world_mark
      if(!Object.hasOwn(points,name)||!Array.isArray(points[name])||points[name].length!==2||
        !points[name].every(finite)||lock.positions.some(v=>v?.world_mark===name))return p
      const neighbors=[shots[i-1],shots[i+1]].filter(s=>s?.scene_id===row.scene_id)
        .flatMap(s=>Array.isArray(s.spatial_lock?.positions)?s.spatial_lock.positions.filter(q=>q?.character_id===p.character_id):[])
      if(!neighbors.length || neighbors.some(q=>q.world_mark!==name && q.world_mark!==mark || q.move_evidence && q!==last || q.exit_evidence) || !neighbors.some(q=>q.world_mark===name))return p
      changed=true
      receipts.push({shot:row.shot_id,field:'world_mark',actor:p.character_id,original:mark,mark:name})
      return {...p,world_mark:name}
    })
    return changed?{...row,spatial_lock:{...lock,positions}}:row
  })
}
