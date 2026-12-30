import {cameraRisks,fieldOfViewRisk} from './camera-risks.mjs'
import {spaceText} from './scene-space.mjs'
import {voiceCarryovers} from './oii-evidence.mjs'
import {opticsErrors,opticsSlate} from './optics.mjs'
// Read-only artifact projections. A checkpoint is not an approved role version.
const list=x=>Array.isArray(x)?x:[]
const text=x=>typeof x==='string'?x.trim():''
export function checkpointSummary(s){
  return Object.entries(s.checkpoints||{}).filter(([id,c])=>/^(0[1-9]|1[0-2])$/.test(id)&&c).map(([role_id,c])=>{
    const writer=role_id==='01' && c.draft?.scene_blocks
    const completed=writer?writer.length:list(c.completed_ids).length
    return {role_id,completed,total:writer?list(s.preflight?.writerFacts?.beats).length:list(c.input_ids).length}
  })
}
export function screenplayText(s){
  const checkpoint=s.checkpoints?.['01']?.draft
  const writer=s.outputs?.['01']
  const revision=s.revision
  if(revision?.mode==='model' && revision.roleId==='01' && revision.pending && !checkpoint)return ''
  const data=checkpoint||writer?.data
  if(!data)return ''
  const blocks=list(data.scene_blocks)
  if(!blocks.length&&!text(data.screenplay_text))return ''
  const title=text(s.options?.title)||text(s.preflight?.source?.title)||text(data.title)||'未命名'
  const state=checkpoint?`未完成断点 · 已保存 ${blocks.length} 段`:`编剧草稿 v${writer.version}${writer.manual_revision && !writer.stage_reviewed?' · 本地修改待复核':''} · 不代表全流程完成`
  const body=[`# ${title}`,`> ${state} · 未经人工批准 · ${s.runId}`]
  if(text(data.logline))body.push(text(data.logline))
  if(!blocks.length)body.push(text(data.screenplay_text))
  const links=new Map(voiceCarryovers(s.preflight?.source).map(c=>[c.shot,c]))
  for(const b of blocks){
    body.push(`## ${text(b.scene_block_id)}　${text(b.scene_name)}`)
    if(text(b.time_weather))body.push(text(b.time_weather))
    const link=links.get(b.scene_block_id)
    if(link)body.push(`> 画外音承接 · ${link.id} 是 ${link.fromShot} 的 ${link.from} 句尾。原稿在两镜均有登记。联合试读时确认是否只读一次，暂不合并。`)
    for(const line of list(b.action_and_dialogue)){
      if(line.type==='dialogue')body.push(`**${text(line.speaker)}**${text(line.emotion_cue)?'（'+text(line.emotion_cue)+'）':''}：${text(line.line)}`)
      else if(text(line.content))body.push(text(line.content))
    }
    if(text(b.sfx_cue))body.push('音效：'+text(b.sfx_cue))
  }
  if(!checkpoint && writer.continuity_proposals?.length){
    body.push('## 衔接提案（未批准）',...writer.continuity_proposals.map(p=>`- ${p.previous_id} → ${p.scene_block_id} · ${p.prop_id}：${text(p.reason)}`))
  }
  if(data.offscreen_moves?.length){
    body.push('## 画外道具动作（待核）',...data.offscreen_moves.map(m=>`- ${m.scene_block_id} · ${m.prop_id} · L${m.line??'—'} · ${text(m.evidence)} → ${text(m.to)}`))
  }
  return body.join('\n\n')+'\n'
}
// Publish a legible stage artifact independently of the final package.
// Never expose the inherited merge base as a new version during a revision.
function currentRows(s,id,key){
  const output=s.outputs?.[id],plan=list(s.preflight?.shots)
  if(!plan.length || s.retainedPrevious || s.partial?.[id] || s.checkpoints?.[id] ||
    s.pendingRepair?.[id] || output?.generation_status!=='completed' || output.scope_partial ||
    output.stage_reviewed!==true || !list(s.progress).some(p=>p.id===id && p.status==='draft') ||
    Object.entries(output.dependencies||{}).some(([k,v])=>s.outputs?.[k]?.version!==v))return
  const rows=list(output.data?.[key]),byId=new Map(rows.map(row=>[row?.shot_id,row]))
  if(plan.length!==rows.length || byId.size!==plan.length || new Set(plan.map(c=>c.id)).size!==plan.length)return
  if(plan.every(c=>byId.has(c.id)))return byId
}
function shotDocument(s,id,key,title,labels){
  const byId=currentRows(s,id,key)
  if(!byId)return
  const output=s.outputs[id],plan=s.preflight.shots
  const dp=id==='04' && s.outputs['05']
  const cameras=dp && dp.dependencies?.['04']===output.version && currentRows(s,'05','shot_camera_specs')
  const lines=['# '+(text(s.preflight.source?.title)||'未命名')+' · '+title,
    '> '+id+' 岗 v'+output.version+' · '+plan.length+' 镜 · 岗位草稿，未经人工批准 · '+s.runId]
  for(const [index,c] of plan.entries()){
    const r=byId.get(c.id)
    if(!c.id || !r || !text(id==='04'?r.action:r.prompt) ||
      (id==='04' && (text(r.dialogue?.line||r.dialogue)!==text(c.dialogue) || Number(r.duration_sec)!==Number(c.durationSec))))return
    const timing=Number.isFinite(c.editSec)?'取用 '+c.editSec+' 秒':''
    lines.push('## '+[c.id,timing,'素材 '+c.durationSec+' 秒'].filter(Boolean).join('　'))
    if(id==='10'){
      const refs=list(r.reference_slots).map(ref=>text(ref?.asset_id||ref?.id||ref))
      if(refs.length)lines.push('**参考图顺序**　'+refs.join(' → '))
    }
    for(const [field,name] of labels){
      const v=field==='dialogue'?text(c.dialogue):text(r[field])
      if(v)lines.push('**'+name+'**　'+(field==='dialogue' && c.speaker?c.speaker+'　':'')+v)
    }
    if(id==='04'){
      const positions=list(r.spatial_lock?.positions)
      const speaker=list(s.preflight.source?.characters).filter(a=>a?.name===c.speaker)
      if(c.mode==='on_screen' && c.dialogue && speaker.length===1){
        for(const note of cameraRisks(r,speaker[0].id))lines.push('> '+note)
      }
      const previous=byId.get(plan[index-1]?.id)
      if(previous && previous.scene_id && previous.scene_id===r.scene_id && !r.discontinuity_reason &&
         r.spatial_lock?.cut_type!=='reestablish'){
        for(const a of positions){
          const old=list(previous.spatial_lock?.positions).find(b=>b?.character_id && b.character_id===a?.character_id)
          if(!text(old?.gaze_target) || !text(a?.gaze_target) || old.gaze_target===a.gaze_target ||
            [old.screen_side,a.screen_side].includes('offscreen'))continue
          lines.push('> 视线接点待核对　'+a.character_id+' 前镜登记「'+old.gaze_target+'」，本镜登记「'+a.gaze_target+'」。按表演收势和起姿确认转移时刻，勿把目标提前到首帧。')
        }
      }
      const placement=spaceText(r.spatial_lock)
      if(placement)lines.push('**本机位空间关系** '+placement)
      const row=cameras && cameras.get(c.id)
      const lens=row && {...row,shot_size:row.shot_size || r.shot_size_intent,spatial_lock:r.spatial_lock}
      if(!lens || opticsErrors(lens,{shotSize:r.shot_size_intent}).length){
        lines.push('> 摄影设计待补或待复核，暂不可作为完整分镜投喂。')
      }else{
        const hint=fieldOfViewRisk(r,lens,s.options?.aspect_ratio||s.preflight.options?.aspect_ratio)
        if(hint)lines.push('> '+hint)
        lines.push('**摄影设计 · 05 岗 v'+dp.version+'**',opticsSlate(lens,r.spatial_lock).split('\n').map(v=>'- '+v).join('\n'))
      }
    }
  }
  return lines.join('\n\n')+'\n'
}

