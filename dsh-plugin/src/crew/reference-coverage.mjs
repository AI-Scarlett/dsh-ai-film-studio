const list=x=>Array.isArray(x)?x:[]
const ids=xs=>list(xs).map(r=>r?.asset_id||r?.id||r).filter(x=>typeof x==='string').map(x=>x.trim().replace(/^@/u,''))
function expand(specs,keys){
  const result=new Set(ids(keys))
  for(const k of result){
    const spec=specs.get(k)
    if(spec?.parentId)result.add(spec.parentId)
    for(const id of ids(spec?.componentIds))result.add(id)
  }
  return result
}

// A planned reference can remain in the story while leaving the frame.
// Only a matching director decision AND a scoped prop record can narrow it.
// A handoff by itself, or a prop missing from a list, proves nothing.
export function shotVisualState(shot,director,props,previousPart){
  const planned=list(shot.visual_state),locked=director?.spatial_lock?.reference_ids
  if(!shot.shot_id || director?.shot_id!==shot.shot_id || !Array.isArray(locked) || !Array.isArray(director.visual_state))return planned
  const required=expand(new Map(list(shot.visual_specs).map(v=>[v.id,v])),locked)
  return planned.map(v=>{
    if(!v?.visible || !v.id || v.visibleQuantity>0 || required.has(v.id))return v
    const decisions=director.visual_state.filter(d=>d?.id===v.id)
    if(decisions.length!==1 || decisions[0].visible!==false || decisions[0].visibleQuantity>0)return v
    const states=list(props).filter(p=>p?.prop_id===v.id).flatMap(p=>list(p.state_timeline))
    const records=states.filter(t=>t?.shot_id===shot.shot_id)
    // 09 can record a continuous hold once, on the previous part. Accept
    // only explicit framing changes at that exact edge, never a distant row.
    const carry=records.length===0 && previousPart && states.filter(t=>t?.shot_id===previousPart)
    const fromEdge=carry?.length===1 && /(?:^|[。；])(?:后续|下(?:一)?镜)[^，。；不未非]{0,20}仅(?:因|随)构图出画(?=[，。；]|$)/u.test(carry[0].condition)
    if(records.length!==1 && !fromEdge)return v
    const t=fromEdge?carry[0]:records[0],d=decisions[0],position=String(t.position||'').trim()
    if(!fromEdge && (t.visible===true || t.offscreen===false || t.visibleQuantity>0))return v
    if(!fromEdge && t.offscreen!==true && t.visible!==false &&
      (!/(?:位于|处于|留在|保持在|在)画外[。.]?$|随(?:镜头|景别)[^，。；]{0,18}(?:切换|而)出画[。.]?$/u.test(position) ||
       /未|不|非|没有|入画|可见|镜内|画内|可能|随后|再度/u.test(position)))return v
    // Do not infer a transfer or change total quantity from a crop.
    if(d.holderId!==undefined && t.holder!==undefined && t.holder!==d.holderId)return v
    if(v.holderId && d.holderId && v.holderId!==d.holderId)return v
    const held=typeof d.holderId==='string' && d.holderId && t.holder===d.holderId &&
      list(director.spatial_lock.positions).some(p=>p?.character_id===d.holderId)
    return {...v,visible:false,visibleQuantity:0,...(held?{holderId:d.holderId,holder:typeof d.holder==='string'?d.holder:v.holder}:{})}
  })
}

// Require an actual visible plan binding AND a local 09 state record. A
// catalogue entry or an offscreen mention alone never requires another slot.
export function missingPropReferences(shot,props,refs){
  if(!['multi_ref','ref_video'].includes(shot.ai_mode))return []
  const specs=new Map(list(shot.visual_specs).map(v=>[v.id,v]))
  const expected=expand(specs,[...specs.keys()]),provided=expand(specs,refs)
  const missing=[]
  for(const v of list(shot.visual_state)){
    if(!v?.visible || v.visibleQuantity===0 || !expected.has(v.id) || provided.has(v.id))continue
    const prop=list(props).find(p=>p.prop_id===v.id)
    if(list(prop?.state_timeline).some(t=>t?.shot_id===shot.shot_id && t.visible!==false && !t.offscreen))missing.push(v.id)
  }
  return missing
}

// A slot can come from this shot's plan or the director's explicit lock.
// Catalogue membership alone never establishes that an asset is in this shot.
export function foreignSlots(shot,director,slots){
  // Older records can carry just a partial list of derivatives. They
  // do not define the complete manifest of regular asset ids.
  if(!Array.isArray(shot.refs) && !Array.isArray(director?.spatial_lock?.reference_ids))return []
  const known=[...ids(shot.visual_specs),...ids(shot.refs)]
  if(!known.length || !['multi_ref','ref_video','i2v'].includes(shot.ai_mode))return []
  const allowed=new Set([...known,...(shot.ai_mode==='i2v'?[]:ids(director?.spatial_lock?.reference_ids))])
  return slots.filter(id=>!allowed.has(id))
}

