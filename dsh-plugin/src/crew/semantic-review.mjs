import { reviewStage } from '../stage-review.mjs'
import {doctorProjection} from './doctor-citations.mjs'
import { roleBrief, autoCrewFields } from './judgement.mjs'
import { coverageIssues, shotId, shotLists } from './workflow.mjs'
import {writerIssues,bindWriterFacts} from './writer-contract.mjs'

const timing='自然语速与时长估算并非实测，单纯余量不足用warn和speech_window，不以此阻断。允许抬头、眨眼和开口同步。跨镜仅可建议画外音或后配在相邻空窗预入或延续，不能覆盖其他发言、重复计时、改原句或擅改画内口型。实质冲突须定位原镜并指明责任岗。'

// A reviewer may repair a production detail, never turn a negative review
// into a pass, edit source evidence, or change an upstream binding.
const protectedField = /^(?:status|verdict|severity|overall_score|responsible_agent|human_decision|field_decisions|audit_status|gate_reason|production_constraint_.*|source_.*|context_compared|reference_slots|asset_refs|prompt_quote|prompt_fingerprint|original_content|evidence|dialogue.*|speaker|line|type|duration_sec(?:onds)?|target_model)$/i
export function crewPatchAllowed(path,value) {
  if (path.some(key => typeof key === 'string' && protectedField.test(key))) return false
  // Newly supplied nested objects cannot smuggle in a verdict or a quote.
  return !value || typeof value !== 'object' || Object.entries(value).every(([k,v])=>crewPatchAllowed([k],v))
}

export async function reviewCrewBatch({bridge, selection, signal, role, projectId, source, draft, batch, target, autoDraft, formal, checkShot,script}) {
  const id = role.id, key = shotLists[id]
  const roots = new Set([...autoCrewFields(id), ...(id === '01' && !autoDraft ? ['screenplay_text'] : [])])
  const validate = data => {
    if (target) return data.value == null ? ['仅返回指定字段的替换值 value'] : []
    if (!key) {
      if (formal) return coverageIssues(id,data,[]).filter(issue => issue.startsWith('缺少 ') && crewPatchAllowed([issue.slice(3)]))
      // Logs, relationships and editorial recommendations are optional.
      // Writer blocks and the visual roster have identity-aware retries.
      const required = {'02':['issues'],'03':['characters'],'08':['scenes'],'09':['costumes','props']}[id]
      if (autoDraft && required) return required.filter(k => !Array.isArray(data[k])).map(k => `缺少数组 ${k}`)
      return []
    }
    // Whole missing shots/people need IDs. Leave those to the runner's
    // existing scoped retries; a leaf patch cannot mint or replace IDs.
    if (!Array.isArray(data[key])) return []
    return batch.flatMap(shot => {
      const rows = data[key].filter(row => shotId(row) === shotId(shot))
      if (!rows.length) return []
      if (formal) return coverageIssues(id,{[key]:rows},[shot]).filter(s => s.includes(' 缺少 ') && crewPatchAllowed([s.split(' 缺少 ').at(-1)]))
      if (!autoDraft) return []
      return checkShot(id,rows,shot).filter(s => s==='缺主运镜' || (s.startsWith('缺 ') && crewPatchAllowed([s.slice(2)]))).map(s => `${shotId(shot)} ${s}`)
    })
  }
  const scope=target?'字段 '+target+'（根键 value）':autoDraft?'本批 '+[...roots].join('、'):'岗位内容：'+role.output
  const local=autoDraft && id==='04'?'分批只审shots，逐镜叙事目的和剪辑点已承载导演设计，绝不索要全片阐述、全局锁表或批次总结，不将其塞进首镜。':autoDraft && id==='01'?'仅审本批，承接已交付动作中收纳、交接与腾手结果；未在本镜登记道具不代表恢复到此前持物状态。':''
  const projection=id==='02'&&!target?doctorProjection(draft,script):null
  const review=await reviewStage({bridge,selection,signal,stage:`crew_${role.key}`,role_id:id,project_id:projectId,
    source,draft:projection?.draft??draft,validate,
    instructions:`${roleBrief(id)}\n仅复核本次交付的${scope}。${local}${autoDraft?timing:''}只修本岗交付细节；原句、证据、等级、分数、审核结论和人工决定不可改。漏整镜、漏人由程序定向补跑，不创建新编号。已如实记录的上游问题不算本岗错误；不得为通过审核而消除退回意见。`+
      (id==='02'?'citations为程序逐场核实的只读引文，替代original_content，不要求重复提交。只核验问题与依据、建议是否相符。引号、场号、分隔符和换行由程序处理，不作为退回理由。未匹配原文的实质性证据问题不得编造或放行。':''),
    allowPatch:(path,_draft,value) => !(id==='02' && path.some(k=>['citations','citation_sources','original_content_raw','location','scene_block_id'].includes(k))) && crewPatchAllowed(path,value) && (target ? path[0]==='value' && crewPatchAllowed(target.split('.')) : roots.has(path[0])),
  })
  if(projection)review.draft=projection.restore(review.draft)
  return review
}

// One compact continuity pass after all batches. Never ship the full prompts,
// voices, editor findings, or per-shot technical dossiers a second time.
export async function reviewWriterAssembly({bridge,selection,signal,project,data,proposals=[]}){
  const blocks=data.scene_blocks
  const rows=blocks.map(b=>({id:b.scene_block_id,scene:b.scene_name,beat:b.beat_result,
    actions:b.action_and_dialogue.filter(a=>a.type==='action').map(a=>a.content),
    states:(b.prop_states||[]).map(p=>[p.prop_id,p.from,p.to])}))
  const restore=({rows})=>({...data,scene_blocks:blocks.map((b,i)=>{
    let j=0
    return {...b,beat_result:rows[i].beat,action_and_dialogue:b.action_and_dialogue.map(a=>a.type==='action'?{...a,content:rows[i].actions[j++]}:a)}
  })})
  const source=project.writer_source.oii
    ?project.writer_source.shots.map(s=>[s.id,s.action,(project.shots||[]).filter(x=>x.source_shot_id===s.id).map(shotId)])
    :project.writer_source.events.map(e=>[e.id,e.text,blocks.filter(b=>b.event_ids.includes(e.id)).map(b=>b.scene_block_id)])
  const checked=await reviewStage({bridge,selection,signal,stage:'crew_screenwriter_assembly',role_id:'01',project_id:project.project_id,
    draft:{rows},source:proposals.length?{shots:source,proposals}:source,
    instructions:'整岗只查跨场连续性：原镜证据为[场号,原动作,片号]。逐件追踪持物、收纳、交接、穿戴与腾手，尤其跨批的转场说明；states 仅是登记记录，空表不表示复位。已收妥物品未再取出时，不得写成仍持在手或双手占用，连带修正受影响的后续动作。保留原稿事实、台词和既有起落；只改 ["rows",行索引,"actions",动作索引] 或 ["rows",行索引,"beat"]。原稿核心冲突无法裁决用clarify并注明场号。不得要求此投影缺省的对白或其他字段。',
    allowPatch:([key,i,field,j,...tail],_,value)=>key==='rows'&&Number.isInteger(i)&&!tail.length&&typeof value==='string'&&!!value.trim()&&
      !proposals.some(p=>p.scene_block_id===rows[i]?.id && p.action_index===j)&&((field==='actions'&&Number.isInteger(j))||(field==='beat'&&j===undefined)),
    validate:d=>writerIssues(project,restore(d)),
  })
  return {data:bindWriterFacts(project,restore(checked.draft)),report:checked.report}
}
