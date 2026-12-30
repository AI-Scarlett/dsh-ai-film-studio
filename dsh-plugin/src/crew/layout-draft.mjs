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
