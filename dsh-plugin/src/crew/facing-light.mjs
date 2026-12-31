const point=p=>Array.isArray(p) && p.length===2 && p.every(Number.isFinite)
const list=v=>Array.isArray(v)?v:[]

// Screen backlight does not imply a light behind the actor. Require a
// physical source with a known mark and a statement relative to that actor.
export function facingLightError(shot,camera,cast,directors){
  const id=shot?.shot_id||shot?.id
  if(!id || camera?.shot_id!==id)return
  const matches=list(directors).filter(d=>d?.shot_id===id)
  if(matches.length!==1)return
  const director=matches[0],lock=director.spatial_lock,people=list(lock?.positions)
  if(people.length!==1 || lock.cuts?.length || director.scene_id!==shot.scene_id)return
  const actor=people[0],lamp=actor?.gaze_target
  if(!actor?.character_id || actor.screen_side==='offscreen' ||
     list(shot.character_ids).length!==1 || shot.character_ids[0]!==actor.character_id ||
     typeof lamp!=='string' || !/^[\p{Script=Han}]{1,15}灯$/u.test(lamp) ||
     ![lamp,'面向'+lamp,'朝向'+lamp,'正对'+lamp].includes(actor.facing))return
  const points=lock.layout?.points,target=points?.[lamp],origin=points?.[actor.world_mark]
  if(!point(origin) || !point(target) || origin.every((n,i)=>n===target[i]))return
  const names=list(cast).filter(c=>(c?.character_id||c?.id)===actor.character_id)
  if(names.length!==1 || typeof names[0].name!=='string' || !names[0].name.trim())return
  const name=names[0].name
  const key=camera.lighting?.key_light||camera.light_source
  if(typeof key!=='string' || /反射|反光板|反弹|镜面|倒影|反打|折射/u.test(key))return
  const action=[shot.action,director.action,lock.match_in,lock.match_out,camera.composition,key].join(' ')
  if(/转(?:过|向|身|头|脸|面)|回(?:过)?头|回身|侧身|扭头|转动|转到|移至|移到|绕到|背向|背对/u.test(action))return
  const source=key.trim().replace(/^(?:创作设定|摄影设定|布光提案)\s*[:：]\s*/u,'')
    .replace(/^(?:主光(?:源)?|实景光)(?:是|为|[:：])\s*/u,'')
  if(!source.startsWith(lamp))return
  const relative=source.slice(lamp.length).match(/^(?:的?(?:暖色|暖白色|冷色|柔和)?(?:实景光|光线|灯光|暖光|冷光|主光|光)?)?[，,]?(?:从|自|在|位于)([\p{L}\p{N}·]{1,18}?)的?(?:身后|背后|正后方)(?=[，,、；。\s]|上方|侧上方|照|打|投|斜|$)/u)?.[1]
  if(![name,'他','她','人物'].includes(relative))return
  return '05 lighting.key_light 与04站位冲突。'+name+'面朝并注视'+lamp+'，同一盏灯不能同时位于其身后。按已登记灯位修正光源相对人物的方向，并核对补光与阴影。区分相对相机的逆光效果，保留原有机位、视线和灯位。'
}

// Relative to the actor-to-camera ray, not to the actor's face. World
// coordinates stay fixed across reverse angles. No assumed light height.
export function lightAngles(lock,actorId,mark,height){
  const people=list(lock?.positions).filter(p=>p?.character_id===actorId)
  const points=lock?.layout?.points
  if(people.length!==1 || !points || !Object.hasOwn(points,mark) || !Object.hasOwn(points,people[0].world_mark))return []
  const origin=points[people[0].world_mark],lamp=points[mark]
  if(!point(origin)||!point(lamp)||height!==undefined && !Number.isFinite(height))return []
  const [x,y]=origin,dx=lamp[0]-x,dy=lamp[1]-y,horizontal=Math.hypot(dx,dy)
  if(!horizontal && !height)return []
  const elevation=height===undefined?null:Math.atan2(height,horizontal)*180/Math.PI
  const rows=[]
  for(const [i,v] of [lock.view,...list(lock.cuts)].entries()){
    if(!point(v?.eye) || i && (!Number.isFinite(v.at)||v.at<=rows.at(-1).at))return []
    const ax=v.eye[0]-x,ay=v.eye[1]-y
    if(!Math.hypot(ax,ay))return []
    const angle=Math.atan2(ax*dy-ay*dx,ax*dx+ay*dy)*180/Math.PI
    const abs=Math.abs(angle)
    // Conservative dead zones around the side plane and near vertical.
    const direction=Math.abs(elevation)>=80?'vertical':abs<60?'front':abs>120?'back':'side'
    rows.push({at:i?v.at:0,angle:horizontal?Math.round(angle*10)/10:null,
      elevation:elevation===null?null:Math.round(elevation*10)/10,direction})
  }
  return rows
}

