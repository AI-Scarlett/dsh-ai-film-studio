// Import legacy evidence conservatively. An unknown holder or an absent action
// is a review task, never evidence that the hands were empty or a beat happened.
import { normalizeProjectAssets } from "./project-db.mjs"

const list = value => Array.isArray(value) ? value : []
const record = value => value && typeof value === "object" && !Array.isArray(value)
const idOf = row => String(row?.id || row?.asset_id || row?.character_id || row?.scene_id || row?.prop_id || "").replace(/^@/, "")
const clean = values => [...new Set(values.filter(Boolean).map(String))]
const refs = shot => ({
  characters: clean([...list(shot.character_ids), ...list(shot.subjects).filter(s => !["prop","object","environment","vehicle","voice"].includes(s?.kind)).map(idOf)]),
  scenes: clean([shot.scene_id]),
  props: clean([...list(shot.prop_ids), ...list(shot.props).map(idOf)]),
})

export function migrationHints(project, coverage) {
  const hints = []
  if (project.delivery_migration?.version === 1) {
    if (project.delivery_migration.pending) hints.push("打开「旧项目迁移」核对待审状态、资产和剧情事件。")
    return hints
  }
  if (project.shots?.some(s => [s.start_state,s.end_state].some(v => typeof v === "string"))) hints.push("旧项目迁移可以将文字起落状态转换为结构化草稿。")
  if (coverage?.unknown_asset_refs?.length) hints.push("旧项目迁移可以批量登记镜头引用的资产。")
  if (coverage?.missing_events?.length || !coverage?.total_events) hints.push("在旧项目迁移中核对剧情事件、镜头映射及视觉证据。")
  return hints
}

function parseState(value, ids, assets) {
  if (record(value)) return structuredClone(value)
  const raw = String(value ?? "").trim()
  if (raw.startsWith("{")) {
    try { const parsed = JSON.parse(raw); if (record(parsed)) return parsed } catch { /* keep the original prose */ }
  }
  const state = { original_text: raw, characters: {}, props: {} }
  const phrases = raw.split(/[。；;\n]/u).map(s => s.trim()).filter(Boolean)
  const nameFor = (kind,id) => assets[kind].find(a => idOf(a) === id.replace(/^@/,""))?.name
  const mentions = (s,kind,id) => s.includes(id) || Boolean(nameFor(kind,id) && s.includes(nameFor(kind,id)))
  for (const id of ids.characters) {
    const clause = phrases.find(s=>mentions(s,"characters",id)) || (ids.characters.length === 1 ? raw : "")
    const posture = clause.match(/蹲下|蹲着|站立|站着|坐下|坐着|跪着|躺着|standing|sitting|seated|kneeling|crouching/iu)?.[0]
    const position = clause.match(/(?:位于|站在|坐在|蹲在|面朝|面向|靠在|beside |facing |next to |at )[^，,。；;]+/iu)?.[0]
    const held = ids.props.filter(prop => mentions(clause,"props",prop) && /手持|持有|拿着|握住|托着|holding/iu.test(clause))
    state.characters[id] = { position_facing:position || "", posture:posture || "",
      held_props:held.length ? held : /空手|双手空|empty[- ]handed/iu.test(clause) ? [] : null }
  }
  for (const id of ids.props) {
    const clause = phrases.find(s=>mentions(s,"props",id)) || ""
    const holders = ids.characters.filter(c=>state.characters[c]?.held_props?.includes(id))
    state.props[id] = { holder: holders.length === 1 ? holders[0] : null,
      position:clause.match(/(?:位于|放在|放置在|在|on |in )[^，,。；;]+/iu)?.[0] || "",
      state:clause.match(/完好|破损|破碎|打开|关闭|合上|装满|空碗|intact|broken|open|closed/iu)?.[0] || "" }
  }
  return state
}

function stateIsComplete(state, ids) {
  if (!record(state)) return false
  for (const id of ids.characters) {
    const character = state.characters?.[id]
    if (!record(character) || !String(character.position_facing || character.position || "").trim()
      || !String(character.posture || "").trim() || !Array.isArray(character.held_props)) return false
  }
  for (const id of ids.props) {
    const prop = state.props?.[id]
    if (!record(prop) || !Object.hasOwn(prop, "holder") || !String(prop.position || "").trim() || !String(prop.state || "").trim()) return false
  }
  return true
}

