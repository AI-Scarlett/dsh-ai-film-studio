import {prepareCopies} from './exporters/copy-prompt.mjs'
import {isDeepStrictEqual} from 'node:util'
import {productionInputs,compareTurns,anchorMatches} from './source-contract.mjs'
import { isApproved } from "./artifact-contracts.mjs"
import { auditGate, shotsFingerprint } from "./audit-status.mjs"
import { validateShotForDelivery } from "./storyboard/validate-shot.mjs"
import { validateStoryBible,validateStoryStructure } from "./story-development.mjs"
import {requireBible,assertScript,applyTimeline} from './asset-bible.mjs'
import {shotTerms} from './visual-lock.mjs'
import { buildEventCoverageMatrix } from "./event-coverage.mjs"
import { productionIssue } from "./production-spec.mjs"
import { checkContinuityStates } from "./continuity-state.mjs"

import { REQUIRED_ROLE_IDS } from "./crew/roles.mjs"
import { FRAME_REQUIREMENTS, normalizeModality } from "./storyboard/modalities.mjs"
import { isCurrentExecutabilityAudit } from "./storyboard/prompt-executability.mjs"
import { migrationHints } from "./project-migration.mjs"
import {parseSource} from './production/source.mjs'
import {auditDelivery} from './production/audit.mjs'
export { REQUIRED_ROLE_IDS, FRAME_REQUIREMENTS }

export function deliveryIdentity(ready, kind) {
  const submittable = ready && kind === "api_request_package"
  return { pack_kind: !ready ? "draft_preview" : submittable ? "formal_api_request_package" : "formal_prompt_text",
    submittable, delivery_kind: kind }
}

function hasText(value) {
  if (typeof value === "string") return Boolean(value.trim())
  if (Array.isArray(value)) return value.some(hasText)
  if (value && typeof value === "object") return Object.values(value).some(hasText)
  return false
}

function latest(items) {
  return Array.isArray(items) ? items.at(-1) || null : null
}

function collectKnownAssetIds(assets) {
  const ids = new Set()
  if (!assets || Array.isArray(assets) || typeof assets !== "object") return ids
  for (const kind of ["characters", "scenes", "props"]) {
    for (const item of Array.isArray(assets[kind]) ? assets[kind] : []) {
      const id = String(item?.id || item?.asset_id || item?.character_id || item?.scene_id || item?.prop_id || "").trim()
      if (id) { ids.add(id); ids.add(id.replace(/^@/,"")); ids.add("@"+id.replace(/^@/,"")) }
    }
  }
  return ids
}