export function keyLightEvidence(lock,camera){
  const light=camera?.lighting
  if(!light || typeof light.key_light!=='string' || /反弹|反射|镜面|折射|移动光源|多光源/u.test(light.key_light))return []
  const names=Object.keys(lock?.layout?.points||{}).filter(k=>/(灯|窗|窗户|灯箱|光源)$/u.test(k) && light.key_light.includes(k))
  const mark=light.key_mark || (names.length===1?names[0]:null)
  const who=light.subject_id || (lock?.positions?.length===1?lock.positions[0]?.character_id:null)
  if(typeof who!=='string'||typeof mark!=='string'||!who||!mark)return []
  return lightAngles(lock,who,mark,light.height_above_subject).map(row=>({subject:who,mark,...row}))
}
export function keyLightProblem(lock,camera){
  const light=camera?.lighting,claim=light?.camera_relative
  if(!claim && !light?.key_mark)return
  if(typeof light.key_mark!=='string' || !light.key_mark || !Object.hasOwn(lock?.layout?.points||{},light.key_mark))
    return 'lighting.key_mark 须引用 04 已登记的光源点，不能新增灯位或拿景别作地标'
  if(!claim)return
  const values=keyLightEvidence(lock,camera)
  if(!values.length)return '相对机位光向缺少唯一主体、有效机位或可复算的直射灯位，核对 lighting 的依据'
  if(!['front','back','side'].includes(claim))return 'lighting.camera_relative 仅填写起幅 front、back 或 side，天顶光省略'
  const start=values[0]
  if(start.direction==='vertical')return '主光接近垂直，省略 camera_relative，不能断言前后光向'
  if(start.direction!==claim && (Math.abs(start.angle)<45 || Math.abs(start.angle)>135 || Math.abs(Math.abs(start.angle)-90)<10))
    return 'lighting.camera_relative 与起幅投影冲突。灯位 '+start.mark+' 相对 '+start.subject+' 到机位的夹角为 '+start.angle+' 度，复核 '+start.direction+'，勿移动主体或灯具'
}

export function lampBrief(batch){
  const rows=[]
  for(const s of batch){
    const lock=s?.spatial_lock
    for(const name of Object.keys(lock?.layout?.points||{}).filter(k=>/(灯|窗|窗户|灯箱|光源)$/u.test(k))){
      for(const actor of list(lock.positions)){
        if(rows.length>=18)break
        const a=lightAngles(lock,actor?.character_id,name)
        if(a.length)rows.push([s.shot_id,actor.character_id,name,a.slice(0,6).map(v=>[v.at,v.angle,v.direction])])
      }
    }
  }
  return rows.length?'\n【光位复算】镜号、主体、候选地标、[秒,相对主体至相机的水平角度,方向]。仅作几何参照，地标不等于已亮灯。明确直射主光时可在 lighting 填 key_mark、subject_id、起幅 camera_relative (front/side/back)，高度差有同尺度依据才填 height_above_subject，天顶光不标前后。反打逐段重算，不随意挪灯。'+JSON.stringify(rows):''
}