function eventIsComplete(event) {
  return Boolean(event && String(event.event_id || "").trim() && String(event.description || "").trim()
    && String(event.scene_id || "").trim() && ["core", "major", "supporting"].includes(event.importance)
    && Array.isArray(event.required_visual_evidence) && event.required_visual_evidence.some(value => String(value || "").trim())
    && Array.isArray(event.required_characters) && Array.isArray(event.required_props) && Array.isArray(event.required_actions)
    && record(event.preconditions) && record(event.end_state))
}

export function previewMigration(project, board = null) {
  const previous = project.delivery_migration
  if (previous?.version === 1 && !previous.pending) return { complete:true, revision:project.revision }
  const bible = project.story_development?.bible || {}
  const world = bible.world_and_assets || {}
  const assets = normalizeProjectAssets(structuredClone(project.assets))
  const sources = {characters:[...list(project.characters), ...list(world.characters)], scenes:[...list(project.locations), ...list(world.core_scenes)], props:list(world.core_props)}
  const added = []
  const states = []
  const shots = (project.shots?.length ? project.shots : board?.shots || []).map(source => {
    const id = String(source.shot_id || source.id)
    const extra = board?.shots?.find(s=>String(s.shot_id || s.id)===id)
    const shot = { ...source, ...source.parameters?.storyboard, ...extra, shot_id:id }
    const ids = refs(shot)
    for (const [kind, values] of Object.entries(ids)) for (const key of values) {
      const ref = key.replace(/^@/,"")
      const stored = assets[kind].find(row => idOf(row) === ref)
      if (stored) {
        if (stored.migration_draft && !added.some(row => row.kind===kind && row.id===ref)) added.push({kind,id:ref,name:stored.name,description:stored.description})
        continue
      }
      const row = [...sources[kind],...list(board?.assets?.[kind])].find(item => idOf(item) === ref)
      const entry = {id:ref, name:row?.name || "", description:row?.description || row?.prompt || "", status:"needs_review", migration_draft:true}
      assets[kind].push(entry)
      added.push({kind,id:ref,name:entry.name,description:entry.description})
    }
    const startState = parseState(shot.start_state, ids, assets)
    const endState = parseState(shot.end_state, ids, assets)
    if (previous?.pending || !stateIsComplete(startState, ids) || !stateIsComplete(endState, ids)) {
      states.push({shot_id:id,start_state:startState,end_state:endState,
        review_status:stateIsComplete(startState, ids) && stateIsComplete(endState, ids) ? "ready_for_review" : "needs_review"})
    }
    return shot
  })
  const existing = list(bible.visual_events)
  const events = (existing.length ? existing : list(project.analysis_reports?.at(-1)?.beats)).map((raw,i) => {
    const item = record(raw) ? raw : {description:String(raw || "")}
    const event_id = String(item.event_id || item.id || "EV_MIG_" + (i+1))
    const matches = shots.filter(s => s.event_id===event_id || list(s.event_ids).includes(event_id) || (item.beat_id && s.beat_id===item.beat_id))
    const first = matches[0] || {}
    const evidence = clean(matches.map(s=>s.action))
    const draft = { ...item, event_id, description:item.description || item.summary || first.action || "", scene_id:item.scene_id || first.scene_id || "",
      importance:item.importance || "core", required_characters:item.required_characters || clean(matches.flatMap(s=>refs(s).characters)),
      required_props:item.required_props || clean(matches.flatMap(s=>refs(s).props)),
      required_actions:list(item.required_actions).length ? item.required_actions : evidence,
      required_visual_evidence:list(item.required_visual_evidence).length ? item.required_visual_evidence : evidence,
      preconditions:record(item.preconditions) && Object.keys(item.preconditions).length ? item.preconditions : {},
      end_state:record(item.end_state) && Object.keys(item.end_state).length ? item.end_state : {} }
    for (const [field, shot, key] of [["preconditions",first,"start_state"],["end_state",matches.at(-1),"end_state"]]) {
      if (shot && !Object.keys(draft[field]).length) draft[field] = states.find(x=>x.shot_id===shot.shot_id)?.[key] || shot[key] || {}
    }
    const requiredMissing = !draft.description || !draft.scene_id || !["core", "major", "supporting"].includes(draft.importance)
      || !list(draft.required_visual_evidence).some(value => String(value || "").trim())
      || !Array.isArray(draft.required_characters) || !Array.isArray(draft.required_props) || !Array.isArray(draft.required_actions)
      || !record(draft.preconditions) || !record(draft.end_state)
    if (!existing.length || item.needs_review || requiredMissing || JSON.stringify(draft)!==JSON.stringify(item)) draft.needs_review = true
    return draft
  })
  return { revision:project.revision, pending:!!previous?.pending, states, assets:added, visual_events:events }
}

