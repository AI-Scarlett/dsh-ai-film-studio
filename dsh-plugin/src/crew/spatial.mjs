import {maskBrief} from '../production/mask-schedule.mjs'
import {geometryBrief,cutBrief,mapShot,spatialSequence,viewChanged,sceneSpaceErrors} from '../production/scene-space.mjs'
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
  return text.replace(/(?:不曾|没有|并未|尚未|不再|无需|禁止|避免|不要|不得|不能|不敢|不|未|没)(?:再|去|曾|用手|伸手|直接|涉及|需要|发生)*(?:(?:触碰|碰到|接触|碰|操作|推开|拉开|打开|关闭|敲击|拍打|转动|握住|推|拉|开|关|敲|拍|撞|踢)(?:了|过|动|任何|这扇|那扇|木|玻璃|店|大|铁|两侧的)*门(?:扇|板|把手|闩|轴|锁)?|门扇(?:交互|动作|操作|开合|移动))/gu,' ')
}
function doorAction(s) {
  if(s?.spatial_lock?.door)return true
  // “拍向玻璃门” describes the camera, “敞开的门” describes a state.
  // Remove only the ambiguous verb, not a second operation in that clause.
  return [s?.action,s?.image_description,s?.blocking_summary,...list(s?.actions).map(v=>[v?.verb,v?.target_id].join(' '))]
    .some(value=>String(value||'').split(/[，。；,;\n]/u).some(part=>{
      const text=doorEvidence(part).replace(/(?<!手|掌|拳)(?:拍向|拍摄|拍到|拍出|拍下)|(?:敞开|打开|半开|关闭)(?=的|着的)|关着的/gu,'')
      return doors.test(text) && !nonHinged.test(text)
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
export function spatialContract(roleId) {
  if (!jobFields[roleId]) return null
  return {version:2,geometry:geometryBrief+cutBrief+(['04','11','12'].includes(roleId)?maskBrief:''),assignment:jobFields[roleId],
    scope:'每镜交付机位参照物、朝向和完整摄影设计。空间锁在相邻同场、多人、平开门交互或有上游空间锁时必填。只记录确实入画/使用的参考；未提供依据则列待核问题，不能杜撰资产或默认通过。总片长是预算提示，超出可建议调整或增补镜头，不得删戏、改对白或挤压动作。',
    spatial_lock:{axis_id:'稳定的动作轴或人物连线ID',camera_side:'A|B|neutral',camera_anchor:'相对于固定建筑/桌角的机位',camera_facing:'镜头朝向的实物或人物',cut_type:'match|reframe|reestablish',match_in:'接续前镜的可见落点',match_out:'本镜末态',positions:[{character_id:'人物ID',world_mark:'固定地标名',screen_side:'有平面图填auto，单人简镜可填left|center|right|offscreen',facing:'身体朝向',gaze_target:'视线对象'}],reference_ids:['本镜必要的资产ID，无挂图填空数组']},
    cut:'同场match保持同一轴与侧别，match_in逐字继承前镜match_out。改变构图用reframe，改变轴或越轴用reestablish，附transition_reason与可见过渡。',
    door:'仅平开门交互加 spatial_lock.door={id,active_leaf:left|right|single,hinge_side:left|right,swing:inward|outward,view_side:inside|outside,actor_id,actor_side:inside|outside,motion:push|pull|hold,from:closed|ajar|open,to:closed|ajar|open}。左右固定以门外朝门内为准。绕固定铰链转动，不平移。手先触自由边/把手，避让扫掠区后过门，动作完成才松手。未转动（敲门）用hold。'
  }
}

function inspectDoor(door,people,report) {
  const fail=message=>report('door_geometry',message,'spatial_lock.door')
  if(!door || !present(door.id) || !leftRight.includes(door.hinge_side) || !['single',...leftRight].includes(door.active_leaf) || !['inward','outward'].includes(door.swing)) return fail('缺少门扇ID、铰链侧、活动扇或开向')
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

export function spatialFindings(roleId,data,shots=[],outputs={}) {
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
  if(roleId==='04')for(const f of spatialSequence(timeline))findings.push({shot_id:f.id,code:'scene_geometry',field:'spatial_lock',responsible_agent:'04',message:f.id+' '+f.message})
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
      const names=[...new Set([...actors(s),...actors(original)])]
      for(const key of ['axis_id','camera_anchor','camera_facing','match_in','match_out']) if(!present(lock[key])) report('missing_anchor',`空间锁缺少 ${key}`,`spatial_lock.${key}`)
      if(!['A','B','neutral'].includes(lock.camera_side) || !['match','reframe','reestablish'].includes(lock.cut_type)) report('invalid_axis','机位侧或衔接类型未明确')
      const people=list(lock.positions).map(p=>clean(p?.character_id))
      if(!Array.isArray(lock.positions) || new Set(people).size!==people.length || names.some(n=>!people.includes(n))) report('missing_position','人物站位重复或缺失'+(names.some(n=>!people.includes(n))?'：'+names.filter(n=>!people.includes(n)).join('、'):''),'spatial_lock.positions')
      for(const p of list(lock.positions)) if(!present(p?.character_id) || ![...leftRight,'center','offscreen'].includes(p.screen_side) || !present(p.facing) || !present(p.gaze_target)) report('missing_facing','缺少人物屏幕侧、身体朝向或视线目标','spatial_lock.positions')
      const refs=list(lock.reference_ids).map(clean)
      if(!Array.isArray(lock.reference_ids) || refs.some(x=>!x) || refs.length!==new Set(refs).size) report('invalid_refs','参考资产ID为空、重复或缺少清单','spatial_lock.reference_ids')
      const speaker=clean(original.dialogue_character_id || original.dialogue?.character_id)
      const offered=new Set(list(original.refs).map(v=>clean(v?.asset_id || v?.id || v)))
      for(const p of list(lock.positions))if(p?.screen_side==='offscreen'){
        const actor=clean(p.character_id)
        if(actor && actor===speaker && original.dialogue_mode==='on_screen' && present(original.dialogue?.line ?? original.dialogue?.text ?? original.dialogue)){
          report('speaker_visibility',`${actor} 的原句为 on_screen，站位却是 offscreen；复核画面和口型，不能将原句改作画外音。`,'spatial_lock.positions')
        }
        if(actor && Array.isArray(original.refs) && refs.includes(actor) && !offered.has(actor)){
          report('offscreen_reference',`${actor} 仅在画外且不在本镜 refs，不能从全场名单补挂；按本镜参考与原变体ID复核。`,'spatial_lock.reference_ids')
        }
      }
      if(continuous(prev,s) && prev.spatial_lock) {
        const old=prev.spatial_lock
        if(lock.cut_type!=='reestablish' && (old.axis_id!==lock.axis_id || old.camera_side!==lock.camera_side && ![old.camera_side,lock.camera_side].includes('neutral'))) report('axis_flip',`同场 ${sid(prev)} ${clean(old.axis_id)} / ${clean(old.camera_side)} → ${clean(lock.axis_id)} / ${clean(lock.camera_side)}，反打不自动换侧；若确需越轴须重建并写可见过渡。`)
        if(lock.cut_type==='match' && old.match_out!==lock.match_in) report('unmatched_cut','前镜收幅与起幅接点不一致','spatial_lock.match_in')
        if(lock.cut_type!=='match' && !present(lock.transition_reason)) report('missing_transition','重新构图或建轴须说明过渡','spatial_lock.transition_reason')
        if(lock.cut_type==='match' && old.door && lock.door && old.door.view_side!==lock.door.view_side) report('view_flip','门内外反向机位须重构图或建轴','spatial_lock.cut_type')
        if(lock.view && old.view && viewChanged(old,lock) && lock.cut_type==='match') report('scene_geometry','观察点改变须明确 reframe 或 reestablish 并写理由')
        if(!lock.view && !present(lock.transition_reason)) for(const p of list(lock.positions)) {
          const before=list(old.positions).find(a=>a?.character_id===p?.character_id)
          if(leftRight.includes(before?.screen_side) && leftRight.includes(p?.screen_side) && before.screen_side!==p.screen_side) report('position_flip',`${p.character_id} 从 ${sid(prev)} 的 ${before.screen_side} 无过渡翻至 ${p.screen_side}，核对人物走位或重构图接点。`,'spatial_lock.positions')
        }
      }
      if(prev?.scene_id && s.scene_id && s.scene_id!==prev.scene_id && lock.cut_type!=='reestablish') report('scene_axis','切换场景须明确重建空间','spatial_lock.cut_type')
      if(doorAction(s) || doorAction(original)) {
        const door=lock.door
        inspectDoor(door,people,report)
        if(door?.id) {
          const action=String(s.action || '')
          if(/敲.{0,6}门/u.test(action) && !/开门|推开|拉开|打开|关门|开启/u.test(action) && door.from!==door.to) report('door_move','单纯敲门不得改变门扇开度','spatial_lock.door')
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
      for(const row of candidates) {
        if(!equal(lock,mapShot(row)?.spatial_lock)) report('lock_changed','空间锁与04不一致或丢失')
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
