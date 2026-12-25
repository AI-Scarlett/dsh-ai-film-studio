// Floor coordinates belong to the set. Screen coordinates belong to one view.
// Points are ground-plane anchors, not silhouettes or inferred visibility masks.
import {isDeepStrictEqual as equal} from 'node:util'
const escape=v=>String(v).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
const list=v=>Array.isArray(v)?v:[]
const label=v=>typeof v==='string' && !!v.trim() && v.length<=100 && !/[\r\n`]/u.test(v) && !/^(?:无|待定|同上|未知|待确认|未指定|auto|null|undefined)$/iu.test(v.trim())
const point=v=>Array.isArray(v) && v.length===2 && v.every(n=>Number.isFinite(n) && Math.abs(n)<=1e5)
const mark=(plan,key)=>plan?.points && Object.hasOwn(plan.points,key)?plan.points[key]:null
const distinct=a=>new Set(a).size===a.length
const clean=id=>String(id??'').replace(/^@/u,'')
const idOf=r=>clean(r?.asset_id||r?.id||r?.scene_id||r)
const sceneOf=s=>clean(s?.scene_id)
const sceneKey=plan=>{
  // Array order has no geometric meaning. Keep each item's physical identity.
  const sorted=rows=>list(rows).slice().sort((a,b)=>String(a?.name||a?.place||a).localeCompare(String(b?.name||b?.place||b)))
  return plan && {points:plan.points,furniture:sorted(plan.furniture).map(f=>({...f,places:sorted(f?.places)})),slots:sorted(plan.slots),landmarks:sorted(plan.landmarks),openings:sorted(plan.openings)}
}
const samePlan=(a,b)=>equal(a,b)||equal(sceneKey(a),sceneKey(b))
const textOf=s=>[s?.action,s?.camera,s?.angle,s?.image_description,s?.blocking_summary,s?.script_anchor,s?.composition,s?.source_camera_note].filter(v=>typeof v==='string').join('。')
const seatRisk=/分坐|对坐|并排坐|围坐|落座|坐在.{0,8}(?:椅|凳|桌旁)|座次|座位|主位|客位|桌面.{0,16}(?:摆|放|格)|[\d一二两三四五六七八九十]+\s*(?:把|张|条)\s*(?:\S{0,3}椅|桌|凳)|seated (?:opposite|beside)|chairs? around/iu
const asymmetricRisk=/[左右](?:侧|边)?(?:镜框|镜腿|镜片|耳侧|外角).{0,12}(?:红点|单颗|亮灯|LED|红灯|指示灯)|(?:仅|只在|只有|唯有)(?:在|有)?(?:其|他|她|自身|佩戴者)?[左右](?:侧|边|手|眼|镜框)|[左右](?:侧|边)?镜框.{0,8}(?:红灯|指示灯)|(?:仅用|只用)[左右]手|only (?:on |in )?(?:the )?(?:left|right) (?:hand|side|rim)/iu
export const layoutSchema='layout={points:{固定地标名:[东坐标,北坐标]},furniture:[{name,count,places:[地标名],facing:按地标交代朝向及摆法}],slots:[{place:固定格名,item:物件名,structure:关键结构,forbidden:不可添加的部件,adjacent:相邻格名}],landmarks:[背景地标名],openings:[{place:地标名,kind:门或窗或门窗或固定隔断,operation:实际开合方式或固定,passable:能否通行的布尔值}]}。places、格名、背景地标均须在 points 登记，各件家具分别占一个点。同场同一份平面图，固定物件与可拿走物件分开。关键器物明确结构与禁添部件，如敞口、无盖，adjacent 指向另一格。门窗与格栅必须明确性质和开法，禁止将固定隔断当门。空镜写作“地标为门（向外推开，可通行）”，结构按“敞口，无盖，紧邻香炉”顺序逐项写原词。只有确实不存在的类别才能填空数组。'
export const geometryBrief='多人同框、正反打、围桌座次或有固定道具格时，在 spatial_lock 交同场固定平面图和本镜观察点。'+layoutSchema+'世界坐标东为+x北为+y，禁止用画左画右命名固定点。view={eye:[x,y],target:[x,y],hfov:水平视角度数}，斜拍仍按光轴投影。positions 每人加 world_mark 对应点名，screen_side 填 auto 由程序推算，画外须有取景依据，遮挡在 view.hidden 按点名写原因。所有同场后镜沿用同一张图，按每镜 view 重算人物、固定道具和背景的左右、近远及出画关系。斜拍、反打不统一翻转。朝向和视线以场内地标为准。换机位只改 view 和对应摄影说明，真实换位在 move_evidence 逐字引用发生动作。仍在取景内的前镜人物不能遗漏，确实离开场地时在离场镜该人的 exit_evidence 引用离场动作。起止接点只继承物理事实。单侧状态另列 spatial_lock.asymmetry:[{owner:自身参照主体,part:部位,side:left或right,feature:数量和特征,absent:对侧没有的物件}]，不能用屏幕方向代替身体侧。'
export const cutBrief='时间轴文本有内切时用 spatial_lock.cuts:[{at:对应动作阶段起秒,eye,target,hfov,anchor:新机位描述,facing:新朝向}]，首段使用 view。每次换机重算全图，切点必须对应 action_phases[].t。禁止把不同景别当作一个固定镜头，单镜模型或无分段能力时拆镜。'
export const geometryKeys=['layout','view','cuts','asymmetry']
export function layoutErrors(plan){
  if(!plan?.points || typeof plan.points!=='object' || Array.isArray(plan.points) || !Object.keys(plan.points).length)return ['缺少场景固定地标 layout.points']
  const errors=[]
  if(Object.entries(plan.points).some(([k,v])=>!label(k)||/画面?[左右]|屏幕|screen[-_ ]?(left|right)/iu.test(k)||!point(v)))errors.push('地标须用固定名称和有限二维坐标，不能用画面左右命名')
  const valid=k=>label(k) && point(mark(plan,k))
  for(const k of ['furniture','slots','landmarks'])if(!Array.isArray(plan[k]))errors.push('layout 缺少 '+k+'，经核实没有才填 []')
  const seats=[],slots=[],types=[]
  for(const f of list(plan.furniture)){
    if(!label(f?.name) || !Number.isSafeInteger(f.count) || f.count<1 || f.count!==list(f.places).length || !list(f.places).every(valid) || !label(f.facing) || /画面?[左右]/u.test(f.facing))errors.push('家具须逐件登记点位、精确总数与固定朝向 '+(f?.name||''))
    seats.push(...list(f?.places));types.push(f?.name)
  }
  const distinctPoints=keys=>distinct(keys.map(k=>JSON.stringify(mark(plan,k))))
  if(!distinct(seats)||!distinct(types)||!distinctPoints(seats))errors.push('重复家具类别或家具点位，按类别核对总数')
  for(const s of list(plan.slots)){
    if(!valid(s?.place)||!label(s?.item))errors.push('桌面道具缺固定格位或名称')
    slots.push(s?.place)
  }
  if(!distinct(slots)||!distinctPoints(slots))errors.push('多个道具占用同一桌面格位')
  if(!list(plan.landmarks).every(valid)||!distinct(list(plan.landmarks)))errors.push('背景地标重复或没有坐标')
  for(const s of list(plan.slots)){
    for(const k of ['structure','forbidden'])if(s?.[k]!=null && !label(s[k]))errors.push('器物结构或排除项无效 '+s.item)
    if(s?.adjacent!=null && (s.adjacent===s.place || !slots.includes(s.adjacent)))errors.push('相邻格须指向另一固定格位 '+s.item)
    if(s?.forbidden && label(s.forbidden) && String(s.structure||'').replace(/无盖|无柄|无把手|无底座/gu,'').includes('有'+s.forbidden))errors.push('器物结构与禁添部件冲突 '+s.item)
  }
  const openings=list(plan.openings)
  if(plan.openings!=null && !Array.isArray(plan.openings) || !distinct(openings.map(o=>o?.place)))errors.push('门窗性质须逐个地标唯一登记')
  for(const o of openings){
    if(!list(plan.landmarks).includes(o?.place) || !['门','窗','门窗','固定隔断'].includes(o?.kind) || !label(o?.operation) || typeof o.passable!=='boolean'
      || (o.kind==='固定隔断' || /固定|不可开/u.test(o.operation)) && (o.passable || /推开|拉开|可开启/u.test(o.operation.replace(/不可开启/gu,'')))
      || o.kind==='窗' && o.passable)errors.push('门窗性质、开合方式或通行能力无效 '+(o?.place||''))
  }
  for(const key of list(plan.landmarks))if(/格栅|推拉门|落地窗/u.test(key) && !openings.some(o=>o?.place===key))errors.push('缺门窗或格栅性质、开合方式和通行能力 '+key)
  return errors
}
export function validView(v){
  return point(v?.eye)&&point(v.target)&&Math.hypot(v.eye[0]-v.target[0],v.eye[1]-v.target[1])>1e-6 && Number.isFinite(v.hfov) && v.hfov>0 && v.hfov<180
}
// Perspective division is essential for an oblique view. Behind-camera and
// out-of-frame anchors are excluded. Never guess screen order at zero depth.
export function projectPoint(xy,v){
  if(!validView(v)||!point(xy))return null
  const dx=v.target[0]-v.eye[0],dy=v.target[1]-v.eye[1],length=Math.hypot(dx,dy)
  const x=xy[0]-v.eye[0],y=xy[1]-v.eye[1]
  const depth=(x*dx+y*dy)/length
  if(depth<=1e-6)return {side:'offscreen',depth,u:null}
  const u=(x*dy-y*dx)/(length*depth*Math.tan(v.hfov*Math.PI/360))
  return {depth,u,side:Math.abs(u)>1+1e-8?'offscreen':Math.abs(u)<=.1?'center':u<0?'left':'right'}
}
export const views=lock=>[lock?.view,...list(lock?.cuts)]
export function screenMap(lock,v=lock?.view){
  const plan=lock?.layout
  if(!validView(v)||!plan?.points)return []
  const rows=[]
  const add=(kind,key,name)=>{
    const p=projectPoint(mark(plan,key),v)
    if(p)rows.push({kind,key,name,...p,...(label(v.hidden?.[key])?{side:'offscreen'}:{})})
  }
  for(const p of list(lock?.positions))add('person',p?.world_mark,p?.character_id)
  for(const f of list(plan.furniture))for(const k of list(f?.places))add('furniture',k,f?.name)
  for(const s of list(plan.slots))add('prop',s?.place,s?.item)
  for(const k of list(plan.landmarks))add('background',k,k)
  return rows.sort((a,b)=>a.u-b.u || a.depth-b.depth)
}
export function mappedLock(lock){
  if(!lock?.layout || !validView(lock.view))return lock
  const projected=new Map(screenMap(lock).filter(p=>p.kind==='person').map(p=>[p.name,p.side]))
  return {...lock,positions:list(lock.positions).map(p=>projected.has(p?.character_id) && (!p.screen_side||p.screen_side==='auto')?{...p,screen_side:projected.get(p.character_id)}:p)}
}
export function mapShot(row){
  return row?.spatial_lock?.layout?{...row,spatial_lock:mappedLock(row.spatial_lock)}:row
}
const sideName={left:'画左',right:'画右',center:'画中',offscreen:'画外'}
export function sideText(lock,resolve=x=>x){
  return list(lock?.asymmetry).filter(a=>a?.side==='right'||a?.side==='left').map(a=>{
    const r=a.side==='right'
    return resolve(a.owner)+'自身仅'+(r?'右':'左')+a.part+'有'+a.feature+'，'+(r?'左':'右')+a.part+'无'+a.absent
  }).join('；')
}
const measure=name=>/椅|凳/u.test(name)?'把':/桌|床/u.test(name)?'张':'件'
function structureText(s,plan){
  const near=list(plan.slots).find(x=>x?.place===s.adjacent)
  return [s.structure,s.forbidden && '无'+s.forbidden,near && '紧邻'+near.item].filter(Boolean).join('，')
}
function openingText(o){
  return o.place+'为'+o.kind+'（'+o.operation+'，'+(o.passable?'可通行':'不可通行')+'）'
}
export function layoutText(plan){
  const inventory=[...list(plan?.furniture).map(f=>f && '全场仅'+f.count+measure(f.name)+f.name+'（'+list(f.places).join('、')+'，'+f.facing+'）'),
    ...list(plan?.slots).map(s=>s && [s.place+'固定放'+s.item,structureText(s,plan)].filter(Boolean).join('，')),
    ...list(plan?.openings).filter(Boolean).map(openingText)].filter(Boolean).join('；')
  return inventory && inventory+'。仅呈现取景内的物件'
}
export function screenText(lock,resolve=x=>x,v=lock?.view){
  const map=screenMap(lock,v), visible=map.filter(p=>p.side!=='offscreen')
  const parts=visible.map(p=>{
    const near=visible.filter(q=>q.kind===p.kind && Math.abs(q.u-p.u)<.08 && Math.abs(q.depth-p.depth)>.01)
    const depth=near.length?(near.every(q=>p.depth<q.depth)?'近处':near.every(q=>p.depth>q.depth)?'远处':'中间'):''
    const where=sideName[p.side]+depth
    return (p.kind==='background'?'背景':'')+resolve(p.name)+(p.kind==='background'?'':'（'+p.key+'）')+'在'+where
  })
  const off=map.filter(p=>p.side==='offscreen' && p.kind!=='background').map(p=>
    resolve(p.name)+(p.kind==='person'?'':'（'+p.key+'）')+(label(v.hidden?.[p.key])?'被遮挡不入画':'画外'))
  return [v?.anchor && '机位'+v.anchor+'朝'+v.facing,parts.length>1 && '入画从左至右',...parts,...off].filter(Boolean).join('，')
}
export function spaceText(lock,resolve=x=>x,{view=lock?.view,includeMap=true}={}){
  return [layoutText(lock?.layout),includeMap && screenText(lock,resolve,view),sideText(lock,resolve)].filter(Boolean).join('；')
}
export function viewChanged(a,b){
  if(!a || !b)return false
  const before=views(a).at(-1)
  if(before||b.view)return !equal(before?.eye,b.view?.eye)||!equal(before?.target,b.view?.target)||before?.hfov!==b.view?.hfov
  return !!(a.camera_anchor && b.camera_anchor && a.camera_anchor!==b.camera_anchor || a.camera_facing && b.camera_facing && a.camera_facing!==b.camera_facing)
}
const norm=v=>String(v??'').normalize('NFKC').replace(/[\s，,。；;、.！!（）()]/gu,'')
export function countConflicts(text,plan){
  const errors=[]
  text=String(text||'').replace(/“[^”]*”|「[^」]*」|"[^"\n]*"/gu,'')
  for(const o of list(plan?.openings)){
    if(!label(o?.place))continue
    const place=escape(o.place)
    if(!o.passable && new RegExp('(?:走出|走进|穿过|跨出)'+place+'|从'+place+'(?:走出|走入|进出|离开|出去|进入)|'+place+'(?:可通行|供人通行)','u').test(text.replace(/从[^，。；]{1,8}(?:透入|照入|透过|望去|看向)/gu,'')))errors.push(o.place+'不可作为通道')
    const wrong=/固定|不可开/u.test(o.operation)?'推开|拉开|打开|开启':/推开/u.test(o.operation)?'固定封死|不可开启':''
    if(wrong && new RegExp('(?:'+wrong+')'+place+'|'+place+'(?:被|是|为)?(?:'+wrong+')','u').test(text))errors.push(o.place+'开合方式与场景不符')
    if(o.kind!=='门窗' && new RegExp(place+'(?:是|为|变成)(?:一扇)?'+(o.kind==='门'?'窗':o.kind==='窗'?'门':'门|窗'),'u').test(text))errors.push(o.place+'门窗性质与场景不符')
  }
  const slots=list(plan?.slots)
  for(const slot of slots){
    if(!label(slot?.place)||!label(slot?.item))continue
    const name=escape(slot.item)
    const banned=slot.forbidden || (/无盖/u.test(slot.structure)?'盖':'')
    if(banned && new RegExp(name+'(?:上|的|顶上|突然|竟然)?(?:有|带有|带|装上|多了|长出|盖上|加上|配有|扣上)(?:一[只个枚张])?[^。；，,]{0,4}'+escape(banned)+'|(?:掀开|揭开|打开|合上|盖上)'+name+'(?:的)?'+escape(banned),'u').test(text))errors.push(slot.item+'结构不符，禁止添加'+banned)
    if(new RegExp('(?:拿走|拿起|端起|捧起|移走|移开|挪动|举起|搬动)'+name+'|'+name+'(?:被|自行|突然)?(?:挪到|移到|滑到|端起|拿起|移走|移动到|换到)','u').test(text))errors.push(slot.item+'属于固定格位 '+slot.place+'，若有剧情移动须转为有动作依据的可移动道具')
    const other=slots.filter(q=>q?.item && q.item!==slot.item && !slot.item.includes(q.item))
    for(const target of other){
      const wrong=new RegExp(escape(slot.place)+'(?:上|里|处|内)?[固定摆放置为有是着了的：: ]{0,8}'+escape(target.item)+'|'+escape(target.item)+'(?:放在|位于|在|放到|摆在|（)'+escape(slot.place),'u')
      if(wrong.test(text))errors.push(slot.place+' 固定格位应为'+slot.item+'，不应摆放'+target.item)
    }
  }
  for(const f of list(plan?.furniture)){
    if(!label(f?.name))continue
    const name=f.name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
    for(const m of String(text||'').matchAll(new RegExp('(\\d+|[一二两三四五六七八九十])\\s*(?:把|件|张|条|套|个)\\s*(?:木制|木|客|办公|餐|长)?'+name,'gu'))){
      const n=Number(m[1])||'零一二三四五六七八九十'.indexOf(m[1].replace('两','二'))
      if(n!==f.count && !/入画|只见|仅见|可见|画内|局部|露出|拍到|其中|并排|前景|后景|背景|不加|禁止|不要|不得/u.test(String(text).slice(Math.max(0,m.index-9),m.index)))errors.push(f.name+'总数与场景平面图不符，应为'+f.count)
    }
  }
  return errors
}
export function sceneSpaceErrors(scene,plan){
  const topo=scene?.spatial_topology_locked
  if(scene?.layout_status==='pending')return ['最新空景尚未复核，不能采用旧布局']
  if(!plan && !topo?.layout)return []
  const actual=topo?.layout
  const errors=layoutErrors(actual)
  if(plan && !samePlan(plan,actual))errors.push('场景平面图与分镜不一致，核对家具、桌面格位及背景地标')
  const spec=scene?.image_prompts||scene
  const text=String(spec?.prompt_zh||spec?.prompt||'')
  if((scene?.background_mode||spec?.background_mode)!=='white' && actual){
    errors.push(...countConflicts(text,actual))
    for(const o of list(actual.openings))if(o && !norm(text).includes(norm(openingText(o))))errors.push('空镜缺门窗性质或开合方式 '+o.place)
    for(const s of list(actual.slots))if(s && structureText(s,actual) && !norm(text).includes(norm(structureText(s,actual))))errors.push('空镜缺器物结构、排除项或邻位 '+s.item)
    for(const s of list(actual.slots))if(!new RegExp(escape(s?.place)+'[^，,。；;、]{0,12}'+escape(s?.item)+'|'+escape(s?.item)+'[^，,。；;、]{0,12}'+escape(s?.place),'u').test(text))errors.push('空镜缺固定道具格位 '+s?.place+' '+s?.item)
    for(const f of list(actual.furniture)){
      if(!text.includes(f?.name) || !text.includes(f?.facing))errors.push('空镜缺家具或摆法 '+f?.name)
      const n=f?.count, zh='零一二三四五六七八九十'[n]
      if(!new RegExp('(?:^|[^0-9])(?:'+[n,zh,n===2?'两':''].filter(Boolean).join('|')+')\\s*(?:把|件|张|条|套|个|组|排|座)?\\s*'+escape(f?.name),'u').test(text))errors.push('空镜须明确总数 '+n+' '+f?.name)
    }
  }
  return errors
}
export const phaseStart=t=>Number(String(t||'').match(/^\s*\[?\s*(\d+(?:\.\d+)?)\s*(?:s|秒)?\s*[-–—~至]/iu)?.[1])
export function viewAt(lock,t){
  return list(lock?.cuts).find(c=>c?.at===phaseStart(t)) || (phaseStart(t)===0?lock?.view:null)
}
export function spaceErrors(shot={},scene,resolve=x=>x){
  const lock=shot.spatial_lock||{},plan=lock.layout,errors=[]
  const people=list(lock.positions), evidence=textOf(shot)
  const ref=list(shot.reference_images).find(r=>r?.view==='scene' && idOf(r)===sceneOf(shot))
  const topo=scene?.spatial_topology_locked || shot.spatial_topology_locked || ref?.spatial_topology_locked
  const fixed=topo?.layout
  const current=scene?.approval_source==='host_review' && scene.view==='scene'?scene:null
  const hashes=[current?.sha256,ref?.sha256,shot.scene_reference_sha256,topo?.reference_sha256,shot.spatial_topology_locked?.reference_sha256].filter(Boolean)
  if([scene,ref,shot].some(v=>v?.layout_status==='pending') || new Set(hashes).size>1 ||
      (current || ref?.layout_status || shot.scene_reference_sha256) && (!fixed || !topo?.reference_sha256 || !samePlan(plan,fixed)))
    errors.push('场景参考图已更新，必须按最新空镜重核布局再生成')
  if(fixed && !samePlan(plan,fixed))errors.push('须继承当前场景平面图，不得沿用旧版或改动家具格位')
  if(lock.asymmetry!=null && !Array.isArray(lock.asymmetry))errors.push('asymmetry 必须逐项登记单侧细节')
  if(!distinct(list(lock.asymmetry).map(a=>JSON.stringify([a?.owner,a?.part,a?.absent]))))errors.push('单侧部位重复登记，核对自身侧别和数量')
  if(asymmetricRisk.test(evidence) && !list(lock.asymmetry).length)errors.push('单侧状态缺 asymmetry，请注明自身侧和对侧无何物')
  for(const a of list(lock.asymmetry))if(!a || !['left','right'].includes(a.side)||!['owner','part','feature','absent'].every(k=>label(a[k])) || /画面?[左右]|屏幕/u.test(a.owner))errors.push('asymmetry 缺主体、部位、物理侧、特征或对侧排除项')
  const voiceId=['voice_over','offscreen','narration','inner_monologue'].includes(shot.dialogue_mode||shot.dialogue?.mode)?clean(shot.dialogue_character_id||shot.dialogue?.character_id):''
  const idsInShot=new Set(list(shot.character_ids).map(idOf).filter(k=>k && k!==voiceId))
  const subjectIds=new Set()
  for(const sub of list(shot.subjects)){
    if(!sub || ['prop','scene','vehicle','voice','object','background'].includes(sub.kind) || sub.offscreen || sub.visible===false)continue
    const key=clean(sub.character_id||sub.asset_id||sub.id)
    if(key && key!==voiceId && (['person','character','actor'].includes(sub.kind)||sub.character_id||!sub.kind && sub.posture && !list(shot.prop_ids).map(idOf).includes(key)))subjectIds.add(key)
  }
  // Legacy IR sometimes calls the only character CHAR_1 and the only
  // subject C1. Do not count them twice from two different lists.
  if(!idsInShot.size || subjectIds.size>1)for(const id of subjectIds)idsInShot.add(id)
  const visible=new Set([...idsInShot,...people.map(p=>clean(p?.character_id))])
  for(const p of people)if(p?.screen_side==='offscreen')visible.delete(clean(p?.character_id))
  if(/(?:推开|拉开|穿过|打开).{0,6}(?:格栅|门窗|窗户)|格栅.{0,8}(?:推开|拉开|通行)/u.test(evidence) && !list(plan?.openings).length)errors.push('活动格栅或门窗缺少场景性质和开合方式')
  if(lock.door && plan?.openings?.length){
    const opening=list(plan.openings).find(o=>o?.place===lock.door.id)
    if(!opening || !opening.passable || /固定|不可开/u.test(opening.operation) && lock.door.from!==lock.door.to)errors.push('门扇交互须匹配场景门窗地标与通行性质')
  }
  if(!plan && !lock.view && !lock.cuts?.length && !people.some(p=>p?.world_mark)){
    if(visible.size>1 || seatRisk.test(evidence) || /正反打|反打|越肩|过肩|reverse angle/i.test([shot.camera,shot.angle,lock.camera_anchor,lock.transition_reason].join(' ')))
      errors.push('缺少固定平面图 spatial_lock.layout、view 和人物 world_mark，不得沿用画面左右')
    return errors
  }
  errors.push(...layoutErrors(plan))
  if(seatRisk.test(evidence) && !list(plan?.furniture).length && /椅|凳|桌|主位|客位/u.test(evidence))errors.push('需登记座椅、桌子等家具总数和摆法')
  if(!shot.scene_id)errors.push('平面图须绑定 scene_id')
  const ids=people.map(p=>clean(p?.character_id))
  if(ids.some(k=>!k)||!distinct(ids)||!distinct(people.map(p=>p?.world_mark)))errors.push('人物 ID 或物理站位重复')
  if(!distinct(people.map(p=>JSON.stringify(mark(plan,p?.world_mark)))))errors.push('人物地标重合，须核对实际位置')
  for(const id of idsInShot)if(!ids.includes(id))errors.push('缺人物世界站位 '+id)
  for(const p of people)if(!point(mark(plan,p?.world_mark)))errors.push('缺人物 world_mark 地标 '+p?.character_id)
  if(lock.cuts!=null&&!Array.isArray(lock.cuts))errors.push('cuts 必须按切点排序')
  const times=list(shot.action_phases).map(p=>phaseStart(p?.t))
  let prior=0
  for(const [i,v] of views(lock).entries()){
    if(!validView(v)){errors.push('机位缺 eye、target、有效水平视角 hfov 或光轴退化');continue}
    if(i && (!(v.at>prior && v.at<shot.duration_sec) || !times.includes(v.at) || !label(v.anchor)||!label(v.facing)))errors.push('内切缺机位、朝向或未对齐动作时间戳，无法承载时拆镜')
    if(i)prior=v.at
    const orientation=i?v.facing:lock.camera_facing||shot.camera_facing
    const cardinal=String(orientation||'').match(/^(?:正对|朝向?|面向|向)?正?([东西南北])(?:方|墙|侧墙|面)?$/u)?.[1]
    const direction={东:v.target[0]-v.eye[0],西:v.eye[0]-v.target[0],北:v.target[1]-v.eye[1],南:v.eye[1]-v.target[1]}
    if(cardinal && direction[cardinal]<=0)errors.push('机位朝向 '+orientation+' 与 eye 至 target 的光轴不符')
    if(v.hidden!=null && (typeof v.hidden!=='object'||Array.isArray(v.hidden)))errors.push('hidden 须按地标记录遮挡依据')
    for(const [k,why] of Object.entries(v.hidden||{}))if(!point(mark(plan,k))||!label(why))errors.push('遮挡须注明有效地标和原因')
    if(i)continue
    for(const p of screenMap(lock,v)){
      if(p.kind!=='person')continue
      const prev=people.find(r=>r?.character_id===p.name)?.screen_side
      if(prev && prev!=='auto' && prev!==p.side)errors.push(resolve(p.name)+'世界站位不变，本机位投影应为 '+p.side+'，请核对机位和遮挡')
    }
  }
  const projections=views(lock).flatMap(v=>screenMap(lock,v))
  const must=list(shot.framing_must_include).join('、')
  for(const p of screenMap(lock)){
    if(p.side!=='offscreen'||projections.some(q=>q.key===p.key && q.kind===p.kind && q.side!=='offscreen'))continue
    const name=String(resolve(p.name)||'')
    const visiblePart=p.kind==='person' && list(shot.subjects).some(r=>r?.visible===true && idOf(r)===clean(p.name))
    if(visiblePart || (must && (must.includes(p.key) || p.kind!=='furniture' && name && must.includes(name)))){
      errors.push('必须入画的'+name+'落在取景范围外或被遮挡，请核对本镜机位')
    }
  }
  errors.push(...countConflicts(evidence,plan))
  for(const slot of list(plan?.slots)){
    if(!slot?.item)continue
    const structure=new RegExp(escape(slot.item)+'[^。；]{0,10}(?:敞口|无盖|无柄|无把手|无底座)|(?:敞口|无盖|无柄|无把手|无底座)[^。；]{0,8}'+escape(slot.item),'u')
    if(structure.test(evidence) && !slot.structure && !slot.forbidden)errors.push('关键器物须登记结构与排除项 '+slot.item)
  }
  for(const sub of list(shot.subjects)){
    const key=clean(sub?.character_id||sub?.asset_id||sub?.id)
    const person=people.find(p=>clean(p?.character_id)===key)
    if(!person)continue
    const position=String(sub?.relative_position||'')
    errors.push(...cameraConflicts(resolve(person.character_id)+position,lock,resolve))
  }
  errors.push(...cameraConflicts([shot.composition,shot.image_description].join('。'),lock,resolve))
  return [...new Set(errors)]
}

// Scene memory is keyed by location, not by adjacent shot. A reaction insert,
// disappearing subject or re-establishing cut never resets a physical seat.
export function spatialSequence(shots,{assets=[],history=[]}={}){
  const plans=new Map(),last=new Map(),sides=new Map(),out=[]
  const scenes=new Map(list(assets).map(s=>[idOf(s),s]))
  for(const [i,s] of [...history,...shots].entries()){
    if(!s)continue
    const id=s.shot_id||s.id,scene=sceneOf(s),lock=s.spatial_lock||{},old=plans.get(scene)
    const report=message=>{if(i>=history.length)out.push({id,message})}
    if(i>=history.length)for(const msg of spaceErrors(s,scenes.get(scene)))report(msg)
    if(!scene)continue
    if(old && !samePlan(old,lock.layout))report('同一场景不得更换或丢失固定平面图，按原家具、格位及背景点重算')
    if(lock.layout && !old)plans.set(scene,lock.layout)
    const occupants=last.get(scene)||new Map()
    last.set(scene,occupants)
    const present=new Set(list(lock.positions).map(p=>clean(p?.character_id)))
    for(const [actor,prior] of occupants){
      if(present.has(actor))continue
      const xy=mark(lock.layout,prior.mark)
      if(views(lock).some(v=>validView(v) && xy && projectPoint(xy,v)?.side!=='offscreen' && !label(v.hidden?.[prior.mark])))
        report(actor+' 仍在取景内的'+prior.mark+'，请保留该人物或核实遮挡、出画和实际离场依据')
    }
    for(const p of list(lock.positions)){
      if(!p?.world_mark)continue
      const key=clean(p.character_id)
      const prior=occupants.get(key)
      if(prior && prior.mark!==p.world_mark){
        const cue=p.move_evidence
        if(!label(cue)||cue.length<2||/镜头|镜位|运镜|机位|摄影机|视线|目光|没有|未曾|并未|不曾|并不|未换|未动|不动|不换/u.test(cue)||![s,prior.row].some(row=>String(row.action||'').split(/[。；，,]/u).some(part=>part.includes(cue)&&!/摄影机|机位|视线|目光|没有|并未|未换|不换|不曾/u.test(part))) ||
            !/换位|换座|挪步|挪到|挪向|移步|移到|移向|离开|走|退|上前|跨|奔|换到|坐到|行至|跑|踏|move|walk|step|swap/iu.test(cue))
          report(p.character_id+' 物理站位由'+prior.mark+'变成'+p.world_mark+'，须引用实际走位 move_evidence；反打、插镜和过渡说明不能换座')
      }
      if(p.exit_evidence){
        const exit=p.exit_evidence
        const leaves=label(exit) && /离场|退场|出门|走出|离开|跑出|冲出|离去|走远|exit|leaves? the/iu.test(exit) &&
          String(s.action||'').split(/[。；，,]/u).some(part=>part.includes(exit) && !/没有|并未|尚未|未曾|不曾|并不|不离|未离|视线|目光|机位|摄影机/u.test(part))
        if(leaves){occupants.delete(key);continue}
        report(key+' 的 exit_evidence 须逐字对应本镜离场动作')
      }
      occupants.set(key,{mark:p.world_mark,row:s})
    }
    for(const a of list(lock.asymmetry)){
      if(!a)continue
      const key=JSON.stringify([scene,a.owner,a.part]),prior=sides.get(key)
      if(prior && ['side','feature','absent'].some(k=>a[k]!==prior[k]) &&
         !(label(a.change_evidence)&&/换|交|摘|戴|取|松|拿|移到|拿到|熄|亮|灭|开关|switch|transfer/iu.test(a.change_evidence)&&String(s.action||'').includes(a.change_evidence)))report(a.owner+' 的'+a.part+'单侧状态改变，须引用实际变化，摄影机反向不改变身体侧')
      sides.set(key,a)
    }
    for(const [key,a] of sides){
      if(JSON.parse(key)[0]===scene && list(lock.positions).some(p=>p?.character_id===a.owner && p.screen_side!=='offscreen') &&
          !list(lock.asymmetry).some(b=>b?.part===a.part&&b?.owner===a.owner))report('缺少前镜已登记的单侧状态 '+a.owner+' '+a.part)
    }
  }
  return out
}
export function cameraConflicts(text,lock,resolve=x=>x,v=lock?.view){
  const errors=[]
  const visual=String(text||'').replace(/“[^”]*”|「[^」]*」|"[^"\n]*"/gu,'')
  for(const p of screenMap(lock,v)){
    const name=String(resolve(p.name)||'')
    if(!name)continue
    const who=escape(name)+(p.kind==='furniture'?'（'+escape(p.key)+'）':'(?:（'+escape(p.key)+'）)?')
    const direction='(?:画面?|屏幕)(?:中部偏|偏)?(左|右|中|外)'
    const forward=new RegExp(who+'(?:站|坐|处|位|落|仍|保持|留|居|排)?(?:在|于)?'+direction,'gu')
    const reverse=new RegExp(direction+'(?:边|侧|方|央)?(?:近处|远处)?(?:是|为|站着|坐着|放着|摆着|可见|的|有)?'+who,'gu')
    for(const rule of [forward,reverse])for(const m of visual.matchAll(rule)){
      if('画'+m[1]!==sideName[p.side])errors.push(name+'文字位置与本机位投影冲突，应为'+sideName[p.side])
    }
  }
  for(const a of list(lock?.asymmetry)){
    if(!label(a?.part)||!label(a.absent))continue
    const opposite=a.side==='right'?'左':'右'
    const contrary=new RegExp(escape(resolve(a.owner))+'(?:自身|的|仅|只在|仅在|仅用|只用|用)*'+opposite+escape(a.part)+'(?:有|亮|闪|拿|握|持|戴|捧)[^。；，,]{0,8}'+escape(a.absent),'u')
    const sidePart=escape(a.part.replace(/^侧/u,''))
    const wrong=new RegExp('(?:双侧|两侧|左右两?侧?|双边|两边|'+opposite+'侧?)'+sidePart+'(?:外角|边缘)?(?:均|都|各|同时|也|又|有|亮起|亮着|闪烁|闪着|握着|拿着|持有|出现|亮|闪|拿|握|持|戴|捧)+[^。；，,无没不]{0,8}'+escape(a.absent),'u')
    const double=/灯|红点|LED/iu.test(a.feature) && /双侧亮红灯|两侧(?:都|各)?亮(?:起)?红灯|左右(?:两侧)?(?:镜腿|镜框)(?:同时|各|都)?(?:亮|有|闪)|双侧红灯/u.test(visual)
    if(contrary.test(visual) || double || wrong.test(visual) && (list(lock.asymmetry).length===1 || visual.includes(resolve(a.owner))))errors.push('单侧状态和自身方位矛盾 '+resolve(a.owner))
  }
  return errors
}
// Locate each projected view inside its own time range. Evidence in dialogue,
// the style suffix, or the first range cannot discharge a later range.
export function spatialBodyErrors(text,lock,resolve=x=>x,lang='zh'){
  if(!lock?.layout && !lock?.asymmetry?.length)return asymmetricRisk.test(String(text??'').replace(/“[^”]*”|「[^」]*」|"[^"\n]*"/gu,''))?['单侧状态缺对侧否定与物理侧登记']:[]
  const body=String(text||'').replace(/“[^”]*”|「[^」]*」|"[^"\n]*"/gu,'').replace(/(?:影调风格|Tone & Style)[：:][^\n]*/giu,'').replace(/^(?:overall_soundscape|non_diegetic_music):.*$/gmu,'')
  const errors=countConflicts(body,lock.layout)
  if(asymmetricRisk.test(body) && !list(lock.asymmetry).length)errors.push('单侧状态缺对侧否定与物理侧登记')
  const english=lang==='en' && !/\p{Script=Han}/u.test(body)
  if(english){
    for(const f of list(lock.layout?.furniture))if(!new RegExp('\\b'+f?.count+'\\b').test(body))errors.push('英文正文遗漏家具总数 '+f?.name)
    for(const a of list(lock.asymmetry))if(!/\bleft\b/iu.test(body)||!/\bright\b/iu.test(body)||!/\b(?:no|without|none|nothing|absent|empty|unlit)\b/iu.test(body))errors.push('英文正文缺自身单侧或对侧排除项 '+a?.part)
  }
  const need=(chunk,part,kind)=>{
    if(part && !(lang==='en' && /\p{Script=Han}/u.test(part)) && !norm(chunk).includes(norm(part)))errors.push(kind+'缺失或已更改：'+part)
  }
  need(body,layoutText(lock.layout),'固定布局')
  need(body,sideText(lock,resolve),'单侧状态')
  const ranges=[...body.matchAll(/\[?(\d+(?:\.\d+)?)\s*(?:s|秒)?\s*[-–—~至]\s*\d+(?:\.\d+)?\s*(?:s|秒)\]?/giu)]
  const timed=!!lock.cuts?.length
  for(const [i,r] of ranges.entries()){
    const chunk=body.slice(r.index,ranges[i+1]?.index)
    if(/硬切|切至|切到|切回|转为反打|cut to|reverse angle/iu.test(chunk) && Number(r[1])>0 && !list(lock.cuts).some(v=>v.at===Number(r[1])))errors.push('未登记的时间戳切机位 '+r[1]+'s，须重算并重写本段画面映射')
  }
  for(const [i,v] of views(lock).entries()){
    const start=i?v?.at:0
    const index=ranges.findIndex(r=>Number(r[1])===start)
    if(timed && index<0){errors.push('内切缺时间段 '+start+'s');continue}
    const next=lock.cuts?.[i]?.at
    const end=ranges.find(r=>Number(r[1])===next)?.index
    const chunk=timed?body.slice(ranges[index].index,end):body
    need(chunk,screenText(lock,resolve,v),'机位映射 '+start+'s ')
    if(english){
      const directions={left:'screen left',right:'screen right',center:'screen center',offscreen:'out of frame'}
      const seen=new Set()
      for(const point of screenMap(lock,v)){
        if(point.kind==='background' && point.side==='offscreen')continue
        const side=directions[point.side]
        const name=String(resolve(point.name)||'')
        const token=side.replaceAll(' ','[ -]')
        if(!seen.has(side) && !new RegExp('\\b'+token+'\\b','iu').test(chunk))errors.push('英文机位映射 '+start+'s 缺 '+side)
        seen.add(side)
        if(/^[A-Za-z][A-Za-z .'-]*$/u.test(name) && point.kind!=='furniture' &&
          !new RegExp('\\b'+escape(name)+'\\b[^,;.]{0,60}'+token+'|'+token+'[^,;.]{0,60}\\b'+escape(name)+'\\b','iu').test(chunk))errors.push('英文机位映射缺 '+name+' '+side)
      }
    }
    errors.push(...cameraConflicts(chunk,lock,resolve,v))
  }
  return [...new Set(errors)]
}