export function migrateProject(project, preview, review = null) {
  const invalid = message => { throw Object.assign(new Error(message), {status:409,code:"migration_review_required"}) }
  if (preview.complete || project.revision !== preview.revision) invalid("迁移版本已变化，请刷新")
  const source = review || preview
  let pending = false
  const assets = normalizeProjectAssets(project.assets)
  for (const {kind,id} of preview.assets) {
    const entry = list(source.assets).find(row=>row.id===id && row.kind===kind)
    if (!entry) invalid("迁移清单缺少资产 " + id)
    let row = assets[kind].find(a=>idOf(a)===id)
    if (!row) { row={id}; assets[kind].push(row) }
    const complete = Boolean(String(entry.name || "").trim() && String(entry.description || "").trim())
    pending ||= !complete
    Object.assign(row,{name:String(entry.name || ""),description:String(entry.description || ""),status:complete?"approved":"needs_review",migration_draft:!complete})
  }
  project.assets = assets
  const projectShots = list(project.shots)
  const boardShots = list(project.storyboard_shots)
  for (const {shot_id} of preview.states) {
    const row = list(source.states).find(s=>s.shot_id===shot_id)
    const matching = [projectShots, boardShots].flat().filter(s=>String(s.shot_id || s.id)===shot_id)
    if (!row || !matching.length || !record(row.start_state) || !record(row.end_state)) invalid("请先回填分镜并核对起落状态 " + shot_id)
    const ids = refs(matching[0])
    const complete = stateIsComplete(row.start_state, ids) && stateIsComplete(row.end_state, ids)
    pending ||= !complete
    for (const shot of matching) for (const field of ["start_state","end_state"]) {
      shot[field] = row[field]
      if (shot.parameters?.storyboard) shot.parameters.storyboard[field] = row[field]
    }
    for (const shot of matching) {
      shot.migrated_state = true
      shot.continuity_review_status = complete ? "approved" : "needs_review"
    }
  }
  if (!projectShots.length && boardShots.length) project.shots = boardShots
  if (boardShots.length) project.storyboard_shots = boardShots
  const bible = project.story_development?.bible
  if (bible) {
    if (!Array.isArray(source.visual_events) || preview.visual_events.some(e=>!source.visual_events.some(d=>d?.event_id===e.event_id))) invalid("请保留原事件编号")
    bible.visual_events = source.visual_events.map(e => {
      const event = {...e}
      const complete = eventIsComplete(event)
      pending ||= !complete
      if (complete && review) { delete event.needs_review; event.review_status="approved" }
      else { event.needs_review = true; event.review_status="needs_review" }
      return event
    })
    for (const event of bible.visual_events) if (event.beat_id) for (const shot of list(project.shots)) {
      const target = shot.parameters?.storyboard || shot
      if (target.beat_id===event.beat_id && !target.event_id && !target.event_ids?.length) target.event_id=event.event_id
    }
  }
  project.delivery_migration = {version:1, pending, source_revision:project.delivery_migration?.source_revision ?? project.revision,
    states:preview.states.length, assets:preview.assets.length, updated_at:new Date().toISOString()}
  project.constraint_audit = null
  return project.delivery_migration
}
