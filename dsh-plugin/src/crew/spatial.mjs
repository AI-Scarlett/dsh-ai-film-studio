import {safeLock} from '../production/spatial-fields.mjs'
import {framingWindow} from './three-person-framing.mjs'
import {withoutDoorDeparture} from '../storyboard/doorway.mjs'
import {frontAnchorConflict} from '../production/camera-risks.mjs'
import {overShoulder} from '../production/assets.mjs'
import {maskBrief} from '../production/mask-schedule.mjs'
import {projectPoint,validView,geometryBrief,inheritedGeometry,cutBrief,mapShot,screenMap,speechViews,views,spatialSequence,viewChanged,sceneSpaceErrors} from '../production/scene-space.mjs'
import { isDeepStrictEqual as equal } from 'node:util'
import { opticsErrors,photographyBrief } from '../production/optics.mjs'

// The door's physical left is always seen looking in from outside. Camera
// reversals never swap the credited hinge or an actor's anatomical hands.
const list = v => Array.isArray(v) ? v : []
const clean = v => String(v ?? '').trim().replace(/^@/u,'')
const present = v => typeof v==='string' && !!v.trim() && !/^(?:待定|待确认|未知|同上|unknown|null)$/iu.test(v.trim())
const sid = row => clean(row?.shot_id || row?.id)
const table = {'04':'shots','05':'shot_camera_specs','06':'shot_performances','08':'scenes','10':'image_tasks','11':'shots','12':'reviews'}
const doors = /(?:推|拉|开(?!心|始|口|朗|怀|车|饭|玩笑)|关(?!心|注|系|怀)|掩|敲|拍|撞|踢|合上|推开|拉开|关闭|打开)(?:(?!(?:跑|走|冲|赶|奔|退|移)(?:向|到|出|进|过))[^，。；]){0,7}门(?!诊|外汉|口|帘)|门(?:扇|板|缝|轴|把手|铰链|闩|缓缓打开|被推开)|\b(?:opens?|closes?|push(?:es)?|pulls?|knocks?|swings?)\b.{0,16}\b(?:door|gate)\b/iu
const nonHinged = /推拉门|移门|滑门|卷帘|旋转门|伸缩门|滑轨门|sliding door|revolving door/iu
const leftRight=['left','right']
const sides=['inside','outside']
const aperture=['closed','ajar','open']
function actors(s) {
  return [...new Set([...list(s?.character_ids), ...list(s?.subjects).filter(v=>!['environment','voice','prop','object','vehicle'].includes(v?.kind)).map(v=>v?.asset_id || v?.character_id || v?.id)].map(clean).filter(Boolean))]
}
// Remove only the denied interaction. A second affirmative operation in
// the same clause (e.g. 没开门但敲了门) must still trigger the geometry check.
export function doorEvidence(text){
  // Strip clearly attributed speech before splitting at punctuation inside
  // the quote. A request to open the door is not an opening on screen.
  return withoutDoorDeparture(text)
    .replace(/(?:说|喊|叫|问|答|催|台词|对白|画外音)(?:话|着|道|出|到|了一声)?\s*[：:]?\s*(?:“[^”\n]*”|「[^」\n]*」|『[^』\n]*』|"[^"\n]*")/gu,' ')
    // An expressly leafless, open passage has no hinge to operate.
    .replace(/(?:无|没有|未装|不设)门扇(?=$|[，、,；。;\s]|的?门洞|常开|始终敞开)/gu,' ')
    // 门房 names a place. Keep any second object (打开门房的木门).
    .replace(/门房/gu,' ')
    // A stationary gap is a location. Preserve changes in aperture and
    // contact in the same sentence, including a subsequent affirmative knock.
    .replace(/(?:贴近|靠近|凑近|望向|朝向|看向|盯着|对着|隔着|透过)门缝(?=$|[\s，。；,;、！!？?]|(?:说|喊|问|叫|答|看|往|向|等待|停住))/gu,' ')
    .replace(/(?<![开推拉掩关敲]了?(?:一[条道])?)门缝(?![^，。；,;\n]{0,12}(?:变宽|变窄|收窄|合拢))(?=(?:里|中|内|间)?(?:忽然|突然|渐渐|慢慢|也)?(?:(?:透|漏|渗|洒|射|映|流)[^，。；,;\n]{0,19}光|一[亮暗]|亮起|亮了|暗下|变亮|变暗))/gu,' ')
    .replace(/无(?:开|关|推|拉|敲)门(?:声|动作)?(?=$|[\s，。；,;、！!？?]|但|却|又|随后)/gu,' ')
    .replace(/(?:不曾|没有|并未|尚未|不再|无需|禁止|避免|不要|不得|不能|不敢|无(?=(?:开|关|推|拉|敲)门动作)|不|未|没)(?:再|去|曾|用手|伸手|直接|涉及|需要|发生)*(?:(?:触碰|碰到|接触|碰|操作|推开|拉开|打开|关闭|敲击|拍打|转动|握住|推|拉|开|关|敲|拍|撞|踢)(?:了|过|动|任何|这扇|那扇|木|玻璃|店|大|铁|两侧的)*门(?:扇|板|把手|闩|轴|锁)?|门扇(?:交互|动作|操作|开合|移动))/gu,' ')
}
// Long material and colour descriptions can separate the verb from 门.
// Do not cross a clause or a second movement toward a doorway.
export const doorKnock=text=>/敲(?:击|打|响|了)?(?:(?!(?:跑|走|冲|赶|奔|退|移)(?:向|到|出|进|过))[^，。；,;！!？?\n]){0,10}门(?!诊|外汉|口|帘)/u.test(text)
function doorAction(s) {
  if(s?.spatial_lock?.door)return true
  // “拍向玻璃门” describes the camera, “敞开的门” describes a state.
  // Remove only the ambiguous verb, not a second operation in that clause.
  return [s?.action,s?.image_description,s?.blocking_summary,...list(s?.actions).map(v=>[v?.verb,v?.target_id].join(' '))]
    .some(value=>doorEvidence(value).split(/[，。；,;\n]/u).some(part=>{
      const text=part.replace(/(?<!手|掌|拳)(?:拍向|拍摄|拍到|拍出|拍下)|(?:敞开|打开|半开|关闭)(?=的|着的)|关着的/gu,'')
      return (doors.test(text) || doorKnock(text)) && !nonHinged.test(text)
    }))
}
function continuous(a,b) {
  return Boolean(a && b && !b.discontinuity_reason && a.scene_id && a.scene_id===b.scene_id && (!a.scene_block_id || !b.scene_block_id || a.scene_block_id===b.scene_block_id))
}
function needs(shots,index) {
  const s=shots[index]
  return !!s?.spatial_lock || doorAction(s) || actors(s).length>1 || continuous(shots[index-1],s) || continuous(s,shots[index+1])
}
const jobFields={
  '04':'shots[].spatial_lock 规划机位侧与地标（不是镜头参数）、每人屏幕侧/身体朝向/视线对象、动作接点及实际可见参考 ID。',
  '05':'shot_camera_specs[].spatial_lock 继承04全部空间字段。'+photographyBrief+'反打≠越轴；人物背对镜头时不能同时拍其正脸。',
  '06':'shot_performances[].spatial_lock 继承04。微动作对准本人的 gaze_target；眼神先落、手触实物后运动，不镜像左右手。',
  '08':'scenes[].spatial_topology_locked 含稳定参照地标和 doors[]；逐门扇继承04的 id、active_leaf、hinge_side、swing，外部看向内部为固定参照。',
  '10':'image_tasks[].spatial_lock 继承04，不把视线方向换成相机朝向。reference_slots[].asset_id 绑定本镜参考，背面/侧面/反面参考要匹配机位；无关素材不挂。',
  '11':'shots[].spatial_lock 继承04，asset_refs 按10号确实存在的绑定写入；单镜起止手位和门的角度承接，不凭空镜像，不靠文字改写锁定事实。',
  '12':'reviews[].context_compared 至少列本镜、非首镜列实际前镜ID；核04/05/06/08/10/11的轴线、姿态、参照和开关接点，标明责任岗、镜号、证据和返工字段。'
}
export const directorShotRules='不同 scene_id 必须用 reestablish 并交代可见过渡。同场 match、reframe 保持轴线与侧别，空镜也一样。neutral 表示中性机位，不能代替未知侧别。从 A 或 B 改为 neutral 或反向切换须用 reestablish，写明可见过渡。包括 reframe 和 reestablish 在内，每镜 spatial_lock 的 match_in 与 match_out 均必填，分别描述本镜起幅和收幅可见状态，不可清空。仅同场且本镜 cut_type=match 时，match_in 须逐字继承前镜 match_out。对照前镜最后视角（有 cuts 取末项）和本镜起幅，eye、target、hfov 任一改变即用 reframe，换轴或越轴用 reestablish，写明 transition_reason 和可见接点。重构图或重建轴线时仍须延续实际状态，接点描述可随取景变化。'+
  'positions 逐人覆盖本片 character_ids，登记站位不强求同框。有平面图与机位时所有人物均填 screen_side=auto，画外者也一样。offscreen 是投影结果，不能手填来掩盖入画。前镜人物若未列在本片，仅可保留已登记、全程投影在画外且不挂图的站位。按原文和固定站位取景，不虚构离场或遮挡。'+
  '有明确平开门交互时，沿用已有门锁。若原稿和场景资料均未定铰链侧或开向，04 可在 transition_reason 标明导演拟定、待核，按操作侧和推拉关系设计首版，不冒充原文事实。08 在后续核实并继承，04 不得向下游 08 派单。缺操作依据、与已锁条件矛盾或无法实现仍须退回。'

// The stored screen_side describes the opening only. An earlier participant
// may stay offscreen without a reference, but cannot re-enter on a later cut.
export function directorPositionError(lock,characterIds,registered){
  if(lock?.positions==null)return
  const reason=lock.layout?.points && lock.view?
    '本片站位超出登记人物，画外人物必须已登记，填写 screen_side=auto 并核实全程投影为 offscreen':
    '本片站位超出登记人物，画外人物必须已登记并明确标记 offscreen'
  if(!Array.isArray(lock.positions))return reason
  const people=new Set(list(characterIds))
  for(const p of lock.positions){
    const id=p?.character_id
    if(people.has(id))continue
    if(!registered?.has(id))return reason+'。核对项目登记 ID 和本片 character_ids。'
    const hint=reason+'。'+id+' 不在本片 character_ids '+JSON.stringify([...people])+'。保留实际站位，按原稿核对本镜取景，不得补挂参考。'
    if(p.screen_side!=='offscreen' || lock.reference_ids?.includes?.(id))return hint+framingWindow(lock,people,registered)
    if(lock.view || list(lock.cuts).length)for(const [i,v] of views(lock).entries()){
      const point=screenMap(lock,v).find(x=>x.kind==='person' && x.name===id)
      if(point?.side!=='offscreen')return hint+'核对 spatial_lock.'+(i?'cuts['+(i-1)+']':'view')+' 的 eye、target 和 hfov。'
    }
  }
}
export function spatialContract(roleId) {
  if (!jobFields[roleId]) return null
  return {version:2,geometry:(roleId==='08'?inheritedGeometry:geometryBrief)+cutBrief+(['04','11','12'].includes(roleId)?maskBrief:''),assignment:jobFields[roleId],
    scope:'每镜交付机位参照物、朝向和完整摄影设计。空间锁在相邻同场、多人、平开门交互或有上游空间锁时必填。只记录确实入画/使用的参考；未提供依据则列待核问题，不能杜撰资产或默认通过。总片长是预算提示，超出可建议调整或增补镜头，不得删戏、改对白或挤压动作。',
    spatial_lock:{axis_id:'稳定的动作轴或人物连线ID',camera_side:'A|B|neutral',camera_anchor:'相对于固定建筑/桌角的机位',camera_facing:'镜头朝向的实物或人物',cut_type:'match|reframe|reestablish',...(roleId==='04'?{transition_reason:'reframe 和 reestablish 须写前后可见接点，反打保持同侧'}:{}),match_in:'接续前镜的可见落点',match_out:'本镜末态',positions:[{character_id:'人物ID',world_mark:'固定地标名',screen_side:'有平面图填auto，单人简镜可填left|center|right|offscreen',facing:'身体朝向',gaze_target:'视线对象'}],reference_ids:['本镜必要的资产ID，无挂图填空数组']},
    cut:roleId==='04'?directorShotRules:'同场match保持同一轴与侧别，match_in逐字继承前镜match_out。改变构图用reframe，改变轴或越轴用reestablish，附transition_reason与可见过渡。',
    door:'仅平开门交互加 spatial_lock.door={id,active_leaf:left|right|single,hinge_side:left|right,swing:inward|outward,view_side:inside|outside,actor_id,actor_side:inside|outside,motion:push|pull|hold,from:closed|ajar|open,to:closed|ajar|open}。左右固定以门外朝门内为准。绕固定铰链转动，不平移。手先触自由边/把手，避让扫掠区后过门，动作完成才松手。未转动（敲门）用hold。'
  }
}

function inspectDoor(door,people,report,openings,action) {
  const fail=message=>report('door_geometry',message,'spatial_lock.door')
  if(!door && doorKnock(action))return fail('敲门仍需04重交本镜的完整 spatial_lock.door（门扇ID、操作人、铰链与开向）。只敲不转动时用 motion=hold 且 from 与 to 相同。')
  if(!door || !present(door.id) || !leftRight.includes(door.hinge_side) || !['single',...leftRight].includes(door.active_leaf) || !['inward','outward'].includes(door.swing)) return fail('缺少门扇ID、铰链侧、活动扇或开向')
  const opening=list(openings).find(o=>o?.kind==='门' && o.place===door.id)
  const operation=String(opening?.operation??'').replace(/(?:非|不是|并非|不采用|不支持|无)(?:双扇|两扇|对开|双开)/gu,'')
  if(door.active_leaf==='single' && /双扇|两扇|对开|双开/u.test(operation))fail('同一门洞登记为双扇门。仅操作一扇也须按门外朝内指定 active_leaf=left 或 right，铰链在对应外缘，不能用 single。')
  if(!sides.includes(door.actor_side) || !sides.includes(door.view_side) || !present(door.actor_id) || !people.includes(clean(door.actor_id))) fail('缺少门内外机位、操作人或所在侧，或操作人不匹配')
  if(door.active_leaf!=='single' && door.active_leaf!==door.hinge_side) fail('双扇平开门的铰链须固定在活动扇外缘')
  const from=aperture.indexOf(door.from),to=aperture.indexOf(door.to)
  if(from<0 || to<0) return fail('门起止开度须为 closed、ajar 或 open')
  const pushOpen=(door.actor_side==='outside')===(door.swing==='inward')
  const expected=from===to?'hold':(to>from)===pushOpen?'push':'pull'
  if(door.motion!==expected) fail(`门推拉与铰链开向或操作侧矛盾，应为 ${expected}`)
}

// A recorded loss of custody followed by renewed possession is not proof
// of a transfer. Require the missing evidence; never guess a storage place.
function propFindings(data,shots){
  const order=new Map(list(shots).map((s,i)=>[sid(s),i])),findings=[]
  for(const prop of list(data?.props)){
    const states=list(prop?.state_timeline).filter(row=>order.has(sid(row))).sort((a,b)=>order.get(sid(a))-order.get(sid(b)))
    for(let i=1;i<states.length-1;i++){
      const prev=states[i-1],row=states[i],next=states[i+1]
      if(!present(prev.holder) || row.holder!=null || !present(next.holder))continue
      if(!/(?:放置|存放|收纳|搁置)(?:位置|地点|去向)(?:未说明|不明|未知|未见|待确认)/u.test(clean(row.position)))continue
      findings.push({shot_id:sid(row),code:'prop_custody_gap',field:'props.state_timeline',responsible_agent:'09',
        message:`${sid(row)} ${clean(prop.prop_id)}：${sid(prev)} 由 ${clean(prev.holder)} 持有，放置位置未明，${sid(next)} 再由 ${clean(next.holder)} 持有；核对04的放下、取回或省略依据，缺证保留待核，禁止补造。`})
    }
  }
  return findings
}

// Only compare explicit physical locations, never a camera's facing target.
function topologyConflicts(landmark,lock,required,report){
  const side=lock.camera_side,anchor=clean(lock.camera_anchor)
  if(['A','B'].includes(side)){
    const def=landmark.match(new RegExp(`(?:^|[，。；、\\s])${side}侧机位(?:位于|在)(柜台|吧台|前台|收银台|大门|门口|窗户)(前|后|内侧|外侧)(?=[，。、；\\s]|$)`,'u'))
    const actual=anchor.match(/^(?:机位(?:位于|在))?(柜台|吧台|前台|收银台|大门|门口|窗户)(前|后|内侧|外侧)(?=[，。、；\s]|$)/u)
    if(def && actual && def[1]===actual[1]){
      // Only counters have the customer-side (front/outside) convention.
      const counter=/台$/u.test(def[1])
      const opposite=counter ? ['前','外侧'].includes(def[2])!==['前','外侧'].includes(actual[2]) : ['前后','后前','内侧外侧','外侧内侧'].includes(def[2]+actual[2])
      if(opposite)report('camera_landmark',`场景定义 ${side} 侧在${def[1]}${def[2]}，04 的机位锚点在${actual[1]}${actual[2]}；核对两者，不按拍摄朝向反推站位。`,'spatial_topology_locked.landmark')
    }
  }
  const excluded=landmark.matchAll(/(背包|书包|双肩包|P\d+)(?:不入画|不得入画|不(?:得)?出现(?:在)?(?:背上或)?画面(?:中|内))/gu)
  for(const [,name] of excluded){
    const match=name.startsWith('P')?new RegExp(`\\b${name}\\b`,'u'):/(?:背包|书包|双肩包)/u
    const must=list(required).find(v=>typeof v==='string' && match.test(v) && !/若|如入画|可选|画外|不入画|不出现|不在身上|不在背上|不背|不得|不含|不可见|不展示/u.test(v))
    if(must)report('prop_visibility',`场景地标排除${name}入画，但05的 framing_must_include 写明“${must.slice(0,100)}”；分开核对持有、放置与本镜可见性，不以放置状态推定出画。`,'spatial_topology_locked.landmark')
  }
}

// Only infer the foreground actor when a two-person, on-screen
// over-the-shoulder shot supplies both IDs and an unambiguous speaker.
export function shoulderActor(shot){
  if(!overShoulder(shot) || shot.dialogue_mode!=='on_screen' || /空肩|净肩|独自|单人|画外|离开|出画/u.test(shot.action))return
  const speaker=clean(shot.dialogue_character_id),ids=actors(shot)
  if(ids.length===2 && speaker && ids.includes(speaker))return ids.find(n=>n!==speaker)
}
// Suggestions only. Project both anchors before proposing a leaf edit.
// Retain the axis side, and never move the actors or modify the lock.
// A reference arrangement, never a change to the actual floor plan.
// The camera is north of north-facing actors. Body right projects left.
// Give an unlocked stationary two-person exchange a tested starting
// composition, never a mandate to replace an established set or axis.
export function standingPairBrief(batch,order){
  const first=batch[0],ids=first?.character_ids
  if(!first?.scene_id || !Array.isArray(ids) || ids.length!==2 || !ids.every(Boolean) || ids[0]===ids[1] ||
     !/递给|递向|交给|递出/u.test(first.action) || order.find(s=>s.scene_id===first.scene_id)?.shot_id!==first.shot_id)return ''
  const scene=order.filter(s=>s.scene_id===first.scene_id)
  if(!scene.some(s=>s.character_ids?.length===1) || scene.some(s=>s.spatial_lock || s.source_camera_note ||
    s.camera || s.locked || s.approved || s.human_decision || !Array.isArray(s.character_ids) ||
    s.character_ids.some(id=>!ids.includes(id)) || /入场|离场|走到|走向|转场|离开|换位|坐下|起身|坐在|并排|过肩|闪回|次日|轴线|东侧|西侧/u.test(s.action)))return ''
  const marks=[[-.75,0],[.75,0]],mid=[0,0]
  const rows=[]
  for(const s of batch){
    if(s.scene_id!==first.scene_id || !s.character_ids.length)return ''
    const single=s.character_ids.length===1,side=s.character_ids[0]===ids[0]?-1:1
    const view={eye:[0,-3],target:single?[side*.45,0]:mid,hfov:single?28:48}
    const projection=marks.map(pt=>projectPoint(pt,view)?.side)
    if(!projectPoint(mid,view) || projectPoint(mid,view).side==='offscreen' ||
      ids.some((id,i)=>s.character_ids.includes(id)!==(projection[i]!=='offscreen')))return ''
    rows.push([s.shot_id,view.target,view.hfov,projection])
  }
  return '\n【双人定点交接取景提案】仅在原文和已有布局未锁定且适合原动作时采用。依次为人物和候选点 '+
    JSON.stringify(ids.map((id,i)=>[id,marks[i]]))+'，接触点可在两人之间[0,0]。机位在正南 eye=[0,-3]，同轴同侧。逐镜 [镜号,target,hfov,两人投影] '+
    JSON.stringify(rows)+'。只核过点位。按实际手部、表情与口型检查构图。全场保持原轴名和固定点名，人物未移动则保留站位，名单外者须全程画外且不挂图。改变视角用 reframe 并交代理由。'
}

export function seatedPairBrief(setting){
  if(!/坐在.{0,20}(?:旁边|身边|一旁|[左右]边|[左右]侧)|并排坐/u.test(setting) ||
    /对坐|面对面|背对背|分坐两侧|隔桌/u.test(setting))return ''
  const ears=[...new Set([...setting.matchAll(/([左右])耳(?:上|边)?(?:戴|佩|有|的)/gu)].map(m=>m[1]))]
  const ear=ears.length===1?ears[0]:''
  const dir=ear==='左'?-1:1
  const view={eye:[ear?dir:0,3],target:[0,0],hfov:52}
  const seats=[[-0.5,0],[0.5,0]]
  const projection=seats.map(p=>projectPoint(p,view)?.side)
  if(projection[0]!=='right' || projection[1]!=='left')return ''
  return '仅在原文没有锁定方位、既有布局或机位时，可按下列并排双人示例设计。以原文位置、指定手别与已锁定接点为准。两人朝北，西座[-0.5,0]在画右，东座[0.5,0]在画左。坐在某人右边者用东座，坐在某人左边者用西座。北侧机位向南拍，view='+JSON.stringify(view)+'。镜头间若改变视角，填写 reframe 与 transition_reason。相机不在布景内，camera_anchor 与 camera_facing 写在 spatial_lock 内。拍清两人面部、发言口型和关键持物。'+
    (/床边|床沿/u.test(setting)?'若同坐床边，床只登记一件，床中心可取[0,-0.5]，两座在床北缘。保持左右手的持续状态与接触对象。':'')+
    (/凑近|倾身|探身|前倾/u.test(setting)?'若仍坐在原座，仅上身前倾或凑近，动作须按预排时刻演出，保留原座 world_mark。只有实际走位换座才变更点位，须在该人物 positions 项的 move_evidence 逐字引用真实走位动作，不能放在 spatial_lock 根部。':'')+
    (ear?'同场全镜写清该佩戴者的 spatial_lock.asymmetry，owner、part、side、feature、absent 核对同一人和同一物件，勿补造其他穿戴。参考机位在北侧朝南，演员面向北，若采用此机位则 camera_anchor、camera_facing 和坐标必须一致。为看清本人'+ear+'耳，机位在该耳一侧斜前方。若原文未指定座次，可安排佩戴者坐在'+(dir===1?'东':'西')+'座。转向时据实际角度说明可见范围，不可把佩戴换边或强求被遮挡的耳朵仍可见。':'')
}
// Recover the previous framing only as a candidate, never by moving the
// speaker or declaring an off-screen line. Reproject every required person.
export function speakerFraming(lock,previous,actor,roster){
  if(!validView(lock?.view) || !Array.isArray(roster) || !roster.includes(actor) ||
     list(lock.cuts).length || !Array.isArray(lock.positions) || !lock.layout?.points)return ''
  const positions=lock.positions
  const point=id=>{
    const hits=positions.filter(p=>p?.character_id===id)
    if(hits.length!==1 || !Object.hasOwn(lock.layout.points,hits[0].world_mark))return
    return lock.layout.points[hits[0].world_mark]
  }
  if(projectPoint(point(actor),lock.view)?.side!=='offscreen')return ''
  const prior=views(previous).at(-1)
  const options=[]
  if(lock.cut_type==='match' && previous?.axis_id===lock.axis_id && previous?.camera_side===lock.camera_side &&
      previous?.axis_id && previous?.camera_side && validView(prior) && equal(prior.eye,lock.view.eye))
    options.push({target:prior.target,hfov:prior.hfov})
  options.push({target:point(actor),hfov:lock.view.hfov})
  for(const fields of options){
    const view={...lock.view,...fields}
    if(!validView(view) || !roster.every(id=>{
      const q=projectPoint(point(id),view)
      return q && Number.isFinite(q.u) && Math.abs(q.u)<=.9
    }))continue
    if(positions.some(p=>!p || view.hidden?.[p.world_mark] || !roster.includes(p.character_id) &&
      projectPoint(point(p.character_id),view)?.side!=='offscreen'))continue
    const cut=previous && viewChanged(previous,{view})?'视角改变时改用 reframe 并给 transition_reason。':'匹配切须逐字保留前镜接点。'
    return ' 固定 eye 和原站位的投影候选 '+JSON.stringify(fields)+'。只供复核，核实遮挡、视线、口型和接点。'+cut
  }
  return ''
}

export function framingHint(lock,near,far,over=false){
  const view=lock?.view
  const pointFor=id=>lock?.layout?.points?.[list(lock.positions).find(p=>clean(p?.character_id)===id)?.world_mark]
  const a=pointFor(near),b=pointFor(far)
  if(!validView(view) || !projectPoint(a,view) || !projectPoint(b,view))return ''
  const dx=b[0]-a[0],dy=b[1]-a[1]
  if(Math.hypot(dx,dy)<1e-5)return ''
  const sign=Math.sign(dx*(view.eye[1]-a[1])-dy*(view.eye[0]-a[0]))
  const candidates=[]
  if(over && sign){
    for(const offset of [.28,.23,.18,.13,.08]){
      const eye=[a[0]-.45*dx-sign*offset*dy,a[1]-.45*dy+sign*offset*dx].map(n=>Number(n.toFixed(4)))
      candidates.push({eye,target:b,hfov:view.hfov})
    }
  }else if(!over){
    const points=[projectPoint(a,view),projectPoint(b,view)]
    if(points.every(p=>p.depth>0 && Number.isFinite(p.u))){
      const width=Math.max(...points.map(p=>Math.abs(p.u)))*Math.tan(view.hfov*Math.PI/360)
      const hfov=Math.ceil(360/Math.PI*Math.atan(width/.85))
      if(hfov>view.hfov && hfov<=100)candidates.push({...view,hfov})
    }
  }
  const v=candidates.find(t=>{
    const n=projectPoint(a,t),f=projectPoint(b,t)
    return n && f && n.side!=='offscreen' && f.side!=='offscreen' && (!over || n.depth<f.depth && Math.abs(n.u)>.3)
  })
  if(!v)return ''
  const fields=over?{eye:v.eye,target:v.target,hfov:v.hfov}:{hfov:v.hfov}
  return ' 仅供复核的双点投影候选 '+JSON.stringify(fields)+'。若符合原稿和轴线，逐项修改 spatial_lock.view 下对应字段，不能替换整个 view。不得用 hidden 隐藏局部入画的人物站位，核对遮挡和相邻机位。'
}

export function spatialFindings(roleId,data,shots=[],outputs={},cast=outputs?.['03']?.data?.characters,{draftInheritance=false}={}) {
  if(roleId==='09')return propFindings(data,shots)
  if(!table[roleId]) return []
  const findings=[]
  const rows=list(data?.[table[roleId]])
  const upstream=id=>list(outputs[id]?.data?.[table[id]])
  const directors=new Map((roleId==='04'?rows:upstream('04')).map(d=>[sid(d),d]))
  const framing=roleId==='08'?new Map(upstream('05').map(r=>[sid(r),r.framing_must_include])):null
  const base=list(shots).map(s=>({...s,...s?.parameters?.storyboard,shot_id:sid(s)}))
  const timeline=base.map(shot=>{
    const director=directors.get(sid(shot))
    return mapShot({...shot,...director,spatial_lock:director?.spatial_lock || shot.spatial_lock})
  })
  if(roleId==='04')for(const f of spatialSequence(timeline,{cast}))findings.push({shot_id:f.id,code:'scene_geometry',field:'spatial_lock',responsible_agent:'04',message:f.id+' '+f.message})
  const lastDoor=new Map()
  for(const [i,s] of timeline.entries()) {
    const id=sid(s),prev=timeline[i-1],lock=s.spatial_lock
    const report=(code,message,field='spatial_lock',responsible_agent=roleId)=>findings.push({shot_id:id,code,field,responsible_agent,message:`${id} ${message}`})
    const original=base[i]
    if(roleId==='04') {
      const before=original.dialogue?.line ?? original.dialogue?.text ?? original.dialogue
      const after=s.dialogue?.line ?? s.dialogue?.text ?? s.dialogue
      const row=directors.get(id)
      if(present(before) && (!row?.dialogue || before!==after)) report('dialogue_loss','导演交付遗漏或改写原始台词，不得按建议片长删减','dialogue')
      if(list(original.event_ids).some(e=>!list(row?.event_ids).includes(e))) report('event_loss','原始剧情事件未继承','event_ids')
    }
    const relevant=!!original.spatial_task || needs(timeline,i) || needs(base,i)
    if(roleId==='05') for(const row of rows.filter(r=>sid(r)===id)) {
      for(const message of opticsErrors({...row,spatial_lock:lock || row.spatial_lock},{shotSize:s.shot_size_intent})) report('optics',message,'shot_camera_specs')
    }
    if (!relevant) continue
    if (!lock || typeof lock!=='object') {report('missing_lock','缺少导演空间锁','spatial_lock','04');continue}
    if(roleId==='04') {
      // An opening cue may name a whole action. Require an unambiguous
      // first frame when the director also gives contact a later onset.
      const contact=String(s.action||'').match(/^\s*(\d+(?:\.\d+)?)\s*(?:秒|s)起[^，；。]{0,18}(?:手指|指尖|手掌|手背)(?:落在|落到|触上|碰到|按到)/u)
      const opening=String(s.edit_cue||'').split(/[，。；;]/u)[0]
      if(contact && Number(contact[1])>0 && /^(?:开场|开镜|起幅|首帧)(?:直接|就)?(?:落在|切到|切入|对准)[^。；]{1,22}(?:触摸|触碰|轻触|按住|摸着)/u.test(opening) &&
        !/尚未|没有|未触|未碰|前一|之前|准备|将要|即将|刚要|悬停|悬在|伸向|起势|靠近/u.test(opening)){
        report('contact_onset','edit_cue 的开场触碰与 action 在 '+contact[1]+' 秒才开始接触的描述容易误读。按原文和预排写明首帧手与物是否接触，再写触碰动作和切点。核对发言人朝向与机位，后镜 gaze_target 须承接前镜收势或交代视线转移。','edit_cue')
      }
      const names=[...new Set([...actors(s),...actors(original)])]
      for(const key of ['axis_id','camera_anchor','camera_facing','match_in','match_out']) if(!present(lock[key])) report('missing_anchor',`空间锁缺少 ${key}`,`spatial_lock.${key}`)
      if(!['A','B','neutral'].includes(lock.camera_side) || !['match','reframe','reestablish'].includes(lock.cut_type)) report('invalid_axis','机位侧或衔接类型未明确')
      const people=list(lock.positions).map(p=>clean(p?.character_id))
      if(!Array.isArray(lock.positions) || new Set(people).size!==people.length || names.some(n=>!people.includes(n))) report('missing_position','人物站位重复或缺失'+(names.some(n=>!people.includes(n))?'：'+names.filter(n=>!people.includes(n)).join('、'):''),'spatial_lock.positions')
      for(const p of list(lock.positions)) if(!present(p?.character_id) || ![...leftRight,'center','offscreen'].includes(p.screen_side) || !present(p.facing) || !present(p.gaze_target)) report('missing_facing','缺少人物屏幕侧、身体朝向或视线目标','spatial_lock.positions')
      const refs=list(lock.reference_ids).map(clean)
      if(!Array.isArray(lock.reference_ids) || refs.some(x=>!x) || refs.length!==new Set(refs).size) report('invalid_refs','参考资产ID为空、重复或缺少清单','spatial_lock.reference_ids')
      const speaker=clean(original.dialogue_character_id || original.dialogue?.character_id)
      if(speaker && original.dialogue_mode==='on_screen' && present(original.dialogue?.line ?? original.dialogue?.text ?? original.dialogue)){
        const spans=speechViews(lock,speaker,original.staging?.speech)
        const outside=spans?!spans.some(p=>p.visible):list(lock.positions).some(p=>clean(p?.character_id)===speaker && p.screen_side==='offscreen')
        if(outside){
          const timing=spans && list(lock.cuts).length
          const reason=timing?'在预排发声段 '+original.staging.speech.startSec+'–'+original.staging.speech.endSec+' 秒内各机位均为 offscreen':'站位却是 offscreen'
          const hint=timing?'核对发声时段对应的机位、切点和遮挡，不要只改首帧。':speakerFraming(lock,continuous(prev,s)?prev?.spatial_lock:null,speaker,original.character_ids)
          report('speaker_visibility',speaker+' 的原句为 on_screen，'+reason+'；复核画面和口型，不能将原句改作画外音。'+hint,timing?'spatial_lock.cuts':'spatial_lock.positions')
        }
        const conflict=frontAnchorConflict(s,speaker,continuous(prev,s)?prev:null)
        if(conflict)report('speaker_visibility',conflict,'spatial_lock.view')
      }
      const shoulder=shoulderActor(original)
      if(shoulder && (!refs.includes(shoulder) || !list(lock.positions).some(p=>clean(p?.character_id)===shoulder && p.screen_side!=='offscreen'))){
        report('shoulder_visibility',shoulder+' 是原稿过肩镜头的前景人物。将肩部保留在取景内，登记站位和 reference_ids，按实际机位投影，禁止整人标画外或补新反应。'+framingHint(lock,shoulder,speaker,true),'spatial_lock.positions')
      }
      const pair=list(lock.positions)
      if(pair.length===2 && pair.every(p=>p?.screen_side==='offscreen') && !list(lock.cuts).length &&
          [s.camera,s.info_change,s.edit_cue].some(note=>typeof note==='string' &&
            /同框|[两二]人入画|双人构图/u.test(note) &&
            !/不(?:再|要|能|得|必|需|用|是|要求|采用|保持)?(?:两人|二人|双人)?(?:同框|入画|构图)|(?:避免|无需|没有|取消|放弃|非|未|禁止|不做|不作).{0,6}(?:同框|双人构图|入画)|画外|不入画|不要求|仅拍|只拍|空镜|上(?:一|个)?镜|前镜|下镜|下一镜/u.test(note))){
        report('pair_visibility','镜头要求同框，两个站位却都投影到画外。请核对入画人物、接触点和取景。'+framingHint(lock,...people),'spatial_lock.view')
      }
      const offered=new Set(list(original.refs).map(v=>clean(v?.asset_id || v?.id || v)))
      for(const p of list(lock.positions))if(p?.screen_side==='offscreen'){
        const actor=clean(p.character_id)
        if(actor && Array.isArray(original.refs) && refs.includes(actor) && !offered.has(actor)){
          report('offscreen_reference',`${actor} 仅在画外且不在本镜 refs，不能从全场名单补挂；按本镜参考与原变体ID复核。`,'spatial_lock.reference_ids')
        }
      }
      if(continuous(prev,s) && prev.spatial_lock) {
        const old=prev.spatial_lock
        const neutralChange=old.camera_side!==lock.camera_side && [old.camera_side,lock.camera_side].includes('neutral')
        if(lock.cut_type!=='reestablish' && (old.axis_id!==lock.axis_id || old.camera_side!==lock.camera_side)){
          const guidance=neutralChange?'同场 match 和 reframe 须保持侧别，空镜也不默认改为 neutral。若确需切换至中性机位或从中性机位换侧，用 reestablish 并写明可见过渡。':'反打不自动换侧；若确需越轴须重建并写可见过渡。'
          report('axis_flip',`同场 ${sid(prev)} ${clean(old.axis_id)} / ${clean(old.camera_side)} → ${clean(lock.axis_id)} / ${clean(lock.camera_side)}，${guidance}`)
        }
        if(lock.cut_type==='match' && old.match_out!==lock.match_in) report('unmatched_cut','前镜收幅与起幅接点不一致。本镜 cut_type=match，spatial_lock.match_in 须逐字继承前镜 '+sid(prev)+' 的 match_out。','spatial_lock.match_in')
        if(lock.cut_type!=='match' && !present(lock.transition_reason)) report('missing_transition','重新构图或建轴须说明过渡','spatial_lock.transition_reason')
        if(lock.cut_type==='match' && old.door && lock.door && old.door.view_side!==lock.door.view_side) report('view_flip','门内外反向机位须重构图或建轴','spatial_lock.cut_type')
        if(lock.view && old.view && viewChanged(old,lock) && lock.cut_type==='match') report('scene_geometry','观察点改变须明确 reframe 或 reestablish 并写理由。核对前镜末视角和本镜起幅的 eye、target、hfov，在本镜 spatial_lock 修正 cut_type 和 transition_reason。')
        if(!lock.view && !present(lock.transition_reason)) for(const p of list(lock.positions)) {
          const before=list(old.positions).find(a=>a?.character_id===p?.character_id)
          if(leftRight.includes(before?.screen_side) && leftRight.includes(p?.screen_side) && before.screen_side!==p.screen_side) report('position_flip',`${p.character_id} 从 ${sid(prev)} 的 ${before.screen_side} 无过渡翻至 ${p.screen_side}，核对人物走位或重构图接点。`,'spatial_lock.positions')
        }
      }
      if(prev?.scene_id && s.scene_id && s.scene_id!==prev.scene_id && lock.cut_type!=='reestablish') report('scene_axis',`切换场景须明确重建空间。前镜 ${sid(prev)} 从 ${prev.scene_id} 切到本镜 ${s.scene_id}，请用 reestablish 并写明 transition_reason。`,'spatial_lock.cut_type')
      if(doorAction(s) || doorAction(original)) {
        const door=lock.door
        const action=doorEvidence(s.action)
        inspectDoor(door,people,report,lock.layout?.openings,action)
        if(door?.id) {
          if(doorKnock(action) && !/开门|推开|拉开|打开|关门|开启|由窄变宽/u.test(action) && door.from!==door.to) report('door_move','单纯敲门不得改变门扇开度','spatial_lock.door')
          if(/门缝由窄变宽|(?:推开|拉开|打开|开启).{0,6}门/u.test(action) && door.from===door.to) report('door_still','开门动作缺少开度变化','spatial_lock.door')
          const key=JSON.stringify([s.scene_id,door.id,door.active_leaf]),last=lastDoor.get(key)
          if(last && (last.hinge_side!==door.hinge_side || last.swing!==door.swing)) report('door_flip','同一门扇铰链侧或内外开向翻转','spatial_lock.door')
          if(last && !s.discontinuity_reason && last.to!==door.from) report('door_jump','门扇开度与上次收幅不连续','spatial_lock.door.from')
          lastDoor.set(key,door)
        }
      }
      if(original.spatial_lock && !equal(mapShot(original).spatial_lock,mapShot(directors.get(id))?.spatial_lock)) report('lock_changed','导演改写或丢失上游已定空间锁')
    } else if(roleId==='08') {
      const topology=rows.find(row=>clean(row?.scene_id)===clean(s.scene_id))?.spatial_topology_locked
      if(lock.layout)for(const msg of sceneSpaceErrors(rows.find(row=>clean(row?.scene_id)===clean(s.scene_id)),lock.layout))report('scene_geometry',msg,'spatial_topology_locked.layout')
      topologyConflicts(clean(topology?.landmark),lock,framing.get(id),report)
      if(!topology || !Object.values(topology).some(v=>present(v))) report('missing_topology','场景缺少固定地标与空间拓扑','spatial_topology_locked')
      if(lock.door) {
        const def=list(topology?.doors).find(d=>d?.id===lock.door.id && d?.active_leaf===lock.door.active_leaf)
        if(!def || def.hinge_side!==lock.door.hinge_side || def.swing!==lock.door.swing) report('door_topology','场景门扇与导演铰链侧、开向不匹配','spatial_topology_locked.doors')
      }
    } else if(roleId==='12') {
      const compared=list(rows.find(r=>sid(r)===id)?.context_compared).map(v=>typeof v==='string'?v:sid(v))
      if(!compared.includes(id) || prev && !compared.includes(sid(prev))) report('review_scope','终审缺本镜或前镜比较证据','context_compared')
    } else {
      const candidates=rows.filter(row=>sid(row)===id)
      if(!candidates.length) report('missing_delivery','缺少该镜空间交付')
      // Auto previews bind the reviewed director's lock by shot ID. The
      // diagnostic must compare that same resolved lock, without rewriting
      // the downstream record or permitting an explicit null/override.
      const source=directors.get(id)
      const inherited=draftInheritance && ['05','06','10','11'].includes(roleId) &&
        outputs['04']?.stage_reviewed===true && outputs['04']?.generation_status==='completed' &&
        id && upstream('04').filter(d=>sid(d)===id).length===1 &&
        safeLock(source?.spatial_lock) && equal(lock,mapShot(source).spatial_lock) &&
        (!original.spatial_lock || equal(lock,mapShot(original).spatial_lock)) &&
        source.scene_id && original.scene_id===source.scene_id
      for(const row of candidates) {
        const effective=inherited && !Object.hasOwn(row,'spatial_lock') && (!row.scene_id || row.scene_id===source.scene_id)
          ?mapShot(source).spatial_lock:mapShot(row)?.spatial_lock
        if(!equal(lock,effective)) report('lock_changed','空间锁与04不一致或丢失')
        if(['10','11'].includes(roleId)) {
          const field=roleId==='10'?'reference_slots':'asset_refs'
          const refs=list(row[field]).map(v=>clean(v?.asset_id || v?.id || v))
          if(refs.some(ref=>!ref) || new Set(refs).size!==refs.length) report('reference_invalid','参考槽位重复或为空',field)
          if(list(lock.reference_ids).some(ref=>!refs.includes(clean(ref)))) report('reference_missing','必要挂图未继承',field)
          if(roleId==='11') {
            const produced=upstream('10').filter(r=>sid(r)===id).flatMap(r=>list(r.reference_slots).map(v=>clean(v?.asset_id)))
            if(outputs['10'] && !equal(produced,refs)) report('reference_changed','挂图身份或顺序与10号交付不符',field)
            for (const field of ['start_state','end_state','duration_sec']) if (s[field]!=null && !equal(s[field],row[field])) report('state_changed','11号丢失或改写04的 '+field,field)
            const line=s.dialogue?.line ?? s.dialogue?.text ?? s.dialogue
            if(present(line) && line!==(row.dialogue?.line ?? row.dialogue)) report('dialogue_loss','11号交付未保留导演台词','dialogue')
          }
        }
      }
    }
  }
  return findings
}
