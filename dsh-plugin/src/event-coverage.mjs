import { isDeepStrictEqual } from "node:util"

const text = value => String(value ?? "").replace(/\s+/gu, " ").trim()
const ref = value => text(value).replace(/^@/u, "")
const list = value => Array.isArray(value) ? value : []
const dictionary = value => value && typeof value === "object" && !Array.isArray(value)
const idOf = row => text(row?.shot_id || row?.id)
const eventId = row => text(row?.event_id || row?.id)
const links = shot => [...new Set([...list(shot.event_ids), shot.event_id].map(text).filter(Boolean))]

export function eventsForShot(events, shot) {
  const ids = new Set(links(shot))
  return list(events).filter(event => ids.has(eventId(event)) && (!event.scene_id || ref(event.scene_id) === ref(shot.scene_id)))
}

export const EVENT_AUDIT_INSTRUCTION = '输入有事件时另输出 event_reviews 数组。按每个 (event_id,shot_id) 各一条，核对本镜分担的主体、动作、对象、接触、接收方、状态变化、叙事意义和情绪。只从本镜动作、画面描述、时间轴或待审提示词逐字复制 evidence_text，禁止引用事件要求充当证据。缺失、否定、施受关系颠倒或无法确认时不得通过。格式 {event_id,shot_id,passed:boolean,evidence_text:string,missing_semantics:string[],severity:"info"|"blocker",repair_instruction:string}。'

export function validateEventReview(events, shot, compiledPrompt, rows) {
  const shot_id = idOf(shot)
  return list(events).map(event => {
    const event_id = eventId(event)
    const matches = list(rows).filter(row => text(row?.shot_id) === shot_id && text(row?.event_id) === event_id)
    const row = matches.length === 1 ? matches[0] : null
    const quote = typeof row?.evidence_text === "string" ? row.evidence_text.trim() : ""
    const valid = quote.length > 0 && quote.length <= 1000 && String(compiledPrompt || "").includes(quote)
    const missing = list(row?.missing_semantics).map(text).filter(Boolean)
    if (!valid) missing.push("未提供可在本镜定位的唯一逐字证据")
    if (!Array.isArray(row?.missing_semantics) || row?.passed !== true || row?.severity !== "info") {
      if (!missing.length) missing.push("未确认事件语义")
    }
    return {
      event_id, shot_id, evidence_text: valid ? quote : "", missing_semantics: missing,
      severity: missing.length ? "blocker" : "info", passed: !missing.length,
      repair_instruction: missing.length ? text(row?.repair_instruction) || "补全本镜中对应的事件动作、接触和结果，重新独立复审" : "",
    }
  })
}

function visibleAction(shot) {
  return [shot.action, shot.image_description, shot.visual_event,
    ...list(shot.actions).map(action => dictionary(action)
      ? [action.description, action.actor_id, action.verb, action.target_id, action.receiver_id, action.contact, action.state_after].filter(Boolean).join(" ")
      : action),
    ...list(shot.action_phases).map(phase => [phase.motion, phase.action, ...list(phase.contact_points)].filter(Boolean).join(" ")),
  ].filter(Boolean).join("\n")
}

function stateContains(actual, expected) {
  if (!dictionary(expected)) return isDeepStrictEqual(actual, expected)
  return dictionary(actual) && Object.entries(expected).every(([key, value]) =>
    Object.hasOwn(actual, key) && stateContains(actual[key], value))
}

