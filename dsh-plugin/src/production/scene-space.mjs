// Floor coordinates belong to the set. Screen coordinates belong to one view.
// Points are ground-plane anchors, not silhouettes or inferred visibility masks.
import {isDeepStrictEqual as equal} from 'node:util'
import {actionClauses,exitSupported,movementSupported} from './blocking-evidence.mjs'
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
export const samePlan=(a,b)=>equal(a,b)||equal(sceneKey(a),sceneKey(b))
const textOf=s=>[s?.action,s?.camera,s?.angle,s?.image_description,s?.blocking_summary,s?.script_anchor,s?.composition,s?.source_camera_note].filter(v=>typeof v==='string').join('。')
const seatRisk=/分坐|对坐|并排坐|围坐|落座|坐在.{0,8}(?:椅|凳|桌旁)|座次|座位|主位|客位|桌面.{0,16}(?:摆|放|格)|[\d一二两三四五六七八九十]+\s*(?:把|张|条)\s*(?:\S{0,3}椅|桌|凳)|seated (?:opposite|beside)|chairs? around/iu
const asymmetricRisk=/[左右](?:侧|边)?(?:镜框|镜腿|镜片|耳侧|外角).{0,12}(?:红点|单颗|亮灯|LED|红灯|指示灯)|(?:仅|只在|只有|唯有)(?:在|有)?(?:其|他|她|自身|佩戴者)?[左右](?:侧|边|手|眼|镜框)|[左右](?:侧|边)?镜框.{0,8}(?:红灯|指示灯)|(?:仅用|只用)[左右]手|only (?:on |in )?(?:the )?(?:left|right) (?:hand|side|rim)/iu
const layoutFields='layout={points:{固定地标名:[东坐标,北坐标]},furniture:[{name,count,places:[地标名],facing:按地标交代朝向及摆法}],slots:[{place:固定格名,item:物件名,structure:关键结构,forbidden:不可添加的部件,adjacent:相邻格名}],landmarks:[背景地标名],openings:[{place:地标名,kind:门或门洞或窗或门窗或固定隔断,operation:实际开合方式或固定,passable:能否通行的布尔值}]}。places、格名、背景地标均须在 points 登记，各件家具分别占一个点。每场首镜一次性列全各镜所需地标与坐标，同场后镜保持同一平面图。并肩两人也须分占不同的点。landmarks 只能逐字使用 points 的键名。固定物件与可拿走物件分开。关键器物明确结构与禁添部件，如敞口、无盖，仅有实际相邻格时填 adjacent 指向另一格，孤立物件省略 adjacent，不可凭空添格。门窗与格栅必须明确性质和开法，禁止将固定隔断当门。只有明确无门扇且常开可通行的门洞才填 kind=门洞、operation=无门扇常开、passable=true，不能添加门扇交互。仅凭地标名称不能推定开合。空镜写作“地标为门（向外推开，可通行）”，结构按“敞口，无盖，紧邻香炉”顺序逐项写原词。'
export const layoutSchema=layoutFields+'slots 仅登记全场始终占位的固定器物。中途取下、手持再放回的道具只在 points 保留起落点，逐镜用 action 和 prop_handoff 交代结构、持有人与位置变化，不列作固定格。只有确实不存在的类别才能填空数组。'
// Set dressing inherits the director's selected set, not an inventory of the entire building.
export const inheritedLayout=layoutFields+
  '只核对本场实际使用的布景。原稿、导演、已有参考和镜内动作均未涉及门窗或隔断时，openings=[] 表示本场未登记，不推断实景绝无门窗，不补造或只因此要求确认。'+
  '若已指定门窗、通行、开合或依赖具体窗户采光，仍须核对登记与原文，缺失或冲突须指出。'+
  '逐镜机位 view.eye 可变，不要求逐个写入固定地标。图上参考机位点不锁定后镜机位。camera_anchor 明确沿用具名固定机位点时，view.eye 必须与该点坐标一致。若明确约定了同一机位、改动固定物或越轴，仍须核实。'
const geometryFor=schema=>'多人同框、正反打、围桌座次或有固定道具格时，在 spatial_lock 交同场固定平面图和本镜观察点。'+schema+'世界坐标东为+x北为+y，禁止用画左画右命名固定点。view={eye:[x,y],target:[x,y],hfov:水平视角度数}，斜拍仍按光轴投影。positions 每人加 world_mark 对应点名，screen_side 填 auto 由程序推算，画外须有取景依据，完全遮挡时 view.hidden 按点名写原因，格式为 {"已有地标名":"遮挡依据"}，不能用数组。未遮挡时省略该字段。所有同场后镜沿用同一张图，按每镜 view 重算人物、固定道具和背景的左右、近远及出画关系。斜拍、反打不统一翻转。朝向和视线以场内地标为准。换机位只改 view 和对应摄影说明，真实换位在 move_evidence 逐字引用本人实际动作，单个分句写清姓名和走位，不可借用他人、命令、台词、视线或运镜。仍在取景内的前镜人物不能遗漏，确实离开场地时在离场镜该人的 exit_evidence 引用离场动作。起止接点只继承物理事实。单侧状态另列 spatial_lock.asymmetry:[{owner:自身参照主体,part:部位,side:left或right,feature:数量和特征,absent:对侧没有的物件}]，不能用屏幕方向代替身体侧。'
export const geometryBrief=geometryFor(layoutSchema)
export const inheritedGeometry=geometryFor(inheritedLayout)
export const cutBrief='时间轴文本有内切时用 spatial_lock.cuts:[{at:对应动作阶段起秒,eye,target,hfov,anchor:新机位描述,facing:新朝向}]，首段使用 view。每次换机重算全图，切点必须对应 action_phases[].t。禁止把不同景别当作一个固定镜头，单镜模型或无分段能力时拆镜。'
export const geometryKeys=['layout','view','cuts','asymmetry']
// A stationary frame is not a sealed partition. Accept an open passage
// only with explicit evidence that it is leafless and permanently open.
const passage=o=>['门洞','门'].includes(o?.kind) && typeof o.operation==='string' &&
  /^(?:固定门框[，、, ]*)?(?:无门扇[，、, ]*(?:常开|始终敞开)|(?:常开|始终敞开)[，、, ]*无门扇)[。]?\s*$/u.test(o.operation)
