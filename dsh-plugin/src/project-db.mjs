import { createHash, randomUUID } from "node:crypto"
import { DatabaseSync } from "node:sqlite"
import { mkdirSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS projects (
  project_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  document TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS projects_index (id TEXT PRIMARY KEY, document TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS jobs (
  job_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  status TEXT NOT NULL,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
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
CREATE INDEX IF NOT EXISTS run_metrics_project_created ON run_metrics(project_id,created_at);
`

export function openProjectDb(dataDir) {
  mkdirSync(dataDir, { recursive: true })
  const db = new DatabaseSync(join(dataDir, "film-studio.sqlite"))
  db.exec(SCHEMA)
  const version = db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get()
  if (!version) db.prepare("INSERT INTO meta (key, value) VALUES ('schema_version', '1')").run()
  const currentVersion = Number(db.prepare("SELECT value FROM meta WHERE key='schema_version'").get()?.value || 1)
  if (!Number.isInteger(currentVersion) || currentVersion > 3) throw new Error(`unsupported project database schema version ${currentVersion}`)
  for (let next = currentVersion + 1; next <= 3; next += 1) {
    db.exec("BEGIN IMMEDIATE")
    try {
      if (next === 2) db.exec("CREATE INDEX IF NOT EXISTS artifacts_project_type_version ON artifacts(project_id,artifact_type,version DESC)")
      if (next === 3) db.exec("CREATE INDEX IF NOT EXISTS run_metrics_project_created ON run_metrics(project_id,created_at)")
      db.prepare("INSERT INTO meta(key,value) VALUES('schema_version',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(String(next))
      db.exec("COMMIT")
    } catch (error) {
      db.exec("ROLLBACK")
      throw error
    }
  }
  importJsonProjects(db, join(dataDir, "projects"))
  return db
}

function importJsonProjects(db, projectsRoot) {
  let entries = []
  try { entries = readdirSync(projectsRoot, { withFileTypes: true }) } catch { return }
  const insert = db.prepare(`INSERT INTO projects (project_id, name, document, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(project_id) DO UPDATE SET document = excluded.document, name = excluded.name, updated_at = excluded.updated_at
    WHERE excluded.updated_at >= projects.updated_at`)
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    try {
      const project = JSON.parse(readFileSync(join(projectsRoot, entry.name, "project.json"), "utf8"))
      insert.run(project.project_id, project.name || entry.name, JSON.stringify(project), project.updated_at || "")
    } catch { /* a partial directory stays in JSON until it is readable */ }
  }
}

export function saveProjectRecord(db, project) {
  const serialized = JSON.stringify(project)
  db.prepare(`INSERT INTO projects (project_id, name, document, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(project_id) DO UPDATE SET name = excluded.name, document = excluded.document, updated_at = excluded.updated_at`)
    .run(project.project_id, project.name || "", serialized, project.updated_at || "")
  const row = db.prepare("SELECT document FROM projects WHERE project_id=?").get(project.project_id)
  const mirrored = row ? JSON.parse(row.document) : null
  if (!mirrored || Number(mirrored.revision || 0) !== Number(project.revision || 0) || JSON.stringify(mirrored) !== serialized) {
    throw new Error(`project JSON/SQLite mirror mismatch for ${project.project_id}`)
  }
  persistProjectArtifacts(db, project)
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
      input_completeness: { status: "complete", missing: [], truncated: [], conflicts: [] },
      quality: { score: null, review_status: status === "approved" || status === "locked" ? "approved" : "pending" },
    }
    saveArtifact(db, artifact)
    snapshots.push(artifact)
  }
  const story = project.story_development
  const storyContent = story?.bible || story
  if (storyContent) add("story_bible", "story_bible", storyContent, story?.status === "COMPLETED" ? "approved" : "draft")
  if (project.narrative_design) add("narrative_design", "narrative_design", project.narrative_design, "draft", storyContent ? [{ artifact_id: "story_bible", version: latestArtifactVersion(db, projectId, "story_bible") }] : [])
  const report = project.analysis_reports?.at(-1)
  if (report) add("beat_sheet", "beat_sheet", { beats: report.beats || [], episode_outlines: report.episode_outlines || [] }, report.status === "approved" ? "approved" : "draft", project.screenplays?.length ? [{ artifact_id: "screenplay", version: latestArtifactVersion(db, projectId, "screenplay") }] : [])
  const screenplay = project.screenplays?.at(-1)
  if (screenplay) add("screenplay", "screenplay", screenplay, screenplay.status === "approved" || screenplay.status === "locked" ? "approved" : "draft", project.narrative_design ? [{ artifact_id: "narrative_design", version: latestArtifactVersion(db, projectId, "narrative_design") }] : [])
  if (project.characters?.length || project.locations?.length || project.assets?.length) add("visual_assets", "visual_assets", { characters: project.characters || [], locations: project.locations || [], assets: project.assets || [] }, "draft", report ? [{ artifact_id: "beat_sheet", version: latestArtifactVersion(db, projectId, "beat_sheet") }] : [])
  if (project.shots?.length) add("storyboard", "storyboard", project.shots, "draft", report ? [{ artifact_id: "beat_sheet", version: latestArtifactVersion(db, projectId, "beat_sheet") }] : [])
  return snapshots
}

function latestArtifactVersion(db, projectId, artifactId) {
  const row = db.prepare("SELECT MAX(version) AS version FROM artifacts WHERE project_id=? AND artifact_id=?").get(projectId, artifactId)
  return Number(row?.version || 1)
}

export function saveJobRecord(db, job) {
  db.prepare(`INSERT INTO jobs (job_id, project_id, kind, status, payload, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(job_id) DO UPDATE SET status = excluded.status, payload = excluded.payload, updated_at = excluded.updated_at`)
    .run(job.job_id, job.project_id || "", job.kind || "", job.status || "", JSON.stringify(job), job.updated_at || new Date().toISOString())
}

export function saveArtifact(db, artifact) {
  const projectId = String(artifact?.project_id || "")
  const artifactId = String(artifact?.artifact_id || "")
  const version = Number(artifact?.version || 1)
  if (!projectId || !artifactId || !Number.isInteger(version) || version < 1) throw new Error("artifact requires project_id, artifact_id and positive integer version")
  const hash = createHash("sha256").update(JSON.stringify(artifact.content || {})).digest("hex")
  const tx = db.prepare(`INSERT INTO artifacts (artifact_id, project_id, artifact_type, version, status, document, input_hash, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    artifactId, projectId, String(artifact.artifact_type || ""), version,
    String(artifact.status || "draft"), JSON.stringify(artifact), hash,
    artifact.created_at || new Date().toISOString(), artifact.updated_at || new Date().toISOString(),
  )
  const dependencies = Array.isArray(artifact.dependencies) ? artifact.dependencies : []
  const insertDependency = db.prepare(`INSERT OR IGNORE INTO artifact_dependencies
    (project_id, artifact_id, version, depends_on_id, depends_on_version, status) VALUES (?, ?, ?, ?, ?, 'valid')`)
  for (const dependency of dependencies) {
    if (!dependency?.artifact_id || !Number.isInteger(Number(dependency.version))) continue
    insertDependency.run(projectId, artifactId, version, String(dependency.artifact_id), Number(dependency.version))
  }
  return { changes: tx.changes, input_hash: hash }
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

export function markDependentsStale(db, projectId, artifactId, newVersion) {
  const result = db.prepare(`UPDATE artifact_dependencies SET status='stale'
    WHERE project_id=? AND depends_on_id=? AND depends_on_version < ?`).run(projectId, artifactId, newVersion)
  return result.changes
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
    WHERE (?='' OR vendor=?) AND (?='' OR genre=?) AND (?='' OR modality=?) GROUP BY outcome`)
    .all(vendor, vendor, genre, genre, modality, modality)
  const counts = Object.fromEntries(rows.map((row) => [row.outcome, row.count]))
  const total = Object.values(counts).reduce((sum, value) => sum + value, 0)
  return { counts, total, success_rate: total ? (counts.success || 0) / total : null }
}

export function getScoreCache(db, fingerprint) {
  const row = db.prepare('SELECT response FROM score_cache WHERE fingerprint=?').get(fingerprint)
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

export function scoreCalibrationSummary(db, modelId = '') {
  const rows = db.prepare(`SELECT model_id,COUNT(*) AS samples,AVG(deviation) AS mean_deviation FROM score_calibration WHERE (?='' OR model_id=?) GROUP BY model_id`).all(modelId, modelId)
  return rows
}

export function recordRunMetric(db, metric) {
  const id = String(metric.metric_id || randomUUID())
  db.prepare(`INSERT INTO run_metrics (metric_id, project_id, stage, vendor, genre, modality, status, input_chars, output_chars, elapsed_ms, retries, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, metric.project_id || "", metric.stage || "", metric.vendor || "", metric.genre || "", metric.modality || "", metric.status || "", Number(metric.input_chars || 0), Number(metric.output_chars || 0), Number(metric.elapsed_ms || 0), Number(metric.retries || 0), metric.created_at || new Date().toISOString())
  return id
}

export function summarizeRunMetrics(db, { projectId = "", vendor = "", genre = "", modality = "" } = {}) {
  const rows = db.prepare(`SELECT stage, status, COUNT(*) AS count, AVG(input_chars) AS avg_input_chars,
    AVG(output_chars) AS avg_output_chars, AVG(elapsed_ms) AS avg_elapsed_ms, SUM(retries) AS retries
    FROM run_metrics WHERE (?='' OR project_id=?) AND (?='' OR vendor=?) AND (?='' OR genre=?) AND (?='' OR modality=?)
    GROUP BY stage, status`).all(projectId, projectId, vendor, vendor, genre, genre, modality, modality)
  return rows
}
