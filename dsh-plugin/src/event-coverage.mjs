const text = (value) => String(value ?? "").replace(/\s+/gu, " ").trim()
const list = (value) => Array.isArray(value) ? value : []

/** Deterministic Event -> Shot coverage with explicit evidence for required beats. */
export function buildEventCoverageMatrix({ visual_events = [], shots = [], knownAssets = {} } = {}) {
  const events = list(visual_events).filter((event) => event && typeof event === "object")
  const shotList = list(shots).filter((shot) => shot && typeof shot === "object")
  const eventIds = new Set()
  const duplicate_event_ids = []
  for (const event of events) {
    const id = text(event.event_id || event.id)
    if (!id) continue
    if (eventIds.has(id)) duplicate_event_ids.push(id)
    eventIds.add(id)
  }
  const coverage = events.map((event, index) => {
    const id = text(event.event_id || event.id)
    const required = list(event.required_visual_evidence).map(text).filter(Boolean)
    const coveredShots = shotList.filter((shot) => {
      const ids = [...list(shot.event_ids), shot.event_id].map(text).filter(Boolean)
      return ids.includes(id) && (!text(event.scene_id) || text(shot.scene_id) === text(event.scene_id))
    })
    const promptEvidence = coveredShots.map((shot) => text([
      shot.action, shot.image_description, shot.visual_event, shot.narrative_purpose,
      ...(Array.isArray(shot.actions) ? shot.actions.map((action) => action?.description || action?.verb || "") : []),
    ].filter(Boolean).join(" ")))
    const missingEvidence = required.filter((criterion) => !promptEvidence.some((evidence) => evidence.includes(criterion)))
    const linkedCharacters = new Set(coveredShots.flatMap((shot) => [...list(shot.character_ids), ...list(shot.subjects).map((item) => item?.asset_id || item?.id || item?.name)]).map(text))
    const linkedProps = new Set(coveredShots.flatMap((shot) => [...list(shot.prop_ids), ...list(shot.props).map((item) => item?.prop_id || item?.asset_id || item?.id || item?.name)]).map(text))
    for (const character of list(event.required_characters).map(text).filter(Boolean)) if (!linkedCharacters.has(character)) missingEvidence.push(`required_character:${character}`)
    for (const prop of list(event.required_props).map(text).filter(Boolean)) if (!linkedProps.has(prop)) missingEvidence.push(`required_prop:${prop}`)
    for (const action of list(event.required_actions).map(text).filter(Boolean)) if (!promptEvidence.some((evidence) => evidence.includes(action))) missingEvidence.push(`required_action:${action}`)
    if (event.required !== false && !required.length) missingEvidence.push("事件缺少 required_visual_evidence")
    if (text(event.scene_id) && !coveredShots.length && shotList.some((shot) => [...list(shot.event_ids), shot.event_id].map(text).includes(id))) {
      missingEvidence.push(`事件镜头未绑定指定场景 ${text(event.scene_id)}`)
    }
    return {
      event_id: id,
      event_index: index,
      description: text(event.description),
      scene_id: text(event.scene_id),
      required: event.required !== false,
      shot_ids: coveredShots.map((shot) => text(shot.shot_id || shot.id)).filter(Boolean),
      required_evidence: required,
      missing_evidence: missingEvidence,
      covered: Boolean(id && coveredShots.length && missingEvidence.length === 0),
    }
  })
  const missing_events = coverage.filter((item) => item.required && !item.covered).map((item) => item.event_id)
  const eventOrder = new Map(coverage.map((item) => [item.event_id, item.event_index]))
  let lastOrder = -1
  const out_of_order_events = []
  for (const shot of shotList) {
    const shotId = text(shot.shot_id || shot.id)
    const ids = [...list(shot.event_ids), shot.event_id].map(text).filter((id) => eventOrder.has(id))
    for (const id of ids) {
      const order = eventOrder.get(id)
      if (order < lastOrder) out_of_order_events.push({ shot_id: shotId, event_id: id })
      lastOrder = Math.max(lastOrder, order)
    }
  }
  const unmapped_shots = shotList.filter((shot) => {
    const linked = [...list(shot.event_ids), shot.event_id].some((id) => eventIds.has(text(id)))
    return !linked && !text(shot.narrative_purpose || shot.shot_purpose || shot.purpose)
  }).map((shot) => text(shot.shot_id || shot.id)).filter(Boolean)
  const knownByKind = {
    characters: new Set(list(knownAssets?.characters).map((asset) => text(asset?.character_id || asset?.id || asset?.asset_id))),
    scenes: new Set(list(knownAssets?.scenes).map((asset) => text(asset?.scene_id || asset?.id || asset?.asset_id))),
    props: new Set(list(knownAssets?.props).map((asset) => text(asset?.prop_id || asset?.id || asset?.asset_id))),
  }
  const unknown_asset_refs = []
  for (const shot of shotList) {
    const refs = [
      ...list(shot.character_ids).map((id) => ["characters", id]),
      ...list(shot.prop_ids).map((id) => ["props", id]),
      ...(shot.scene_id ? [["scenes", shot.scene_id]] : []),
    ]
    for (const [kind, ref] of refs) if (ref && !knownByKind[kind].has(text(ref))) {
      unknown_asset_refs.push({ shot_id: text(shot.shot_id || shot.id), asset_id: text(ref), asset_kind: kind })
    }
  }
  const missing_evidence = coverage.flatMap((item) => item.missing_evidence.map((evidence) => ({ event_id: item.event_id, evidence })))
  return {
    ok: missing_events.length === 0 && duplicate_event_ids.length === 0 && out_of_order_events.length === 0 && unknown_asset_refs.length === 0,
    total_events: coverage.length,
    covered_events: coverage.filter((item) => item.covered).length,
    missing_events,
    missing_evidence,
    duplicate_event_ids: [...new Set(duplicate_event_ids)],
    out_of_order_events,
    unmapped_shots,
    unknown_asset_refs,
    coverage,
  }
}