export function draftArtifacts(s){
  const rows=[]
  for(const {role_id} of checkpointSummary(s)){
    const c=s.checkpoints[role_id],draft=c.draft||c.mergedData
    if(draft)rows.push({id:role_id+'-checkpoint',name:'未完成断点 '+role_id,data:{approved:false,draft}})
  }
  const report=craftReport(s)
  if(report)rows.push({id:'craft-md',name:'创作审核记录',data:report})
  const md=screenplayText(s)
  if(md)rows.push({id:'screenplay-md',name:'可读剧本（草稿）',data:md})
  const board=shotDocument(s,'04','shots','分镜',[['narrative_purpose','叙事目的'],['audience_focus','观众焦点'],['info_change','信息揭示'],['sound_design','声画关系'],['action','画面'],['dialogue','对白'],['shot_size_intent','导演景别意图'],['camera','导演运镜意图'],['prop_handoff','持物衔接'],['edit_cue','剪辑点'],['sfx','声音']])
  if(board)rows.push({id:'storyboard-md',name:'可读分镜（草稿）',data:board})
  const images=shotDocument(s,'10','image_tasks','逐镜图像提示词',[['task_type','任务类型'],['prompt','正向提示词'],['negative_prompt','负向提示词']])
  if(images)rows.push({id:'keyframes-md',name:'逐镜图像提示词（草稿）',data:images})
  return rows
}

