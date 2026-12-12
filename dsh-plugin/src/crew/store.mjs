/**
 * Per-project crew output store.
 *
 * One JSON document under the plugin data directory:
 * { version: 1, projects: { [project_id]: { roles: { [role_id]: output } } } }
 * Writes are serialized and atomic so a long crew run cannot leave a
 * half-written document.
 */
import { access, copyFile, mkdir, readFile } from "node:fs/promises"
import { DIMENSIONS,score } from "../exporters/quality.mjs"
import { createArtifact } from "../artifact-contracts.mjs"
import { PROJECT_DB_SCHEMA, saveArtifact } from "../project-db.mjs"
import { renameSync, writeFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import { homedir } from "node:os"
import { join } from "node:path"

const INITIAL = { version: 2, projects: {} }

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
    this.legacyDir = String(config.legacyDataDir || "")
    this.path = join(this.dir, "crew.json")
    this.state = JSON.parse(JSON.stringify(INITIAL))
    this.pending = Promise.resolve()
  }

  async open() {
    await mkdir(this.dir, { recursive: true })
    if (this.legacyDir && this.legacyDir !== this.dir) {
      await mkdir(this.legacyDir, { recursive: true }).catch(() => {})
      for (const name of ["crew.json"]) {
        try { await access(join(this.path)) } catch {
          try { await copyFile(join(this.legacyDir, name), join(this.dir, name)) } catch { /* no legacy JSON */ }
        }
      }
    }
    this.db = new DatabaseSync(join(this.dir, "film-studio.sqlite"))
    this.db.exec(PROJECT_DB_SCHEMA)
    this.db.exec("PRAGMA busy_timeout=3000")
    this.db.exec(`CREATE TABLE IF NOT EXISTS shot_confirmations(
      project_id TEXT, fingerprint TEXT, document TEXT, PRIMARY KEY(project_id,fingerprint));
      CREATE TABLE IF NOT EXISTS delivery_cases(
      project_id TEXT, case_id TEXT, shot_id TEXT, vendor TEXT, created_at TEXT, document TEXT,
      PRIMARY KEY(project_id, case_id));
      CREATE INDEX IF NOT EXISTS cases_project_time ON delivery_cases(project_id,created_at DESC);
      CREATE TABLE IF NOT EXISTS delivery_results(
      project_id TEXT, case_id TEXT, attempt INTEGER, document TEXT, PRIMARY KEY(project_id,case_id,attempt));`)
    this.db.exec(`CREATE TABLE IF NOT EXISTS crew_outputs(project_id TEXT NOT NULL,role_id TEXT NOT NULL,version INTEGER NOT NULL,document TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(project_id,role_id,version)); CREATE TABLE IF NOT EXISTS crew_checkpoints(project_id TEXT NOT NULL,role_id TEXT NOT NULL,input_fingerprint TEXT NOT NULL,payload TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(project_id,role_id,input_fingerprint)); CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);`)
    try {
      const parsed = JSON.parse(await readFile(this.path, "utf8"))
      if (parsed && typeof parsed === "object" && parsed.projects && typeof parsed.projects === "object") {
        this.state = migrateCrewState(parsed)
      }
    } catch (error) {
      if (error?.code !== "ENOENT") throw new Error(`crew JSON is unreadable: ${error.message}`)
      this.state = JSON.parse(JSON.stringify(INITIAL))
    }
    if (this.legacyDir && this.legacyDir !== this.dir) this.#migrateLegacyDatabase()
    const insert = this.db.prepare(`INSERT OR IGNORE INTO crew_outputs(project_id,role_id,version,document,updated_at) VALUES(?,?,?,?,?)`)
    for (const [projectId, project] of Object.entries(this.state.projects || {})) {
      for (const [roleId, output] of Object.entries(project.roles || {})) insert.run(projectId, roleId, Number(output.version || 1), JSON.stringify(output), output.updated_at || new Date().toISOString())
    }
    const schema = this.db.prepare("SELECT value FROM meta WHERE key='crew_schema_version'").get()
    if (!schema) this.db.prepare("INSERT INTO meta(key,value) VALUES('crew_schema_version','2')").run()
    else if (Number(schema.value) < 2) this.db.prepare("UPDATE meta SET value='2' WHERE key='crew_schema_version'").run()
    this.#verifyMirror()
    return this
  }

  #migrateLegacyDatabase() {
    const legacy = join(this.legacyDir, "crew.sqlite")
    try {
      const escaped = legacy.replaceAll("'", "''")
      this.db.exec(`ATTACH DATABASE '${escaped}' AS legacy_crew`)
      for (const table of ["crew_outputs", "crew_checkpoints"]) {
        try { this.db.exec(`INSERT OR IGNORE INTO main.${table} SELECT * FROM legacy_crew.${table}`) }
        catch (error) { if (!/no such table/i.test(String(error?.message || error))) throw error }
      }
      this.db.exec("DETACH DATABASE legacy_crew")
    } catch (error) {
      try { this.db.exec("DETACH DATABASE legacy_crew") } catch { /* not attached */ }
      if (!/unable to open database file/i.test(String(error?.message || error))) throw error
    }
  }

  #verifyMirror() {
    const row = this.db.prepare("SELECT project_id,role_id,version,document FROM crew_outputs ORDER BY project_id,role_id,version DESC").all()
    const latest = new Map()
    for (const entry of row) {
      const key = `${entry.project_id}\n${entry.role_id}`
      if (!latest.has(key)) latest.set(key, entry.document)
    }
    for (const [projectId, project] of Object.entries(this.state.projects || {})) {
      for (const [roleId, output] of Object.entries(project.roles || {})) {
        const mirrored = latest.get(`${projectId}\n${roleId}`)
        if (!mirrored || JSON.stringify(JSON.parse(mirrored)) !== JSON.stringify(output)) throw new Error(`crew JSON/SQLite mismatch for ${projectId}/${roleId}`)
      }
    }
  }

  #flush(state) {
    const temporary = `${this.path}.${process.pid}.tmp`
    writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`, "utf8")
    renameSync(temporary, this.path)
  }

  /** All role outputs of one project, newest fields last. */
  snapshot(projectId) {
    const project = this.state.projects[projectId]
    return project ? JSON.parse(JSON.stringify(project.roles ?? {})) : {}
  }

  recordCases(project,pack,exportId) {
    const insert = this.db.prepare("INSERT INTO delivery_cases VALUES(?,?,?,?,?,?)")
    this.db.exec("BEGIN IMMEDIATE")
    try {
      for (const [i,item] of pack.prompts.entries()) {
        const id = exportId+"-"+i
        const entry = {case_id:id,shot_id:item.shot_id,source_version:item.source_version,genre:project.genre || project.story_development?.input?.genre_keywords,
          vendor:item.vendor_id,model:item.model_id,modality:item.modality,created_at:pack.exported_at,shot_ir:pack.shots[i],
          prompt:item.compiled_prompt,parameters:item.compiled_parameters,assets:item.asset_manifest,pre_generation:item.semantic_review?.scores || null,
          compile_success:item.compile_success,preflight_success:item.preflight_success,generation_success:false,
          semantic_review:item.semantic_review,review:item.semantic_review?.status,rework:item.rework_tasks,asset_delivery:item.asset_delivery,evidence:item.vendor_evidence}
        insert.run(project.project_id,id,String(item.shot_id || i),item.vendor_id,pack.exported_at,JSON.stringify(entry))
      }
      this.db.exec("COMMIT")
    } catch(error) { this.db.exec("ROLLBACK"); throw error }
  }

  listCases(projectId,caseId = "",offset = 0) {
    const rows = caseId ? this.db.prepare("SELECT document FROM delivery_cases WHERE project_id=? AND case_id=?").all(projectId,caseId)
      : this.db.prepare("SELECT document FROM delivery_cases WHERE project_id=? ORDER BY created_at DESC,rowid DESC LIMIT 40 OFFSET ?").all(projectId,offset)
    const history = this.db.prepare("SELECT document FROM delivery_results WHERE project_id=? AND case_id=? ORDER BY attempt")
    return rows.map(row => {
      const entry = JSON.parse(row.document)
      const post_generation = history.all(projectId,entry.case_id).map(result => JSON.parse(result.document))
      const latest=post_generation.at(-1)
      entry.generation_success=latest?.generation_success===true
      entry.failure_type=latest?.failure_type
      if (caseId) return {...entry,post_generation}
      const {case_id,shot_id,vendor,model,created_at,pre_generation,review} = entry
      return {case_id,shot_id,vendor,model,created_at,pre_generation,review,generation_success:entry.generation_success,failure_type:entry.failure_type,attempts:post_generation.length,latest_score:post_generation.at(-1)?.total}
    })
  }

  confirmShot(projectId,{case_id,reason}) {
    const entry=case_id && this.listCases(projectId,case_id)[0]
    const audit=entry?.semantic_review
    const note=String(reason || "").trim()
    if (!note || !audit?.fingerprint || audit.status!=="needs_review" || !audit.issues?.length || !audit.issues.every(i=>i.confirmable===true))
      throw Object.assign(new Error("只能确认当前案例的待核实项，须填写依据"),{status:409})
    const confirmed={...audit,status:"passed",original_status:audit.status,issues:[],original_issues:audit.issues,
      human_approval:{case_id,reason:note,at:new Date().toISOString()}}
    this.db.prepare("INSERT OR REPLACE INTO shot_confirmations VALUES(?,?,?)").run(projectId,audit.fingerprint,JSON.stringify(confirmed))
    return confirmed.human_approval
  }

  confirmedReview(projectId,fingerprint) {
    const row=this.db.prepare("SELECT document FROM shot_confirmations WHERE project_id=? AND fingerprint=?").get(projectId,fingerprint)
    return row && JSON.parse(row.document)
  }

  recordResult(projectId,input) {
    const entry = input.case_id && this.listCases(projectId,input.case_id)[0]
    const result = String(input.result || "").trim()
    if (!entry || !entry.prompt || !result || result.length>1500 || /[?&](?:token|key|signature|auth)=/i.test(result)) throw Object.assign(new Error("请选择已有提示词并填写无密钥的实测结果标识"),{status:400})
    const attempt = entry.post_generation.length+1
    const success=input.generation_success===true
    const failure_type=String(input.failure_type || "")
    if (!success && ![...Object.keys(DIMENSIONS),"submission","other"].includes(failure_type)) throw Object.assign(new Error("请选择实测失败类型"),{status:400})
    const record = {attempt,result,source:"human_report",generation_success:success,failure_type:success?null:failure_type,
      ...(success || Object.keys(input.scores || {}).length ? score(input.scores):{}),defects:String(input.defects || "").slice(0,4000),
      revised_prompt:String(input.revised_prompt || "").slice(0,16000),created_at:new Date().toISOString()}
    this.db.prepare("INSERT INTO delivery_results VALUES(?,?,?,?)").run(projectId,entry.case_id,attempt,JSON.stringify(record))
    return record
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
  save(projectId, roleId, output, expectedVersion) {
    const write = async () => {
      const prior = this.state.projects[projectId]?.roles?.[roleId]
      const current = Number(prior?.version || 0)
      if (expectedVersion !== undefined && expectedVersion !== current) throw Object.assign(new Error("岗位版本已变化，刷新后重试"), {status:409})
      const version = current + 1
      const entry = structuredClone({ ...output, role_id:roleId, project_id:projectId, version })
      const before = this.state
      const project = before.projects[projectId] || {}
      const next = { ...before, projects: { ...before.projects, [projectId]: { ...project, roles: { ...project.roles, [roleId]:entry } } } }
      const start = Date.now()
      try { this.db.exec("BEGIN IMMEDIATE") } finally {
        this.lockWaitMs = Date.now()-start
        if (this.lockWaitMs >= 250) this.lockContention = (this.lockContention || 0)+1
      }
      try {
        this.db.prepare("INSERT INTO crew_outputs(project_id,role_id,version,document,updated_at) VALUES(?,?,?,?,?)")
          .run(projectId,roleId,version,JSON.stringify(entry),entry.updated_at || new Date().toISOString())
        const artifactId = `crew:${projectId}:${roleId}`
        const dependencies = (Array.isArray(entry.source_ids?.upstream) ? entry.source_ids.upstream : []).flatMap((upstreamRole) => {
          const upstream = project.roles?.[upstreamRole]
          return upstream ? [{ artifact_id: `crew:${projectId}:${upstreamRole}`, version: Number(upstream.version || 1) }] : []
        })
        const status = ({ DRAFT: "draft", REVIEW: "pending_review", APPROVED: "approved", LOCKED: "locked", REVISION_REQUIRED: "revised", ARCHIVED: "superseded" })[String(entry.status || "DRAFT").toUpperCase()] || "draft"
        const artifact = createArtifact({ artifactId, artifactType: "crew_role_output", projectId, version, status, createdBy: `crew-role-${roleId}`, dependencies, content: entry, quality: { score: null, review_status: status } })
        saveArtifact(this.db, artifact)
        this.#flush(next)
        this.db.exec("COMMIT")
        this.state = next
        return structuredClone(entry)
      } catch (error) {
        this.db.exec("ROLLBACK")
        this.#flush(before)
        throw error
      }
    }
    this.pending = this.pending.then(write,write)
    return this.pending
  }
}

function migrateCrewState(value) {
  const migrated = { ...JSON.parse(JSON.stringify(INITIAL)), ...value, version: 2 }
  for (const project of Object.values(migrated.projects || {})) {
    if (!project.roles || typeof project.roles !== "object") project.roles = {}
  }
  return migrated
}
