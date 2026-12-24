import {craftErrors,acting,directing} from '../craft.mjs'
import {opticsErrors,shotOptics,photographyBrief,motionDraft} from '../production/optics.mjs'
import {lightContinuity} from '../production/lighting.mjs'
import { buildSystemPrompt } from "./system-prompt.mjs"
import { buildStageContext } from "../context-manager.mjs"
import { auditProductionArtifact } from "../production-constraints.mjs"
import { auditGate, createNotRunAudit, shotsFingerprint } from "../audit-status.mjs"
import { reviewStage } from '../stage-review.mjs'
import { crewPatchAllowed } from './semantic-review.mjs'

const STAGE_SYSTEMS = {
  director: directing+"你是总导演。为每镜定义戏剧目的、观众焦点、视觉优先级、动作起势/过程/落点、起止状态和剪辑理由。不更改剧本事实。输出 JSON。",
  camera: photographyBrief+"机位写 camera_anchor 相对地标和 camera_facing 朝向。继承导演的景别与空间锁。维护轴线，不改动作与剧情。输出 JSON。",
  performance: acting+"你是表演指导。把情绪转换为可观察的表情、视线、头肩颈手重心与动作速度/幅度；每镜给出时间轴和起止姿态，短镜只安排一个主要表演变化。输出 JSON。",
}

const OUTPUT_SCHEMAS = {
  director: { shots: [{ shot_id: "", purpose: "", audience_focus: "", info_change:"", sound_design:"", edit_cue:"", shot_size_intent:"", visual_priority: "", action_sequence: { start: "", process: "", change: "", end: "" }, start_state: {}, end_state: {}, edit_reason: "" }] },
  camera: { shots: [{ shot_id: "", camera_anchor:"",camera_facing:"",camera_height:"",camera_angle:"",shot_size:"",composition:"",framing_must_include:[],focal_length:"",aperture:"",focus_target:"",depth_of_field:"",lighting:{key_light:"",fill_light:""},color_temperature:"",lighting_contrast:"",light_quality:"",shadow_detail:"",lighting_change:"",camera_motion:{primary:"",start_framing:"",speed:"",path:"",end_framing:""}, visual_effect: "" }] },
  performance: { shots: [{ shot_id: "", emotion_from: "", emotion_to: "", expression: "", gaze: "", body: { head: "", shoulders: "", hands: "", center_of_gravity: "" }, speed: "", amplitude: "", timeline: [{ at: "", action: "" }], start_pose: "", end_pose: "" }] },
}

export function buildStagePrompt(stage, project = {}, { maxBytes = 24000, required = [] } = {}) {
  const context = buildStageContext(stage, project, { maxBytes, required })
  return {
    system: buildSystemPrompt({ stage, objective: STAGE_SYSTEMS[stage], project }),
    prompt: `输入完整性：${JSON.stringify(context.integrity)}\n项目工件：${JSON.stringify(context.context)}\n输出 JSON Schema 示例：${JSON.stringify(OUTPUT_SCHEMAS[stage] || OUTPUT_SCHEMAS.director)}\n只输出本岗位负责字段，保留 shot_id 和所有上游锁定值。`,
    context: context.context,
    input_completeness: context.integrity,
    token_estimate: context.token_estimate,
    token_estimate_status: context.token_estimate_status,
  }
}