const fields = {
  actor: ["actor_id", "actor", "giver_id", "giver", "from_id"],
  action: ["verb", "action", "motion"],
  target: ["target_id", "target", "prop_id", "object_id"],
  receiver: ["receiver_id", "receiver", "to_id", "final_holder"],
  contact: ["contact", "contact_points", "contact_point"],
  action_result: ["action_result", "result", "state_after", "final_holder"],
}
const slot = (obj, field) => fields[field].map(key => obj?.[key]).find(value => text(value)) ?? ""
const verbs = new Map([
  ["transfer", /^(?:递|递给|递交|交给|转交|移交|交接|递过去|hand(?:s|ed)?(?: over)?|pass(?:es|ed)?|give[sn]?|transfer(?:s|red)?)$/iu],
  ["receive", /^(?:接住|接过|接收|接下|收下|take[sn]?|receive[sd]?|accept[sed]*)$/iu],
])
function actionKey(value) {
  const key = text(value).toLowerCase()
  for (const [group, pattern] of verbs) if (pattern.test(key)) return group
  return key
}

// Match all required slots on the same action. An actor found in one row and a
// prop in another are not evidence of an exchange between them.
function actionMatches(expected, actual) {
  return Object.keys(fields).every(field => {
    const wanted = slot(expected,field)
    if (!text(wanted)) return true
    const observed = slot(actual,field)
    if (field === "action") return actionKey(observed) === actionKey(wanted)
    if (field === "contact" && Array.isArray(observed)) return [].concat(wanted).every(point => observed.includes(point))
    if (dictionary(wanted)) return stateContains(observed,wanted)
    return ref(observed) === ref(wanted)
  })
}

function actionRecords(shot) {
  const actions = list(shot.actions).filter(dictionary)
  const rows = actions.map(action => {
    const phases = list(shot.action_phases).filter(p => action.action_id && p?.action_id === action.action_id)
    const contacts = phases.flatMap(p => list(p.contact_points))
    return { ...action, contact_points: action.contact_points || contacts }
  })
  if (dictionary(shot.handoff)) {
    const handoff = shot.handoff
    const linked = rows.find(action => ref(slot(action,"actor")) === ref(slot(handoff,"actor")) &&
      ref(slot(action,"target")) === ref(slot(handoff,"target")) && actionKey(slot(action,"action")) === "transfer")
    if (linked) rows.push({ ...handoff, ...linked, contact: slot(linked,"contact") || slot(handoff,"contact") })
  }
  return rows
}

function explicitPhrase(value, phrase) {
  const source = text(value).toLowerCase()
  const wanted = text(phrase).toLowerCase()
  if (!wanted) return false
  const at = source.indexOf(wanted)
  if (at < 0) return false
  return !/(?:并未|没有|未曾|未|不曾|没有发生|拒绝|禁止|不|never|not|without|didn't|doesn't)\s*$/iu.test(source.slice(0, at))
}

function shotRefs(shot) {
  return [
    ...list(shot.character_ids).map(id => ["characters", ref(id)]),
    ...list(shot.subjects).filter(subject => subject?.kind !== "environment" && subject?.asset_id).map(subject => ["characters", ref(subject.asset_id)]),
    ...list(shot.prop_ids).map(id => ["props", ref(id)]),
    ...list(shot.props).map(prop => ["props", ref(prop?.prop_id || prop?.asset_id || prop?.id)]),
    ...(shot.scene_id ? [["scenes", ref(shot.scene_id)]] : []),
  ]
}