export function referenceErrors(role,shots,data,outputs){
  const errors=[]
  for(const shot of shots){
    if(!['multi_ref','ref_video','i2v'].includes(shot.ai_mode))continue
    const id=shot.shot_id
    const images=role==='10'?data:outputs['10']?.data
    const tasks=list(images?.image_tasks).filter(r=>r?.shot_id===id)
    const slots=tasks.flatMap(r=>ids(r.reference_slots))
    if(role==='10'){
      const props=outputs['09']?.data?.props
      const director=list(outputs['04']?.data?.shots).find(row=>row.shot_id===id)
      const foreign=foreignSlots(shot,director,slots)
      if(foreign.length)errors.push(id+' reference_slots 含本镜未指定的素材 '+foreign.join('、'))
      if(shot.ai_mode==='i2v'){
        if(slots.length!==1)errors.push(id+' reference_slots 只能交付一张合成后的首帧')
        continue
      }
      // An empty opening frame can still require an actor later in the
      // take. Slots serve the entire video. Only a registered derivative
      // can cover its parent (never the reverse).
      const specs=new Map(list(shot.visual_specs).map(v=>[v.id,v]))
      const order=ids(shot.refs),lock=director?.spatial_lock
      const required=ids(lock?.reference_ids)
      const provided=expand(specs,slots)
      const absent=required.filter(ref=>!provided.has(ref))
      if(absent.length)errors.push(id+' reference_slots 缺导演指定参考 '+absent.join('、')+'。按本镜 refs 原序挂齐整镜必需资产，稍后入画的人物也须绑定，首帧按实际起幅绘制，不让人物提前出现。')
      const offsets=slots.map(ref=>order.indexOf(ref)).filter(n=>n>=0)
      if(new Set(slots).size!==slots.length || offsets.some((n,i)=>i>0 && n<offsets[i-1]))errors.push(id+' reference_slots 重复或顺序错误，按本镜 refs 原序 '+JSON.stringify(order)+
        (tasks.length>1?'。当前同一 shot_id 返回了 '+tasks.length+' 行，整镜只提交一次槽位。起幅和落幅不得重复挂同一组图。':''))
      const missing=missingPropReferences({...shot,visual_state:shotVisualState(shot,director,props)},props,slots)
      if(missing.length)errors.push(id+' reference_slots 缺少预排可见且有本镜道具记录的 '+missing.join('、'))
    }else if(role==='11' && slots.length){
      const row=list(data.shots).find(r=>r?.shot_id===id)
      if(row && JSON.stringify(ids(row.asset_refs))!==JSON.stringify(slots))errors.push(id+' asset_refs 须逐项遵循 10 号槽位 '+JSON.stringify(slots))
    }
  }
  return errors
}

// Newly registered 09 props can be absent from the original slot plan.
// Warn on a positive camera requirement and matching local state only.
// A holder or a carried state on another shot cannot establish visibility.
export function unplannedFocusProps(shot,camera,props,bindings){
  if(!['multi_ref','ref_video'].includes(shot.ai_mode) || !shot.shot_id || camera?.shot_id!==shot.shot_id)return []
  const provided=expand(new Map([...list(shot.visual_specs),...list(bindings)].map(v=>[v.id,v])),bindings)
  const fields=[camera.focus_target,...[camera.framing_must_include].flat()].filter(v=>typeof v==='string')
    .flatMap(v=>v.split(/[，；。;\n]/u)).filter(v=>!/(?:不|无须|避免|排除|不可见|画外|出画|禁止|无需)/u.test(v))
  const missing=new Set()
  for(const p of list(props)){
    if(!p?.prop_id || typeof p.name!=='string' || p.name.trim().length<2 || provided.has(p.prop_id))continue
    if(!fields.some(t=>t.includes(p.name)))continue
    const states=list(p.state_timeline).filter(t=>t?.shot_id===shot.shot_id)
    if(states.length!==1 || states[0].offscreen || states[0].visible===false || states[0].visibleQuantity===0)continue
    if(new Set(list(p.state_timeline).map(t=>t?.shot_id).filter(Boolean)).size>1)missing.add(p.prop_id)
  }
  return [...missing]
}

