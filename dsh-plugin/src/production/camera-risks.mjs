import {validView,projectPoint} from './scene-space.mjs'
// Advisory only. An eye line is a proxy, not a measurement of head rotation.
// Allow 30 degrees past profile before asking a human to check lip visibility.
const point=v=>Array.isArray(v) && v.length===2 && v.every(Number.isFinite)
const target=(points,key)=>typeof key==='string' && key.trim() && Object.hasOwn(points,key) && point(points[key])?points[key]:null
function bearing([x,y],[a,b]){
  if(Math.hypot(a-x,b-y)<1e-6)return
  return Math.atan2(b-y,a-x)
}
// Only a contradiction between an explicit front anchor and two matching
// world directions is actionable. A gaze alone is still advisory.
function stableAxis(lock,previous,actor,origin,toward){
  const prior=previous?.spatial_lock
  if(!prior || !lock.axis_id || prior.axis_id!==lock.axis_id || prior.camera_side!==lock.camera_side ||
     !['A','B'].includes(lock.camera_side) || lock.cut_type==='reestablish' ||
     !validView(prior.view) || prior.cuts?.length || !Array.isArray(prior.positions) || prior.positions.length!==1)return
  const before=prior.positions[0],points=prior.layout?.points
  if(!points || before?.character_id!==actor.character_id || before.world_mark!==actor.world_mark ||
     before.gaze_target!==actor.gaze_target || before.screen_side==='offscreen' ||
     String(before.facing||'').split(/[，,；;。]/u)[0].trim().replace(/^(?:面朝|面向|朝向|朝)\s*/u,'')!==actor.gaze_target ||
     ![actor.world_mark,actor.gaze_target].every(k=>target(points,k) && points[k].every((v,i)=>v===lock.layout.points[k][i])))return
  // The cross product, not the sign of either world coordinate, determines
  // the side of the line from the stationary subject to the shared target.
  const [x,y]=origin,dx=toward[0]-x,dy=toward[1]-y
  const length=Math.hypot(dx,dy)
  if(length<1e-6)return
  const side=([a,b])=>{
    const distance=(dx*(b-y)-dy*(a-x))/length
    return Math.abs(distance)<1e-5?0:Math.sign(distance)
  }
  const sign=side(prior.view.eye)
  if(!sign)return
  const candidate=[x+.5*dx-.35*sign*dy,y+.5*dy+.35*sign*dx].map(n=>Number(n.toFixed(4)))
  const v={eye:candidate,target:origin,hfov:lock.view.hfov}
  if(side(candidate)!==sign || projectPoint(origin,v)?.side!=='center')return
  return {crossed:side(lock.view.eye)===-sign,prior:prior.view.eye,candidate}
}
export function frontAnchorConflict(shot,speakerId,previous){
  const lock=shot?.spatial_lock
  if(!speakerId || !Array.isArray(lock?.positions) || lock.positions.length!==1 ||
     lock.cuts?.length || !validView(lock.view) || typeof shot.camera!=='string' ||
     !/固定机位|固定镜头|^固定$/u.test(shot.camera))return
  const actor=lock.positions[0]
  if(!actor || actor.character_id!==speakerId || actor.screen_side==='offscreen')return
  const points=lock.layout?.points,mark=actor.world_mark,goal=actor.gaze_target
  if(!points || !target(points,mark) || !target(points,goal))return
  const facing=String(actor.facing||'').split(/[，,；;。]/u)[0].trim()
  if(facing.replace(/^(?:面朝|面向|朝向|朝)\s*/u,'')!==goal)return
  const anchor=String(lock.camera_anchor||'').split(/[，,、；;。]/u).at(-1).trim()
  if(!anchor.startsWith(mark) || !/^(?:的)?(?:斜|正|左斜?|右斜?)?前方$/u.test(anchor.slice(mark.length)))return
  const note=[shot.camera,shot.action,actor.facing,lock.camera_facing,shot.narrative_purpose].join(' ')
  if(!/口型|唇形/u.test(note) || /转头|侧头|偏头|回头|扭头|转脸|转身|绕拍|环绕|(?:镜中|反射|倒影)(?:里|中|上)?(?:的|呈现|拍到|看清|可见|清晰|人物|发言人){0,4}(?:口型|唇形)/u.test(note))return
  const origin=points[mark],toward=points[goal],eye=lock.view.eye
  const angle=Math.acos(Math.cos(bearing(origin,eye)-bearing(origin,toward)))*180/Math.PI
  if(!Number.isFinite(angle))return
  const axis=stableAxis(lock,previous,actor,origin,toward)
  const rear=angle>=120-1e-8
  const crossed=axis?.crossed && /动作轴|视线轴|眼线轴/u.test(lock.axis_id)
  if(!rear && !crossed)return
  const hint=axis?' 前镜机位 '+JSON.stringify(axis.prior)+'，若保持人物与目标连线的同侧，可试 view.eye='+JSON.stringify(axis.candidate)+'、view.target='+JSON.stringify(origin)+'。须复查实物遮挡和全部相邻接点。':''
  return speakerId+' 的机位锚点写“'+anchor+'”，实际从 '+mark+JSON.stringify(origin)+' 面向 '+goal+JSON.stringify(toward)+'，与机位 '+JSON.stringify(eye)+' 夹角约 '+Math.round(angle)+'°'+(rear?'，位于后侧':'')+(crossed?'，标为同侧但越过前镜人物与视线目标的连线':'')+'。直拍口型须从人物面朝的一侧取景。'+hint+' 保留原始站位、视线与画内发言。只逐项交 view.eye 和 view.target 坐标对，禁止整体替换 view。相邻 eye、target、hfov 任一改变的后镜须同步写 cut_type 和 transition_reason，重新构图用 reframe，越轴须有依据并重新建轴。'
}