export async function runProductionStage({ bridge, stage, project, selection, signal, audit = true } = {}) {
  const contextProject = {
    ...project,
    screenplay: project?.screenplay || project?.screenplays?.at?.(-1) || null,
    beats: project?.beats || project?.analysis_reports?.at?.(-1)?.beats || [],
    era_env_lock: project?.era_env_lock || project?.story_development?.bible?.era_env_lock || null,
  }
  const directorReady = stage === "director" && Boolean(contextProject.screenplay?.body) && Array.isArray(contextProject.beats) && contextProject.beats.length > 0
  if (!project?.project_id || (!directorReady && (!Array.isArray(project?.shots) || project.shots.length === 0))) {
    return {
      stage,
      status: "blocked",
      input_completeness: {
        status: "blocked",
        missing: [!project?.project_id ? "project_id" : stage === "director" ? "screenplay, beats" : "shots"],
        truncated: [],
        conflicts: [],
      },
      output: null,
    }
  }
  const request = buildStagePrompt(stage, contextProject, { required: stage === "director" ? ["project_id", "screenplay", "beats"] : ["project_id", "shots"] })
  if (request.input_completeness.status !== "complete") {
    return { stage, status: "blocked", input_completeness: request.input_completeness, output: null }
  }
  const started = Date.now()
  const draft = await bridge.completeJson({
    selection,
    system: request.system,
    prompt: request.prompt,
    temperature: 0.15,
    maxTokens: 8192,
    signal,
    label: `制作流水线 · ${stage}`,
  })
  const {draft:output, report} = await reviewStage({bridge,selection,signal,stage,source:request.context,draft:stage==='camera'?{...draft,shots:motionDraft(draft?.shots)}:draft,
    project_id:project.project_id,instructions:`${STAGE_SYSTEMS[stage]} 复核交付：${JSON.stringify(OUTPUT_SCHEMAS[stage])}`,
    allowPatch:(path,_draft,value)=>path[0]==='shots' && path.length>=3 && crewPatchAllowed(path,value),
    validate:data=>{
      if (!Array.isArray(data?.shots) || !data.shots.length) return ['缺少 shots']
      const ids = new Set(data.shots.map(s=>s?.shot_id))
      if (ids.size!==data.shots.length || [...ids].some(id=>typeof id!=='string' || !id.trim())) return ['镜号缺失或重复']
      if (stage==='director') return data.shots.flatMap(row=>craftErrors('04',row).map(msg=>row.shot_id+' '+msg))
      const errors=contextProject.shots.filter(s=>!ids.has(s.shot_id)).map(s=>`漏镜 ${s.shot_id}`)
      if (contextProject.shots.length!==ids.size) errors.push('镜头数量与导演交付不符')
      if(stage==='camera'){
        const directors=new Map(contextProject.shots.map(s=>[s.shot_id,s]))
        for(const row of data.shots){
          const s=directors.get(row.shot_id)
          const camera=shotOptics({...row,spatial_lock:s?.spatial_lock||row.spatial_lock})
          for(const msg of opticsErrors(camera,{shotSize:s?.shot_size_intent}))errors.push(row.shot_id+' '+msg)
        }
        for(const f of lightContinuity(contextProject.shots,data.shots))errors.push(f.id+' '+f.message)
      }
      return errors
    }})
  const review = audit
    ? await auditProductionArtifact({ bridge, stage, text: output, context: request.context, selection, signal })
    : createNotRunAudit({
      stage,
      reason: "调用方跳过审核 (audit=false)",
      screenplay_version: contextProject.screenplay?.version ?? null,
      shots_fingerprint: shotsFingerprint(contextProject),
    })

  const metrics = {
    stage_review: report,
    input_chars: request.prompt.length,
    output_chars: JSON.stringify(output).length,
    elapsed_ms: Date.now() - started,
  }

  const gate = auditGate(review)
  if (gate.status === "needs_review") {
    return {
      stage,
      status: "needs_review",
      output: null,
      pending_output: output,
      input_completeness: request.input_completeness,
      audit: review,
      gate_reason: gate.reason,
      metrics,
    }
  }

  if (!gate.may_proceed) {
    return {
      stage,
      status: "blocked",
      output: null,
      pending_output: output,
      input_completeness: request.input_completeness,
      audit: review,
      gate_reason: gate.reason,
      metrics,
    }
  }

  return {
    stage,
    status: request.input_completeness.status === "partial" ? "partial" : "completed",
    output,
    input_completeness: request.input_completeness,
    audit: review,
    metrics,
  }
}