// Keep a missing ledger entry distinct from a missing image slot. Require
// an earlier holder, the same actor's opening and closing evidence, and
// confirmation in the action. Never create a new state or infer a transfer.
export function heldLedgerGaps(props,previous,current){
  if(!previous?.id || !current?.id || previous.sourceKind!=='crew' || current.sourceKind!=='crew' ||
    !current.shotIR?.director?.scene_id || current.shotIR.director.scene_id!==previous.shotIR?.director?.scene_id)return []
  const gaps=[]
  for(const prop of list(props)){
    const timeline=list(prop?.state_timeline)
    if(!prop?.prop_id || !prop.name || typeof prop.name!=='string' || timeline.some(t=>t?.shot_id===current.id))continue
    const earlier=timeline.filter(t=>t?.shot_id===previous.id)
    const held=earlier[0]
    if(earlier.length!==1 || held.visible===false || held.offscreen || !held.holder || typeof held.holder!=='string')continue
    const actor=list(current.performances).filter(a=>a?.character_id===held.holder && a.shot_id===current.id)
    if(actor.length!==1)continue
    const pose=actor[0],opening=pose.start_pose,closing=pose.end_pose
    if(![opening,closing,current.action].every(t=>typeof t==='string' && t.length>0) ||
       !/手持|握着|握住|捧着|端着|端碗|提着|抱着|拿着|手握|手中/u.test(opening) ||
       /未持|未拿|未握|不再|没有|并未|放下|已交|离手|手空|画外|未入画|空手|不可见|待确认/u.test(opening+closing))continue
    const short=prop.name.split('的').at(-1)
    if(!short || !/^[\p{Script=Han}]{1,12}$/u.test(short) ||
       (short.length===1 && !/勺|碗|伞|杯|笔|包|灯|扇|刀|书|筷|壶|球|杖/u.test(short)) ||
       list(props).filter(p=>typeof p?.name==='string' && p.name.includes(short)).length!==1 ||
       ![opening,closing,current.action].every(t=>t.includes(short)))continue
    gaps.push(current.id+' 09 道具 '+prop.prop_id+' 缺该镜 state_timeline。前镜登记 '+held.holder+
      '，06本镜起姿和收势分别为 '+JSON.stringify([opening,closing])+'，11动作亦提及该物。按原稿及持有依据核实并逐镜登记，禁止推断未指定手别或新增交接。')
  }
  return gaps
}

// In an unlocked director draft, a verbatim list of all source sheets can
// only mean the single planned composite. Preserve the source list in the
// review report. Partial lists and guesses must still go back to the author.
export function directorLayoutSlot(row,batch,receipts){
  const lock=row?.spatial_lock
  if(!lock || !row.shot_id || [row,lock].some(r=>r.human_decision || r.field_decisions || r.locked || r.approved ||
    r.status && !['DRAFT','REVIEW'].includes(r.status)))return row
  const plans=list(batch).filter(r=>r?.shot_id===row.shot_id),plan=plans[0]
  if(plans.length!==1 || plan.ai_mode!=='multi_ref' || list(plan.refs).length!==1 || list(plan.visual_specs).length!==1)return row
  const spec=plan.visual_specs[0],parts=list(spec?.componentIds)
  if(spec?.kind!=='layout' || spec.parentId || !spec.name?.trim?.() || spec.id!==plan.refs[0] ||
     spec.id!=='layout:'+row.shot_id+':'+parts.length || parts.length<2 ||
     new Set(parts).size!==parts.length || list(lock.reference_ids).length!==parts.length ||
     !parts.every((id,i)=>typeof id==='string' && /^[LCP]\d+$/u.test(id) && id===lock.reference_ids[i]))return row
  receipts.push({shot_id:row.shot_id,componentIds:[...parts],reference_id:spec.id})
  return {...row,spatial_lock:{...lock,reference_ids:[spec.id]}}
}

// The physical slot list and the visual contents of a plate are different
// contracts. Supply the actual per-shot list even on a selective resubmission.
export function layoutSlotBrief(role,batch){
  if(!['04','10','11'].includes(role) || !list(batch).some(s=>s?.ai_mode==='multi_ref' &&
    list(s.visual_specs).some(v=>v?.kind==='layout')))return ''
  const columns={'04':'spatial_lock.reference_ids','10':'reference_slots 中的 asset_id','11':'asset_refs'}
  const refs=list(batch).map(s=>[s.shot_id,s.refs])
  const intro='\n【合成图及本批逐镜槽位】'+columns[role]+' 逐镜使用以下预排编号及顺序。'+
    JSON.stringify(refs)+' layout: 开头的是一张合成图，componentIds 是图内来源，不能展开成额外槽位。布景地标、倒影、画外目标或他镜挂图都不增加本镜槽位。按原文交代画内实际物件、状态、持有人与作用，不可因未单独挂图而删去原文事实。'
  if(role!=='04')return intro
  const moving=batch.some(s=>/(?:椅|凳|桌).{0,8}(?:挪|移动|拉开|推开)|(?:挪|移动|拉开|推开).{0,8}(?:椅|凳|桌)/u.test(s.action))
  return intro+' 说话时按真实机位投影验算，画内发言人口型须在水平视场内，避免背拍。'+
    (moving?'\n【活动家具】按实际动作判断家具是否移动。移动的件在 prop_handoff 逐镜写明起点、动作与落点，不能同时登记成贯穿全场的固定家具或固定格位。可在 points 标出前后位置，固定坐标不代表物件全程在场。首次排图先看完整动作。若人物先在椅旁挪椅再坐下，提前分别登记站位、坐位和椅子起落点，不要先写成已坐下。仅按实际关系决定各点能否重合，后镜不改已锁坐标。本人未移步时沿用本人原站位点。若确有走位、坐到新位置，须在 action 和 positions.move_evidence 逐字引用实际走位或坐到的动作。':'')
}