function openingFault(o,valid){
  if(!valid(o?.place))return 'place 须指向本场 points 内的实际坐标'
  if(!['门','门洞','窗','门窗','固定隔断'].includes(o.kind))return 'kind 仅限门、门洞、窗、门窗、固定隔断'
  if(!label(o.operation))return 'operation 须写实际开合方式'
  if(typeof o.passable!=='boolean')return 'passable 须填布尔值 true 或 false'
  if(o.kind==='门洞' || /无门扇/u.test(o.operation)){
    if(!passage(o) || !o.passable)return '仅有据的常开通道可用门洞，须填 operation=无门扇常开 且 passable=true。若装有门扇须按实际门型与开法登记'
    return
  }
  if(o.kind==='窗' && o.passable)return '窗不能作通道，核对 kind 与 passable'
  if(o.kind==='固定隔断' || /固定|不可开/u.test(o.operation)){
    if(o.passable)return '固定隔断或不可开启结构不可通行，核对 operation 和 passable。固定门框与无门扇常开的门洞须区分'
    if(/推开|拉开|可开启/u.test(o.operation.replace(/不可开启/gu,'')))return '固定结构与开合动作冲突，核对 operation'
  }
}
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
    if(valid(o?.place) && !list(plan.landmarks).includes(o.place))errors.push('门窗 '+o.place+' 已有坐标，须将该点名加入同场 layout.landmarks')
    const fault=openingFault(o,valid)
    if(fault)errors.push('门窗性质、开合方式或通行能力无效 '+(o?.place||'')+'，'+fault)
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
    if(!p)return
    const visibilityReason=p.u===null?'behind_camera':p.side==='offscreen'?'outside_frame':
      label(v.hidden?.[key])?'occluded':'visible'
    const visible=visibilityReason==='visible'
    rows.push({kind,key,name,...p,projectedSide:p.side,side:visible?p.side:'offscreen',visible,visibilityReason})
  }
  for(const p of list(lock?.positions))add('person',p?.world_mark,p?.character_id)
  for(const f of list(plan.furniture))for(const k of list(f?.places))add('furniture',k,f?.name)
  for(const s of list(plan.slots))add('prop',s?.place,s?.item)
  for(const k of list(plan.landmarks))add('background',k,k)
  return rows.sort((a,b)=>a.u-b.u || a.depth-b.depth)
}
// Screen presence is a property of a view interval. A cut exactly at
// the onset belongs to the new view, never the previous one. Missing
// geometry is not evidence that a performer has left the scene.
export function speechViews(lock,actor,speech,projections){
  if(!actor || !Number.isFinite(speech?.startSec) || !Number.isFinite(speech.endSec) ||
    speech.startSec<0 || speech.endSec<=speech.startSec)return
  const cameras=views(lock),spans=[]
  for(const [i,view] of cameras.entries()){
    if(!validView(view))return
    const from=i?view.at:0,to=i+1<cameras.length?cameras[i+1]?.at:Infinity
    if(!Number.isFinite(from) || i+1<cameras.length && (!Number.isFinite(to)||to<=from))return
    const start=Math.max(speech.startSec,from),end=Math.min(speech.endSec,to)
    if(start>=end)continue
    const found=(projections?.[i]??screenMap(lock,view)).filter(p=>p.kind==='person' && clean(p.name)===clean(actor))
    if(found.length!==1)return
    spans.push({viewIndex:i,startSec:start,endSec:end,visible:found[0].visible,reason:found[0].visibilityReason})
  }
  return spans
}
// Screen ordering is a horizontal projection, not a seating plan. Show
// depths when a fixed object and a person project onto the same side.
export function furnitureDepth(batch){
  const rows=[]
  for(const shot of batch){
    const lock=shot?.spatial_lock
    for(const v of views(lock)){
      const points=screenMap(lock,v).filter(p=>p.side!=='offscreen')
      for(const f of points.filter(p=>p.kind==='furniture')){
        const people=points.filter(p=>p.kind==='person' && p.side===f.side && Math.abs(p.depth-f.depth)>.05)
        if(people.length)rows.push([shot.shot_id,v.at??v.start_sec??0,[f,...people].map(p=>[p.name,p.side,+p.u.toFixed(4),+p.depth.toFixed(4)])])
      }
    }
  }
  return rows.length?'\n【同侧景深核对】镜号、段起秒、各点的名称、画面侧、横坐标、纵深距离。'+JSON.stringify(rows)+
    ' 横坐标递增是画面从左到右，纵深距离越大越远。同侧排序不能证明物体与演员并排。仍要核实视角、遮挡和文字有无矛盾。':''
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
const handOf=side=>side==='right'?'右手':'左手'
const otherHand=side=>side==='right'?'左手':'右手'
const handNegative=/^(?:自身)?([左右]手)(?:无|没有|没|未|不)/u
function excludedItem(value){
  return handNegative.test(value)?value.replace(handNegative,'').replace(/^(?:持有|拿着|握着|握住|托住|拎着|持|拿|握|拎)/u,''):value
}
// Only compare a literal object against affirmative holding descriptions.
// A feature about a different person or a negated hold cannot prove a swap.
function heldItem(a){
  if(a?.part!=='手' || !label(a.feature))return ''
  const m=/^(?:自身)?([左右]手)?(?:摘下并|取下并|脱下并)?(?:持有|拿着|握着|握住|托住|拎着|持|拿|握|拎|接住|接过)(?:[一1][个件顶只把张])?([^，,。；;、]+)$/u.exec(a.feature)
  return m && (!m[1] || m[1]===handOf(a.side))?m[2]:''
}
// An unambiguous string can still be factually wrong. A crossed pair must
// reach handConflict unchanged, so the reviewer can correct the exact leaf.
export function singleExclusion(a,rows){
  if(!Array.isArray(a?.absent) || a.absent.length!==1 || !label(a.absent[0]) ||
    !['owner','part','feature'].every(k=>label(a[k])) || !['left','right'].includes(a.side))return false
  const value=a.absent[0]
  if(/[，,。；;、/|或]|以及|待核/u.test(value))return false
  const peers=rows.filter(b=>b?.owner===a.owner && b.part===a.part)
  if(peers.filter(b=>b.side===a.side).length!==1)return false
  // A wearable can be labelled by the opposite anatomical side. Strip
  // the qualifier only for comparison, retaining the original exclusion.
  const ear=/^(?:自身)?([左右])耳(?:没有|无|未佩戴)?(.{2,16})$/u.exec(value)
  if(ear && /^(?:耳部|耳|左耳|右耳)$/u.test(a.part)){
    if(ear[1]!== (a.side==='right'?'左':'右') || /(?:没有|无|未|不|另一|两侧|双耳)/u.test(a.feature))return false
    return peers.length===1 && a.feature.includes(ear[2]) && !a.feature.includes(ear[1]+'耳')
  }
  const item=excludedItem(value)
  if(!item)return false
  if(a.part==='手' && handNegative.test(value) && item==='敲门' && /敲(?:击|打)?[^，。；]{0,6}门$/u.test(a.feature))return true
  const matches=peers.filter(b=>label(b.feature) && b.feature.includes(item))
  return matches.length===1 && (matches[0]===a || heldItem(matches[0])===item)
}
function handConflict(a,rows){
  if(a.part!=='手')return
  const featureSide=/^(?:自身)?([左右]手)/u.exec(a.feature)?.[1]
  if(featureSide && featureSide!==handOf(a.side))return ['feature','与登记的身体侧不符，核实实际持物手']
  const deniedSide=handNegative.exec(a.absent)?.[1]
  if(deniedSide && deniedSide!==otherHand(a.side))return ['absent','须说明'+otherHand(a.side)+'没有本项物件，不能否定本侧']
  const item=excludedItem(a.absent)
  if(!item || a.feature.includes(item))return
  const other=rows.find(b=>b?.owner===a.owner && b.part==='手' && b.side!==a.side && heldItem(b)===item)
  if(other)return ['absent','与同一人'+otherHand(a.side)+'持物冲突。只填对侧没有的本项物件名字符串，不填对侧正在持有的物件。核实本项 '+JSON.stringify(a.feature)]
}
export function sideIssues(lock){
  const rows=list(lock?.asymmetry),issues=[]
  for(const [j,a] of rows.entries()){
    const prefix='spatial_lock.asymmetry['+j+'].'
    if(Array.isArray(a?.absent)){
      issues.push({index:j,message:prefix+'absent 必须是单个非空字符串，不能用数组。请逐项核实物件和自身侧，多个物件分别登记。'})
      continue
    }
    if(!a || !['left','right'].includes(a.side) || !['owner','part','feature','absent'].every(k=>label(a[k])) || /画面?[左右]|屏幕/u.test(a.owner)){
      issues.push({index:j,message:prefix+'缺主体、部位、物理侧、特征或对侧排除项'})
      continue
    }
    if(/^(?:耳部|耳|左耳|右耳)$/u.test(a.part)){
      const own=a.side==='right'?'右耳':'左耳'
      if(/^[左右]耳$/u.test(a.part) && a.part!==own)
        issues.push({index:j,message:prefix+'part 与登记的身体侧不符，核实实际佩戴侧',path:['spatial_lock','asymmetry',j,'part']})
      if(a.absent.replace(/^自身/u,'').startsWith(own))
        issues.push({index:j,message:prefix+'absent 不能否定佩戴侧，核实另一耳排除项',path:['spatial_lock','asymmetry',j,'absent']})
    }
    const [field,issue]=handConflict(a,rows)||[]
    if(issue)issues.push({index:j,message:prefix+field+' '+issue,path:['spatial_lock','asymmetry',j,field]})
  }
  return issues
}
export function sideText(lock,resolve=x=>x){
  return list(lock?.asymmetry).filter(a=>a?.side==='right'||a?.side==='left').map(a=>{
    const r=a.side==='right'
    if(/^(?:耳部|耳|左耳|右耳)$/u.test(a.part) && label(a.feature) && label(a.absent)){
      const own=r?'右耳':'左耳',other=r?'左耳':'右耳'
      const feature=a.feature.replace(/^自身/u,'')
      const item=feature.startsWith(own)?feature.slice(own.length):feature
      const none=a.absent.replace(/^自身/u,'')
      const missing=none.startsWith(other)?none.slice(other.length):none
      return resolve(a.owner)+'自身仅'+own+(/^(?:有|戴|佩戴|挂|装)/u.test(item)?'':'有')+item+
        '，'+other+(/^(?:没有|无|未戴|未佩戴|不戴)/u.test(missing)?'':'无')+missing
    }
    if(a.part==='手' && label(a.feature) && label(a.absent)){
      const own=handOf(a.side),other=otherHand(a.side)
      const hold=a.feature.replace(/^自身/u,'')
      const absence=a.absent.replace(/^自身/u,'')
      const negated=/^(?:无|没有|未持|未拿|未握|未拎)/u.test(absence) && !hold.includes(absence)
      const deny=handNegative.test(absence)?absence:other+(negated?'':'无')+absence
      return resolve(a.owner)+'自身仅'+(hold.startsWith(own)?hold:own+'有'+hold)+'，'+deny
    }
    return resolve(a.owner)+'自身仅'+(r?'右':'左')+a.part+'有'+a.feature+'，'+(r?'左':'右')+a.part+'无'+a.absent
  }).join('；')
}
const measure=name=>/椅|凳/u.test(name)?'把':/桌|床/u.test(name)?'张':'件'
function structureText(s,plan){
  const near=list(plan.slots).find(x=>x?.place===s.adjacent)
  return [s.structure,s.forbidden && (/^(?:不(?:可|得|准|设|要|添加|加|允许|新增|放|含|出现|摆放|设置|绘制|呈现)|禁止|无|严禁|没有|请勿|勿)/u.test(s.forbidden)?s.forbidden:'无'+s.forbidden),near && '紧邻'+near.item].filter(Boolean).join('，')
}
function openingText(o){
  return o.place+'为'+o.kind+'（'+String(o.operation).trim().replace(/[。；，,;]+$/u,'')+'，'+(o.passable?'可通行':'不可通行')+'）'
}
const rowScope=/^(?:最后一排|第[一二三四五六七八九十0-9]+排)/u
// A single placement may supply the row qualifier omitted from the
// generic furniture name. Only coalesce an exact row + noun, never a
// nearby landmark, a distinct point with the same coordinates or a group.
function rowLabel(name,place){
  if(typeof name!=='string' || !name || typeof place!=='string')return false
  const prefix=place.match(rowScope)?.[0]
  return !!prefix && (place===prefix+name || place===prefix+'的'+name)
}
function inventoryName(f){
  const places=list(f?.places)
  return f?.count===1 && places.length===1 && rowLabel(f.name,places[0])?places[0]:f?.name
}
export function layoutText(plan){
  const inventory=[...list(plan?.furniture).map(f=>f && (rowScope.test(inventoryName(f))?'本次定位登记':'全场仅')+f.count+measure(f.name)+inventoryName(f)+'（'+list(f.places).join('、')+'，'+f.facing+'）'),
    ...list(plan?.slots).map(s=>s && [s.place+'固定放'+s.item,structureText(s,plan)].filter(Boolean).join('，')),
    ...list(plan?.openings).filter(Boolean).map(openingText)].filter(Boolean).join('；')
  return inventory && inventory+'。仅呈现取景内的物件'
}
export function screenText(lock,resolve=x=>x,v=lock?.view){
  const projection=screenMap(lock,v)
  // A fixed piece of furniture can also be the named background anchor.
  // Preserve that point for geometry, describe the object only once.
  const named=new Set(projection.filter(p=>p.kind==='furniture' && (p.key===p.name || rowLabel(p.name,p.key))).map(p=>p.key))
  const map=projection.filter(p=>p.kind!=='background' || !named.has(p.key))
  const visible=map.filter(p=>p.side!=='offscreen')
  const parts=visible.map(p=>{
    const near=visible.filter(q=>q.kind===p.kind && Math.abs(q.u-p.u)<.08 && Math.abs(q.depth-p.depth)>.01)
    const depth=near.length?(near.every(q=>p.depth<q.depth)?'近处':near.every(q=>p.depth>q.depth)?'远处':'中间'):''
    const where=sideName[p.side]+depth
    return (p.kind==='background'?'背景':'')+resolve(p.name)+(p.kind==='background'||p.kind==='furniture'&&p.key===p.name?'':'（'+p.key+'）')+'在'+where
  })
  const off=map.filter(p=>p.side==='offscreen' && p.kind!=='background').map(p=>
    resolve(p.name)+(p.kind==='person'?'':'（'+p.key+'）')+(p.visibilityReason==='occluded'?'被遮挡不入画':'画外'))
  return [v?.anchor && '机位'+v.anchor+(/^(?:朝|面向|望向)/u.test(v.facing)?'':'朝')+(v.facing||''),parts.length>1 && '入画从左至右',...parts,...off].filter(Boolean).join('，')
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
const itemClassifier='(?:把|件|张|条|套|个|组|排|座|辆|台|架|盏|扇|只|面|根|块|盆)'
// Inventory style "桌子2张" is common in empty-scene briefs. Require
// a unit and the end of a list item, so IDs and coordinates never count.
function inventoryCounts(text,name){
  const re=new RegExp('(?:^|[\\s，,。；;、：:])'+escape(name)+'\\s*(?:[：:]|共计|共|总数为?)?\\s*(\\d+|[一二两三四五六七八九十])\\s*'+itemClassifier+'(?=$|[\\s，,。；;、（(])','gu')
  // An explicit total is also unambiguous without a classifier. A bare
  // numeral, coordinate, shelf index or material ID is still not a count.
  const total=new RegExp('(?:^|[\\s，,。；;、：:])'+escape(name)+'\\s*总数(?:为|[：:])?\\s*(\\d+|[零一二两三四五六七八九十])(?=\\s*(?:$|[，,。；;、（(]))','gu')
  return [...text.matchAll(re),...text.matchAll(total)].map(m=>Number(m[1])||'零一二三四五六七八九十'.indexOf(m[1].replace('两','二')))
}
// A point may be the resting place of a carried prop. A slot, in contrast,
// is drawn into the empty set and projected into every shot. Report the
// contradictory action to the director, never edit or discard the slot.
export function movingSlotConflicts(fields,plan){
  const slots=list(plan?.slots)
  if(!slots.length)return []
  const clauses=fields.filter(v=>typeof v==='string').flatMap(v=>v
    .replace(/“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』|"[^"\n]*"|'[^'\n]*'/gu,'。')
    .split(/[。；，,;！？!?\n]/u).map(s=>s.trim()))
  const errors=[]
  for(const slot of slots){
    if(!label(slot?.place)||!label(slot?.item))continue
    // An attached component is not itself an alias for the whole prop.
    const head=slot.item.split(/及(?=其上|缠绕其|附着其|绑在其|挂在其)/u)[0]
    const names=new Set([slot.item,head].filter(Boolean))
    const origin=slot.place.match(/^(.{2,12})原(?:位|处)$/u)?.[1]
    if(origin && head.endsWith(origin) && !slots.some(s=>s!==slot && String(s?.item).includes(origin)))names.add(origin)
    const item='(?:'+[...names].map(escape).join('|')+')'
    const take='(?:拿走|拿起|端起|捧起|移走|移开|挪动|举起|搬动|拿下|取下|取出|抽出|拔出|抱起|拎起|送回|放回)'
    const qualifier='(?:了)?(?:[这那一]'+itemClassifier+')?(?:(?:缠|裹|绑|挂|沾|附)(?:着|有|满)[\\p{Script=Han}]{1,10}的|(?:焊死|钉死|锁死|固定)的)?'
    // "拿起香炉旁的书" and "拿起香炉架" move something else.
    const end='(?=$|[\\s（(、]|后(?!面|方|边|的)|并|再|随后|然后|接着|至|到|朝|向|递给|送到|放在|走|离开|回到)'
    const move='(?:'+take+'|挪到|移到|滑到|移动到|换到|回到原[位处]|离开原[位处])'
    const action=new RegExp('(?:'+take+'|手持|拿着|捧着)'+qualifier+item+end+
      '|(?:^|把|将|手中的|手里的|[这那一]'+itemClassifier+')'+item+'(?:被[他她人]?|自行|突然|轻轻|缓缓|慢慢)?'+move,'u')
    const cue=clauses.find(c=>{
      const hit=action.exec(c)
      return hit && !/不|未|没|无|禁止|严禁|勿|避免|切忌|别$|如果|假如|若|准备|打算|计划|想要|即将|试图|要求|提议|镜头|摄影机|视线/u.test(c.slice(0,hit.index))
    })
    if(cue)errors.push(slot.item+'属于固定格位 '+slot.place+'，与「'+cue.slice(0,60)+'」冲突。若误登，仅留起落点，结构与持有人写入 prop_handoff。核实身份及不可移动约束，勿改名、删动作或其他固定物。')
  }
  return errors
}
export function countConflicts(text,plan,motion=[text]){
  const errors=[]
  const sourceText=String(text||'')
  text=sourceText.replace(/“[^”]*”|「[^」]*」|"[^"\n]*"/gu,'')
  for(const o of list(plan?.openings)){
    if(!label(o?.place))continue
    const place=escape(o.place)
    if(!o.passable && new RegExp('(?:走出|走进|穿过|跨出)'+place+'|从'+place+'(?:走出|走入|进出|离开|出去|进入)|'+place+'(?:可通行|供人通行)','u').test(text.replace(/从[^，。；]{1,8}(?:透入|照入|透过|望去|看向)/gu,'')))errors.push(o.place+'不可作为通道')
    const wrong=passage(o)?'推开|拉开|打开|开启|关上|合上|关闭|敲响|敲打|敲':/固定|不可开/u.test(o.operation)?'推开|拉开|打开|开启':/推开/u.test(o.operation)?'固定封死|不可开启':''
    if(wrong && new RegExp('(?:'+wrong+')'+place+'|'+place+'(?:被|是|为)?(?:'+wrong+')','u').test(text))errors.push(o.place+'开合方式与场景不符')
    if(o.kind!=='门窗' && new RegExp(place+'(?:是|为|变成)(?:一扇)?'+(o.kind==='门'?'窗':o.kind==='门洞'?'(?:门(?!洞)|窗)':o.kind==='窗'?'门':'(?:门|窗)'),'u').test(text))errors.push(o.place+'门窗性质与场景不符')
  }
  const slots=list(plan?.slots)
  for(const slot of slots){
    if(!label(slot?.place)||!label(slot?.item))continue
    const name=escape(slot.item)
    const banned=slot.forbidden || (/无盖/u.test(slot.structure)?'盖':'')
    if(banned && new RegExp(name+'(?:上|的|顶上|突然|竟然)?(?:有|带有|带|装上|多了|长出|盖上|加上|配有|扣上)(?:一[只个枚张])?[^。；，,]{0,4}'+escape(banned)+'|(?:掀开|揭开|打开|合上|盖上)'+name+'(?:的)?'+escape(banned),'u').test(text))errors.push(slot.item+'结构不符，禁止添加'+banned)
    const other=slots.filter(q=>q?.item && q.item!==slot.item && !slot.item.includes(q.item))
    for(const target of other){
      const wrong=new RegExp(escape(slot.place)+'(?:上|里|处|内)?[固定摆放置为有是着了的：: ]{0,8}'+escape(target.item)+'|'+escape(target.item)+'(?:放在|位于|在|放到|摆在|（)'+escape(slot.place),'u')
      if(wrong.test(text))errors.push(slot.place+' 固定格位应为'+slot.item+'，不应摆放'+target.item)
    }
  }
  for(const f of list(plan?.furniture)){
    if(!label(f?.name))continue
    if(inventoryCounts(text,f.name).some(n=>n!==f.count))errors.push(f.name+'总数与场景平面图不符，应为'+f.count)
    const name=f.name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
    for(const m of String(text||'').matchAll(new RegExp('(\\d+|[一二两三四五六七八九十])\\s*'+itemClassifier+'\\s*(?:木制|木|客|办公|餐|长)?'+name,'gu'))){
      const n=Number(m[1])||'零一二三四五六七八九十'.indexOf(m[1].replace('两','二'))
      // "各有一把" is a per-seat count. Require the exact set of
      // named positions and verify that their sum is the registered total.
      if(n===1 && f.count>1 && list(f.places).length===f.count &&
         new Set(f.places).size===f.count && /各(?:有|放|设|摆放|有且仅有)?\s*$/u.test(text.slice(0,m.index)) &&
         sourceText.split(/[；。;\n]/u).some(line=>f.places.every(p=>label(p) && line.includes(p)) &&
           line.includes('各') && line.includes(m[0])))continue
      if(n!==f.count && !/入画|只见|仅见|可见|画内|局部|露出|拍到|其中|并排|前景|后景|背景|不加|禁止|不要|不得/u.test(String(text).slice(Math.max(0,m.index-9),m.index)))errors.push(f.name+'总数与场景平面图不符，应为'+f.count)
    }
  }
  return errors.concat(movingSlotConflicts(motion,plan))
}
// In a labelled inventory the prohibition label separates the two values.
// Check one complete, anchored row. Never strip labels from the whole scene.
function slotDescriptionMatches(text,s,plan){
  const expected=structureText(s,plan)
  if(!expected)return true
  if(label(s.structure) && label(s.forbidden) && /(?:结构|禁止项)\s*[:：]/u.test(text)){
    const compact=v=>v.normalize('NFKC').replace(/[ \t]+/gu,'')
    const heads=[s.place+':'+s.item+',',s.place+'固定放'+s.item+','].map(compact)
    const rows=compact(text).split(/[。；;\n\r]/u)
      .map(line=>line.replace(/^(?:固定)?(?:道具)?格位:/u,''))
      .flatMap(line=>heads.filter(h=>line.startsWith(h)).map(h=>line.slice(h.length)))
    if(rows.some(line=>/(?:结构|禁止项):/u.test(line))){
      const near=list(plan.slots).find(q=>q?.place===s.adjacent)
      const exact=compact('结构:'+s.structure+',禁止项:'+s.forbidden+(near?',紧邻'+near.item:''))
      return rows.length===1 && rows[0]===exact
    }
  }
  return norm(text).includes(norm(expected))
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
  // Surface leaked internal map names while role 08 can still repair its
  // English field. Quoted inscriptions remain subject to the source check
  // in crew-preview, never accepted here on the strength of a map name.
  const en=String(spec?.prompt_en||'').replace(/(?:text|characters|lettering|inscription|sign reads|notice reads|words)\s*[:：]?\s*[“"][^”"\n]{1,48}[”"]/giu,'')
  const untranslated=Object.keys(actual?.points||{}).filter(k=>/\p{Script=Han}/u.test(k) && en.includes(k))
  if(untranslated.length)errors.push('image_prompts.prompt_en 仍含中文平面图点名 '+untranslated.slice(0,8).join('、')+'。只修正英文提示词，用自然英文空间描述对应点位，保留数量、方向、灯光和原相对位置，不改中文与布局。')
  if((scene?.background_mode||spec?.background_mode)!=='white' && actual){
    errors.push(...countConflicts(text,actual),...rowCountErrors(en,actual))
    for(const f of list(actual.furniture))if(rowScope.test(inventoryName(f)) &&
      new RegExp('(?:全场|全室|整个房间|全教室)(?:只|仅|共有|总共|一共)[^。；，]{0,10}'+escape(f.name),'u').test(text))
      errors.push('指定排次的布景登记不得写成全场数量。仅写本次定位登记'+f.count+measure(f.name)+inventoryName(f)+'。同一家具和同名地标只指一件。保留原平面图、点名和摆法。')
    for(const o of list(actual.openings))if(o && !norm(text).includes(norm(openingText(o))))errors.push('空镜缺门窗性质或开合方式 '+o.place+'。按本版平面图核实并逐字写入：'+openingText(o))
    for(const s of list(actual.slots))if(s && !slotDescriptionMatches(text,s,actual))errors.push('空镜缺器物结构、排除项或邻位 '+s.item+'，核实并在对应格位旁按原文写入：'+structureText(s,actual))
    for(const s of list(actual.slots))if(!new RegExp(escape(s?.place)+'[^，,。；;、]{0,12}'+escape(s?.item)+'|'+escape(s?.item)+'[^，,。；;、]{0,12}'+escape(s?.place),'u').test(text))errors.push('空镜缺固定道具格位 '+s?.place+' '+s?.item)
    for(const f of list(actual.furniture)){
      if(!text.includes(f?.name) || !text.includes(f?.facing))errors.push('空镜缺家具或摆法 '+f?.name)
      const n=f?.count, zh='零一二三四五六七八九十'[n]
      if(!inventoryCounts(text,f?.name).includes(n) && !new RegExp('(?:^|[^0-9零一二三四五六七八九十百千万两])(?:'+[n,zh,n===2?'两':''].filter(Boolean).join('|')+')\\s*'+itemClassifier+'?\\s*(?:'+escape(f?.name)+'|'+escape(inventoryName(f))+')','u').test(text))errors.push('空镜须明确总数 '+n+' '+f?.name)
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
  errors.push(...sideIssues(lock).map(f=>f.message))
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
    if(!opening || !opening.passable || passage(opening) || /固定|不可开/u.test(opening.operation) && lock.door.from!==lock.door.to)errors.push('门扇交互须匹配场景门窗地标与通行性质')
  }
  if(!plan && !lock.view && !lock.cuts?.length && !people.some(p=>p?.world_mark)){
    if(visible.size>1 || seatRisk.test(evidence) || /正反打|反打|越肩|过肩|reverse angle/i.test([shot.camera,shot.angle,lock.camera_anchor,lock.transition_reason].join(' ')))
      errors.push('缺少固定平面图 spatial_lock.layout、view 和人物 world_mark，不得沿用画面左右')
    return errors
  }
  errors.push(...layoutErrors(plan))
  // A wheelchair travels with its occupant. Keep the original seating cues
  // for geometry above, but require fixed furniture only for other seats.
  const fixedSeating=/[轮輪]椅/u.test(evidence)
    ? evidence.replace(/[轮輪]椅(?:的?座椅)?|(?:扶住|握住|靠着|靠在|抓住)椅(?:背|轮|垫|扶手)/gu,' ')
    : evidence
  // “坐客位于” describes an actor. Keep independent chair and seat
  // mentions in the same shot and preserve the floor-plan check above.
  const furnitureText=fixedSeating.replace(/(?:坐客|来客|乘客|顾客|旅客|食客|房客|店主|屋主|摊主|车主|船主)位(?=于|置)|交替主位/gu,' ')
  if(seatRisk.test(evidence) && !list(plan?.furniture).length && /椅|凳|桌|主位|客位/u.test(furnitureText))errors.push('需登记座椅、桌子等家具总数和摆法')
  if(!shot.scene_id)errors.push('平面图须绑定 scene_id')
  const ids=people.map(p=>clean(p?.character_id))
  if(ids.some(k=>!k))errors.push('positions 缺少人物 character_id。只登记人物，不把道具、家具、空点或背景写成人物。固定物件用 layout.slots，活动道具用 prop_handoff')
  if(!distinct(ids.filter(Boolean))||!distinct(people.map(p=>p?.world_mark)))errors.push('人物 ID 或物理站位重复')
  if(!distinct(people.map(p=>JSON.stringify(mark(plan,p?.world_mark)))))errors.push('人物地标重合，须核对实际位置')
  for(const id of idsInShot)if(!ids.includes(id))errors.push('缺人物世界站位 '+id)
  for(const p of people)if(!point(mark(plan,p?.world_mark)))errors.push('缺人物 world_mark 地标 '+p?.character_id)
  if(lock.cuts!=null&&!Array.isArray(lock.cuts))errors.push('cuts 必须按切点排序')
  const times=list(shot.action_phases).map(p=>phaseStart(p?.t))
  let prior=0
  for(const [i,v] of views(lock).entries()){
    if(!validView(v)){
      const key=i?'cuts['+(i-1)+']':'view'
      const missing=['eye','target'].filter(k=>!point(v?.[k]))
      if(missing.length)errors.push('机位缺 eye、target 有效坐标：spatial_lock.'+key+'.'+missing.join('、')+' 只用平面二维 [x,y]，机高另述，不能多填 z')
      else if(!Number.isFinite(v.hfov)||v.hfov<=0||v.hfov>=180)errors.push('机位 spatial_lock.'+key+'.hfov 须为大于0小于180的水平视角度数')
      else errors.push('机位 spatial_lock.'+key+' 光轴退化，eye 与 target 不能重合')
      continue
    }
    if(i && (!(v.at>prior && v.at<shot.duration_sec) || !times.includes(v.at) || !label(v.anchor)||!label(v.facing)))errors.push('内切缺机位、朝向或未对齐动作时间戳，无法承载时拆镜')
    if(i)prior=v.at
    // Only an explicit named fixed station binds eye. Relative offsets,
    // moving shots and generic reference points do not pin a camera.
    const anchor=i?v.anchor:lock.camera_anchor
    if(typeof anchor==='string' && !/跟拍|推近|拉远|移向|移动|偏移|平移|前移|后移|参考|附近|起点|终点/u.test(anchor)){
      const named=anchor.trim().match(/^([^，,。；;\n]*固定机位点)(?:\s*\[\s*([+-]?\d+(?:\.\d+)?)\s*[,，]\s*([+-]?\d+(?:\.\d+)?)\s*\])?(?:[，,]\s*(?:朝|面向|对准)[^，,。；;\n]+)?。?$/u)
      const name=named?.[1],xy=name && mark(plan,name)
      const stated=named?.[2] && [+named[2],+named[3]]
      if(point(xy) && xy.some((n,k)=>n!==v.eye[k] || stated && n!==stated[k])){
        const field=i?'cuts['+(i-1)+']':'view'
        errors.push('固定机位点“'+name+'”在 layout.points 登记为 '+JSON.stringify(xy)+
          (stated?'，锚点文字标注 '+JSON.stringify(stated):'')+'，spatial_lock.'+field+'.eye 为 '+JSON.stringify(v.eye)+'。按实际机位核对锚点、坐标和取景，不改同场平面图。')
      }
    }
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
      if(prev && prev!=='auto' && prev!==p.side){
        const outside=prev==='offscreen' && Array.isArray(shot.character_ids) &&
          !shot.character_ids.some(id=>clean(id)===clean(p.name)) &&
          Array.isArray(lock.reference_ids) && !lock.reference_ids.some(id=>clean(id)===clean(p.name))
        errors.push(resolve(p.name)+(outside?
          '当前机位实测投影为 '+p.side+'，与画外标记冲突。此值不要求人物入画。保持站位，按原稿调整取景并核实全程画外，不改名单或虚构遮挡。':
          '世界站位不变，本机位投影应为 '+p.side+'，请核对机位和遮挡'))
      }
    }
  }
  const projections=views(lock).flatMap(v=>screenMap(lock,v))
  const must=list(shot.framing_must_include).join('、')
  for(const p of screenMap(lock)){
    if(p.side!=='offscreen'||projections.some(q=>q.key===p.key && q.kind===p.kind && q.side!=='offscreen'))continue
    const name=String(resolve(p.name)||'')
    const visiblePart=p.kind==='person' && list(shot.subjects).some(r=>r?.visible===true &&
      (idOf(r)===clean(p.name) || r.character_id && clean(r.character_id)===clean(p.name)))
    if(visiblePart || (must && (must.includes(p.key) || p.kind!=='furniture' && name && must.includes(name)))){
      errors.push('必须入画的'+name+'落在取景范围外或被遮挡，请核对本镜机位')
    }
  }
  errors.push(...countConflicts(evidence,plan,[shot.action,shot.prop_handoff]))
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

// Compare the held object at the cut. A completed removal in the first
// description may be omitted on the continuing hold. Do not strip actions,
// quantities, actor identity, physical side or the opposite-side exclusion.
function sameSide(before,after){
  if(before.side!==after.side || before.absent!==after.absent)return false
  if(before.feature===after.feature)return true
  if(before.part!=='手' || !label(before.feature) || !label(after.feature))return false
  const hand=before.side==='right'?'右手':before.side==='left'?'左手':null
  const removed=/^([左右]手)(?:摘下|取下|脱下)并((?:持有|拿着|握住|握着)[\p{Script=Han}A-Za-z0-9]{2,24})$/u.exec(before.feature)
  if(removed && removed[1]===hand && removed[1]+removed[2]===after.feature)return true
  const held=/^([左右]手)(持|拿着|握着|握住)(?:刚刚|刚)?(?:摘下|取下|脱下)的([\p{Script=Han}A-Za-z0-9]{2,24})$/u.exec(before.feature)
  return !!held && held[1]===hand && held[1]+held[2]+held[3]===after.feature
}
// Stop carrying a hand lock only at a completed, attributable placement.
// Never infer a release from an empty registration or an off-screen insert.
function placedItem(grip,shot,cast){
  const item=heldItem(grip)
  if(!item || !/^[\p{Script=Han}A-Za-z0-9]{1,20}$/u.test(item))return false
  const owner=clean(grip.owner),people=list(shot.spatial_lock?.positions)
  if(people.length!==1 || clean(people[0]?.character_id)!==owner ||
     list(shot.character_ids).some(id=>clean(id)!==owner))return false
  const names=list(cast).filter(c=>idOf(c)===owner || clean(c?.character_id)===owner)
  const actor=names.length===1?names[0].name:owner
  if(!label(actor) || names.length>1 || list(cast).filter(c=>c?.name===actor).length>1)return false
  const hand=handOf(grip.side)
  // A bare second clause is safe only after the same subject withdrew
  // the opposite hand. Avoid extracting an imperative from quoted text.
  const lead=escape(actor)+'(?:收回'+otherHand(grip.side)+'[，,]\\s*)?'
  const object=escape(item),surface='(?:桌面上?|桌上|台面上?|床上|架子上|地上|椅子上|柜台上)'
  const done='(?:(?:把|将)'+object+'(?:轻轻)?(?:翻扣|倒扣|扣|放|搁)(?:到|在)'+surface+'|(?:轻轻)?放下'+object+')'
  return new RegExp('^'+lead+'(?:用)?'+hand+done+'[。.]?$','u').test(String(shot.action||'').trim())
}

function acquiredOnFreeHand(a,action){
  if(a.part!=='手' || !label(a.owner) || !label(a.feature) || !['left','right'].includes(a.side))return false
  const hand=(a.side==='left'?'左':'右')+'手'
  const pattern=new RegExp(escape(a.owner)+'(?:用|伸出|以)?'+hand+'(?:托住|接住|接过|拿起|握住)([^，,。；;、]{2,16})','u')
  return action.split(/[，,。；;、]/u).some(t=>{
    const object=pattern.exec(t)?.[1]
    return object && !/没有|并未|不曾|假如|不要|禁止|想象|[“”「」]/u.test(t) && a.feature.includes(hand) && a.feature.includes(object)
  })
}

// A named standing mark can lead to a real seat without a separate walk.
// Require the whole affirmative clause, not a substring of "仍在…坐稳".
function seatArrival(shot,prior,p){
  const actor=/^([\p{Script=Han}A-Za-z0-9·]{1,18})(?:站(?:立)?(?:位|点|位置)|椅旁|凳旁)$/u.exec(prior.mark)?.[1]
  const layout=shot.spatial_lock.layout
  const from=mark(layout,prior.mark),to=mark(layout,p.world_mark)
  if(!actor || !point(from) || !point(to) || equal(from,to))return
  for(const row of [shot,prior.row]){
    for(const clause of actionClauses(row.action)){
      const phrase=clause.trim()
      if(!phrase.startsWith(actor))continue
      if(row===shot && [actor+'落座',actor+'坐下',actor+'坐下了'].includes(phrase)){
        const seats=list(layout.furniture).filter(f=>/椅|凳|座位|沙发/u.test(f?.name))
        if(seats.length===1 && seats[0].count===1 && list(seats[0].places).length===1 &&
           seats[0].places[0]===p.world_mark && list(shot.spatial_lock.positions).length===1 &&
           list(prior.row.spatial_lock?.positions).length===1)return phrase
      }
      const seat=/^在(?:已(?:挪开|移开|拉开)的)?((?:木|长|折叠|靠背)?椅子?|座位|长凳|板凳|凳子|沙发)上坐稳(?:了)?$/u.exec(phrase.slice(actor.length))?.[1]
      if(!seat)continue
      const chairs=list(layout.furniture).filter(f=>f?.name===seat)
      // A moved chair is a prop, not a permanent part of the set. A short
      // verbatim cue is unambiguous only with this actor, both position marks,
      // and an explicit matching transfer at the preceding cut.
      // The coordinate may be named for a standing person. Require both
      // sides of the cut to say that this person is beside this very seat.
      const joint=prior.row.spatial_lock?.match_out
      const beside=typeof joint==='string' && joint===shot.spatial_lock.match_in &&
        joint.split(/[。；，,;！？]/u).some(part=>['站在','仍在','仍站在','在'].some(verb=>
          [seat+'旁',seat+'旁边'].some(place=>part.trim()===actor+verb+place)))
      if(!chairs.length && row===shot && (/[椅凳]旁$/u.test(prior.mark) || beside) &&
        [actor+'坐位',actor+'座位'].includes(p.world_mark) &&
        list(shot.spatial_lock.positions).length===1 && list(prior.row.spatial_lock?.positions).length===1 &&
        list(prior.row.spatial_lock?.positions)[0]?.character_id===p.character_id){
        const start=seat+'起点',end=seat+'落点',handoff=prior.row.prop_handoff,held=shot.prop_handoff
        const a=mark(layout,start),b=mark(layout,end)
        if(point(a) && point(b) && !equal(a,b) && [held,handoff].every(t=>typeof t==='string' &&
          !/未|没有|并非|不曾|尚未|打算|准备|计划|假如|换椅/u.test(t)) &&
          handoff.includes(start) && handoff.includes(end) && handoff.includes(actor) &&
          /挪至|挪到|移至|移到/u.test(handoff) && held.includes(end) && held.includes(actor) &&
          /坐稳|坐下|落座/u.test(held)){
          return p.move_evidence===phrase.slice(actor.length)?p.move_evidence:phrase
        }
      }
      if(chairs.length!==1 || chairs[0].count!==1 || list(chairs[0].places).length!==1)continue
      if(chairs[0].places[0]===p.world_mark || [seat+'新位',seat+'新位置'].includes(p.world_mark))return phrase
    }
  }
}

// A person carrying an object back is moving. Do not treat 拿回来,
// a reported or intended return, or an invented direction as a walk.
export function carriedReturn(row,cue){
  return typeof cue==='string' &&
    /^[\p{Script=Han}]{2,5}?(?:提|拎|拿|捧|抱|端|背)着[\p{Script=Han}]{1,10}回来(?:了)?$/u.test(cue) &&
    !/不|未|没|打算|要|计划|准备|希望|以为|仿佛|如果|假如|想象|镜头|视线|摄像|看到|看见|喊|说|等着|叫/u.test(cue) &&
    actionClauses(row?.action).includes(cue)
}

// A short cue needs a complete, affirmative, single-actor action in
// this shot. No evidence may be borrowed from a caption or another shot.
export function travelActor(row,cue){
  if(typeof cue!=='string' || !cue || typeof row?.action!=='string')return
  const a=row.action.trim().replace(/[。.]$/u,'')
  if(!a.endsWith(cue) || /[不没未无莫若假欲拟将想要待梦说问闻让令曾敢或]|画中|画面|镜头|摄影|准备|打算|计划|试图|希望|回忆|记得|似乎|仿佛|是否|以为|盼着|看见|看到|听到|提到|想到|吩咐|告诉|看着|望着|目送|注视|听说/u.test(a))return
  const ride=/^([\p{Script=Han}]{2,4}?)((?:坐着|乘着|驾驶|操控|推着自己的)(?:电动|手动)?轮椅(?:缓缓|继续)?(?:向前|向后|向左|向右|往前|往后)?(?:行进|前行|前进|驶出|驶向门口|移动|后退))$/u.exec(a)
  if(ride && !/视线|目光|机位|扭头|代替|替|他人|请|劝|叫|命|让|和|与/u.test(ride[1]) && [a,ride[2]].includes(cue))return ride[1]
  const m=/^([\p{Script=Han}]{2,4}?)(?:(?:为|因)([\p{Script=Han}]{1,4}?))?((?:暂|偷|悄悄|独自)?(?:登楼|登塔|登山|出城|出郭|进城|上楼|下楼)|骑(?:竹马|马|车)绕(?:城|县|村|镇)(?:游|行))$/u.exec(a)
  if(!m || /[为因他她正仍暂偷与和请劝叫命]/u.test(m[1]) || ![a,a.slice(m[1].length),m[3]].includes(cue))return
  return m[1]
}

function soloTravel(shot,p){
  return list(shot.character_ids).length===1 && shot.character_ids[0]===p.character_id &&
    list(shot.spatial_lock?.positions).length===1 && travelActor(shot,p.move_evidence)
}

// Scene memory is keyed by location, not by adjacent shot. A reaction insert,
// disappearing subject or re-establishing cut never resets a physical seat.
export function spatialSequence(shots,{assets=[],history=[],cast=[]}={}){
  const plans=new Map(),last=new Map(),sides=new Map(),out=[]
  const scenes=new Map(list(assets).map(s=>[idOf(s),s]))
  for(const [i,s] of [...history,...shots].entries()){
    if(!s)continue
    const id=s.shot_id||s.id,scene=sceneOf(s),lock=s.spatial_lock||{},old=plans.get(scene)
    const report=(message,path)=>{if(i>=history.length)out.push({id,message,...(path?{path}:{})})}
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
      if(!key)continue // Report the malformed row once, not as a missing actor in later shots.
      const prior=occupants.get(key)
      if(prior && prior.mark!==p.world_mark){
        const cue=p.move_evidence
        const seated=seatArrival(s,prior,p)
        if(!label(cue)||cue.length<2||![s,prior.row].some(row=>movementSupported(row,p,cast,
            cue===seated || row===s && soloTravel(s,p) || carriedReturn(row,cue))))
          report(p.character_id+' 物理站位由'+prior.mark+'变成'+p.world_mark+'，须引用实际走位 move_evidence；反打、插镜和过渡说明不能换座。若仅倾身、凑近或转头，保留原座 world_mark。真实换座请在 spatial_lock.positions['+lock.positions.indexOf(p)+'].move_evidence 逐字引用本镜或前镜本人实际走位的单个分句，不含句末标点，不能借用他人、命令、否定或运镜'+(seated?'。本次落座可引用「'+seated+'」':''),
            ['spatial_lock','positions',lock.positions.indexOf(p),'move_evidence'])
      }
      if(p.exit_evidence){
        if(exitSupported(s,p,cast)){occupants.delete(key);continue}
        report(key+' 的 exit_evidence 须逐字对应本镜本人实际离场的单个分句，不能借用他人、命令、否定或镜头动作',
          ['spatial_lock','positions',lock.positions.indexOf(p),'exit_evidence'])
      }
      occupants.set(key,{mark:p.world_mark,row:s})
    }
    // Compare shots, never two entries of the same shot. One hand can
    // acquire a second object while the other still holds the first.
    const groups=new Map()
    for(const a of list(lock.asymmetry)){
      if(!a)continue
      const key=JSON.stringify([scene,a.owner,a.part])
      if(!groups.has(key))groups.set(key,[])
      groups.get(key).push(a)
    }
    const invalid=sideIssues(lock).filter(f=>f.path?.at(-1)==='absent' || Array.isArray(lock.asymmetry[f.index]?.absent))
      .map(f=>lock.asymmetry[f.index])
    for(const [key,prev] of sides){
      const first=prev[0]
      if(JSON.parse(key)[0]!==scene)continue
      const group=groups.get(key)||[]
      // Correct the current malformed or contradictory registration before
      // asking for evidence of an inferred exchange between these two rows.
      if(group.some(a=>invalid.includes(a)))continue
      const visible=list(lock.positions).some(p=>p?.character_id===first.owner && p.screen_side!=='offscreen')
      if(!group.length && !visible)continue
      const placed=prev.filter(a=>placedItem(a,s,cast))
      for(const grip of placed){
        if(group.some(b=>heldItem(b)===heldItem(grip)))report(first.owner+' 已把'+heldItem(grip)+'放下，收幅仍登记持有，请核对动作落点。')
      }
      const lost=prev.filter(a=>!placed.includes(a) && !group.some(b=>sameSide(a,b)))
      if(placed.length && !group.length && !lost.length)sides.delete(key)
      const added=group.filter(a=>!prev.some(b=>sameSide(b,a)))
      const action=String(s.action||'')
      for(const a of added){
        const cue=a.change_evidence
        const evidence=label(cue) && /换|交|摘|戴|取|松|拿|移到|熄|亮|灭|开关|switch|transfer/iu.test(cue) &&
          action.split(/[。；，,]/u).some(t=>t.includes(cue) && !/并未|没有|不曾|未换|不换|未拿|不拿|机位|摄影机/u.test(t))
        if(!evidence && !(lost.length===0 && !prev.some(b=>b.side===a.side) && acquiredOnFreeHand(a,action))){
          // Use this lock's array index, not its index within the owner group.
          // A history entry has no editable index in the current draft.
          const j=lock.asymmetry.indexOf(a)
          const same=lost.filter(b=>b.side===a.side && b.feature===a.feature && label(b.absent))
          const prefix='spatial_lock.asymmetry['+j+'].'
          if(same.length===1){
            report(prefix+'absent 仅对侧排除项不同，自身侧和特征相同，不能据此认定单侧状态改变。若原物未换手，沿用前镜 '+JSON.stringify(same[0].absent)+'。另一手的新动作保留在 action，不写在原物排除项，不补换手引文。',
              ['spatial_lock','asymmetry',j,'absent'])
          }else{
            report(prefix+'change_evidence '+a.owner+' 的'+a.part+'单侧状态改变，须逐字引用本镜 action 中实际变化的单个分句，不跨逗号、分号或句号。引文写在该数组项内，不能直接写在 spatial_lock 下。摄影机反向不改变身体侧。',
              ['spatial_lock','asymmetry',j,'change_evidence'])
          }
        }
      }
      if(lost.length>added.length)report('缺少前镜已登记的单侧状态 '+first.owner+' '+first.part)
    }
    for(const [key,group] of groups)sides.set(key,group)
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
    // 画外音 is an audio track. A visible actor may narrate over their
    // own image. Explicit staging such as 老秦在画外 remains spatial.
    const direction='(?:画面?|屏幕)(?:中部偏|偏)?(左|右|中|外(?!音|声音|旁白|配音|独白))'
    const forward=new RegExp(who+'(?:站|坐|处|位|落|仍|保持|留|居|排)?(?:在|于)?'+direction,'gu')
    const reverse=new RegExp(direction+'(?:边|侧|方|央)?(?:近处|远处)?(?:是|为|站着|坐着|放着|摆着|可见|的|有)?'+who,'gu')
    for(const rule of [forward,reverse])for(const m of visual.matchAll(rule)){
      // In “灯从某人画面右上侧斜照” the direction describes the
      // incident light. Never suppress an actual blocking clause nearby.
      if(rule===forward && /(?:从|自)$/u.test(visual.slice(0,m.index)) &&
        /^(?:上|下)?(?:侧|方|角)?(?:向下|向上|斜向|柔和|轻微|直接|缓缓)?(?:斜照|照射|打光|打来|投光|补光|照来|射入|照入|洒入|打亮|映照)/u.test(visual.slice(m.index+m[0].length)) &&
        /光|灯|照明|日照/u.test(visual.slice(Math.max(0,m.index-20),m.index).split(/[，,；;。]/u).at(-1)))continue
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
// Check a row-specific singular in all translated instructions, including
// style. A different row or an unspecified number elsewhere is out of scope.
export function rowCountErrors(text,plan){
  const errors=[]
  const words={课桌:'desks',椅子:'chairs',座椅:'chairs',长椅:'benches',凳子:'stools',桌子:'tables'}
  const clean=String(text||'').replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"\n]*"/gu,'')
  for(const f of list(plan?.furniture)){
    if(f?.count!==1 || typeof f.name!=='string')continue
    const m=inventoryName(f).match(/^(最后一排|第一排)(?:的)?(?:旧|新|木制|木)?(课桌|椅子|座椅|长椅|凳子|桌子)$/u)
    if(!m)continue
    const item=words[m[2]]==='chairs'?'(?:chairs|seats)':words[m[2]],row=m[1]==='第一排'?'(?:first|front)':'(?:last|back)'
    const single={课桌:'desk',椅子:'chair',座椅:'(?:chair|seat)',长椅:'bench',凳子:'stool',桌子:'table'}[m[2]]
    const whole='(?:entire|whole) (?:room|classroom|hall|scene|venue)'
    const restriction=new RegExp('\\b(?:only|just|exactly) (?:1|one|a single) (?:[a-z-]+ ){0,6}'+single+'\\b','iu')
    if(clean.split(/[.;!?\n]/u).some(line=>restriction.test(line) &&
      new RegExp('\\b'+whole+'\\b','iu').test(line) && !/\b(?:not|never|avoid|without)\b/iu.test(line)))
      errors.push(f.name+'仅按登记位置核算，不得译成整个房间的同类家具总数。保留排次和数字，删除全室限定。')
    const noun='(?:(?:old|new|wooden|school) ){0,2}'+item
    const plural=new RegExp('\\b(?:'+row+' row of '+noun+'|'+row+'[- ]row '+noun+'|'+noun+' in the '+row+' row)\\b','iu')
    if(clean.split(/[.;!?\n]/u).some(line=>plural.test(line) &&
      !/\b(?:not|never|no|without|avoid|other|additional|extra|more|rest of|excluding|forbid|do not)\b/iu.test(line.split(plural)[0].slice(-48))))
      errors.push(f.name+'登记只有一件。该排的 '+words[m[2]]+' 类名词使用复数，与单数冲突。逐处核对机位、构图、动作和影调段，用单数保留所在排及总数。')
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
    errors.push(...rowCountErrors(text,lock.layout))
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