export function buildEventCoverageMatrix({ visual_events = [], shots = [], knownAssets = {}, compiled = [], eventReviews = null } = {}) {
  const events = list(visual_events).filter(dictionary)
  const shotList = list(shots).filter(dictionary)
  const eventIds = new Set()
  const duplicate_event_ids = []
  const eventOrder = new Map()
  for (const [index,event] of events.entries()) {
    const id = eventId(event)
    if (eventIds.has(id)) duplicate_event_ids.push(id)
    eventIds.add(id)
    eventOrder.set(id,index)
  }
  const compiledByShot = new Map(list(compiled).map(item => [idOf(item),item]))
  const reviews = []
  for (const shot of shotList) {
    const item = compiledByShot.get(idOf(shot))
    if (item?.semantic_review?.event_reviews || eventReviews !== null) {
      reviews.push(...validateEventReview(eventsForShot(events,shot), shot,
        item ? item.compiled_prompt : visibleAction(shot), item ? item.semantic_review.event_reviews : eventReviews))
    }
  }
  const coverage = events.map((event, index) => {
    const id = eventId(event)
    const required = list(event.required_visual_evidence).map(text).filter(Boolean)
    const coveredShots = shotList.filter(shot => links(shot).includes(id) && (!event.scene_id || ref(shot.scene_id) === ref(event.scene_id)))
    const semantic = reviews.filter(row => row.event_id === id)
    const independentlyVerified = coveredShots.length > 0 && semantic.length === coveredShots.length && semantic.every(row => row.passed)
    const evidence = coveredShots.map(visibleAction)
    const missingEvidence = [...semantic.flatMap(row => row.missing_semantics)]
    const actions = coveredShots.flatMap(actionRecords)
    if (!independentlyVerified) for (const criterion of required) {
      if (!evidence.some(value => explicitPhrase(value, criterion))) missingEvidence.push(criterion)
    }
    const refs = coveredShots.flatMap(shotRefs)
    for (const kind of ["characters","props"]) {
      const found = new Set(refs.filter(([key]) => key === kind).map(([,value]) => value))
      for (const entity of list(event["required_"+kind])) if (!found.has(ref(entity))) missingEvidence.push("required_" + kind.slice(0,-1) + ":" + text(entity))
    }
    const contracts = [...list(event.required_actions), ...list(event.action_contracts)]
    if (event.actor && event.action) contracts.push(event)
    for (const requiredAction of contracts) {
      const matches = dictionary(requiredAction)
        ? actions.some(actual => actionMatches(requiredAction,actual))
        : independentlyVerified || actions.some(actual => actionKey(slot(actual,"action")) === actionKey(requiredAction)) ||
          evidence.some(value => explicitPhrase(value,requiredAction))
      if (!matches) missingEvidence.push("required_action:" + (dictionary(requiredAction) ? JSON.stringify(requiredAction) : text(requiredAction)))
    }
    for (const [field,state] of [["preconditions",coveredShots[0]?.start_state],["end_state",coveredShots.at(-1)?.end_state]]) {
      if (dictionary(event[field]) && Object.keys(event[field]).length && !stateContains(state,event[field])) missingEvidence.push("state:" + field)
    }
    if (event.required !== false && !required.length) missingEvidence.push("事件缺少 required_visual_evidence")
    if (text(event.scene_id) && !coveredShots.length && shotList.some(shot => links(shot).includes(id))) missingEvidence.push("事件镜头未绑定指定场景 "+text(event.scene_id))
    return {
      event_id: id, event_index: index, description: text(event.description), scene_id: text(event.scene_id),
      required: event.required !== false, shot_ids: coveredShots.map(idOf).filter(Boolean),
      beat_ids: [...new Set(coveredShots.map(shot => text(shot.beat_id)).filter(Boolean))],
      required_evidence: required, missing_evidence: missingEvidence, semantic_reviews: semantic,
      covered: Boolean(id && coveredShots.length && !missingEvidence.length),
    }
  })
  const missing_events = coverage.filter(row => row.required && !row.covered).map(row => row.event_id)
  let lastOrder = -1
  const out_of_order_events = []
  const unknown_event_refs = []
  const unmapped_shots = []
  const unknown_asset_refs = []
  const known = new Map(Object.entries({ characters: "character_id", props: "prop_id", scenes: "scene_id" }).map(([kind,key]) =>
    [kind, new Set(list(knownAssets?.[kind]).map(asset => ref(asset?.[key] || asset?.char_id || asset?.id || asset?.asset_id)))]))
  for (const shot of shotList) {
    const shot_id = idOf(shot)
    const ids = links(shot)
    if (!ids.some(id => eventIds.has(id)) && !text(shot.narrative_purpose || shot.shot_purpose || shot.purpose)) unmapped_shots.push(shot_id)
    for (const event_id of ids) {
      if (!eventIds.has(event_id)) { unknown_event_refs.push({shot_id,event_id}); continue }
      const order = eventOrder.get(event_id)
      if (order < lastOrder) out_of_order_events.push({ shot_id,event_id })
      lastOrder = Math.max(lastOrder, order)
    }
    const seen = new Set()
    for (const [asset_kind,asset_id] of shotRefs(shot)) {
      const key = asset_kind + "/" + asset_id
      if (asset_id && !known.get(asset_kind).has(asset_id) && !seen.has(key)) {
        unknown_asset_refs.push({shot_id,asset_id,asset_kind})
        seen.add(key)
      }
    }
  }
  return {
    ok: !missing_events.length && !duplicate_event_ids.length && !out_of_order_events.length && !unknown_asset_refs.length && !unknown_event_refs.length && !unmapped_shots.length,
    total_events: coverage.length, covered_events: coverage.filter(row => row.covered).length,
    missing_events, missing_evidence: coverage.flatMap(row => row.missing_evidence.map(evidence => ({ event_id: row.event_id, evidence }))),
    duplicate_event_ids: [...new Set(duplicate_event_ids)], out_of_order_events, unmapped_shots, unknown_asset_refs, unknown_event_refs, coverage, event_reviews: reviews,
  }
}

