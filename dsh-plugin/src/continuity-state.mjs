const text = (value) => String(value ?? "").trim()
const entries = (value) => value && typeof value === "object" && !Array.isArray(value) ? Object.entries(value) : []
const record = value => value && typeof value === "object" && !Array.isArray(value)
const asText = value => Array.isArray(value) ? value.map(asText).join(" ") : record(value) ? Object.values(value).map(asText).join(" ") : String(value ?? "")
const canonical = (value) => Array.isArray(value) ? value.map(canonical) : value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])])) : value
const sameState = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b))

const entityRef = value => text(value).replace(/^@/, "")

function modeledActions(shot) {
  const actions = (Array.isArray(shot?.actions) ? shot.actions : []).filter(record)
  const phases = (Array.isArray(shot?.action_phases) ? shot.action_phases : []).filter(record)
  const handoff = record(shot?.handoff) ? [shot.handoff] : []
  return [...actions, ...phases, ...handoff]
}

function explicitlyExcepted(shot, kind, id, field, after) {
  const rows = [
    ...(Array.isArray(shot?.state_transition_exceptions) ? shot.state_transition_exceptions : []),
    ...(Array.isArray(shot?.discontinuity_exceptions) ? shot.discontinuity_exceptions : []),
    ...(record(shot?.transition_exception) ? [shot.transition_exception] : []),
    ...(record(shot?.offscreen_action) ? [shot.offscreen_action] : []),
  ]
  const entityId = entityRef(id)
  return rows.some(row => {
    const rowKind = text(row.entity_kind || row.kind)
    const rowId = entityRef(row.entity_id || row.id)
    const fields = Array.isArray(row.fields) ? row.fields.map(text) : [text(row.field)]
    const reason = text(row.reason || row.description)
    if (!reason || (rowKind && rowKind !== kind && rowKind !== "*")
      || (rowId && rowId !== entityId && rowId !== "*")
      || (!fields.includes("*") && !fields.includes(field))) return false
    return !Object.hasOwn(row, "state_after") || sameState(row.state_after, after)
  })
}

function actionExplainsChange(shot, kind, id, before, after, field = "") {
  const ref = entityRef(id)
  const textBlob = asText([shot?.action, shot?.actions, shot?.action_phases, shot?.handoff,
    shot?.offscreen_action, shot?.transition_exception]).toLowerCase()
  if (!textBlob || !ref) return false
  const linked = modeledActions(shot).filter(action => {
    const actor = entityRef(action.actor_id || action.actor || action.character_id || action.subject_id)
    const target = entityRef(action.target_id || action.prop_id || action.object_id || action.asset_id)
    const handoffObject = entityRef(action.object_id)
    return kind === "characters" ? actor === ref || textBlob.includes(ref.toLowerCase())
      : target === ref || handoffObject === ref || textBlob.includes(ref.toLowerCase())
  })
  const meaningful = linked.some(action => {
    const beforeText = asText(action.state_before || action.start_posture || action.before)
    const afterText = asText(action.state_after || action.end_posture || action.action_result || action.result || action.final_holder)
    const motion = asText(action.motion || action.verb || action.action || action.description)
    const bodyPart = asText(action.body_part || action.moving_parts)
    const targetText = asText(action.target_position || action.target_id || action.receiver_id || action.receiver)
    const contact = asText(action.contact || action.contact_points || action.support)
    if (!motion.trim() && !contact.trim()) return false
    const oldValue = asText(before).toLowerCase()
    const newValue = asText(after).toLowerCase()
    const beforeMatches = Boolean(oldValue && beforeText.toLowerCase().includes(oldValue))
    const afterMatches = Boolean(newValue && (afterText.toLowerCase().includes(newValue) || targetText.toLowerCase().includes(newValue)))
    const bodyMotionMatch = Boolean(kind === "characters" && bodyPart && motion && (!field || /posture|pose|hand|position|stance|action/iu.test(field)))
    return Boolean((beforeText && afterText && beforeMatches && afterMatches)
      || (afterText && afterMatches && (contact || motion))
      || (bodyMotionMatch && (afterText || targetText))
      || (contact && motion && (kind === "characters" || /递|接|交|持|放|移动|转移|pass|hand|hold|move|place|turn|stand|sit|walk|run/i.test(motion))))
  })
  return meaningful
}

