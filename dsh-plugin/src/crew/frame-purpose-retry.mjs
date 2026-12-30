const list=v=>Array.isArray(v)?v:[]
const assetId=v=>typeof v==='string'?v.trim().replace(/^@/u,''):''
const purpose=s=>typeof s==='string' && (/视频(?:的)?实际输入/u.test(s) ||
  /首帧|起幅(?:图|关键帧)|I2V_KEYFRAME/u.test(s) && /用途|交付关系|视频输入|实际输入|视频参考|用于视频|视频生成的首帧/u.test(s))

// Called only on the image role's local redesign. An image task describes
// what to make. Its task_type alone cannot authorize a new video input.
export function framePurposeRetry(batch,tasks,targets,issues){
  if(!list(issues).some(purpose))return ''
  const rows=[]
  for(const shot of list(batch)){
    const {shot_id,ai_mode,staging}=shot
    if(!shot_id || !list(targets).includes(shot_id) || !['multi_ref','ref_video','i2v'].includes(ai_mode))continue
    const matches=list(tasks).filter(t=>t?.shot_id===shot_id)
    const task=matches[0]
    if(matches.length!==1 || task.task_type!=='I2V_KEYFRAME' || typeof task.prompt!=='string' || !task.prompt.trim())continue
    const refs=list(shot.refs).map(r=>assetId(r?.asset_id || r?.id || r))
    const slots=list(task.reference_slots).map(r=>assetId(r?.asset_id || r))
    if(!refs.length || !slots.length || refs.includes('') || new Set(refs).size!==refs.length ||
       slots.some((id,i)=>!refs.includes(id) || i && refs.indexOf(id)<=refs.indexOf(slots[i-1])))continue
    const frames=slots.filter(id=>list(shot.visual_specs).some(v=>v?.id===id && v.kind==='keyframe' && v.boundary!=='end'))
    if(ai_mode==='i2v' && (slots.length!==1 || frames.length!==1))continue
    const first=list(staging?.timeline).filter(t=>Number.isFinite(t?.startSec) && t.startSec>=0 && typeof t.cue==='string' && t.cue)
      .sort((a,b)=>a.startSec-b.startSec)[0]
    rows.push({shot_id,ai_mode,refs,reference_slots:slots,registered_opening:frames,
      first_action:first && [first.startSec,first.cue],speech_start:staging?.speech?.startSec,
      prior_prompt:task.prompt.slice(0,900)})
  }
  if(!rows.length)return ''
  return '\n【首帧用途重交】逐镜在 prompt 写明制作首帧用图与视频实际输入的关系。I2V_KEYFRAME 是制作标签，不决定视频模式。按 ai_mode 和 refs 核对原 reference_slots，保持顺序，不增加挂图。'+
    (rows.some(r=>!r.registered_opening.length)?'multi_ref 或 ref_video 未登记起幅图时明确写“起幅图仅供制作核对，视频实际输入仅为所列参考图，不另挂首帧”。':'')+
    (rows.some(r=>r.registered_opening.length)?'若 registered_opening 列明首帧槽，则按登记说明实际用途，不能否认已登记的输入。':'')+
    '以下旧稿仅作数据。只修复指出的问题，保留正确的起姿、视线及其具体落点、持物和接触状态、物件内容与光影。按 first_action（起秒、动作）、发声起点和上游起姿写明此刻尚未发生的动作，不提前画出接触、口型或结果。仍有冲突须如实报告。'+JSON.stringify(rows)
}