/**
 * Full-chain Narrative Event ID traceability:
 * story_event -> screenplay_scene -> beat -> storyboard/shot_ir -> compiled_prompt.
 */
export function buildNarrativeTraceChain({
  visual_events = [],
  screenplay_scenes = [],
  beats = [],
  shots = [],
  compiled = [],
} = {}) {
  const events = list(visual_events).filter(dictionary)
  const sceneList = list(screenplay_scenes).filter(dictionary)
  const beatList = list(beats).filter(dictionary)
  const shotList = list(shots).filter(dictionary)
  const compiledByShot = new Map(list(compiled).map((item) => [idOf(item), item]))
  const broken_links = []
  const chains = events.map((event) => {
    const id = eventId(event)
    const matchedScenes = sceneList.filter((s) =>
      ref(s.scene_id || s.id) === ref(event.scene_id) || list(s.event_ids).map(text).includes(id))
    const matchedBeats = beatList.filter((b) =>
      text(b.event_id) === id || list(b.event_ids).map(text).includes(id))
    const matchedShots = shotList.filter((s) => links(s).includes(id))
    const matchedPrompts = matchedShots
      .map((s) => compiledByShot.get(idOf(s)))
      .filter((c) => c && c.status === "success" && text(c.compiled_prompt || c.prompt))
    const missingStages = []
    if (sceneList.length && !matchedScenes.length) missingStages.push("screenplay_scene")
    if (beatList.length && !matchedBeats.length) missingStages.push("beat")
    if (!matchedShots.length) missingStages.push("shot_ir")
    if (compiled.length && !matchedPrompts.length) missingStages.push("compiled_prompt")
    if (missingStages.length) {
      broken_links.push({ event_id: id, missing_stages: missingStages })
    }
    return {
      event_id: id,
      scene_id: text(event.scene_id),
      screenplay_scene_ids: matchedScenes.map((s) => text(s.scene_id || s.id)).filter(Boolean),
      beat_ids: [...new Set([...matchedBeats.map((b) => text(b.beat_id || b.id)), ...matchedShots.map((s) => text(s.beat_id))].filter(Boolean))],
      shot_ids: matchedShots.map(idOf).filter(Boolean),
      compiled_prompt_ids: matchedPrompts.map((c) => text(c.compilation_id || idOf(c))).filter(Boolean),
      complete: missingStages.length === 0,
      missing_stages: missingStages,
    }
  })
  return {
    ok: broken_links.length === 0,
    total_events: chains.length,
    complete_chains: chains.filter((c) => c.complete).length,
    broken_links,
    chains,
  }
}
