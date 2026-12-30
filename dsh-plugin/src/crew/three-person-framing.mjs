import {validView,projectPoint} from '../production/scene-space.mjs'

// A candidate for the reviewer, never a camera edit. Keep the eye and all
// physical marks fixed. Only reason about three stationary, known anchors.
export function framingWindow(lock,people,registered){
  const {view,positions,reference_ids:refs,layout}=lock
  if(positions.length!==3 || ![1,2].includes(people.size) || !validView(view) || !Array.isArray(refs) ||
    lock.cuts?.length || Object.keys(view.hidden||{}).length || !layout?.points ||
    positions.some(p=>!p?.character_id || !registered?.has(p.character_id) || p.move_evidence ||
      !Object.hasOwn(layout.points,p.world_mark)) ||
    new Set(positions.map(p=>p.character_id)).size!==3)return ''
  const anchors=positions.map(({character_id:id,world_mark:key})=>({id,point:layout.points[key]}))
  const extra=anchors.filter(p=>!people.has(p.id))
  if(extra.length!==3-people.size || extra.some(p=>refs.includes(p.id)) ||
    anchors.some(p=>!(projectPoint(p.point,view)?.depth>1e-6)))return ''
  if(new Set(anchors.map(a=>a.point.join(','))).size!==3)return ''
  const keep=anchors.filter(p=>refs.includes(p.id))
  if(keep.length!==people.size)return ''
  const omit=extra
  const [a,b]=keep.map(p=>p.point),[x,y]=extra[0].point
  if(b){
    const dx=b[0]-a[0],dy=b[1]-a[1],len=dx*dx+dy*dy
    const along=(x-a[0])*dx+(y-a[1])*dy
    if(along>0 && along<len && Math.abs((x-a[0])*dy-(y-a[1])*dx)<=1e-9*len)
      return ' '+extra[0].id+' 位于两点之间，无遮挡时不能单靠调视角使两端同框而中点出画。核对是否确须同框和已有走位依据，不虚构遮挡或离场。'
  }
  // Bisect the two unit rays, not the world coordinates. This also works
  // across the ±180° boundary. Re-project rounded values before suggesting.
  const [ex,ey]=view.eye
  const unit=([x,y])=>{const d=Math.hypot(x-ex,y-ey);return [(x-ex)/d,(y-ey)/d]}
  const u=unit(a),v=unit(b||a),d=Math.hypot(a[0]-ex,a[1]-ey)/2
  const target=[ex+d*(u[0]+v[0]),ey+d*(u[1]+v[1])].map(n=>Number(n.toFixed(4)))
  const kept=keep.map(p=>p.id).join('、')
  const angles=Array.from({length:86},(_,i)=>i+15)
  angles.sort((a,b)=>Math.abs(a-view.hfov)-Math.abs(b-view.hfov))
  for(const hfov of angles){
    const camera={eye:view.eye,target,hfov}
    const visible=point=>{
      const p=projectPoint(point,camera)
      return p && p.depth>0 && Math.abs(p.u)<=.9
    }
    if(!keep.every(p=>visible(p.point)) || !omit.every(p=>{
      const q=projectPoint(p.point,camera)
      return q && (q.depth<=0 || Math.abs(q.u)>1.1)
    }))continue
    const lost=screenedObjects(layout,view,camera)
    if(lost)continue
    return ' 仅在原稿允许只拍'+kept+'时，保持 eye 和站位的投影候选 '+JSON.stringify({target,hfov})+
      '。逐项核对 spatial_lock.view、口型和相邻接点。观察点改变用 reframe 并写 transition_reason。不改角色或引用，全程核实画外者。'
  }
  return ''
}

function screenedObjects(layout,view,camera){
  const points=[]
  if(Array.isArray(layout.furniture))for(const f of layout.furniture)if(Array.isArray(f?.places))points.push(...f.places)
  if(Array.isArray(layout.slots))for(const s of layout.slots)points.push(s?.place)
  return points.some(k=>{
    const point=layout.points[k],before=projectPoint(point,view),after=projectPoint(point,camera)
    return !before || !after || before.side!==after.side
  })
}
