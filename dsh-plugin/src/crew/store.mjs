/**
 * Per-project crew output store.
 *
 * One JSON document under the plugin data directory:
 * { version: 1, projects: { [project_id]: { roles: { [role_id]: output } } } }
 * Writes are serialized and atomic so a long crew run cannot leave a
 * half-written document.
 */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { DatabaseSync } from "node:sqlite"
import { homedir } from "node:os"
import { join } from "node:path"

const INITIAL = { version: 1, projects: {} }

export function resolveCrewDir(config = {}) {
  if (typeof config.dataDir === "string" && config.dataDir.trim()) return config.dataDir.trim()
  const home = typeof process.env.DSH_HOME === "string" && process.env.DSH_HOME.trim()
    ? process.env.DSH_HOME.trim()
    : join(homedir(), ".dsh")
  return join(home, "film-studio-crew")
}

export class CrewStore {
  constructor(config = {}) {
    this.dir = resolveCrewDir(config)
    this.path = join(this.dir, "crew.json")
    this.state = JSON.parse(JSON.stringify(INITIAL))
    this.pending = Promise.resolve()
  }

  async open() {
    await mkdir(this.dir, { recursive: true })
    this.db = new DatabaseSync(join(this.dir, 'crew.sqlite'))
    this.db.exec(`CREATE TABLE IF NOT EXISTS crew_outputs(project_id TEXT NOT NULL,role_id TEXT NOT NULL,version INTEGER NOT NULL,document TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(project_id,role_id,version)); CREATE TABLE IF NOT EXISTS crew_checkpoints(project_id TEXT NOT NULL,role_id TEXT NOT NULL,input_fingerprint TEXT NOT NULL,payload TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(project_id,role_id,input_fingerprint)); CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);`)
    try {
      const parsed = JSON.parse(await readFile(this.path, "utf8"))
      if (parsed && typeof parsed === "object" && parsed.projects && typeof parsed.projects === "object") {
        this.state = { ...INITIAL, ...parsed }
      }
    } catch {
      this.state = JSON.parse(JSON.stringify(INITIAL))
    }
    const insert = this.db.prepare(`INSERT OR IGNORE INTO crew_outputs(project_id,role_id,version,document,updated_at) VALUES(?,?,?,?,?)`)
    for (const [projectId, project] of Object.entries(this.state.projects || {})) {
      for (const [roleId, output] of Object.entries(project.roles || {})) insert.run(projectId, roleId, Number(output.version || 1), JSON.stringify(output), output.updated_at || new Date().toISOString())
    }
    return this
  }

  async #flush() {
    const temporary = `${this.path}.${process.pid}.tmp`
    await writeFile(temporary, `${JSON.stringify(this.state, null, 2)}\n`, "utf8")
    await rename(temporary, this.path)
  }

  #write() {
    this.pending = this.pending.then(() => this.#flush(), () => this.#flush())
    return this.pending
  }

  /** All role outputs of one project, newest fields last. */
  snapshot(projectId) {
    const project = this.state.projects[projectId]
    return project ? JSON.parse(JSON.stringify(project.roles ?? {})) : {}
  }

  saveCheckpoint(projectId, roleId, inputFingerprint, payload) {
    if (!this.db) throw new Error("Crew SQLite store is not open")
    this.db.prepare(`INSERT INTO crew_checkpoints(project_id,role_id,input_fingerprint,payload,updated_at) VALUES(?,?,?,?,?)
      ON CONFLICT(project_id,role_id,input_fingerprint) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at`)
      .run(projectId, roleId, inputFingerprint, JSON.stringify(payload), new Date().toISOString())
  }

  loadCheckpoint(projectId, roleId, inputFingerprint) {
    const row = this.db?.prepare(`SELECT payload FROM crew_checkpoints WHERE project_id=? AND role_id=? AND input_fingerprint=?`).get(projectId, roleId, inputFingerprint)
    return row ? JSON.parse(row.payload) : null
  }

  clearCheckpoint(projectId, roleId, inputFingerprint) {
    this.db?.prepare(`DELETE FROM crew_checkpoints WHERE project_id=? AND role_id=? AND input_fingerprint=?`).run(projectId, roleId, inputFingerprint)
  }

  listVersions(projectId, roleId) {
    if (!this.db) return []
    return this.db.prepare('SELECT version,document,updated_at FROM crew_outputs WHERE project_id=? AND role_id=? ORDER BY version').all(projectId, roleId).map((row) => ({ version: row.version, updated_at: row.updated_at, data: JSON.parse(row.document) }))
  }

  /** Return the exact saved role record. */
  get(projectId, roleId) {
    const value = this.state.projects?.[projectId]?.roles?.[roleId]
    return value ? JSON.parse(JSON.stringify(value)) : null
  }

  /** Save one role output and bump its version. */
  async save(projectId, roleId, output) {
    if (!this.state.projects[projectId]) this.state.projects[projectId] = { roles: {} }
    const project = this.state.projects[projectId]
    if (!project.roles) project.roles = {}
    const previous = project.roles[roleId]
    const version = previous ? Number(previous.version || 1) + 1 : 1
    const entry = { ...output, role_id: roleId, project_id: projectId, version }
    project.roles[roleId] = entry
    await this.#write()
    const updatedAt = entry.updated_at || new Date().toISOString()
    this.db.prepare(`INSERT INTO crew_outputs(project_id,role_id,version,document,updated_at) VALUES(?,?,?,?,?)`)
      .run(projectId, roleId, version, JSON.stringify(entry), updatedAt)
    return entry
  }
}
