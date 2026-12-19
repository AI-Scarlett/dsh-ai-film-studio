/**
 * Per-project crew output store.
 *
 * SQLite is the source of truth. crew.json is read once for migration only.
 * Writes are serialized and committed with artifact registration in one transaction.
 */
import { mkdir } from "node:fs/promises"
import { existsSync, readFileSync } from "node:fs"
import { DIMENSIONS,score } from "../exporters/quality.mjs"
import { createArtifact } from "../artifact-contracts.mjs"
import { openProjectDb, saveArtifact } from "../project-db.mjs"
import { isDeepStrictEqual } from "node:util"
import { homedir } from "node:os"
import { join } from "node:path"

const dictionary = value => value && typeof value === "object" && !Array.isArray(value)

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
    this.pending = Promise.resolve()
  }

  async open() {
    await mkdir(this.dir, { recursive: true })
    this.db = openProjectDb(this.dir)
    this.db.exec("PRAGMA busy_timeout=3000")
    // Only observations from the active runner and explicit review decisions.
    // Legacy output versions are not evidence of an LLM invocation.
    this.db.exec(`CREATE TABLE IF NOT EXISTS crew_trace(
      id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL, role_id TEXT NOT NULL,
      run_id TEXT, kind TEXT NOT NULL, at TEXT NOT NULL, payload TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS crew_trace_project ON crew_trace(project_id,id DESC);
      CREATE INDEX IF NOT EXISTS crew_trace_role ON crew_trace(project_id,role_id,id DESC);`)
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
      if (this.legacyDir && this.legacyDir !== this.dir && !this.db.prepare("SELECT 1 FROM meta WHERE key='crew_legacy_db_imported'").get()) {
        this.#migrateLegacyDatabase()
        this.db.prepare("INSERT OR IGNORE INTO meta(key,value) VALUES('crew_legacy_db_imported','1')").run()
      }
      this.#migrateJsonOnce()
      return this
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  #migrateJsonOnce() {
    // v1 incorrectly skipped all JSON whenever one DB row existed.
    const previous = this.db.prepare("SELECT value FROM meta WHERE key='crew_json_reconciliation_v2'").get()
    if (previous) { this.migration = JSON.parse(previous.value); return }
    const stats = { inserted: 0, skipped: 0, conflicts: 0, failures: [], migrated_at: new Date().toISOString() }
    const paths = new Set([this.path])
    if (this.legacyDir) paths.add(join(this.legacyDir, "crew.json"))
    const existing = this.db.prepare("SELECT document FROM crew_outputs WHERE project_id=? AND role_id=? AND version=?")
    const insert = this.db.prepare("INSERT INTO crew_outputs(project_id,role_id,version,document,updated_at) VALUES(?,?,?,?,?)")
    const meta = this.db.prepare("INSERT OR REPLACE INTO meta(key,value) VALUES(?,?)")
    this.db.exec("BEGIN IMMEDIATE")
    try {
      for (const path of paths) {
        let raw
        try { raw = readFileSync(path, "utf8") }
        catch (error) { if (error.code === "ENOENT") continue; throw error }
        let parsed
        try { parsed = JSON.parse(raw) } catch { throw new Error("crew JSON 格式无效") }
        if (!dictionary(parsed?.projects)) throw new Error("crew JSON 缺少 projects")
        for (const [projectId, project] of Object.entries(parsed.projects)) {
          if (!projectId || !dictionary(project?.roles)) throw new Error("crew JSON 项目或岗位列表无效")
          for (const [roleId, output] of Object.entries(project.roles)) {
            const version = Number(output?.version ?? 1)
            if (!roleId || !dictionary(output) || !Number.isSafeInteger(version) || version < 1) throw new Error("crew JSON 岗位版本无效")
            const entry = { ...output, project_id: projectId, role_id: roleId, version }
            const row = existing.get(projectId, roleId, version)
            if (row) {
              if (!isDeepStrictEqual(JSON.parse(row.document), entry)) stats.conflicts++
              else stats.skipped++
              continue
            }
            insert.run(projectId, roleId, version, JSON.stringify(entry), entry.updated_at || stats.migrated_at)
            stats.inserted++
          }
        }
      }
      // Only restore current artifacts. Replaying an older imported version must
      // not invalidate dependencies already bound to a newer version.
      const missing = this.db.prepare(`SELECT o.* FROM crew_outputs o WHERE NOT EXISTS (
        SELECT 1 FROM crew_outputs n WHERE n.project_id=o.project_id AND n.role_id=o.role_id AND n.version>o.version)
        AND NOT EXISTS (SELECT 1 FROM artifacts a WHERE a.project_id=o.project_id
          AND a.artifact_id='crew:'||o.project_id||':'||o.role_id AND a.version=o.version)
        ORDER BY o.project_id,o.role_id`).all()
      for (const row of missing) this.#register(row.project_id, row.role_id, row.version, JSON.parse(row.document), true)
      meta.run("crew_json_reconciliation_v2", JSON.stringify(stats))
      meta.run("crew_schema_version", "3")
      this.db.exec("COMMIT")
      this.migration = stats
    } catch (error) {
      this.db.exec("ROLLBACK")
      stats.inserted = 0
      stats.failures.push(error.code || error.message)
      meta.run("crew_json_reconciliation_error", JSON.stringify(stats))
      throw error
    }
  }

  #migrateLegacyDatabase() {
    const legacy = join(this.legacyDir, "crew.sqlite")
    if (!existsSync(legacy)) return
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
      throw error
    }
  }

  /** All role outputs of one project, newest fields last. */
  snapshot(projectId) {
    if (!this.db) return {}
    const rows = this.db.prepare("SELECT role_id,document FROM crew_outputs WHERE project_id=? GROUP BY role_id HAVING version=MAX(version) ORDER BY role_id").all(projectId)
    const outputs = {}
    for (const row of rows) if (!Object.hasOwn(outputs, row.role_id)) outputs[row.role_id] = JSON.parse(row.document)
    return outputs
  }

  recordCrewEvent(projectId,roleId,{kind,run_id=null,...payload}) {
    this.db.prepare('INSERT INTO crew_trace(project_id,role_id,run_id,kind,at,payload) VALUES(?,?,?,?,?,?)')
      .run(projectId,roleId,run_id,kind,new Date().toISOString(),JSON.stringify(payload))
  }

  listCrewEvents(projectId,roleId='',limit=50,offset=0) {
    const where=roleId?'project_id=? AND role_id=?':'project_id=?'
    const args=roleId?[projectId,roleId]:[projectId]
    const rows=this.db.prepare(`SELECT id,role_id,run_id,kind,at,payload FROM crew_trace WHERE ${where} ORDER BY id DESC LIMIT ? OFFSET ?`)
      .all(...args,Math.min(100,Math.max(1,Number.parseInt(limit,10)||50)),Math.max(0,Number.parseInt(offset,10)||0))
    return rows.map(({payload,...row})=>({...JSON.parse(payload),...row}))
  }

  crewCallCounts(projectId) {
    return this.db.prepare(`SELECT role_id, sum(kind='generation') AS call_count, sum(kind='audit') AS audit_call_count,
      run_id AS latest_run_id, max(id) AS latest_id FROM crew_trace WHERE project_id=? AND kind IN ('generation','audit') GROUP BY role_id`).all(projectId)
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
    const success=input.generation_success===true
    const failure_type=String(input.failure_type || "")
    if (!success && ![...Object.keys(DIMENSIONS),"submission","other"].includes(failure_type)) throw Object.assign(new Error("请选择实测失败类型"),{status:400})
    const record = {result,source:"human_report",generation_success:success,failure_type:success?null:failure_type,
      ...(success || Object.keys(input.scores || {}).length ? score(input.scores):{}),defects:String(input.defects || "").slice(0,4000),
      revised_prompt:String(input.revised_prompt || "").slice(0,16000),created_at:new Date().toISOString()}
    const row = this.db.prepare(`WITH next AS (
      SELECT COALESCE(MAX(attempt),0)+1 AS n FROM delivery_results WHERE project_id=? AND case_id=?
    ) INSERT INTO delivery_results(project_id,case_id,attempt,document)
      SELECT ?,?,n,json_set(?, '$.attempt', n) FROM next RETURNING document`)
      .get(projectId,entry.case_id,projectId,entry.case_id,JSON.stringify(record))
    return JSON.parse(row.document)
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
    const row = this.db?.prepare("SELECT document FROM crew_outputs WHERE project_id=? AND role_id=? ORDER BY version DESC LIMIT 1").get(projectId, roleId)
    return row ? JSON.parse(row.document) : null
  }

  #register(projectId, roleId, version, entry, migrating = false) {
    const artifactId = `crew:${projectId}:${roleId}`
    const dependencies = (Array.isArray(entry.source_ids?.upstream) ? entry.source_ids.upstream : []).flatMap((upstreamRole) => {
      const upstream = this.get(projectId, upstreamRole)
      const dependencyVersion = entry.dependencies?.[upstreamRole] ?? upstream?.version
      if (!migrating && Number(dependencyVersion) !== Number(upstream?.version)) throw Object.assign(new Error("上游版本已变化"), { status: 409 })
      return dependencyVersion ? [{ artifact_id: `crew:${projectId}:${upstreamRole}`, version: Number(dependencyVersion) }] : []
    })
    const status = ({ DRAFT: "draft", REVIEW: "pending_review", APPROVED: "approved", LOCKED: "locked", REVISION_REQUIRED: "revised", ARCHIVED: "superseded" })[String(entry.status || "DRAFT").toUpperCase()] || "draft"
    const artifact = createArtifact({ artifactId, artifactType: "crew_role_output", projectId, version, status, createdBy: `crew-role-${roleId}`, dependencies, content: entry, quality: { score: null, review_status: status } })
    saveArtifact(this.db, artifact)
  }

  /** Save one role output and bump its version. */
  save(projectId, roleId, output, expectedVersion, trace = null) {
    const write = async () => {
      const start = Date.now()
      try { this.db.exec("BEGIN IMMEDIATE") } finally {
        this.lockWaitMs = Date.now()-start
        if (this.lockWaitMs >= 250) this.lockContention = (this.lockContention || 0)+1
      }
      try {
        const prior = this.get(projectId, roleId)
        const current = Number(prior?.version || 0)
        if (expectedVersion !== undefined && expectedVersion !== current) throw Object.assign(new Error("岗位版本已变化，刷新后重试"), {status:409})
        if (prior?.mode==='formal' && ['APPROVED','LOCKED'].includes(prior.status) && output.mode==='draft') throw Object.assign(new Error('草稿不可覆盖已批准或锁定的正式交付'),{status:409,code:'ROLE_LOCKED'})
        const version = current + 1
        const entry = structuredClone({ ...output, role_id:roleId, project_id:projectId, version })
        this.db.prepare("INSERT INTO crew_outputs(project_id,role_id,version,document,updated_at) VALUES(?,?,?,?,?)")
          .run(projectId,roleId,version,JSON.stringify(entry),entry.updated_at || new Date().toISOString())
        this.#register(projectId, roleId, version, entry)
        if (trace) this.recordCrewEvent(projectId,roleId,{...trace,version,from_version:current})
        this.db.exec("COMMIT")
        return structuredClone(entry)
      } catch (error) {
        this.db.exec("ROLLBACK")
        throw error
      }
    }
    this.pending = this.pending.then(write,write)
    return this.pending
  }
}
