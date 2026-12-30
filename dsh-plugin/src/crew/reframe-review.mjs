import {projectPoint,views} from '../production/scene-space.mjs'

const id=row=>row?.shot_id||row?.id
const unique=(rows,key)=>{
  const found=rows.filter(r=>id(r)===key)
  if(found.length===1)return found[0]
}

// A reframe changes the view, not the set. Show the reviewer the actual
// projections of markers for people omitted from the new shot's roster.
export function reframeReview(batch,shots,hadReframe=false){
  if(!Array.isArray(shots) || !Array.isArray(batch))return ''
  if(!hadReframe && !shots.some(s=>s?.spatial_lock?.cut_type==='reframe'))return ''
  const data=[],edges=[]
  for(const [i,shot] of shots.entries()){
    const lock=shot?.spatial_lock,prior=shots[i-1]
    if(!lock || !id(shot) || !shot.scene_id || prior?.scene_id!==shot.scene_id || !id(prior) ||
       !unique(shots,id(shot)) || !unique(shots,id(prior)))continue
    const source=unique(batch,id(shot)),before=unique(batch,id(prior))
    if(source?.scene_id!==shot.scene_id)continue
    if(before?.scene_id===shot.scene_id && batch.indexOf(source)===batch.indexOf(before)+1){
      const out=prior.spatial_lock?.match_out
      const exact=typeof out==='string' && !!out.trim() && out===lock.match_in
      edges.push([id(prior),id(shot),lock.cut_type,lock.cut_type==='match'?exact:null])
    }
    if(!Array.isArray(source.character_ids) || !lock.layout?.points ||
       !Array.isArray(prior.spatial_lock?.positions))continue
    const outside=[]
    for(const pos of prior.spatial_lock.positions){
      if(!pos?.character_id || source.character_ids.includes(pos.character_id))continue
      const point=lock.layout.points[pos.world_mark]
      const sides=views(lock).map(v=>projectPoint(point,v)?.side)
      if(sides.every(Boolean))outside.push([pos.character_id,pos.world_mark,sides])
    }
    if(outside.length)data.push([id(shot),outside])
  }
  const cuts=edges.length?'\n【本轮同场接点】前镜、本镜、本镜 cut_type、逐字相等。'+JSON.stringify(edges)+
    '。仅 match 要求本镜 match_in 逐字继承前镜 match_out，false 表示未满足。null 表示不适用。reframe 核实动作与空间衔接。仍须核对切法、越轴和实际动作。':''
  return cuts+(data.length?'前镜名单中本镜未要求入画者的原站位在本镜各视角的投影，按镜号、人物、地标、投影顺序列示。'+JSON.stringify(data)+
    '。投影只说明站位，不证明人在场或已离场。核实是否仍在场及遮挡，名单外在场者的站位须各视角均为 offscreen，不能自行增加出镜者、移走人物或改动对白。':'')

}

// Redesign may change framing, never locked speech. Both the preceding
// delivery and the immutable source must agree. Keep the raw reply intact.
export function retainRedesignLine(row,previous,batch){
  if(!id(row) || !row.scene_id || !Array.isArray(row.event_ids) || !row.event_ids.length ||
     typeof row.dialogue!=='string' || !Array.isArray(previous) || !Array.isArray(batch))return row
  const old=unique(previous,id(row)),source=unique(batch,id(row))
  if(!source?.dialogue || old?.dialogue!==source.dialogue || typeof source.dialogue!=='string' ||
     ![source,old].every(r=>r.scene_id===row.scene_id && JSON.stringify(r.event_ids)===JSON.stringify(row.event_ids)))return row
  const a=Array.from(row.dialogue),b=Array.from(source.dialogue)
  if(a.length!==b.length || a.length<8 || a.filter((c,i)=>c!==b[i]).length!==1)return row
  return {...row,dialogue:source.dialogue}
}

// Only pair explicitly named start/exit marks. A last-frame projection
// cannot establish who was visible at the start of the shot.
function framingOptions({marks,projected},positions){
  const exits=positions.filter(p=>p?.exit_evidence)
  if(exits.length!==1 || positions.length<2 ||
     positions.some(p=>!p?.character_id || !marks.includes(p.world_mark)) ||
     new Set(positions.map(p=>p.character_id)).size!==positions.length)return
  const exit=exits[0].world_mark
  const name=/^(.+?)(?:离场方向点|离场点|出画点)$/u.exec(exit)?.[1]
  if(!name)return
  const starts=marks.filter(m=>m===name+'起始点'||m===name+'起点')
  const stay=positions.filter(p=>p!==exits[0]).map(p=>p.world_mark)
  if(starts.length!==1 || stay.includes(exit) || stay.includes(starts[0]))return
  const visible=[starts[0],...stay].map(m=>marks.indexOf(m))
  const angles=projected.filter(([,sides])=>sides[marks.indexOf(exit)]==='offscreen' &&
    visible.every(i=>['left','center','right'].includes(sides[i]))).map(([h])=>h)
  return {start:starts[0],stay,exit,angles}
}

// A dismissal in the script may become a visible exit in the director's
// version. Show partial geometry only as point projections, never as proof
// that the person has left. Never edit the camera or the evidence here.
export function departureReview(batch,shots){
  if(!Array.isArray(batch) || !Array.isArray(shots))return ''
  const rows=[]
  for(const shot of shots){
    const source=id(shot) && unique(batch,id(shot))
    const lock=shot?.spatial_lock
    if(!source?.scene_id || source.scene_id!==shot.scene_id || !unique(shots,id(shot)) ||
       !/遣走|赶走|驱逐/u.test(source.action) || !/走出|离开|离场|跑出|退场/u.test(shot.action) ||
       !Array.isArray(lock?.positions) || !lock.positions.some(p=>p?.exit_evidence))continue
    const points=Object.entries(lock.layout?.points??{})
    const row={shot_id:id(shot)}
    if(points.length && points.length<=12 && views(lock).length===1 && !lock.view?.hidden &&
       points.every(([,xy])=>projectPoint(xy,lock.view))){
      const angles=[...new Set([lock.view.hfov,45,50,55,60,65,70,75,80,90])]
      row.marks=points.map(([key])=>key)
      row.current=lock.view.hfov
      row.projected=angles.map(h=>[h,points.map(([,xy])=>projectPoint(xy,{...lock.view,hfov:h})?.side)])
      row.framing=framingOptions(row,lock.positions)
    }
    rows.push(row)
  }
  return rows.length?'\n【本轮离场核对】'+JSON.stringify(rows)+
    '。遣走或驱逐是原文行为，不等于已出画。exit_evidence 从当前导演 action 逐字摘一段含离场动词的连续短语，不跨逗号、分号或句号；同步更新动作和证据。区分起始点和离场点，不得面朝自身所在点。若有 projected，按 marks 顺序列水平视角及地标投影，current 是实际视角；其他角度仅供核对，不证明身体完全出画。framing.angles 仅列保持现有观察点和朝向时，起点与留场点均在画内、离场点在画外的候选角度。先核对这些点是否对应真实调度，再决定取景。用 match_in 交代起幅，match_out 交代收幅，勿把离场后的点位当作起幅。人物补丁路径为 shots[i].spatial_lock.positions[j] 下的获准叶字段，调整视角用 shots[i].spatial_lock.view.hfov，不得整块替换 view。真实冲突仍须退回。':''
}
