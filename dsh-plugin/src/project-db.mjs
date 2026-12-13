import { createHash, randomUUID } from "node:crypto"
import { DatabaseSync } from "node:sqlite"
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { roleForReviewIssue } from "./storyboard/shot-contract.mjs"
import { artifactContractMetadata } from "./production-spec.mjs"

export const PROJECT_DB_SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS projects (
  project_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  document TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS project_revisions (
  project_id TEXT NOT NULL, revision INTEGER NOT NULL, event TEXT NOT NULL,
  created_at TEXT NOT NULL, counts TEXT NOT NULL, document TEXT NOT NULL,
  PRIMARY KEY(project_id,revision)
);
CREATE TABLE IF NOT EXISTS storyboard_libraries (
  name TEXT PRIMARY KEY, document TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS projects_recency ON projects(updated_at DESC);
CREATE TABLE IF NOT EXISTS projects_index (id TEXT PRIMARY KEY, document TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS jobs (
  job_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  status TEXT NOT NULL,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS jobs_status_time ON jobs(status,updated_at);
CREATE INDEX IF NOT EXISTS jobs_project_time ON jobs(project_id,updated_at DESC);
CREATE TABLE IF NOT EXISTS artifacts (
  artifact_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  artifact_type TEXT NOT NULL,
  version INTEGER NOT NULL,
  status TEXT NOT NULL,
  document TEXT NOT NULL,
  input_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (project_id, artifact_id, version)
);
CREATE INDEX IF NOT EXISTS artifacts_latest ON artifacts(project_id, artifact_type, version DESC);
CREATE TABLE IF NOT EXISTS artifact_dependencies (
  project_id TEXT NOT NULL,
  artifact_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  depends_on_id TEXT NOT NULL,
  depends_on_version INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'valid',
  PRIMARY KEY(project_id, artifact_id, version, depends_on_id, depends_on_version)
);
CREATE INDEX IF NOT EXISTS dependency_upstream ON artifact_dependencies(project_id, depends_on_id, depends_on_version);
CREATE TABLE IF NOT EXISTS checkpoints (
  checkpoint_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  input_hash TEXT NOT NULL,
  document TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS outcome_feedback (
  feedback_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  prompt_id TEXT NOT NULL,
  vendor TEXT NOT NULL,
  genre TEXT NOT NULL,
  modality TEXT NOT NULL,
  outcome TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS run_metrics (
  metric_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  stage TEXT NOT NULL,
  vendor TEXT NOT NULL,
  genre TEXT NOT NULL,
  modality TEXT NOT NULL,
  status TEXT NOT NULL,
  input_chars INTEGER NOT NULL,
  output_chars INTEGER NOT NULL,
  elapsed_ms INTEGER NOT NULL,
  retries INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS score_cache (
  fingerprint TEXT PRIMARY KEY,
  response TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS score_calibration (
  model_id TEXT NOT NULL,
  benchmark_id TEXT NOT NULL,
  expected_score REAL NOT NULL,
  actual_score REAL NOT NULL,
  deviation REAL NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(model_id,benchmark_id)
);
CREATE TABLE IF NOT EXISTS learned_genes (
  sample_id TEXT PRIMARY KEY,
  vendor TEXT NOT NULL,
  genre TEXT NOT NULL,
  modality TEXT NOT NULL,
  genes TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS learned_prompt_links (
  sample_id TEXT NOT NULL,
  prompt_id TEXT NOT NULL,
  PRIMARY KEY(sample_id,prompt_id)
);
CREATE TABLE IF NOT EXISTS prompt_compile_cache (
  cache_key TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  shot_id TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS run_metrics_project_created ON run_metrics(project_id,created_at);
CREATE TABLE IF NOT EXISTS rework_records (
  rework_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  issue_id TEXT NOT NULL DEFAULT '',
  artifact_id TEXT NOT NULL,
  shot_id TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'artifact',
  before_version INTEGER NOT NULL DEFAULT 0,
  after_version INTEGER NOT NULL DEFAULT 0,
  reaudit_status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS rework_project_created ON rework_records(project_id,created_at DESC);
`

const LATEST_SCHEMA_VERSION = 7
const MAX_ARTIFACT_VERSIONS = 20

function ensureColumn(db, table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((row) => row.name)
  if (!cols.includes(column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
  }
}

const MIGRATIONS = {
  2: (db) => {
    db.exec("CREATE INDEX IF NOT EXISTS artifacts_project_type_version ON artifacts(project_id,artifact_type,version DESC)")
  },
  3: (db) => {
    db.exec("CREATE INDEX IF NOT EXISTS run_metrics_project_created ON run_metrics(project_id,created_at)")
  },
  // Version 6 also upgrades databases that skipped one of the v4/v5 additions.
  6: (db) => {
    for (const [column, definition] of Object.entries({
      tokens_used: "INTEGER NOT NULL DEFAULT 0", cost_usd: "REAL NOT NULL DEFAULT 0",
      compile_ms: "REAL NOT NULL DEFAULT 0", compression_ratio: "REAL NOT NULL DEFAULT 0",
      compile_failed: "INTEGER NOT NULL DEFAULT 0", audit_blocked: "INTEGER NOT NULL DEFAULT 0",
      formal_passed: "INTEGER NOT NULL DEFAULT 0", observed_tokens: "INTEGER", estimated_tokens: "INTEGER",
      token_count_status: "TEXT NOT NULL DEFAULT 'unknown'", tokenizer_id: "TEXT NOT NULL DEFAULT ''",
      observed_cost_usd: "REAL", estimated_cost_usd: "REAL",
      cost_status: "TEXT NOT NULL DEFAULT 'unknown'", pricing_id: "TEXT NOT NULL DEFAULT ''",
    })) ensureColumn(db, "run_metrics", column, definition)
    for (const name of ["shot_id", "issue_type", "responsible_role"]) ensureColumn(db, "outcome_feedback", name, "TEXT NOT NULL DEFAULT ''")
    db.exec("CREATE INDEX IF NOT EXISTS feedback_project_role ON outcome_feedback(project_id,responsible_role,created_at DESC)")
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='generation_feedback'").get()) {
      db.exec(`INSERT INTO outcome_feedback(feedback_id,project_id,prompt_id,vendor,genre,modality,outcome,reason,created_at,shot_id,issue_type,responsible_role)
        SELECT feedback_id,project_id,'',vendor,'',modality,'',notes,created_at,shot_id,issue_type,responsible_role FROM generation_feedback;
        DROP TABLE generation_feedback;`)
    }
    db.exec(`UPDATE run_metrics SET project_id='__unattributed__' WHERE project_id='' AND modality='text';
      UPDATE run_metrics SET observed_tokens=tokens_used,token_count_status='observed' WHERE tokens_used>0 AND token_count_status='unknown';
      UPDATE run_metrics SET observed_cost_usd=cost_usd,cost_status='observed' WHERE cost_usd>0 AND cost_status='unknown'`)
    const normalize = db.prepare("UPDATE projects SET document=? WHERE project_id=?")
    for (const row of db.prepare("SELECT project_id,document FROM projects").all()) {
      const project = JSON.parse(row.document)
      project.assets = normalizeProjectAssets(project.assets)
      normalize.run(JSON.stringify(project), row.project_id)
    }
  },
  7: (db) => {
    for (const [column, definition] of Object.entries({
      role_id: "TEXT NOT NULL DEFAULT ''",
      shot_id: "TEXT NOT NULL DEFAULT ''",
      cache_hit: "INTEGER NOT NULL DEFAULT 0",
      rework_count: "INTEGER NOT NULL DEFAULT 0",
    })) ensureColumn(db, "run_metrics", column, definition)
    db.exec(`CREATE TABLE IF NOT EXISTS rework_records (
      rework_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      issue_id TEXT NOT NULL DEFAULT '',
      artifact_id TEXT NOT NULL,
      shot_id TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL,
      scope TEXT NOT NULL DEFAULT 'artifact',
      before_version INTEGER NOT NULL DEFAULT 0,
      after_version INTEGER NOT NULL DEFAULT 0,
      reaudit_status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS rework_project_created ON rework_records(project_id,created_at DESC);`)
  },
}

export function normalizeProjectAssets(value) {
  const base = value && typeof value === "object" && !Array.isArray(value) ? value : {}
  const result = { ...base }
  for (const key of ["characters", "scenes", "props", "uploads"]) {
    result[key] = Array.isArray(base[key]) ? base[key] : []
  }
  if (Array.isArray(value)) {
    for (const asset of value) {
      const kind = String(asset?.kind || asset?.asset_type || "").toLowerCase()
      const group = /^(char|character|characters)$/.test(kind) ? "characters" : /^(scene|scenes|location)$/.test(kind) ? "scenes" : /^props?$/.test(kind) ? "props" : "uploads"
      result[group].push(asset)
    }
  }
  return result
}

export function transaction(db, apply) {
  if (db.isTransaction) return apply()
  db.exec("BEGIN IMMEDIATE")
  try {
    const result = apply()
    db.exec("COMMIT")
    return result
  } catch (error) {
    db.exec("ROLLBACK")
    throw error
  }
}

export function classifyDbError(error) {
  const raw = String(error?.code || "") + " " + String(error?.errstr || "") + " " + String(error?.message || error || "")
  if (/SQLITE_BUSY|SQLITE_LOCKED|database is locked|database table is locked|busy/i.test(raw)) {
    return { code: "DB_LOCKED", retryable: true, message: String(error?.message || "SQLite 数据库被锁定") }
  }
  if (/EACCES|EPERM|EROFS|SQLITE_READONLY|SQLITE_PERM|permission denied|readonly/i.test(raw)) {
    return { code: "DB_PERMISSION_DENIED", retryable: false, message: String(error?.message || "SQLite 数据库目录或文件无读写权限") }
  }
  if (/SQLITE_CORRUPT|SQLITE_NOTADB|malformed|file is not a database|corrupt/i.test(raw)) {
    return { code: "DB_CORRUPT", retryable: false, message: String(error?.message || "SQLite 数据库文件已损坏") }
  }
  return { code: "DB_INIT_FAILED", retryable: false, message: String(error?.message || "SQLite 数据库初始化失败") }
}

export function openProjectDb(dataDir) {
  let db = null
  try {
    mkdirSync(dataDir, { recursive: true })
    db = new DatabaseSync(join(dataDir, "film-studio.sqlite"))
    db.exec("PRAGMA busy_timeout=5000")
    transaction(db, () => {
      db.exec(PROJECT_DB_SCHEMA)
      const current = Number(db.prepare("SELECT value FROM meta WHERE key='schema_version'").get()?.value || 1)
      if (!Number.isInteger(current) || current < 1 || current > LATEST_SCHEMA_VERSION) {
        throw new Error(`unsupported project database schema version ${current}`)
      }
      for (let next = current + 1; next <= LATEST_SCHEMA_VERSION; next++) MIGRATIONS[next]?.(db)
      db.prepare("INSERT OR REPLACE INTO meta(key,value) VALUES('schema_version',?)").run(String(LATEST_SCHEMA_VERSION))
      if (!db.prepare("SELECT 1 FROM meta WHERE key='project_json_import_v1'").get()) {
        importJsonProjects(db, join(dataDir, "projects"))
        db.prepare("INSERT INTO meta(key,value) VALUES('project_json_import_v1','1')").run()
      }
    })
    return db
  } catch (error) {
    try { db?.close() } catch { /* ignore */ }
    const classified = classifyDbError(error)
    throw Object.assign(new Error(`[${classified.code}] ${classified.message}`), {
      code: classified.code,
      retryable: classified.retryable,
      db_error: classified,
      cause: error,
    })
  }
}

const MAX_REVISIONS = 50
function importJsonProjects(db, projectsRoot) {
  if (!existsSync(projectsRoot)) return
  const insert = db.prepare("INSERT OR IGNORE INTO projects(project_id,name,document,updated_at) VALUES(?,?,?,?)")
  const addRevision = db.prepare("INSERT OR IGNORE INTO project_revisions(project_id,revision,event,created_at,counts,document) VALUES(?,?,?,?,?,?)")
  for (const entry of readdirSync(projectsRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^[A-Za-z0-9_-]{1,80}$/.test(entry.name)) continue
    const dir = join(projectsRoot, entry.name)
    const file = join(dir, "project.json")
    const revisions = join(dir, "revisions")
    const pending = existsSync(join(dir, ".journal.json"))
    if (!existsSync(file)) continue
    // An interrupted legacy transaction must still go through journal verification.
    const current = db.prepare("SELECT document FROM projects WHERE project_id=?").get(entry.name)
    const project = current ? JSON.parse(current.document) : pending ? null : JSON.parse(readFileSync(file, "utf8"))
    if (project && project.project_id !== entry.name) throw new Error("legacy project directory and project_id disagree")
    const snapshots = existsSync(revisions) ? readdirSync(revisions)
      .filter(name => /^\d+(?:-[A-Za-z0-9_-]+)?\.json$/.test(name))
      .sort((a, b) => parseInt(b, 10) - parseInt(a, 10)) : []
    if (project) {
      project.assets = normalizeProjectAssets(project.assets)
      if (!Number.isInteger(project.revision)) project.revision = snapshots.length ? parseInt(snapshots[0], 10) : 0
      if (current) db.prepare("UPDATE projects SET document=? WHERE project_id=?").run(JSON.stringify(project), entry.name)
      else insert.run(entry.name, project.name || entry.name, JSON.stringify(project), project.updated_at || "")
    }
    for (const name of snapshots.slice(0, MAX_REVISIONS)) {
      const revision = parseInt(name, 10)
      if (pending && revision >= Number(project?.revision || 0)) continue
      const item = JSON.parse(readFileSync(join(revisions, name), "utf8"))
      const doc = item.project || item
      if (doc.project_id !== entry.name || Number(item.revision ?? revision) !== revision) continue
      addRevision.run(entry.name, revision, item.event || "legacy", item.at || doc.updated_at || "", JSON.stringify(item.counts || {}), JSON.stringify(doc))
    }
  }
}

export function saveProjectRecord(db, project, { expectedRevision, event, counts } = {}) {
  const serialized = JSON.stringify(project)
  return transaction(db, () => {
    if (expectedRevision !== undefined) {
      const prior = db.prepare("SELECT json_extract(document,'$.revision') AS revision FROM projects WHERE project_id=?").get(project.project_id)
      if (Number(prior?.revision || 0) !== Number(expectedRevision)) {
        throw Object.assign(new Error("项目版本已变化，请刷新后重试"), { status: 409, code: "revision_conflict" })
      }
    }
    db.prepare(`INSERT INTO projects (project_id, name, document, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(project_id) DO UPDATE SET name=excluded.name, document=excluded.document, updated_at=excluded.updated_at`)
      .run(project.project_id, project.name || "", serialized, project.updated_at || "")
    if (event) {
      db.prepare(`INSERT INTO project_revisions(project_id,revision,event,created_at,counts,document) VALUES(?,?,?,?,?,?)`)
        .run(project.project_id, project.revision, event, project.updated_at || "", JSON.stringify(counts || {}), serialized)
      db.prepare(`DELETE FROM project_revisions WHERE project_id=? AND revision NOT IN
        (SELECT revision FROM project_revisions WHERE project_id=? ORDER BY revision DESC LIMIT ?)`)
        .run(project.project_id, project.project_id, MAX_REVISIONS)
    }
    if (event === "review_recorded") {
      const review = project.reviews?.at(-1)
      if (review?.target_type === "shot" && review.issue_type) {
        const shot = project.shots.find(item => (item.shot_id || item.id) === review.target_id)
        recordGenerationFeedback(db, { feedback_id: review.review_id, project_id: project.project_id,
          shot_id: review.target_id, vendor: shot?.vendor_id || "", modality: shot?.ai_mode || "",
          issue_type: review.issue_type, notes: review.notes, created_at: review.created_at })
      }
    }
    persistProjectArtifacts(db, project)
  })
}

function latestArtifactVersion(db, projectId, artifactId) {
  const row = db.prepare("SELECT MAX(version) AS version FROM artifacts WHERE project_id=? AND artifact_id=?").get(projectId, artifactId)
  return Number(row?.version || 0)
}

function depIfPresent(db, projectId, artifactId) {
  const v = latestArtifactVersion(db, projectId, artifactId)
  return v > 0 ? [{ artifact_id: artifactId, version: v }] : []
}

export function persistProjectArtifacts(db, project) {
  const projectId = String(project?.project_id || "")
  if (!projectId) return []
  const snapshots = []
  const add = (artifactId, artifactType, content, status = "draft", dependencies = []) => {
    if (content == null) return
    const payload = JSON.stringify(content)
    const latest = db.prepare("SELECT version,input_hash FROM artifacts WHERE project_id=? AND artifact_id=? ORDER BY version DESC LIMIT 1").get(projectId, artifactId)
    const hash = createHash("sha256").update(payload).digest("hex")
    if (latest?.input_hash === hash) return
    const version = Number(latest?.version || 0) + 1
    const now = new Date().toISOString()
    const artifact = {
      artifact_id: artifactId, artifact_type: artifactType, project_id: projectId, version, status,
      created_by: "local-project-backend", created_at: now, updated_at: now,
      source_artifacts: dependencies.map((item) => item.artifact_id), dependencies, content,
      ...artifactContractMetadata(content),
      input_completeness: { status: "complete", missing: [], truncated: [], conflicts: [] },
      quality: { score: null, review_status: status === "approved" || status === "locked" ? "approved" : "pending" },
    }
    saveArtifact(db, artifact)
    snapshots.push(artifact)
  }

  const story = project.story_development
  const storyContent = story?.bible || story
  if (storyContent) {
    add("story_bible", "story_bible", storyContent, story?.status === "COMPLETED" ? "approved" : "draft")
  }
  const storyReview = project.story_review || story?.review
  if (storyReview) add("story_review", "story_review", storyReview, storyReview.passed ? "approved" : "draft", depIfPresent(db, projectId, "story_bible"))
  const outlines = project.episode_outlines || story?.structure?.episode_outlines || project.analysis_reports?.at(-1)?.episode_outlines
  if (outlines?.length) add("episode_outlines", "episode_outlines", outlines, "draft", depIfPresent(db, projectId, "story_bible"))
  if (project.narrative_design) {
    add("narrative_design", "narrative_design", project.narrative_design, "draft", depIfPresent(db, projectId, "story_bible"))
  }
  const screenplay = project.screenplays?.at?.(-1)
  if (screenplay) {
    add("screenplay", "screenplay", screenplay, screenplay.status === "approved" || screenplay.status === "locked" ? "approved" : "draft", [...depIfPresent(db, projectId, "story_bible"), ...depIfPresent(db, projectId, "narrative_design"), ...depIfPresent(db, projectId, "episode_outlines")])
  }
  const screenplayReview = project.screenplay_review || project.reviews?.findLast?.(entry =>
    entry.target_type === "screenplay" && entry.target_id === screenplay?.screenplay_id) || project.latest_review
  if (screenplayReview && Number(screenplayReview.screenplay_version ?? screenplay?.version) === Number(screenplay?.version)) {
    add("screenplay_review", "screenplay_review", screenplayReview,
      screenplayReview.decision === "approved" ? "approved" : "draft", depIfPresent(db, projectId, "screenplay"))
  }
  const performanceBible = project.performance_bible || project.performance_plan?.performance_bible || project.performance_plan?.character_profiles
  if (performanceBible) add("performance_bible", "performance_bible", performanceBible, "draft", depIfPresent(db, projectId, "screenplay"))
  const report = project.analysis_reports?.at?.(-1)
  if (report) {
    add("beat_sheet", "beat_sheet", { beats: report.beats || [], episode_outlines: report.episode_outlines || [] }, report.status === "approved" ? "approved" : "draft", depIfPresent(db, projectId, "screenplay"))
  }
  const hasAssets = Boolean(
    project.characters?.length || project.locations?.length
    || (Array.isArray(project.assets) ? project.assets.length
      : project.assets && typeof project.assets === "object" && (project.assets.characters?.length || project.assets.scenes?.length || project.assets.props?.length)),
  )
  if (hasAssets) {
    add("visual_assets", "visual_assets", { characters: project.characters || [], locations: project.locations || [], assets: project.assets || {} }, "draft", depIfPresent(db, projectId, "beat_sheet"))
  }
  if (project.director_plan) {
    add("director_plan", "director_plan", project.director_plan, "draft", depIfPresent(db, projectId, "beat_sheet"))
  }
  if (project.shots?.length) {
    add("storyboard", "storyboard", project.shots, "draft", [...depIfPresent(db, projectId, "beat_sheet"), ...depIfPresent(db, projectId, "director_plan")])
  }
  if (project.camera_plan) {
    add("camera_plan", "camera_plan", project.camera_plan, "draft", depIfPresent(db, projectId, "storyboard"))
  }
  if (project.performance_plan) {
    add("performance_plan", "performance_plan", project.performance_plan, "draft", [...depIfPresent(db, projectId, "storyboard"), ...depIfPresent(db, projectId, "performance_bible")])
  }
  if (project.audio_plan) {
    add("audio_plan", "audio_plan", project.audio_plan, "draft", depIfPresent(db, projectId, "storyboard"))
  }
  if (project.image_prompts?.length) {
    add("image_prompts", "image_prompts", project.image_prompts, "draft", [...depIfPresent(db, projectId, "storyboard"), ...depIfPresent(db, projectId, "visual_assets")])
  }
  if (project.storyboard_frame_images?.length || project.frame_images?.length) {
    add("frame_images", "frame_images", project.storyboard_frame_images || project.frame_images, "draft", depIfPresent(db, projectId, "image_prompts"))
  }
  if (project.video_prompts?.length) {
    add("video_prompts", "video_prompts", project.video_prompts, "draft", [...depIfPresent(db, projectId, "storyboard"), ...depIfPresent(db, projectId, "camera_plan"), ...depIfPresent(db, projectId, "performance_plan")])
  }
  if (project.compiled_prompts?.length) {
    add("compiled_prompts", "compiled_prompts", project.compiled_prompts, "draft", [...depIfPresent(db, projectId, "video_prompts"), ...depIfPresent(db, projectId, "storyboard")])
  }
  if (project.constraint_audit || project.continuity_review) {
    const qc = project.constraint_audit || project.continuity_review
    add("qc_report", "qc_report", qc, qc?.status === "passed" || qc?.status === "passed_with_warnings" ? "approved" : "draft", depIfPresent(db, projectId, "storyboard"))
  }
  if (project.continuity_report) {
    add("continuity_report", "continuity_report", project.continuity_report, "draft", depIfPresent(db, projectId, "storyboard"))
  }
  if (project.edit_list) {
    add("edit_list", "edit_list", project.edit_list, "draft", depIfPresent(db, projectId, "storyboard"))
  }
  if (project.delivery_gate_result) {
    const gate = project.delivery_gate_result
    add("delivery_gate", "delivery_gate", gate, gate?.status === "ready" ? "approved" : "draft", [...depIfPresent(db, projectId, "compiled_prompts"), ...depIfPresent(db, projectId, "qc_report")])
  }
  if (project.production_pack_manifest) {
    add("production_pack", "production_pack", project.production_pack_manifest, "draft", depIfPresent(db, projectId, "delivery_gate"))
  }
  return snapshots
}

const FIELD_INVALIDATION_SCOPE = Object.freeze({
  dialogue: new Set(["screenplay_review", "performance_bible", "performance_plan", "audio_plan", "video_prompts", "compiled_prompts", "qc_report", "delivery_gate", "production_pack"]),
  lines: new Set(["screenplay_review", "performance_bible", "performance_plan", "audio_plan", "video_prompts", "compiled_prompts", "qc_report", "delivery_gate", "production_pack"]),
  voice: new Set(["audio_plan", "video_prompts", "compiled_prompts", "delivery_gate", "production_pack"]),
  audio: new Set(["audio_plan", "video_prompts", "compiled_prompts", "delivery_gate", "production_pack"]),
  sfx: new Set(["audio_plan", "video_prompts", "compiled_prompts", "delivery_gate", "production_pack"]),
  music: new Set(["audio_plan", "video_prompts", "compiled_prompts", "delivery_gate", "production_pack"]),
  lighting: new Set(["camera_plan", "image_prompts", "frame_images", "video_prompts", "compiled_prompts", "qc_report", "delivery_gate", "production_pack"]),
  color: new Set(["camera_plan", "image_prompts", "frame_images", "video_prompts", "compiled_prompts", "qc_report", "delivery_gate", "production_pack"]),
  camera: new Set(["camera_plan", "image_prompts", "frame_images", "video_prompts", "compiled_prompts", "qc_report", "delivery_gate", "production_pack"]),
  lens: new Set(["camera_plan", "image_prompts", "frame_images", "video_prompts", "compiled_prompts", "qc_report", "delivery_gate", "production_pack"]),
  performance: new Set(["performance_bible", "performance_plan", "video_prompts", "compiled_prompts", "qc_report", "delivery_gate", "production_pack"]),
  expression: new Set(["performance_bible", "performance_plan", "video_prompts", "compiled_prompts", "qc_report", "delivery_gate", "production_pack"]),
  props: new Set(["visual_assets", "image_prompts", "frame_images", "video_prompts", "compiled_prompts", "continuity_report", "qc_report", "delivery_gate", "production_pack"]),
  costume: new Set(["visual_assets", "image_prompts", "frame_images", "video_prompts", "compiled_prompts", "continuity_report", "qc_report", "delivery_gate", "production_pack"]),
  appearance: new Set(["visual_assets", "image_prompts", "frame_images", "video_prompts", "compiled_prompts", "continuity_report", "qc_report", "delivery_gate", "production_pack"]),
})

function resolveFieldInvalidationScope(changedFields = []) {
  const fields = (Array.isArray(changedFields) ? changedFields : []).map(f => String(f || "").trim().toLowerCase()).filter(Boolean)
  if (!fields.length) return null
  const scoped = new Set()
  for (const field of fields) {
    const targets = FIELD_INVALIDATION_SCOPE[field]
    if (!targets) return null
    for (const target of targets) scoped.add(target)
  }
  return scoped
}

export function invalidateDependents(db, projectId, artifactId, newVersion, { dialogueOnly = false, changedFields = [] } = {}) {
  const invalidated = []
  const visited = new Set([artifactId])
  const queue = [{ id: artifactId, version: newVersion }]
  const allowedTargets = resolveFieldInvalidationScope(changedFields)

  while (queue.length > 0) {
    const current = queue.shift()
    const rows = db.prepare(`SELECT DISTINCT d.artifact_id, d.version FROM artifact_dependencies d
      WHERE d.project_id=? AND d.depends_on_id=? AND (? IS NULL OR d.depends_on_version < ?)
        AND d.status='valid' AND d.version=(SELECT MAX(a.version) FROM artifacts a
          WHERE a.project_id=d.project_id AND a.artifact_id=d.artifact_id)`).all(
      projectId,
      current.id,
      current.version ?? null,
      current.version ?? null,
    )
    for (const row of rows) {
      if (dialogueOnly && row.artifact_id === "visual_assets") continue
      const shouldInvalidate = !allowedTargets || allowedTargets.has(row.artifact_id)
      if (shouldInvalidate) {
        db.prepare(`UPDATE artifact_dependencies SET status='stale'
          WHERE project_id=? AND artifact_id=? AND version=? AND depends_on_id=?`).run(
          projectId, row.artifact_id, row.version, current.id,
        )
        const latestRow = db.prepare("SELECT version, document FROM artifacts WHERE project_id=? AND artifact_id=? ORDER BY version DESC LIMIT 1").get(projectId, row.artifact_id)
        if (latestRow) {
          const doc = JSON.parse(latestRow.document)
          doc.status = "stale"
          doc.quality = { ...doc.quality, review_status: "stale", invalidated_by: current.id, invalidated_fields: changedFields.length ? changedFields : undefined }
          doc.updated_at = new Date().toISOString()
          db.prepare("UPDATE artifacts SET status='stale', document=?, updated_at=? WHERE project_id=? AND artifact_id=? AND version=?")
            .run(JSON.stringify(doc), doc.updated_at, projectId, row.artifact_id, latestRow.version)
        }
        if (!invalidated.includes(row.artifact_id)) invalidated.push(row.artifact_id)
      }
      if (!visited.has(row.artifact_id)) {
        visited.add(row.artifact_id)
        queue.push({ id: row.artifact_id, version: null })
      }
    }
  }
  return invalidated
}

function pruneOldArtifactVersions(db, projectId, artifactId) {
  const rows = db.prepare("SELECT version FROM artifacts WHERE project_id=? AND artifact_id=? ORDER BY version DESC").all(projectId, artifactId)
  if (rows.length <= MAX_ARTIFACT_VERSIONS) return 0
  const toDelete = rows.slice(MAX_ARTIFACT_VERSIONS).map((r) => r.version)
  const delArt = db.prepare("DELETE FROM artifacts WHERE project_id=? AND artifact_id=? AND version=?")
  const delDep = db.prepare("DELETE FROM artifact_dependencies WHERE project_id=? AND artifact_id=? AND version=?")
  for (const v of toDelete) {
    delArt.run(projectId, artifactId, v)
    delDep.run(projectId, artifactId, v)
  }
  return toDelete.length
}

export function saveJobRecord(db, source) {
  const jobId = String(source.job_id || source.id || "")
  if (!jobId) throw new Error("job_id is required")
  const projectId = String(source.project_id || source.projectId || "")
  const job = { ...source, job_id: jobId, id: jobId, project_id: projectId, projectId,
    kind: String(source.kind || ""), status: String(source.status || "queued"),
    updated_at: source.updated_at || new Date().toISOString() }
  const status = ({ done: "completed", error: "failed" })[job.status] || job.status
  db.prepare(`INSERT INTO jobs (job_id, project_id, kind, status, payload, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(job_id) DO UPDATE SET project_id=excluded.project_id, kind=excluded.kind, status = excluded.status, payload = excluded.payload, updated_at = excluded.updated_at`)
    .run(job.job_id, job.project_id, job.kind, status, JSON.stringify(job), job.updated_at)
}

export function markInterruptedJobs(db) {
  const now = new Date().toISOString()
  const rows = db.prepare("SELECT job_id, payload FROM jobs WHERE status IN ('running', 'queued', 'in_progress')").all()
  const update = db.prepare("UPDATE jobs SET status='interrupted', payload=?, updated_at=? WHERE job_id=?")
  for (const row of rows) {
    let payload = {}
    try { payload = JSON.parse(row.payload) } catch { /* ignore */ }
    payload.status = "interrupted"
    payload.interrupted_at = now
    update.run(JSON.stringify(payload), now, row.job_id)
  }
  return rows.length
}

export function cleanupJobs(db, { olderThanDays = 30 } = {}) {
  const cutoff = new Date(Date.now() - olderThanDays * 86400_000).toISOString()
  const res = db.prepare("DELETE FROM jobs WHERE status IN ('completed', 'failed', 'cancelled', 'interrupted', 'done', 'error') AND updated_at < ?").run(cutoff)
  return res.changes
}

export function saveArtifact(db, artifact, options = {}) {
  return transaction(db, () => insertArtifact(db, artifact, options))
}

function insertArtifact(db, artifact, { dialogueOnly = false, changedFields = [] } = {}) {
  const projectId = String(artifact?.project_id || "")
  const artifactId = String(artifact?.artifact_id || "")
  const version = Number(artifact?.version || 1)
  if (!projectId || !artifactId || !Number.isInteger(version) || version < 1) {
    throw new Error("artifact requires project_id, artifact_id and positive integer version")
  }
  const normalizedArtifact = { ...artifact, ...artifactContractMetadata(artifact.content, artifact) }
  const hash = createHash("sha256").update(JSON.stringify(normalizedArtifact.content || {})).digest("hex")
  const tx = db.prepare(`INSERT INTO artifacts (artifact_id, project_id, artifact_type, version, status, document, input_hash, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    artifactId, projectId, String(artifact.artifact_type || ""), version,
    String(normalizedArtifact.status || "draft"), JSON.stringify(normalizedArtifact), hash,
    normalizedArtifact.created_at || new Date().toISOString(), normalizedArtifact.updated_at || new Date().toISOString(),
  )
  const dependencies = Array.isArray(normalizedArtifact.dependencies) ? normalizedArtifact.dependencies : []
  const insertDependency = db.prepare(`INSERT OR IGNORE INTO artifact_dependencies
    (project_id, artifact_id, version, depends_on_id, depends_on_version, status) VALUES (?, ?, ?, ?, ?, 'valid')`)
  for (const dependency of dependencies) {
    if (!dependency?.artifact_id || !Number.isInteger(Number(dependency.version))) continue
    insertDependency.run(projectId, artifactId, version, String(dependency.artifact_id), Number(dependency.version))
  }
  pruneOldArtifactVersions(db, projectId, artifactId)
  const invalidated = version > 1
    ? invalidateDependents(db, projectId, artifactId, version, { dialogueOnly, changedFields })
    : []
  return { changes: tx.changes, input_hash: hash, invalidated }
}

export function getArtifact(db, projectId, artifactId, version = null) {
  const row = version == null
    ? db.prepare("SELECT document FROM artifacts WHERE project_id=? AND artifact_id=? ORDER BY version DESC LIMIT 1").get(projectId, artifactId)
    : db.prepare("SELECT document FROM artifacts WHERE project_id=? AND artifact_id=? AND version=?").get(projectId, artifactId, version)
  return row ? JSON.parse(row.document) : null
}

export function listArtifacts(db, projectId, { type = "", status = "" } = {}) {
  const rows = db.prepare(`SELECT document FROM artifacts WHERE project_id=? AND (?='' OR artifact_type=?) AND (?='' OR status=?) ORDER BY artifact_type, artifact_id, version DESC`)
    .all(projectId, type, type, status, status)
  return rows.map((row) => JSON.parse(row.document))
}

export function saveCheckpoint(db, { checkpointId, projectId, kind, inputHash, document }) {
  const updatedAt = new Date().toISOString()
  db.prepare(`INSERT INTO checkpoints (checkpoint_id, project_id, kind, input_hash, document, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(checkpoint_id) DO UPDATE SET document=excluded.document, updated_at=excluded.updated_at`)
    .run(checkpointId, projectId, kind, inputHash, JSON.stringify(document), updatedAt)
  return { checkpoint_id: checkpointId, project_id: projectId, kind, input_hash: inputHash, updated_at: updatedAt }
}

export function loadCheckpoint(db, checkpointId, inputHash = "") {
  const row = db.prepare("SELECT document, input_hash FROM checkpoints WHERE checkpoint_id=?").get(checkpointId)
  if (!row || (inputHash && row.input_hash !== inputHash)) return null
  return JSON.parse(row.document)
}

export function recordOutcomeFeedback(db, feedback) {
  const feedbackId = String(feedback.feedback_id || randomUUID())
  db.prepare(`INSERT INTO outcome_feedback (feedback_id, project_id, prompt_id, vendor, genre, modality, outcome, reason, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(feedbackId, feedback.project_id || "", feedback.prompt_id || "", feedback.vendor || "", feedback.genre || "", feedback.modality || "", feedback.outcome || "", feedback.reason || "", feedback.created_at || new Date().toISOString())
  return feedbackId
}

export function outcomeRates(db, { vendor = "", genre = "", modality = "" } = {}) {
  const rows = db.prepare(`SELECT outcome, COUNT(*) AS count FROM outcome_feedback
    WHERE outcome<>'' AND (?='' OR vendor=?) AND (?='' OR genre=?) AND (?='' OR modality=?) GROUP BY outcome`)
    .all(vendor, vendor, genre, genre, modality, modality)
  const counts = Object.fromEntries(rows.map((row) => [row.outcome, row.count]))
  const total = Object.values(counts).reduce((sum, value) => sum + value, 0)
  return { counts, total, success_rate: total ? (counts.success || 0) / total : null }
}

export function recordGenerationFeedback(db, feedback = {}) {
  const feedbackId = String(feedback.feedback_id || randomUUID())
  const issueType = String(feedback.issue_type || "silent_failure")
  const responsibleRole = String(feedback.responsible_role || roleForReviewIssue(issueType))
  const createdAt = feedback.created_at || new Date().toISOString()
  db.prepare(`INSERT INTO outcome_feedback (feedback_id, project_id, shot_id, vendor, modality, issue_type, responsible_role, reason, created_at, prompt_id, genre, outcome)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', '')`)
    .run(feedbackId, feedback.project_id || "", feedback.shot_id || "", feedback.vendor || "", feedback.modality || "", issueType, responsibleRole, feedback.notes || "", createdAt)
  return {
    feedback_id: feedbackId,
    project_id: feedback.project_id || "",
    shot_id: feedback.shot_id || "",
    vendor: feedback.vendor || "",
    modality: feedback.modality || "",
    issue_type: issueType,
    responsible_role: responsibleRole,
    notes: feedback.notes || "",
    created_at: createdAt,
  }
}

export function listGenerationFeedback(db, { projectId = "", roleId = "", vendor = "" } = {}) {
  return db.prepare(`SELECT feedback_id,project_id,shot_id,vendor,modality,issue_type,responsible_role,reason AS notes,created_at FROM outcome_feedback
    WHERE issue_type<>'' AND (?='' OR project_id=?) AND (?='' OR responsible_role=?) AND (?='' OR vendor=?)
    ORDER BY created_at DESC`).all(projectId, projectId, roleId, roleId, vendor, vendor)
}

export function getScoreCache(db, fingerprint) {
  const row = db.prepare("SELECT response FROM score_cache WHERE fingerprint=?").get(fingerprint)
  return row ? JSON.parse(row.response) : null
}

export function saveScoreCache(db, fingerprint, response) {
  db.prepare(`INSERT INTO score_cache(fingerprint,response,created_at) VALUES(?,?,?)
    ON CONFLICT(fingerprint) DO UPDATE SET response=excluded.response,created_at=excluded.created_at`)
    .run(fingerprint, JSON.stringify(response), new Date().toISOString())
}

export function recordScoreCalibration(db, { modelId, benchmarkId, expectedScore, actualScore }) {
  const deviation = Number(actualScore) - Number(expectedScore)
  db.prepare(`INSERT INTO score_calibration(model_id,benchmark_id,expected_score,actual_score,deviation,created_at) VALUES(?,?,?,?,?,?)
    ON CONFLICT(model_id,benchmark_id) DO UPDATE SET expected_score=excluded.expected_score,actual_score=excluded.actual_score,deviation=excluded.deviation,created_at=excluded.created_at`)
    .run(modelId, benchmarkId, expectedScore, actualScore, deviation, new Date().toISOString())
  return { model_id: modelId, benchmark_id: benchmarkId, deviation }
}

export function scoreCalibrationSummary(db, modelId = "") {
  const rows = db.prepare(`SELECT model_id,COUNT(*) AS samples,AVG(deviation) AS mean_deviation FROM score_calibration WHERE (?='' OR model_id=?) GROUP BY model_id`).all(modelId, modelId)
  return rows
}

export function recordRunMetric(db, metric) {
  const id = String(metric.metric_id || randomUUID())
  let tokenCountStatus = ["observed", "estimated", "unknown"].includes(metric.token_count_status)
    ? metric.token_count_status
    : Number.isFinite(Number(metric.observed_tokens ?? metric.tokens_used)) && (metric.observed_tokens ?? metric.tokens_used) != null ? "observed" : metric.estimated_tokens != null && Number.isFinite(Number(metric.estimated_tokens)) ? "estimated" : "unknown"
  let costStatus = ["observed", "estimated", "unknown"].includes(metric.cost_status)
    ? metric.cost_status
    : Number.isFinite(Number(metric.observed_cost_usd ?? metric.cost_usd)) && (metric.observed_cost_usd != null || metric.cost_usd != null) ? "observed"
      : metric.estimated_cost_usd != null && Number.isFinite(Number(metric.estimated_cost_usd)) ? "estimated" : "unknown"
  const validNumber = value => typeof value === "number" && Number.isFinite(value) && value >= 0
  if (!validNumber(tokenCountStatus === "observed" ? metric.observed_tokens ?? metric.tokens_used : metric.estimated_tokens)) tokenCountStatus = "unknown"
  if (!validNumber(costStatus === "observed" ? metric.observed_cost_usd ?? metric.cost_usd : metric.estimated_cost_usd)) costStatus = "unknown"
  const observedTokens = tokenCountStatus === "observed" ? Number(metric.observed_tokens ?? metric.tokens_used) : null
  const estimatedTokens = tokenCountStatus === "estimated" ? Number(metric.estimated_tokens) : null
  const observedCost = costStatus === "observed" ? Number(metric.observed_cost_usd ?? metric.cost_usd) : null
  const estimatedCost = costStatus === "estimated" ? Number(metric.estimated_cost_usd) : null
  db.prepare(`INSERT INTO run_metrics (metric_id, project_id, stage, vendor, genre, modality, status, input_chars, output_chars, elapsed_ms, retries, tokens_used, cost_usd, compile_ms, compression_ratio, compile_failed, audit_blocked, formal_passed, created_at, observed_tokens, estimated_tokens, token_count_status, tokenizer_id, observed_cost_usd, estimated_cost_usd, cost_status, pricing_id, role_id, shot_id, cache_hit, rework_count)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(
      id,
      metric.project_id || "__unattributed__",
      metric.stage || "",
      metric.vendor || "",
      metric.genre || "",
      metric.modality || "",
      metric.status || "",
      Number(metric.input_chars || 0),
      Number(metric.output_chars || 0),
      Number(metric.elapsed_ms || 0),
      Number(metric.retries || 0),
      observedTokens ?? estimatedTokens ?? 0,
      observedCost ?? estimatedCost ?? 0,
      Number(metric.compile_ms || 0),
      Number(metric.compression_ratio || 0),
      metric.compile_failed ? 1 : 0,
      metric.audit_blocked ? 1 : 0,
      metric.formal_passed ? 1 : 0,
      metric.created_at || new Date().toISOString(),
      observedTokens,
      estimatedTokens,
      tokenCountStatus,
      String(metric.tokenizer_id || ""),
      observedCost,
      estimatedCost,
      costStatus,
      String(metric.pricing_id || ""),
      String(metric.role_id || ""),
      String(metric.shot_id || ""),
      metric.cache_hit ? 1 : 0,
      Number(metric.rework_count || 0),
    )
  return id
}

export function summarizeRunMetrics(db, { projectId = "", vendor = "", genre = "", modality = "", roleId = "", since = "" } = {}) {
  const rows = db.prepare(`SELECT stage, status, COUNT(*) AS count,
    AVG(input_chars) AS avg_input_chars,
    AVG(output_chars) AS avg_output_chars,
    AVG(elapsed_ms) AS avg_elapsed_ms,
    SUM(retries) AS retries,
    SUM(COALESCE(observed_tokens,estimated_tokens)) AS total_tokens,
    SUM(observed_tokens) AS observed_tokens,
    SUM(estimated_tokens) AS estimated_tokens,
    SUM(CASE WHEN token_count_status='unknown' THEN 1 ELSE 0 END) AS unknown_token_runs,
    SUM(COALESCE(observed_cost_usd,estimated_cost_usd)) AS total_cost_usd,
    SUM(observed_cost_usd) AS observed_cost_usd,
    SUM(estimated_cost_usd) AS estimated_cost_usd,
    SUM(CASE WHEN cost_status='unknown' THEN 1 ELSE 0 END) AS unknown_cost_runs,
    AVG(compile_ms) AS avg_compile_ms,
    AVG(compression_ratio) AS avg_compression_ratio,
    AVG(compile_failed) AS compile_failure_rate,
    AVG(audit_blocked) AS audit_block_rate,
    AVG(formal_passed) AS formal_delivery_pass_rate,
    AVG(cache_hit) AS cache_hit_rate,
    SUM(rework_count) AS total_rework_count
    FROM run_metrics WHERE (?='' OR project_id=?) AND (?='' OR vendor=?) AND (?='' OR genre=?) AND (?='' OR modality=?) AND (?='' OR role_id=?)
      AND created_at>=?
    GROUP BY stage, status`).all(projectId, projectId, vendor, vendor, genre, genre, modality, modality, roleId, roleId, since)
  return rows
}

export function recordRework(db, record = {}) {
  const reworkId = String(record.rework_id || randomUUID())
  const projectId = String(record.project_id || "")
  const artifactId = String(record.artifact_id || "")
  const reason = String(record.reason || "").trim()
  if (!projectId || !artifactId || !reason) {
    throw new Error("rework record requires project_id, artifact_id, and reason")
  }
  const createdAt = record.created_at || new Date().toISOString()
  const row = {
    rework_id: reworkId,
    project_id: projectId,
    issue_id: String(record.issue_id || ""),
    artifact_id: artifactId,
    shot_id: String(record.shot_id || ""),
    reason,
    scope: String(record.scope || "artifact"),
    before_version: Number(record.before_version || 0),
    after_version: Number(record.after_version || 0),
    reaudit_status: String(record.reaudit_status || "pending"),
    created_at: createdAt,
  }
  db.prepare(`INSERT INTO rework_records (rework_id, project_id, issue_id, artifact_id, shot_id, reason, scope, before_version, after_version, reaudit_status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(row.rework_id, row.project_id, row.issue_id, row.artifact_id, row.shot_id, row.reason, row.scope, row.before_version, row.after_version, row.reaudit_status, row.created_at)
  return row
}

export function listReworkRecords(db, { projectId = "", artifactId = "", shotId = "", reauditStatus = "" } = {}) {
  return db.prepare(`SELECT rework_id, project_id, issue_id, artifact_id, shot_id, reason, scope, before_version, after_version, reaudit_status, created_at
    FROM rework_records
    WHERE (?='' OR project_id=?) AND (?='' OR artifact_id=?) AND (?='' OR shot_id=?) AND (?='' OR reaudit_status=?)
    ORDER BY created_at DESC`).all(projectId, projectId, artifactId, artifactId, shotId, shotId, reauditStatus, reauditStatus)
}

export function getPromptCompileCache(db, cacheKey) {
  const row = db.prepare("SELECT payload FROM prompt_compile_cache WHERE cache_key=?").get(String(cacheKey || ""))
  if (!row) return null
  try { return JSON.parse(row.payload) } catch { return null }
}

export function savePromptCompileCache(db, { cacheKey, projectId, shotId, payload }) {
  if (!cacheKey || !projectId || !shotId || payload == null) throw new Error("compile cache requires cacheKey, projectId, shotId and payload")
  db.prepare(`INSERT INTO prompt_compile_cache(cache_key,project_id,shot_id,payload,created_at) VALUES(?,?,?,?,?)
    ON CONFLICT(cache_key) DO UPDATE SET payload=excluded.payload,created_at=excluded.created_at`)
    .run(String(cacheKey), String(projectId), String(shotId), JSON.stringify(payload), new Date().toISOString())
  db.prepare(`DELETE FROM prompt_compile_cache WHERE project_id=? AND cache_key NOT IN
    (SELECT cache_key FROM prompt_compile_cache WHERE project_id=? ORDER BY created_at DESC LIMIT 1000)`).run(String(projectId), String(projectId))
}
