// Read-only compatibility for explicit older ledger statements. Never
// infer invisibility from possession, a pocket alone or an ambiguous cue.
export function propView(t){
  if(!t || t.visible!=null || t.offscreen!=null || t.visibleQuantity>0 || typeof t.position!=='string')return t
  const pos=t.position.trim(),condition=String(t.condition||'')
  if(/^(?:[\p{L}\d]{1,12})?画外持有[；;]\s*offscreen\s*=\s*true[。.]?$/u.test(pos) &&
    !/入画|画内|入镜|可见|露出|离手|交接|转交|移至|出现|镜内|显露|取出|展示|递出|画中|offscreen|visible/u.test(condition) &&
    !/非|不是|不在|可能|先|后|从|转入/u.test(pos))return {...t,offscreen:true}
  if(/^(?:[\p{L}\d]{1,12})?衣袋内[；;](?:尚未取出|本镜明确尚未出现或离开衣袋)[。.]?$/u.test(pos) &&
    /^(?:收纳状态[，,])?外观未展示[。.]?$/u.test(condition) && !/非|不在|先|从|取出后/u.test(pos))return {...t,visible:false}
  return t
}
export function hiddenProp(t){
  const v=propView(t)
  return v?.visible===false || v?.offscreen===true
}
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
    if(!fromEdge && !hiddenProp(t) &&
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
    if(list(prop?.state_timeline).some(t=>t?.shot_id===shot.shot_id && !hiddenProp(t)))missing.push(v.id)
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

const imageUses=new Set(['identity','scene','prop','style','composition','action','camera','continuity'])
// A framing addition is already part of the reviewed image manifest.
// Only collapse a verbatim second copy at the tail of a new video draft.
function reviewedSlots(image,id){
  if(image?.stage_reviewed!==true)return
  const tasks=list(image.data?.image_tasks).filter(t=>t?.shot_id===id)
  if(tasks.length!==1 || tasks[0].task_type!=='I2V_KEYFRAME')return
  const slots=list(tasks[0].reference_slots)
  if(!slots.length || slots.some(r=>typeof r?.asset_id!=='string' || !r.asset_id.trim() ||
      !imageUses.has(r.purpose)))return
  const keys=slots.map(r=>r.asset_id)
  if(new Set(keys).size===keys.length)return keys
}

export function videoSlotBrief(batch,image){
  const rows=list(batch).flatMap(shot=>{
    const keys=reviewedSlots(image,shot.shot_id)
    return keys?[[shot.shot_id,keys]]:[]
  })
  return rows.length?'\n【已审逐镜槽位】asset_refs 逐镜原样复制对应数组一次。以下已经是完整清单，已含构图补充道具，禁止再次拼接 framing_refs、refs 或组件。'+JSON.stringify(rows):''
}

export function collapseFramingEcho(data,batch,image,generated){
  const changes=[]
  const guarded=r=>!r || r.locked || r.approved || r.field_decisions || r.human_decision ||
    r.status && !['REVIEW','DRAFT'].includes(r.status)
  if(guarded(data) || data.partial_delivery || data.unresolved_issues?.length)return changes
  for(const shot of list(batch)){
    const id=shot.shot_id,extra=list(shot.framing_refs)
    if(!id || !generated.includes(id) || !extra.length || shot.locked || shot.approved ||
      !['ref_video','multi_ref'].includes(shot.ai_mode) || batch.filter(s=>s.shot_id===id).length!==1)continue
    const rows=list(data.shots).filter(r=>r?.shot_id===id),row=rows[0]
    if(rows.length!==1 || guarded(row))continue
    const keys=reviewedSlots(image,id)
    if(!keys || extra.length>=keys.length || !extra.every((v,i)=>v===keys[keys.length-extra.length+i]) ||
      JSON.stringify(shot.refs)!==JSON.stringify(keys) ||
      JSON.stringify(row.asset_refs)!==JSON.stringify([...keys,...extra]))continue
    row.asset_refs=keys
    changes.push({shot_id:id,removed:[...extra]})
  }
  return changes
}

export function referenceErrors(role,shots,data,outputs,{requirePurpose=false}={}){
  const errors=[]
  for(const shot of shots){
    if(!['multi_ref','ref_video','i2v'].includes(shot.ai_mode))continue
    const id=shot.shot_id
    const images=role==='10'?data:outputs['10']?.data
    const tasks=list(images?.image_tasks).filter(r=>r?.shot_id===id)
    const slots=tasks.flatMap(r=>ids(r.reference_slots))
    if(role==='10'){
      if(requirePurpose)for(const task of tasks){
        if(task.task_type!=='I2V_KEYFRAME')continue
        const invalid=list(task.reference_slots).flatMap((r,i)=>!r?.asset_id || !imageUses.has(r.purpose)?[i+1]:[])
        if(invalid.length)errors.push(id+' reference_slots 第 '+invalid.join('、')+' 项须逐项提供 asset_id 和有效图像用途 purpose，按原序保留绑定。'+[...imageUses].join('、'))
      }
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
      const required=[...ids(lock?.reference_ids),...ids(shot.framing_refs)]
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
    if(states.length!==1 || hiddenProp(states[0]) || states[0].visibleQuantity===0)continue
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
    if(earlier.length!==1 || hiddenProp(held) || !held.holder || typeof held.holder!=='string')continue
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

// Resolve late framing requirements only in the prompt/preview projection.
// Never alter the original reference manifest or the director's signed row.
export function cameraReferencePlan(shot,outputs,catalog,cast){
  const sid=shot?.shot_id
  if(!sid || !['ref_video','multi_ref'].includes(shot.ai_mode) || !Array.isArray(shot.refs) ||
    !Array.isArray(catalog) || shot.locked || shot.approved || shot.human_decision || shot.source_shot_id ||
    shot.spatial?.lock || shot.oii)return shot
  const reviewed=['04','05','09'].every(id=>{
    const o=outputs?.[id]
    return o?.stage_reviewed===true && o.auto_draft===true && o.generation_status==='completed' &&
      !o.human_decision && !o.field_decisions && o.status==='DRAFT'
  })
  if(!reviewed)return shot
  const single=xs=>{const rows=list(xs).filter(r=>r?.shot_id===sid);return rows.length===1?rows[0]:null}
  const d=single(outputs['04'].data?.shots),c=single(outputs['05'].data?.shot_camera_specs)
  const props=list(outputs['09'].data?.props)
  if(!d || !c || d.locked || c.locked || d.approved || c.approved || !d.scene_id || d.scene_id!==shot.scene_id ||
    !Array.isArray(d.spatial_lock?.reference_ids) || !Array.isArray(c.framing_must_include))return shot
  const specs=list(shot.visual_specs)
  const bound=expand(new Map(specs.map(v=>[v.id,v])),shot.refs)
  const lock=ids(d.spatial_lock.reference_ids)
  if(!lock.length || lock.some(k=>!bound.has(k)) || specs.some(v=>v.kind==='layout' || v.kind==='keyframe'))return shot
  const extra=[]
  const excluded=/不|未|无须|无需|避免|排除|禁止|画外|镜外|出画|遮挡|可选|可能|若|假如/u
  const terms=name=>typeof name==='string'?[name,name.replace(/^(?:最后)?一[枝支朵只个枚束把本张]/u,'')].filter(v=>v.length>=2):[]
  for(const p of props){
    const k=p?.prop_id
    if(!k || bound.has(k) || props.filter(r=>r?.prop_id===k).length!==1)continue
    const src=catalog.filter(a=>(a?.id||a?.prop_id)===k)
    if(src.length!==1 || !p.name || src[0].name!==p.name || src[0].locked || p.locked)continue
    const t=single(p.state_timeline)
    if(!t || hiddenProp(t) || t.visibleQuantity===0 || !t.position || !t.condition ||
      /画外|镜外|不入画|不可见|尚未出现|未取出|收纳在/u.test(String(t.position).replace(/手中[；;][一-鿿]{2,4}不入画。?$/u,match=>t.holder && list(cast).some(actor=>actor?.id && actor.id!==t.holder && actor.name===match.slice(3).split('不入画')[0])?'手中':match)+t.condition) ||
      [...list(shot.visual_state),...list(d.visual_state)].some(v=>v?.id===k && (v.visible===false || v.visibleQuantity===0)))continue
    const cue=terms(p.name).find(name=>!catalog.some(a=>a!==src[0] && a?.name?.includes?.(name)) &&
      !props.some(q=>q!==p && q?.name?.includes?.(name)) &&
      c.framing_must_include.some(v=>typeof v==='string' && !excluded.test(v) && v.includes(name)))
    if(!cue)continue
    const mentions=String(d.prop_handoff||'').split(/[。；;]/u).some(v=>
      (v.includes(cue) || v.match(/[a-z0-9_-]+/giu)?.includes(k)) && !/画外|镜外|不可见|不入画|未出现|未取出|不展示/u.test(v))
    if(!mentions)continue
    extra.push({id:k,name:p.name,kind:'prop'})
  }
  if(!extra.length)return shot
  return {...shot,refs:[...shot.refs,...extra.map(v=>v.id)],visual_specs:[...specs,...extra],
    ...(Array.isArray(shot.prop_ids)?{prop_ids:[...new Set([...shot.prop_ids,...extra.map(v=>v.id)])]}:{}),
    framing_refs:extra.map(v=>v.id)}
}

// A cut may omit a reference that was needed by the preceding shot.
// Give the director the boundary, without inferring possession or visibility.
export function bindingCountercheck(tickets,plan){
  const t=list(tickets)[0],msg=t?.message
  if(list(tickets).length!==1 || t?.owner!=='04' || list(t.shot_ids).length!==1 ||
     typeof msg!=='string' || !/prop_ids/u.test(msg) || !/refs/u.test(msg))return
  const [sid]=t.shot_ids,rows=list(plan).filter(r=>r?.shot_id===sid)
  const ids=[...new Set(msg.match(/\bP\d+\b/gu))]
  if(!sid || rows.length!==1 || ids.length!==1 || !msg.includes(sid) ||
    !/(?:均|都|已|仍|同时)绑定(?:了|着)?\s*P\d+\b/u.test(msg))return
  const r=rows[0],k=ids[0]
  if(!Array.isArray(r.prop_ids)||!Array.isArray(r.refs)||!Array.isArray(r.visual_specs) ||
    r.refs.includes(k) || r.prop_ids.includes(k) || r.visual_specs.some(v=>v?.id===k || v?.parentId===k ||
      v?.kind==='layout' || list(v?.componentIds).includes(k)))return
  return '请复算原异议。该镜实值 '+JSON.stringify({shot_id:sid,prop_ids:r.prop_ids,refs:r.refs})+
    '，两列都找不到 '+k+'。核对原工单是否把交接、其他镜或台账误读成本镜绑定。不能凭文字推断已挂图；重新核对当前可见性、持有与全部绑定。真实冲突仍须退回。'
}

export function priorPropBrief(batch,plan){
  const cuts=[]
  for(const s of list(batch)){
    if(!s?.shot_id || !s.scene_id || !['ref_video','multi_ref'].includes(s.ai_mode) ||
      s.oii || s.source_shot_id || !Array.isArray(s.refs) || !Array.isArray(s.prop_ids) ||
      list(s.visual_specs).some(v=>['layout','keyframe'].includes(v?.kind)))continue
    const i=list(plan).findIndex(r=>r?.shot_id===s.shot_id)
    if(i<1 || plan[i]?.scene_id!==s.scene_id || plan[i-1]?.scene_id!==s.scene_id ||
      list(plan).filter(r=>r?.shot_id===s.shot_id).length!==1)continue
    const prev=plan[i-1]
    const missing=list(prev.visual_specs).filter(p=>p?.kind==='prop' && p.id && p.name &&
      list(prev.refs).includes(p.id) && list(prev.prop_ids).includes(p.id) &&
      !s.prop_ids.includes(p.id) && !s.refs.includes(p.id) &&
      !list(s.visual_specs).some(v=>v?.parentId===p.id || list(v?.componentIds).includes(p.id)))
    if(missing.length)cuts.push([prev.shot_id,s.shot_id,missing.map(p=>[p.id,p.name])])
  }
  return cuts.length?'\n【跨镜持物与预排】[前镜,本镜,仅前镜绑定的道具] '+JSON.stringify(cuts)+'。只凭前镜挂图不能判断本镜持有或可见。按原动作和前镜落点核实。若持续持有，prop_handoff 独立写明实物全名与持有人，不能删去持有事实。04 的 reference_ids 仅用本镜原 refs，不能补号。未绑定物件不擅自宣称已挂图或必然入画，交代真实动作、接触与取景需求。若仅本岗构图多写了无依据的可见断言，用 repair 改该句，不改原动作、不强制藏物。05 明列必入画后系统还须核对04交接、09同镜状态及原始登记才可补挂。真实物件冲突、原稿要求与取景不相容仍须指出。':''
}

export function framingRoster(batch){
  const rows=[]
  for(const s of list(batch)){
    const extra=list(s?.framing_refs)
    if(!extra.length || !s.shot_id || list(batch).filter(v=>v?.shot_id===s.shot_id).length!==1 ||
      new Set(extra).size!==extra.length || !extra.every(id=>typeof id==='string' && id &&
        [s.refs,s.prop_ids].every(xs=>list(xs).filter(k=>k===id).length===1) &&
        list(s.visual_specs).filter(v=>v?.kind==='prop' && v.id===id).length===1))continue
    rows.push({shot_id:s.shot_id,refs:s.refs,prop_ids:s.prop_ids,framing_refs:extra})
  }
  return rows.length?'\n【构图补充参考】当前生效表 '+JSON.stringify(rows)+'。framing_refs 已计入 refs 和 prop_ids，来源为导演交接、摄影必入画、同镜道具状态与原始登记。04早期参考表和旧退回单仅反映当时版本。10 按 refs 顺序逐一挂图，各填一个 purpose，按起幅实际状态绘制，禁止提前表现后续动作。11 只复制10最终槽位一次。12 对照实际10、11与 compiled_prompt 逐项核验，未绑定、实值冲突或缺证仍须退回。':''
}

// Only host slot validators can select the smaller regeneration set.
// Keep a complete, unlocked candidate. The merged batch still goes through
// referenceErrors and the full independent stage review.
export function referenceRedo(role,ids,previous,issues){
  const field=role==='10'?'image_tasks':role==='11'?'shots':null
  const rows=list(previous?.[field])
  if(!field || ids.length<2 || !list(issues).length || new Set(ids).size!==ids.length ||
    ids.some(id=>typeof id!=='string'||!/^CLIP_\d+$/u.test(id)) ||
    rows.length!==ids.length || ids.some(id=>rows.filter(r=>r?.shot_id===id).length!==1) ||
    previous.partial_delivery || previous.unresolved_issues?.length ||
    [previous,...rows].some(r=>r.locked||r.approved||r.human_decision||r.field_decisions||
      r.status && !['REVIEW','DRAFT'].includes(r.status)))return
  const targets=new Set()
  for(const issue of issues){
    const matches=ids.filter(id=>typeof issue==='string' && issue.startsWith(id+(role==='10'?' reference_slots ':' asset_refs ')))
    if(matches.length!==1)return
    targets.add(matches[0])
  }
  if(targets.size<ids.length)return {ids:ids.filter(id=>targets.has(id)),previous,issues}
}