export function evaluateDeliveryGate(project = {}, compiled = [], { modality = null, vendorProfile = null, artifacts = null, deliveryKind = "api_request_package", promptPack = null } = {}) {
  if (!["prompt_text", "api_request_package"].includes(deliveryKind)) {
    throw Object.assign(new Error(`未知交付类型：${String(deliveryKind)}`), { code: "UNKNOWN_DELIVERY_KIND", status: 400 })
  }
  const shots = (Array.isArray(project.shots) ? project.shots : []).map((source) => {
    const nested = !source.field_sources && source?.parameters?.storyboard && typeof source.parameters.storyboard === "object"
      ? source.parameters.storyboard
      : {}
    return { ...source, ...nested, shot_id: source?.shot_id || source?.id || nested.shot_id }
  })
  const failures = [...(project.inheritance_issues || [])]
  const missing = []
  const warnings = []
  if (!["prompt_text", "api_request_package"].includes(deliveryKind)) failures.push(`未知交付类型：${deliveryKind}`)
  const story = project.story_development
  const screenplay = latest(project.screenplays)
  const report = latest(project.analysis_reports)
  const storyStatus = String(story?.status || "").toUpperCase()
  const requestedMode = modality ?? project.delivery_modality ?? shots[0]?.ai_mode
  const effectiveModality = normalizeModality(requestedMode)
  const frameReq = FRAME_REQUIREMENTS[effectiveModality]
  if (!frameReq) failures.push(requestedMode ? "未知生成模式：" + requestedMode : "缺少生成模式 modality")

  const capability = vendorProfile?.capability || null
  const promptTextAllowed = deliveryKind === "prompt_text" && capability?.deliverables?.includes("prompt_text")
  const apiPackageAllowed = capability ? capability.deliverables?.includes("api_request_package") === true : vendorProfile?.deliverable !== false
  if (deliveryKind === "prompt_text" && !promptTextAllowed) failures.push("目标模型能力等级不允许正式交付提示词文本")
  if (deliveryKind !== "prompt_text" && !apiPackageAllowed) failures.push("目标模型能力等级不允许正式交付 API 请求包")
  if (!capability && vendorProfile && vendorProfile.deliverable === false && deliveryKind !== "prompt_text") {
    failures.push(`目标厂商 ${vendorProfile.id || vendorProfile.name || "unknown"} 当前不可正式交付`)
  }

  for (const [key, value] of Object.entries({ project_id: project.project_id, name: project.name, brief: project.brief })) {
    if (!hasText(value)) missing.push(key)
  }
  if (!story) missing.push("story_development")
  else if (storyStatus === "ABORTED") failures.push("故事开发已 ABORTED")
  else if (storyStatus !== "COMPLETED") failures.push("故事开发尚未完成")
  const {knownAssets,asset_conflicts}=productionInputs(project)
  if (!story?.bible) {
    missing.push("story_development.bible")
  } else {
    const legacy=!story.bible.asset_bible && !screenplay?.asset_bible && !screenplay?.body?.includes('【档案版本】') && !shots.some(s=>s.timeline_id)
    const bibleCheck = validateStoryBible(story.bible,story.input || {}, {legacy,registry:knownAssets})
    if(!legacy && story.input){
      const structure=validateStoryStructure(story.structure,story.bible)
      for(const error of structure.errors)failures.push('分集结构：'+error.message)
      if(story.input.logline_idea && story.input.logline_idea.trim()!==String(project.brief||'').trim())failures.push('项目故事与开发输入不一致，请重新核对交接')
      const handed=story.handoff?.screenwriter
      if(!isDeepStrictEqual(handed?.bible,story.bible) || !isDeepStrictEqual(handed?.beat_sheet,story.structure?.beat_sheet) ||
        !isDeepStrictEqual(handed?.episode_outlines,story.structure?.episode_outlines))failures.push('编剧交接和当前故事版本不一致')
    }
    if(!legacy && screenplay?.body && shots.length){
      const mapping=compareTurns({screenplay,shots})
      for(const line of mapping.missing)failures.push('剧本第'+line.line+'行对白未按原文和声源覆盖')
      for(const id of mapping.extra)failures.push('镜头 '+id+' 存在无法对齐的对白')
      for(const shot of shots)if(!anchorMatches(screenplay.body,shot))failures.push('镜头 '+shot.shot_id+' 无法定位至对应场次')
    }
    if(legacy) warnings.push('旧版故事未锁定身份和时间线，不能验证年龄与季节连续性')
    else if(bibleCheck.ok) {
      try {
        const plan=requireBible(story.bible.asset_bible)
        assertScript(screenplay?.body || '',plan)
        const expected=shots.map(s=>({...s}))
        applyTimeline(expected,plan,{coverage:true})
        for(const [i,s] of expected.entries()) {
          if(s.story_date!==shots[i].story_date || s.season!==shots[i].season || !isDeepStrictEqual(s.visual_specs,shots[i].visual_specs)) failures.push(`镜头 ${s.shot_id} 与故事时间线不一致`)
          for(const c of compiled.filter(c=>c.shot_id===s.shot_id)) {
            const text=String(c.compiled_prompt || c.prompt || '')
            if(![false,true].some(en=>shotTerms(s,en).every(term=>text.includes(term)))) failures.push(`镜头 ${s.shot_id} 缺少本场资产与时间设定`)
          }
        }
      } catch(error) {failures.push(error.message)}
    }
    if (bibleCheck && bibleCheck.ok === false) {
      for (const err of bibleCheck.errors || []) {
        const msg = typeof err === "string" ? err : (err?.message || JSON.stringify(err))
        failures.push(`故事圣经校验失败：${msg}`)
      }
    }
  }
  if (!story?.handoff?.screenwriter) missing.push("story_development.handoff.screenwriter")
  if (!screenplay?.body) missing.push("screenplays.latest.body")
  if (screenplay && !isApproved({ status: screenplay.status })) {
    const skipped = (project.skipped_stages || []).find((item) =>
      ["review", "screenplay_review"].includes(item?.stage)
      && Number(screenplay.version) > 0 && Number(item?.screenplay_version) === Number(screenplay.version)
      && typeof item?.reason === "string" && item.reason.trim())
    if (skipped) warnings.push(`剧本评审按理由跳过：${skipped.reason}`)
    else failures.push("最新剧本未批准或锁定")
  }
  if (!report) missing.push("analysis_reports.latest")
  if (report && screenplay && Number(report.screenplay_version ?? report.source?.screenplay_version) !== Number(screenplay.version)) {
    failures.push("拆解报告与最新剧本版本不一致")
  }
  if (!Array.isArray(report?.beats) || !report.beats.length) missing.push("analysis_reports.latest.beats")
  if (!shots.length) missing.push("shots")

  const visualEvents = Array.isArray(story?.bible?.visual_events) ? story.bible.visual_events : []
  failures.push(...asset_conflicts)
  const eventCoverage = buildEventCoverageMatrix({ visual_events: visualEvents, shots, knownAssets, compiled })
  for (const event of visualEvents) if (event?.needs_review || event?.review_status === "needs_review") failures.push("剧情事件 " + event.event_id + " 迁移后待审核")
  if (visualEvents.length) {
    for (const eventId of eventCoverage.missing_events) failures.push(`核心剧情事件 ${eventId} 缺少完整镜头覆盖或必需视觉证据`)
    for (const eventId of eventCoverage.duplicate_event_ids) failures.push(`核心剧情事件 ID 重复：${eventId}`)
    for (const event of eventCoverage.out_of_order_events) failures.push(`镜头 ${event.shot_id} 中事件 ${event.event_id} 的顺序与故事事件顺序不一致`)
  }
  for (const shotId of eventCoverage.unmapped_shots) failures.push(`镜头 ${shotId} 缺少对应剧情事件或明确叙事目的`)
  for (const issue of eventCoverage.unknown_asset_refs) failures.push(`镜头 ${issue.shot_id} 引用了未登记资产 ${issue.asset_id}`)
  const continuity = checkContinuityStates(shots)
  for (const issue of continuity.issues) failures.push(issue.message)

  const meta = project.storyboard_meta || project.meta || {}
  if (meta.partial) failures.push("分镜仍为部分生成结果")
  if(promptPack?.video_prompt_groups && deliveryKind==='prompt_text'){
    const segments=promptPack.video_prompt_groups.flatMap(g=>g.segments)
    if(segments.some(s=>s.copy_bindings?.length && !s.copy_prompt))failures.push('固定资产别名正文缺失')
    promptPack=prepareCopies(structuredClone(promptPack))
  }
  const finalSegments = promptPack?.video_prompt_groups?.flatMap(group => group.segments) || []
  if (promptPack && deliveryKind === "prompt_text") {
    if (!promptPack.format_check?.ok) failures.push("最终提示词格式未通过：" + (promptPack.format_check?.errors || []).join("；"))
    for (const issue of promptPack.preproduction?.issues || []) {
      if (issue.severity === "blocker") failures.push(`前置资料 ${issue.shot_id || issue.asset_id || ""}：${issue.message}`)
    }
    if (finalSegments.length !== compiled.length) failures.push("最终提示词包与编译镜头数不一致")
    // A successful compiler record alone cannot prove source coverage. Read
    // actual spoken lines, including separate dubbing jobs, in shot order.
    if (screenplay?.body && finalSegments.length) {
      const source=parseSource(screenplay.body)
      if (source.dialogues.length) {
        const jobs=promptPack.preproduction?.audio?.dialogues || []
        const ordered=finalSegments.map(s=>{
          const item=compiled.find(c=>c.shot_id===s.shot_id && c.vendor_id===s.vendor_id)
          const post=item?.audio_mode==='silent_for_dubbing'
          const line=post ? jobs.filter(j=>j.shot_id===s.shot_id && j.audio_mode==='silent_for_dubbing').map(j=>j.line).join('') : ''
          return {imported:true,id:s.shot_id,prompt:s.compiled_prompt,durationSec:s.duration_sec,vendor:s.vendor_id,
            audio:post?{speechRoute:'post',dialogue:line}:undefined}
        })
        const result=auditDelivery(source,ordered)
        for(const issue of result.issues) if (['dialogue_missing','dialogue_duplicate','dialogue_order','unresolved_text','mouth_conflict','in_shot_cut','duplicate_audio'].includes(issue.code)) failures.push(`原稿核对 ${issue.dialogueId || issue.clipId}：${issue.message}`)
      }
    }
  }
  for (const key of ["blocked_shots", "retry_pending", "asset_quality_failures"]) {
    if (Array.isArray(meta[key]) && meta[key].length) failures.push(`${key} 有 ${meta[key].length} 项未解决`)
  }
  for (const item of meta.compiler_reports || []) {
    if (item?.status !== "success" || (item?.errors || []).length) failures.push(`编译报告 ${item?.vendor_id || item?.vendor || "unknown"}/${item?.shot_id || "unknown"} 未通过`)
  }
  if (!compiled.length) missing.push("compiled_prompts")
  const byShot = new Map()
  for (const item of compiled) {
    const id = String(item?.shot_id || item?.source_prompt_id || "")
    if (!id) failures.push("编译产物缺少 shot_id")
    else byShot.set(id, [...(byShot.get(id) || []), item])
    if (item?.status !== "success" || (item?.errors || []).length) failures.push(`镜头 ${id || "unknown"} 编译失败`)
    if (item?.modality !== effectiveModality || item?.delivery_kind !== deliveryKind) failures.push("镜头 " + id + " 编译模式或交付类型不一致")
    if (vendorProfile && item?.vendor_id !== vendorProfile.id && !vendorProfile.aliases?.includes(item?.vendor_id)) failures.push("镜头 " + id + " 厂商档案不一致")
    if (!isCurrentExecutabilityAudit(item) || !item.executability_audit.executable) failures.push("镜头 " + id + " 提示词可执行性审核失败或已过期")
    if (deliveryKind === "prompt_text") {
      const final = finalSegments.find(seg => seg.shot_id === id && seg.vendor_id === item.vendor_id && seg.mode === item.modality)
      if (!item.format_check?.ok || item.prompt_measure?.ok === false) failures.push(`镜头 ${id} 最终正文未通过格式或长度检查`)
      if (promptPack && (!final?.format_check?.ok || final.compiled_prompt !== item.compiled_prompt || final.prompt_fingerprint !== item.executability_audit?.prompt_fingerprint)) failures.push(`镜头 ${id} 最终正文与审核版本不一致`)
    }
    if (deliveryKind === "api_request_package" && !Object.keys(item?.request || {}).length) failures.push("镜头 " + id + " 缺少 API 请求")
    if (!item?.structured_review?.passed) failures.push("镜头 "+id+" 结构意图检查未通过")
    if (item?.semantic_review?.status !== "passed") failures.push("镜头 "+id+" 独立语义复审未通过")
    if (deliveryKind !== "prompt_text" && item?.asset_manifest?.length && (!item.asset_delivery?.ready || !item.asset_manifest.every(asset => asset.archive_only ? asset.delivery?.status==="archived" : asset.delivery?.status === "verified" && Date.parse(asset.delivery.expires_at) > Date.now()))) failures.push("镜头 "+id+" 素材未就绪或已过期")
    if (deliveryKind !== "prompt_text" && item?.preflight?.ok !== true) failures.push(`镜头 ${id || "unknown"} 厂商预检未通过`)
    if (deliveryKind === "prompt_text" && !String(item?.compiled_prompt || item?.prompt || "").trim()) failures.push(`镜头 ${id || "unknown"} 缺少可交付提示词文本`)
  }

  const assets = project.assets
  if (Array.isArray(assets)) {
    failures.push("project.assets 必须为规范化的对象结构 { characters, scenes, props }，不可为原始数组")
  } else if (assets && typeof assets === "object") {
    for (const kind of ["characters", "scenes", "props"]) {
      const list = Array.isArray(assets[kind]) ? assets[kind] : []
      for (const item of list) {
        if (item?.status === "rejected" || item?.prompt_quality?.valid === false || item?.missing_anchors) {
          failures.push(`${kind} 资产 ${item.id || item.asset_id || item.name || "unknown"} 未通过校验`)
        }
        if (item?.status && !["ready", "approved", "locked"].includes(item.status)) {
          failures.push(`${kind} 资产 ${item.id || item.asset_id || "unknown"} 状态为 ${item.status}`)
        }
      }
    }
  }
  const knownAssetIds = collectKnownAssetIds(assets)

  const seen = new Set()
  const frameImages = Array.isArray(project.storyboard_frame_images)
    ? project.storyboard_frame_images
    : Array.isArray(project.frame_images) ? project.frame_images : []
  for (const [index, shot] of shots.entries()) {
    const id = String(shot.shot_id || shot.id || index + 1)
    if (!shot.field_sources || !shot.source_version || byShot.get(id)?.some(item => item.source_version !== shot.source_version)) failures.push("镜头 "+id+" 来源或版本不匹配")
    if (seen.has(id)) failures.push(`镜头 ID 重复：${id}`)
    seen.add(id)
    if (!hasText(shot.beat_id)) failures.push(`镜头 ${id} 缺少 beat_id`)
    if (!shot.start_state || typeof shot.start_state !== "object" || Array.isArray(shot.start_state) || !Object.keys(shot.start_state).length) failures.push(`镜头 ${id} start_state 必须是非空结构化对象`)
    if (!shot.end_state || typeof shot.end_state !== "object" || Array.isArray(shot.end_state) || !Object.keys(shot.end_state).length) failures.push(`镜头 ${id} end_state 必须是非空结构化对象`)
    for (const [boundary, state] of [["start_state", shot.start_state], ["end_state", shot.end_state]]) {
      if (!state || typeof state !== "object" || Array.isArray(state)) continue
      const characterIds = [...new Set([...(shot.character_ids || []), ...(shot.subjects || []).filter((subject) => subject?.kind !== "environment").map((subject) => subject?.asset_id || subject?.id).filter(Boolean)].map(String))]
      for (const characterId of characterIds) {
        const characterState = state.characters?.[characterId]
        if (!characterState || typeof characterState !== "object" || !hasText(characterState.position_facing || characterState.position) || !hasText(characterState.posture) || !Object.hasOwn(characterState, "held_props")) failures.push(`镜头 ${id} ${boundary} 缺少人物 ${characterId} 的站位、姿态或持物状态`)
      }
      for (const propId of [...new Set((shot.prop_ids || []).map(String))]) {
        const propState = state.props?.[propId]
        if (!propState || typeof propState !== "object" || !Object.hasOwn(propState, "holder") || !hasText(propState.position) || !hasText(propState.state)) failures.push(`镜头 ${id} ${boundary} 缺少道具 ${propId} 的持有人、位置或状态`)
      }
    }
    if (shot.placeholder_anchors || shot.missing_anchors) failures.push(`镜头 ${id} 有占位锚点`)
    if (!byShot.has(id)) failures.push(`镜头 ${id} 缺少成功的厂商编译包`)
    if (shot.generation_status === "blocked") failures.push(`镜头 ${id} 处于 blocked 状态`)

    const isSpecialDuration = shot.duration_sec === -1 || shot.duration_sec === "auto"
    const shotCheck = validateShotForDelivery(shot, {
      durationSec: shot.duration_sec,
      modality: effectiveModality, deliveryKind,
      maxActions: vendorProfile?.max_actions || 3,capability:vendorProfile,assets,audioMode:shot.audio_mode,
      isSpecialDuration,
      knownAssetIds: knownAssetIds.size ? knownAssetIds : null,
    })
    if (!shotCheck.ok) {
      for (const err of shotCheck.errors) failures.push(`镜头 ${id} 校验失败：${err}`)
    }
    if (!["approved", "locked"].includes(shot.review_status)) {
      failures.push(`镜头 ${id} 尚未通过审核 (${shot.review_status || "missing"})`)
    }

    const forShot = frameImages.filter((frame) => String(frame?.shot_id) === id)
    const sourceId = byShot.get(id)?.find(item=>item.frame_continuity?.input==='previous_end')?.frame_continuity.prev_shot_id
    const previous = shots[index-1]
    const continuing = effectiveModality==='i2v' && !!sourceId && sourceId===String(previous?.shot_id || previous?.id)
    if (sourceId && !continuing) failures.push('镜头 '+id+' 引用的上镜尾帧与实际镜序不符')
    const latestFrame = (boundary) => (continuing && boundary==="start"
      ? frameImages.filter(f=>String(f.shot_id)===sourceId && f.boundary==="end")
      : forShot.filter(f=>f.boundary===boundary))
      .sort((a, b) => Number(b.version||0)-Number(a.version||0) || String(b.created_at || "").localeCompare(String(a.created_at || "")))[0]

    for (const boundary of deliveryKind === "prompt_text" ? [] : frameReq?.frames || []) {
      const label = boundary === "start" ? "首帧" : "尾帧"
      const frame = latestFrame(boundary)
      if (!frame) {
        missing.push(`镜头 ${id} ${label}`)
        continue
      }
      if (!/^[a-f0-9]{64}$/iu.test(String(frame.sha256 || "")) || frame.mime_type !== "image/png" || !Number(frame.bytes)) {
        failures.push(`镜头 ${id} ${label} 文件或 SHA-256 元数据无效`)
      }
      if (frame.invalidated_at) failures.push('镜头 '+id+' '+label+' 已失效')
      const role=boundary==="start"?"start_frame":"end_frame"
      for (const item of byShot.get(id)||[]) {
        const attached=item.asset_manifest?.find(a=>!a.archive_only && a.role===role)
        if (attached?.sha256 && attached.sha256!==frame.sha256) failures.push('镜头 '+id+' '+label+' 与编译时版本不一致')
      }
      if (frame.file_verified === false) failures.push(`镜头 ${id} ${label} 文件缺失或完整性校验失败`)
      if (frame.review_status !== "approved") failures.push(`镜头 ${id} ${label} 尚未通过人工检查`)
    }
    if (deliveryKind !== "prompt_text" && effectiveModality === "i2v") {
      const first = latestFrame("start")
      if (!first || first.review_status !== "approved") failures.push(`镜头 ${id} i2v 首帧必须存在且已批准`)
    }
    if (deliveryKind !== "prompt_text" && frameReq?.frames.includes("start") && frameReq?.frames.includes("end")) {
      const start = latestFrame("start")
      const end = latestFrame("end")
      if (start && end && (Number(start.width) !== Number(end.width) || Number(start.height) !== Number(end.height))) {
        failures.push(`镜头 ${id} 首尾帧分辨率不一致`)
      }
    }
    if (deliveryKind !== "prompt_text" && frameReq?.video_required && !hasText(shot.source_video || shot.input_video)) {
      missing.push(`镜头 ${id} 参考视频 (v2v)`)
    }
    if (deliveryKind !== "prompt_text" && frameReq?.ref_images_required && (!Array.isArray(shot.reference_images) || !shot.reference_images.length)) {
      missing.push(`镜头 ${id} 参考图 (${effectiveModality})`)
    }
  }

  const audit = project.constraint_audit || project.continuity_review || null
  const mainAuditGate = auditGate(audit)
  if (!mainAuditGate.may_formal_deliver) {
    failures.push(`连续性/生产约束审核未通过：${mainAuditGate.status}（${mainAuditGate.reason || "未通过"}）`)
  } else {
    if (screenplay && (!(Number(audit?.screenplay_version) > 0) || Number(audit.screenplay_version) !== Number(screenplay.version))) {
      failures.push(`审核报告 screenplay_version (${audit.screenplay_version}) 与最新剧本版本 (${screenplay.version}) 不一致`)
    }
    const currentFp = shotsFingerprint({ shots })
    if (!audit?.shots_fingerprint) {
      failures.push("审核报告缺少 shots_fingerprint，无法确认覆盖当前分镜版本")
    } else if (audit.shots_fingerprint !== currentFp) {
      failures.push("审核报告 shots_fingerprint 与当前分镜不一致，需重新审核")
    }
  }

  const crewAudits = project.crew_audits && typeof project.crew_audits === "object" ? project.crew_audits : {}
  for (const roleId of REQUIRED_ROLE_IDS) {
    const roleGate = auditGate(crewAudits[roleId])
    if (!roleGate.may_formal_deliver) {
      failures.push(`岗位 ${roleId} 审核未通过：${roleGate.status}`)
    }
  }

  if (Array.isArray(artifacts)) {
    const latestArtifacts = new Map()
    for (const artifact of artifacts) {
      const key = String(artifact?.artifact_id || artifact?.artifact_type || "")
      const current = latestArtifacts.get(key)
      if (!current || Number(artifact?.version || 0) > Number(current.version || 0)) latestArtifacts.set(key, artifact)
    }
    for (const artifact of latestArtifacts.values()) {
      if (artifact?.status === "stale") {
        failures.push(`工件 ${artifact.artifact_id || artifact.artifact_type} 处于 stale 状态，需重新生成`)
      } else if (artifact?.status === "blocked") {
        failures.push(`工件 ${artifact.artifact_id || artifact.artifact_type} 处于 blocked 状态`)
      }
    }
  }

  const uniqueFailures = [...new Set(failures)]
  const uniqueMissing = [...new Set(missing)]
  const ready = uniqueFailures.length === 0 && uniqueMissing.length === 0
  const issues = [
    ...compiled.flatMap(item => (item.executability_audit?.blockers || []).map(blocker => productionIssue({
      code: blocker.type, stage: "prompt_compile", severity: "BLOCKER", field: blocker.field, shot_id: item.shot_id,
      message: blocker.message, suggested_fix: blocker.repair_instruction || item.executability_audit.repair_instructions?.join("；") }))),
    ...uniqueFailures.map((message) => productionIssue({ code: "DELIVERY_BLOCKER", stage: "delivery", severity: "BLOCKER", message, source: "delivery-gate" })),
    ...uniqueMissing.map((message) => productionIssue({ code: "DELIVERY_MISSING_INPUT", stage: "delivery", severity: "ERROR", message, source: "delivery-gate" })),
    ...warnings.map((message) => productionIssue({ code: "DELIVERY_WARNING", stage: "delivery", severity: "WARNING", message, source: "delivery-gate" })),
  ]
  return {
    status: ready ? "ready" : "blocked",
    ...deliveryIdentity(ready, deliveryKind),
    migration_hints: ready ? [] : migrationHints(project, eventCoverage),
    modality: effectiveModality,
    event_coverage: eventCoverage,
    continuity,
    hard_failures: uniqueFailures,
    missing: uniqueMissing,
    warnings,
    issues,
    shot_count: shots.length,
    compiled_count: compiled.length,
    screenplay_version: screenplay?.version ?? null,
    checked_at: new Date().toISOString(),
  }
}

export function markDraftFilename(name, gate) {
  if (gate?.status === "ready") return name
  return name.replace(/(\.[^.]+)$/, ".DRAFT$1")
}