export function cameraRisks(shot,speakerId){
  const lock=shot?.spatial_lock,points=lock?.layout?.points,eye=lock?.view?.eye
  if(!speakerId || !points || !point(eye) || lock.cuts?.length || !Array.isArray(lock.positions))return []
  const rows=lock.positions.filter(p=>p?.character_id===speakerId)
  if(rows.length!==1 || rows[0].screen_side==='offscreen')return []
  const actor=rows[0],origin=target(points,actor.world_mark)
  if(!origin)return []
  const view=bearing(origin,eye)
  if(!Number.isFinite(view))return []
  const camera=shot.camera && typeof shot.camera==='object'?Object.values(shot.camera):[shot.camera]
  const intent=[...camera,shot.shot_size_intent,shot.action,lock.camera_facing,actor.facing].join(' ')
  if(/背影|背面|背拍|背对(?:镜头|摄影机)|侧面|侧脸|侧拍|侧背|背身|侧后方拍摄|剪影|过肩|不(?:露|见|拍|要求|强调)口型|环绕|绕拍|\b(?:profile|silhouette|rear view)\b/iu.test(intent))return []
  const angles=[]
  for(const [label,raw] of [['朝向',actor.facing],['视线',actor.gaze_target]]){
    if(typeof raw!=='string')continue
    const text=raw.trim()
    const key=target(points,text)?text:text.replace(/^(?:面朝|面向|朝向|朝|望向|看向|看着|注视)\s*/u,'')
    const to=target(points,key)
    if(!to)continue
    const axis=bearing(origin,to)
    if(!Number.isFinite(axis))continue
    const degrees=Math.acos(Math.cos(view-axis))*180/Math.PI
    if(degrees<120-1e-8)return []
    angles.push(label+'“'+key+'”与机位方向约成'+Math.round(degrees)+'°')
  }
  return angles.length?[(shot.shot_id||'本镜')+' '+speakerId+' 口型可见性提示：以“'+actor.world_mark+'”为原点，'+angles.join('，')+'。平面机位偏后，建议复核发言时的实际转头与口型可见性。']:[]
}

// A 36 mm horizontal gate is only a rehearsal reference. Actual crops,
// distortion and prompt-to-video framing can differ. Never retarget the shot.
export function fieldOfViewRisk(shot,camera,ratio){
  const lock=shot?.spatial_lock, view=lock?.view
  if(ratio!=='16:9' || !validView(view) || lock.cuts?.length ||
    !/^(?:固定|固定机位|static)$/iu.test(camera?.camera_motion?.primary||''))return ''
  const spec=String(camera.focal_length||'').trim()
  const match=spec.match(/^(\d+(?:\.\d+)?)\s*(?:mm|毫米)\s*[（(]\s*(?:全画幅等效|full[- ]frame equivalent)\s*[）)]$/iu)
  if(!match || camera.sensor_format || camera.squeeze_factor || camera.crop_factor ||
    /鱼眼|变形镜|裁切|裁剪|数码变焦|变焦|微距|anamorphic|fisheye|crop|macro|zoom/iu.test(
      [camera.camera_angle,camera.shot_size,camera.composition,shot.camera,lock.camera_anchor].join(' ')))return ''
  const mm=Number(match[1])
  if(!Number.isFinite(mm)||mm<=0 || (camera.full_frame_equivalent_mm!=null && Number(camera.full_frame_equivalent_mm)!==mm))return ''
  const hfov=360/Math.PI*Math.atan(18/mm)
  // A large angular difference or a changed in-frame decision warrants a
  // check even when the order of the visible actors is unchanged.
  const changes=[]
  for(const pos of Array.isArray(lock.positions)?lock.positions:[]){
    const key=pos?.world_mark
    const p=target(lock.layout?.points,key)
    if(!p || view.hidden?.[key])continue
    const a=projectPoint(p,view),b=projectPoint(p,{...view,hfov})
    if(a && b && (a.side==='offscreen')!==(b.side==='offscreen')){
      changes.push(key+(a.side==='offscreen'?'可能由画外进入画内':'可能由画内移出画外'))
    }
  }
  if(!changes.length && Math.abs(hfov-view.hfov)<8)return ''
  return (shot.shot_id||'本镜')+' 水平视角提示：分镜登记 '+view.hfov+'°，按 36 mm 成像宽度估算，等效 '+mm+
    ' mm 约为 '+hfov.toFixed(1)+'°。'+(changes.length?changes.join('、')+'。':'')+'请按实际裁切与机位复核，不自动改变构图。'
}