// World coordinates are east (+x), north (+y). Project the source ray,
// not the propagation direction. A near-axial source has no reliable side.
const compass={西南:[-1,-1],西北:[-1,1],东南:[1,-1],东北:[1,1],西:[-1,0],东:[1,0],南:[0,-1],北:[0,1]}
export function sourceProjection(lock,source){
  const {eye,target}=lock?.view||{}
  if(!point(eye)||!point(target)||lock.cuts?.length||lock.mirrored||typeof source!=='string'||
    /镜像|翻转/u.test([lock.camera_anchor,lock.camera_facing].join(' ')) ||
    /镜像|翻转|反射|反弹|折射|镜面|移动光源|多光源|并非|不是|不在|可能|待定|偏[东西南北]/u.test(source))return
  const bearings=new Set([...source.matchAll(/(?:画外|(?:由|来自|从|位于|方向由)(?:画外)?|^)(西南|西北|东南|东北|东|西|南|北)(?=侧|方|朝|向|照|的|打)/gu)].map(m=>m[1]))
  if(bearings.size!==1)return
  const [bearing]=bearings,[x,y]=compass[bearing],dx=target[0]-eye[0],dy=target[1]-eye[1]
  const right=(x*dy-y*dx)/(Math.hypot(x,y)*Math.hypot(dx,dy))
  if(!Number.isFinite(right)||Math.abs(right)<0.2)return
  return {bearing,eye,target,right:Math.round(right*1000)/1000,side:right<0?'左':'右'}
}
export function lightSideConflict(d,c){
  if(!d?.shot_id || c?.shot_id!==d.shot_id || c.scene_id && d.scene_id!==c.scene_id ||
    /镜像|翻转|旋转|环绕/u.test([c.camera_angle,c.camera_motion?.primary].join(' ')))return
  const key=c.lighting?.key_light,p=sourceProjection(d.spatial_lock,key)
  if(!p || /补光|阴影|照向画|投向画|打向画|落向画/u.test(key))return
  const claim=key.match(/(?:来自|由|从|位于|偏|在|^)画面([左右])(?:方|侧|前|后|上|下)/u)?.[1]
  if(claim && claim!==p.side)return 'lighting.key_light 光源在'+p.bearing+'，机位 '+JSON.stringify(p.eye)+' 看向 '+JSON.stringify(p.target)+'，光源向画面右轴投影为 '+p.right+'，应在画面'+p.side+'。保留世界方位与机位，修正屏幕左右并复核 shadow_detail 投影。'
}
export function lightSideBrief(batch,directors,cameras=[],scenes=[]){
  const rows=[]
  for(const s of list(batch)){
    const id=s?.shot_id||s?.id,ds=list(directors).filter(d=>id && d?.shot_id===id)
    if(ds.length!==1 || !ds[0].scene_id || s.scene_id && s.scene_id!==ds[0].scene_id)continue
    const d=ds[0],lock=d.spatial_lock,v=lock?.view
    const cs=list(cameras).filter(c=>c?.shot_id===id),ss=list(scenes).filter(a=>a?.scene_id===d.scene_id)
    if(cs.length>1||ss.length>1||!point(v?.eye)||!point(v.target)||lock.cuts?.length||lock.mirrored||
      /镜像|翻转|旋转|环绕/u.test([lock.camera_anchor,lock.camera_facing,cs[0]?.camera_angle,cs[0]?.camera_motion?.primary].join(' ')))continue
    const dx=v.target[0]-v.eye[0],dy=v.target[1]-v.eye[1]
    if(!Math.hypot(dx,dy))continue
    const src=cs[0]?.lighting?.key_light,scene=ss[0]
    const p=sourceProjection(lock,src)||(!cs[0]?.lighting_change && !scene?.lighting_variants?.length &&
      !/反射|反弹|镜面|折射|多光源|移动光源|[东西南北]/u.test(src) && typeof scene?.light_source==='string' &&
      sourceProjection(lock,scene.light_source.split(/[；;]/u)[0]))
    if(p)rows.push([id,p.bearing,p.right,p.side])
  }
  return rows.length?'\n【光向复算】东为+x，北为+y。仅列有据的[镜号,光源方位,归一化横向投影,画面侧]。未列镜号无可确定的光源侧别，机位坐标不是光源坐标。光源方向与右轴点积负为左、正为右。朝北拍摄时西在左，东在右。此处画面侧指光源所在侧，不是阴影投向。左侧来光、阴影投向右侧符合通常的投射关系，反向同理。不能仅因左右不同判冲突，也不从左右推断前后。核实同一光源、换光与阴影，矛盾须退回。'+JSON.stringify(rows):''
}

// A source is the direction from which the light arrives, not the
// direction in which the cast shadow extends. Recheck, never auto-pass.
export function shadowCountercheck(tickets,directors,cameras){
  if(!Array.isArray(tickets)||tickets.length!==1)return
  const t=tickets[0],id=t?.shot_ids?.[0],msg=t?.message
  if(t?.owner!=='05'||!id||t.shot_ids.length!==1||typeof msg!=='string'||
    !/主光|key_light/u.test(msg)||!/阴影|shadow_detail/u.test(msg)||!/左/u.test(msg)||!/右/u.test(msg))return
  const ds=list(directors).filter(d=>d?.shot_id===id),d=ds[0],c=cameras?.get(id)
  if(ds.length!==1||c?.shot_id!==id||!d.scene_id||c.scene_id && d.scene_id!==c.scene_id||
    /镜像|翻转|旋转|环绕/u.test([c.camera_angle,c.camera_motion?.primary].join(' ')))return
  const key=c.lighting?.key_light,p=sourceProjection(d.spatial_lock,key)
  if(!p||lightSideConflict(d,c)||!/主光/u.test(key)||/补光|阴影|反光/u.test(key))return
  const shadow=c.shadow_detail?.match?.(/^(?:人物|主体)?阴影(?:投向|落向|投往)画面(左|右)(?:侧|后|前)/u)?.[1]
  if(!shadow || shadow===p.side)return
  return id+' 请复算原异议。主光“'+key+'”的来光侧为画面'+p.side+'，阴影“'+c.shadow_detail+
    '”的延伸方向为画面'+shadow+'。来光侧和投影去向可以相反。请逐项核实真实光源、承影面及正文，不凭左右文字相反判冲突。如另有矛盾或缺证仍须如实退回。'
}
