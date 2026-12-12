const text = (value) => String(value ?? "").trim()
const entries = (value) => value && typeof value === "object" && !Array.isArray(value) ? Object.entries(value) : []
const canonical = (value) => Array.isArray(value) ? value.map(canonical) : value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])])) : value
const sameState = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b))

/** Compare explicitly modeled end/start state without guessing from prose. */
export function checkContinuityStates(shots = []) {
  const list = Array.isArray(shots) ? shots : []
  const issues = []
  for (let index = 1; index < list.length; index += 1) {
    const previous = list[index - 1] || {}
    const current = list[index] || {}
    if (current.discontinuity_reason || current.transition_type === "time_jump" || current.transition_type === "scene_change"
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
      if (actual == null || actual === "") continue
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
          if (expected == null || expected === "") continue
          if (actual == null || actual === "") { add(`${kind}.${entityId}`, field, expected, "<missing>"); continue }
          if (!sameState(expected, actual)) add(`${kind}.${entityId}`, field, expected, actual)
        }
      }
    }
  }
  return { ok: issues.length === 0, issues }
}