/** Validate state changes inside one shot against its action timeline. */
export function validateStateTransition(shot = {}) {
  const issues = []
  const start = shot.start_state
  const end = shot.end_state
  const id = text(shot.shot_id || shot.id) || "unknown"
  if (!record(start) || !record(end)) return { ok: false, issues: [{ shot_id: id, field: "start_state/end_state", message: `镜头 ${id} 的镜头内状态转移需要结构化 start_state 与 end_state` }] }
  for (const kind of ["characters", "props", "scenes"]) {
    const beforeRows = record(start[kind]) ? start[kind] : {}
    const afterRows = record(end[kind]) ? end[kind] : {}
    const entityIds = new Set([...Object.keys(beforeRows), ...Object.keys(afterRows)])
    for (const entityId of entityIds) {
      const beforeState = beforeRows[entityId]
      const afterState = afterRows[entityId]
      if (!record(beforeState) || !record(afterState)) {
        const direction = record(afterState) ? "appears" : "disappears"
        const enterExitPattern = direction === "appears"
          ? /进入|进来|出现|抵达|回到|enter|arrive|appear/iu
          : /离开|走出|退场|离场|退出|leave|exit|walk\s+out/iu
        if (explicitlyExcepted(shot, kind, entityId, "<entity>", afterState)
          || modeledActions(shot).some(action =>
            entityRef(action.actor_id || action.actor || action.character_id || action.subject_id) === entityRef(entityId)
            && enterExitPattern.test(asText(action.verb || action.motion || action.action || action.description)))) continue
        issues.push({ shot_id: id, entity_id: entityId, entity_kind: kind, field: "<entity>",
          before: beforeState ?? "<missing>", after: afterState ?? "<missing>", code: "UNEXPLAINED_ENTITY_CHANGE",
          message: `镜头 ${id} 中 ${kind}.${entityId} 在起始或结束状态中缺失，无法解释其进入或离开画面` })
        continue
      }
      const fields = new Set([...Object.keys(beforeState), ...Object.keys(afterState)])
      for (const field of fields) {
        const beforeValue = beforeState[field]
        const afterValue = afterState[field]
        if (Object.hasOwn(beforeState, field) === Object.hasOwn(afterState, field) && sameState(beforeValue, afterValue)) continue
        if (explicitlyExcepted(shot, kind, entityId, field, afterValue)
          || actionExplainsChange(shot, kind, entityId, beforeValue, afterValue, field)) continue
        issues.push({ shot_id: id, entity_id: entityId, entity_kind: kind, field,
          before: beforeValue, after: afterState[field], code: "UNEXPLAINED_STATE_CHANGE",
          message: `镜头 ${id} 的 ${kind}.${entityId}.${field} 从“${asText(beforeValue)}”变为“${asText(afterState[field])}”，动作时间轴未说明这项变化` })
      }
    }
  }
  return { ok: issues.length === 0, issues }
}

/** Compare explicitly modeled end/start state without guessing from prose. */
export function checkContinuityStates(shots = []) {
  const list = Array.isArray(shots) ? shots : []
  const issues = list.flatMap(shot => record(shot?.start_state) && record(shot?.end_state) ? validateStateTransition(shot).issues : [])
  for (let index = 1; index < list.length; index += 1) {
    const previous = list[index - 1] || {}
    const current = list[index] || {}
    if (((current.independent_start===true || ["time_jump", "scene_change", "offscreen"].includes(current.transition_type)) && text(current.discontinuity_reason))
      || (previous.scene_id && current.scene_id && previous.scene_id !== current.scene_id)) continue
    const before = previous.end_state || {}
    const after = current.start_state || {}
    if (!before || typeof before !== "object" || Array.isArray(before) || !Object.keys(before).length) {
      issues.push({ shot_id: text(current.shot_id || current.id), previous_shot_id: text(previous.shot_id || previous.id), field: "end_state", message: `镜头 ${text(previous.shot_id || previous.id)} end_state 必须是非空结构化对象` })
      continue
    }
    if (!after || typeof after !== "object" || Array.isArray(after) || !Object.keys(after).length) {
      issues.push({ shot_id: text(current.shot_id || current.id), previous_shot_id: text(previous.shot_id || previous.id), field: "start_state", message: `镜头 ${text(current.shot_id || current.id)} start_state 必须是非空结构化对象` })
      continue
    }
    const add = (entity, field, expected, actual) => issues.push({
      shot_id: text(current.shot_id || current.id),
      previous_shot_id: text(previous.shot_id || previous.id),
      entity,
      field,
      expected,
      actual,
      message: `镜头 ${text(current.shot_id || current.id)} 起始${entity ? `${entity} ` : ""}${field}与上一镜结束状态冲突`,
    })
    for (const [field, expected] of entries(before)) {
      if (["characters", "props", "scenes", "camera"].includes(field)) continue
      if (expected == null || expected === "") continue
      if (!Object.hasOwn(after, field)) { add("", field, expected, "<missing>"); continue }
      const actual = after[field]
      if (actual == null || (typeof actual === "string" && !actual.trim())) { add("", field, expected, "<missing>"); continue }
      if (!sameState(expected, actual)) add("", field, expected, actual)
    }
    for (const kind of ["characters", "props", "scenes", "camera"]) {
      const oldMap = before[kind]
      const newMap = after[kind]
      for (const [entityId, oldState] of entries(oldMap)) {
        const newState = newMap?.[entityId]
        if (!newState || typeof newState !== "object") { add(`${kind}.${entityId}`, "<missing>", oldState, "<missing>"); continue }
        for (const [field, expected] of entries(oldState)) {
          const actual = newState[field]
          if (field !== "holder" && (expected == null || expected === "")) continue
          if (field === "holder" && Object.hasOwn(newState, field) && expected === actual) continue
          if (actual == null || (typeof actual === "string" && !actual.trim())) { add(`${kind}.${entityId}`, field, expected, "<missing>"); continue }
          if (!sameState(expected, actual)) add(`${kind}.${entityId}`, field, expected, actual)
        }
      }
    }
  }
  return { ok: issues.length === 0, issues }
}
