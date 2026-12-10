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
CREATE TABLE IF NOT EXISTS jobs (
  job_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  status TEXT NOT NULL,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`

export function openProjectDb(dataDir) {
  mkdirSync(dataDir, { recursive: true })
  const db = new DatabaseSync(join(dataDir, "film-studio.sqlite"))
  db.exec(SCHEMA)
  const version = db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get()
  if (!version) db.prepare("INSERT INTO meta (key, value) VALUES ('schema_version', '1')").run()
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
  db.prepare(`INSERT INTO projects (project_id, name, document, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(project_id) DO UPDATE SET name = excluded.name, document = excluded.document, updated_at = excluded.updated_at`)
    .run(project.project_id, project.name || "", JSON.stringify(project), project.updated_at || "")
}

export function saveJobRecord(db, job) {
  db.prepare(`INSERT INTO jobs (job_id, project_id, kind, status, payload, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(job_id) DO UPDATE SET status = excluded.status, payload = excluded.payload, updated_at = excluded.updated_at`)
    .run(job.job_id, job.project_id || "", job.kind || "", job.status || "", JSON.stringify(job), job.updated_at || new Date().toISOString())
}
