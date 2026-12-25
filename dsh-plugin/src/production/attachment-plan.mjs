// Only inputs to the final video call occupy video slots. Source plates
// baked into a composite are still traceable, without becoming extra slots.
const list=v=>Array.isArray(v)?v:[]
export function videoSlots(c){
  if(c.modality==='t2v')return []
  return list(['i2v','start_end'].includes(c.modality)?c.bindings:c.referenceList)
}
export function attachmentIssues(c){
  const rows=list(c.bindings),slots=list(c.referenceList)
  const errors=[]
  const ids=rows.map(b=>b?.id)
  if(ids.some(id=>typeof id!=='string'||!id.trim())||new Set(ids).size!==ids.length)
    errors.push('视频绑定缺少素材编号或编号重复')
  if(c.modality==='t2v' && slots.length)errors.push('文生视频不能投递图像槽位')
  if(['i2v','start_end'].includes(c.modality)){
    if(slots.length)errors.push('帧模式不得额外挂入合成原料或普通素材槽')
    if(c.modality==='i2v' && (rows.length!==1||rows[0]?.kind!=='keyframe'||rows[0].boundary==='end'))errors.push('图生视频必须只绑定一张成品首帧')
    if(c.modality==='start_end' && (rows.length!==2 || rows.some((r,i)=>r?.kind!=='keyframe' || r.boundary!==['start','end'][i])))errors.push('首尾帧须分别有来源，按首帧、尾帧顺序绑定成品静帧')
  }
  if(['ref_video','multi_ref','multi_shot'].includes(c.modality) && (slots.length!==rows.length ||
      slots.some((r,i)=>!r?.id||r.id!==ids[i]||r.picture!=null && Number(r.picture)!==i+1 ||
        rows[i]?.subject!=null && r.subject!==rows[i].subject)))
    errors.push('视频附件与当前镜头的绑定编号、顺序或主体不一致')
  const master=c.shotMaster?.reference_ids
  if(Array.isArray(master) && (ids.length!==master.length || ids.some((id,i)=>master[i]!==id)))
    errors.push('视频绑定与本镜主档不一致')
  return errors
}