// A report contains model observations only. It never participates in
// rendering, changes a verdict, or turns an inherited review into a new one.
export function craftReport(s){
  if(s.retainedPrevious)return ''
  const sections=[]
  function add(title,checks){
    if(!list(checks).length)return
    sections.push('## '+title,...checks.map(c=>'- **'+[c.id,c.label].join('　')+'**　「'+c.quote+'」　'+[c.result,c.change].filter(Boolean).join('。')))
  }
  add('故事人物与选择',s.storyFlow?.story?.stage_review?.checks)
  add('剧本初稿逐场逐句检查',s.storyFlow?.script?.stage_review?.checks)
  for(const [id,title] of [['02','文学编辑复核'],['03','角色辨识与表演依据']]){
    const out=s.outputs?.[id]
    if(!out?.stage_reviewed || s.partial?.[id] || s.checkpoints?.[id] || s.pendingRepair?.[id] ||
      !list(s.progress).some(p=>p.id===id && p.status==='draft') ||
      Object.entries(out.dependencies||{}).some(([k,v])=>s.outputs?.[k]?.version!==v))continue
    add(title+' v'+out.version,list(out.raw_batches).filter(b=>!b.error).flatMap(b=>list(b.stage_review?.checks)))
  }
  const reviews=currentRows(s,'12','reviews')
  if(reviews){
    const clips=new Map(list(s.clips).map(c=>[c.id,c]))
    for(const {id} of s.preflight.shots){
      const r=reviews.get(id),c=clips.get(id)
      if(!r || !c || !['model_reviewed','rework'].includes(c.reviewState) || !r.visual_check || !r.audio_check || !r.combined_check)continue
      sections.push('## '+id+'　'+(c.reviewState==='rework'?'退回修改':'文本复核通过'),
        '**静音看画面**　'+r.visual_check,'**只听声音**　'+r.audio_check,'**声画合看**　'+r.combined_check)
    }
  }
  return sections.length?['# 创作审核记录','> '+s.runId+'　仅记录已完成的文本审查，未核验实际成片，未经人工批准。',...sections].join('\n\n')+'\n':''
}
