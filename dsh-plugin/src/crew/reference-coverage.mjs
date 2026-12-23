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
    const slots=list(images?.image_tasks).filter(r=>r?.shot_id===id).flatMap(r=>ids(r.reference_slots))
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
      if(new Set(slots).size!==slots.length || offsets.some((n,i)=>i>0 && n<offsets[i-1]))errors.push(id+' reference_slots 重复或顺序错误，按本镜 refs 原序 '+JSON.stringify(order))
      const missing=missingPropReferences({...shot,visual_state:shotVisualState(shot,director,props)},props,slots)
      if(missing.length)errors.push(id+' reference_slots 缺少预排可见且有本镜道具记录的 '+missing.join('、'))
    }else if(role==='11' && slots.length){
      const row=list(data.shots).find(r=>r?.shot_id===id)
      if(row && JSON.stringify(ids(row.asset_refs))!==JSON.stringify(slots))errors.push(id+' asset_refs 须逐项遵循 10 号槽位 '+JSON.stringify(slots))
    }
  }
  return errors
}
