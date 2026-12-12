/**
 * Storyboard Studio local persistence.
 *
 * Three JSON documents under one plugin data directory: the project library
 * (scripts, assets and shots per project), the feed-learning library, and the
 * cross-project locked asset library. Writes are atomic (temporary file plus
 * rename) so an interrupted save cannot leave a half-written library behind,
 * and every read repairs a missing or malformed document to its initial shape
 * instead of failing the page.
 */

import { inspectReferencePng } from "./reference-png.mjs"
import { deriveReferenceRole,referenceErrors } from "./reference-policy.mjs"
import { createHash, randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { access, copyFile, mkdir, readFile, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { extname, isAbsolute, join, relative, resolve } from 'node:path'
import { createArtifact } from '../artifact-contracts.mjs'
import { PROJECT_DB_SCHEMA, recordOutcomeFeedback, outcomeRates, recordRunMetric, summarizeRunMetrics, getScoreCache, saveScoreCache, recordScoreCalibration, scoreCalibrationSummary, getPromptCompileCache, savePromptCompileCache } from '../project-db.mjs'

const INITIAL = {
  projects: { version: 1, schema_version: 2, items: {} },
  learned: { version: 1, schema_version: 2, goldenThreshold: 15, categories: {} },
  assets: { version: 1, schema_version: 2, characters: {}, scenes: {}, props: {} },
}

/** Field names the locked asset library keeps, per kind. */
const KIND_TABLE = { char: 'characters', characters: 'characters', scene: 'scenes', scenes: 'scenes', prop: 'props', props: 'props' }
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

/** The plugin data directory: `$DSH_HOME/storyboard-studio` by default. */
export function resolveDataDir(config = {}) {
  if (typeof config.dataDir === 'string' && config.dataDir.trim()) return config.dataDir.trim()
  const home = typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.trim()
    ? process.env.DSH_HOME.trim()
    : join(homedir(), '.dsh')
  return join(home, 'storyboard-studio')
}

/** One clamped category key: the four taxonomy axes, joined. */
export function categoryKey(taxonomy = {}) {
  const genres = Array.isArray(taxonomy.genres) ? taxonomy.genres : []
  return [
    genres.length > 0 ? genres.join('+') : 'any-genre',
    taxonomy.style || 'any-style',
    taxonomy.vendor || 'any-vendor',
    taxonomy.modality || 'any-modality',
  ].join(' · ')
}

export class StorageManager {
  /** @param {object} config plugin config (`dataDir`). */
  constructor(config = {}) {
    this.dir = resolveDataDir(config)
    this.referenceRoots = [...new Set([this.dir, ...(Array.isArray(config.referenceRoots) ? config.referenceRoots : []).map((item) => resolve(String(item)))])]
    this.legacyDir = String(config.legacyDataDir || '')
    this.goldenThreshold = 15
    this.state = JSON.parse(JSON.stringify(INITIAL))
    this.pending = new Map()
    this.db = null
  }

  /** Path of one document inside the data directory. */
  #path(name) {
    return join(this.dir, `${name}.json`)
  }

  /** Create the directory and load every document, repairing what is broken. */
  async open() {
    await mkdir(this.dir, { recursive: true })
    if (this.legacyDir && this.legacyDir !== this.dir) {
      for (const name of ['projects.json', 'learned.json', 'assets.json']) {
        try { await access(this.#path(name.replace(/\.json$/, ''))) } catch {
          try { await copyFile(join(this.legacyDir, name), join(this.dir, name)) } catch { /* no legacy document */ }
        }
      }
    }
    if (!this.db) {
      this.db = new DatabaseSync(join(this.dir, 'film-studio.sqlite'))
      this.db.exec(PROJECT_DB_SCHEMA)
      const metricColumns = this.db.prepare("PRAGMA table_info(run_metrics)").all().map((row) => row.name)
      for (const [column, definition] of [
        ['observed_tokens', 'INTEGER'], ['estimated_tokens', 'INTEGER'], ['token_count_status', "TEXT NOT NULL DEFAULT 'unknown'"],
        ['tokenizer_id', "TEXT NOT NULL DEFAULT ''"], ['observed_cost_usd', 'REAL'], ['estimated_cost_usd', 'REAL'],
        ['cost_status', "TEXT NOT NULL DEFAULT 'unknown'"], ['pricing_id', "TEXT NOT NULL DEFAULT ''"],
      ]) if (!metricColumns.includes(column)) this.db.exec(`ALTER TABLE run_metrics ADD COLUMN ${column} ${definition}`)
      this.#migrateLegacyDatabase()
      const schema = this.db.prepare("SELECT value FROM meta WHERE key='storyboard_schema_version'").get()
      if (!schema) this.db.prepare("INSERT INTO meta(key,value) VALUES('storyboard_schema_version','2')").run()
      else if (Number(schema.value) < 2) this.db.prepare("UPDATE meta SET value='2' WHERE key='storyboard_schema_version'").run()
      const upsert = this.db.prepare(`INSERT OR IGNORE INTO projects_index(id,document,updated_at) VALUES(?,?,?)`)
      for (const project of Object.values(this.state.projects.items || {})) {
        upsert.run(project.id, JSON.stringify(project), project.updatedAt || '')
      }
    }
    const [projects, learned, assets] = await Promise.all([
      this.#read('projects'),
      this.#read('learned'),
      this.#read('assets'),
    ])
    this.state = { projects, learned, assets }
    this.goldenThreshold = Number(learned.goldenThreshold) > 0 ? Number(learned.goldenThreshold) : 15
    return this
  }

  async #read(name) {
    const initial = INITIAL[name]
    try {
      const text = await readFile(this.#path(name), 'utf8')
      const parsed = JSON.parse(text)
      if (!parsed || typeof parsed !== 'object') return JSON.parse(JSON.stringify(initial))
      const merged = { ...JSON.parse(JSON.stringify(initial)), ...parsed, schema_version: 2 }
      return merged
    } catch {
      return JSON.parse(JSON.stringify(initial))
    }
  }

  #migrateLegacyDatabase() {
    if (!this.legacyDir || this.legacyDir === this.dir) return
    const legacy = join(this.legacyDir, 'film-studio.sqlite')
    try {
      const escaped = legacy.replaceAll("'", "''")
      this.db.exec(`ATTACH DATABASE '${escaped}' AS legacy_storyboard`)
      for (const table of ['projects_index', 'jobs', 'artifacts', 'artifact_dependencies', 'checkpoints', 'outcome_feedback', 'learned_prompt_links', 'run_metrics', 'score_cache', 'learned_genes', 'score_calibration']) {
        try { this.db.exec(`INSERT OR IGNORE INTO main.${table} SELECT * FROM legacy_storyboard.${table}`) }
        catch (error) { if (!/no such table/i.test(String(error?.message || error))) throw error }
      }
      this.db.exec('DETACH DATABASE legacy_storyboard')
    } catch (error) {
      try { this.db.exec('DETACH DATABASE legacy_storyboard') } catch { /* not attached */ }
      if (!/unable to open database file/i.test(String(error?.message || error))) throw error
    }
  }

  async #flush(name) {
    const document = this.state[name]
    const target = this.#path(name)
    const temporary = `${target}.${process.pid}.tmp`
    await writeFile(temporary, `${JSON.stringify(document, null, 2)}\n`, 'utf8')
    await rename(temporary, target)
    const readBack = JSON.parse(await readFile(target, 'utf8'))
    if (Number(readBack.schema_version) !== 2) throw new Error(`storyboard ${name} JSON readback schema mismatch`)
    if (name === 'projects' && this.db) {
      const upsert = this.db.prepare(`INSERT INTO projects_index (id, document, updated_at) VALUES (?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET document=excluded.document, updated_at=excluded.updated_at`)
      this.db.exec('BEGIN')
      try {
        for (const project of Object.values(document.items || {})) {
          upsert.run(project.id, JSON.stringify(project), project.updatedAt || '')
          const row = this.db.prepare('SELECT document FROM projects_index WHERE id=?').get(project.id)
          if (!row || JSON.stringify(JSON.parse(row.document)) !== JSON.stringify(project)) throw new Error(`storyboard JSON/SQLite mirror mismatch for ${project.id}`)
        }
        this.db.exec('COMMIT')
      } catch (error) {
        this.db.exec('ROLLBACK')
        throw error
      }
    }
  }

  #saveArtifactRecord(artifact) {
    if (!this.db) throw new Error('artifact database is not open')
    const projectId = String(artifact.project_id || '')
    const artifactId = String(artifact.artifact_id || '')
    const version = Number(artifact.version || 1)
    const hash = createHash('sha256').update(JSON.stringify(artifact.content || {})).digest('hex')
    this.db.prepare(`INSERT INTO artifacts (artifact_id,project_id,artifact_type,version,status,document,input_hash,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?)`).run(artifactId, projectId, artifact.artifact_type, version, artifact.status, JSON.stringify(artifact), hash, artifact.created_at, artifact.updated_at)
    const insertDependency = this.db.prepare(`INSERT OR IGNORE INTO artifact_dependencies
      (project_id,artifact_id,version,depends_on_id,depends_on_version,status) VALUES (?,?,?,?,?,'valid')`)
    for (const dependency of artifact.dependencies || []) {
      if (dependency?.artifact_id && Number.isInteger(Number(dependency.version))) insertDependency.run(projectId, artifactId, version, dependency.artifact_id, Number(dependency.version))
    }
    this.#invalidateDependentArtifacts(projectId, artifactId, version)
    return { ...artifact, input_hash: hash }
  }

  #invalidateDependentArtifacts(projectId, upstreamId, newVersion) {
    const queue = [{ artifactId: upstreamId, maxVersion: newVersion }]
    const visited = new Set()
    const selectDependents = this.db.prepare(`SELECT DISTINCT a.artifact_id,a.version,a.document,d.depends_on_id,d.depends_on_version FROM artifacts a
      JOIN artifact_dependencies d ON d.project_id=a.project_id AND d.artifact_id=a.artifact_id AND d.version=a.version
      WHERE a.project_id=? AND d.depends_on_id=? AND d.status='valid' AND a.status!='superseded' AND (? < 0 OR d.depends_on_version < ?)`)
    const updateArtifact = this.db.prepare('UPDATE artifacts SET status=?,document=?,updated_at=? WHERE project_id=? AND artifact_id=? AND version=?')
    const staleEdges = this.db.prepare("UPDATE artifact_dependencies SET status='stale' WHERE project_id=? AND depends_on_id=? AND depends_on_version=? AND status='valid'")
    while (queue.length) {
      const current = queue.shift()
      const rows = selectDependents.all(projectId, current.artifactId, current.maxVersion, current.maxVersion)
      for (const row of rows) {
        const key = `${row.artifact_id}:${row.version}`
        if (visited.has(key)) continue
        visited.add(key)
        const artifact = JSON.parse(row.document)
        artifact.status = 'blocked'
        artifact.updated_at = new Date().toISOString()
        artifact.quality = { ...(artifact.quality || {}), review_status: 'stale', invalidated_by: current.artifactId }
        updateArtifact.run(artifact.status, JSON.stringify(artifact), artifact.updated_at, projectId, row.artifact_id, row.version)
        staleEdges.run(projectId, row.depends_on_id, row.depends_on_version)
        queue.push({ artifactId: row.artifact_id, maxVersion: -1 })
      }
    }
  }

  #nextArtifactVersion(projectId, artifactId) {
    const row = this.db.prepare('SELECT MAX(version) AS version FROM artifacts WHERE project_id=? AND artifact_id=?').get(projectId, artifactId)
    return Number(row?.version || 0) + 1
  }

  /** Serialize writes per document so two page actions cannot interleave. */
  #write(name) {
    const previous = this.pending.get(name) ?? Promise.resolve()
    const next = previous.then(() => this.#flush(name), () => this.#flush(name))
    this.pending.set(name, next.catch(() => {}))
    return next
  }

  // ------------------------------------------------------------- projects ---

  /** Every saved project, newest first. */
  listProjects() {
    return Object.values(this.state.projects.items)
      .map((project) => ({
        id: project.id,
        title: project.title ?? '未命名项目',
        version: project.version ?? 1,
        partial: Boolean(project.meta?.partial),
        updatedAt: project.updatedAt ?? null,
        shots: Array.isArray(project.shots) ? project.shots.length : 0,
        filmProjectId: project.meta?.filmProjectId ?? null,
        filmProjectName: project.meta?.filmProjectName ?? null,
        characters: project.assets?.characters?.length ?? 0,
        scenes: project.assets?.scenes?.length ?? 0,
        props: project.assets?.props?.length ?? 0,
      }))
      .sort((left, right) => String(right.updatedAt ?? '').localeCompare(String(left.updatedAt ?? '')))
  }

  /** One whole project document, or undefined. */
  getProject(id) {
    return this.state.projects.items[id]
  }

  saveArtifactRecord(artifact) {
    return this.#saveArtifactRecord(artifact)
  }

  listArtifacts(projectId, options = {}) {
    if (!this.db) return []
    const rows = this.db.prepare(`SELECT document FROM artifacts WHERE project_id=? AND (?='' OR artifact_type=?) AND (?='' OR status=?) ORDER BY artifact_type, artifact_id, version DESC`)
      .all(projectId, options.type || '', options.type || '', options.status || '', options.status || '')
    return rows.map((row) => JSON.parse(row.document))
  }

  /** Persist one generated PNG frame and bind it to a saved Shot IR. */
  async saveFrameImage({ projectId, shotId, boundary, bytes, mimeType = 'image/png', prompt = '', model = '', width = null, height = null } = {}) {
    const id = String(projectId || '')
    const shotKey = String(shotId || '')
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(id) || !/^[A-Za-z0-9_.-]{1,120}$/.test(shotKey)) throw new Error('项目或镜头 ID 格式无效')
    if (!['start', 'end'].includes(boundary)) throw new Error('boundary 必须是 start 或 end')
    if (mimeType !== 'image/png') throw new Error('首尾帧仅接受 PNG 图片')
    const project = this.state.projects.items[id]
    if (!project) throw new Error('分镜项目不存在')
    if (!(project.shots || []).some((shot) => String(shot.shot_id || shot.id) === shotKey)) throw new Error('分镜项目中找不到该镜头')
    const image = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes || [])
    if (!image.length || image.length > 20 * 1024 * 1024) throw new Error('首尾帧图片为空或超过 20 MiB')
    if (image.length < 24 || !PNG_SIGNATURE.equals(image.subarray(0, 8))) throw new Error('首尾帧内容不是 PNG 文件')
    const actualWidth = image.readUInt32BE(16)
    const actualHeight = image.readUInt32BE(20)
    if (actualWidth < 1 || actualHeight < 1 || actualWidth > 8192 || actualHeight > 8192 || actualWidth * actualHeight > 40_000_000) throw new Error('首尾帧 PNG 尺寸无效或超过 40 MP 限制')
    const frameId = `frame_${randomUUID().replaceAll('-', '')}`
    const safeProjectId = id.replace(/[^A-Za-z0-9_-]/g, '_')
    const relativePath = `frame-images/${safeProjectId}/${frameId}.png`
    const target = join(this.dir, relativePath)
    const hash = createHash('sha256').update(image).digest('hex')
    await mkdir(join(this.dir, 'frame-images', safeProjectId), { recursive: true })
    await writeFile(target, image, { flag: 'wx' })
    const record = {
      frame_id: frameId,
      project_id: id,
      shot_id: shotKey,
      boundary,
      relative_path: relativePath,
      mime_type: mimeType,
      bytes: image.length,
      width: actualWidth,
      height: actualHeight,
      sha256: hash,
      prompt: String(prompt).slice(0, 12_000),
      model: String(model).slice(0, 160),
      review_status: 'pending',
      created_at: new Date().toISOString(),
    }
    try {
      const field = boundary === 'start' ? 'first_frame_image' : 'last_frame_image'
      const hashField = boundary === 'start' ? 'first_frame_sha256' : 'last_frame_sha256'
      const shots = project.shots.map((shot) => String(shot.shot_id || shot.id) === shotKey
        ? { ...shot, [field]: target, [hashField]: hash }
        : shot)
      await this.saveProject({ ...project, shots, frame_images: [...(project.frame_images || []), record] })
    } catch (error) {
      await unlink(target).catch(() => {})
      throw error
    }
    return record
  }

  /** Read a frame only through its project-bound record, never a caller path. */
  async readFrameImage(projectId, frameId) {
    const id = String(projectId || '')
    const project = this.state.projects.items[id]
    const frame = (project?.frame_images || []).find((item) => item.frame_id === frameId)
    if (!frame || frame.project_id !== id || !/^frame-images\/[A-Za-z0-9_-]+\/frame_[A-Fa-f0-9]+\.png$/u.test(String(frame.relative_path || ''))) return null
    const bytes = await readFile(join(this.dir, frame.relative_path))
    if (bytes.length !== Number(frame.bytes) || bytes.length > 20 * 1024 * 1024 || !PNG_SIGNATURE.equals(bytes.subarray(0, 8))) return null
    if (createHash('sha256').update(bytes).digest('hex') !== frame.sha256) return null
    return { frame, bytes }
  }

  async approveReference({project_id:id,shot_id:key,asset_id:assetId,view,png,face_count,confirmed,version}) {
    const reject=message=>{throw Object.assign(new Error(message),{status:400,code:"INVALID_REFERENCE"})}
    const project=this.getProject(id)
    const shot=project?.shots?.find(row=>String(row.shot_id || row.id)===String(key))
    if (!shot || !/^[A-Za-z0-9_-]{1,100}$/.test(id) || !/^@?[A-Za-z0-9_.:-]{1,160}$/.test(assetId) || confirmed!==true) reject("请选择已保存的分镜和资产，并确认图片")
    const clean=v=>String(v || "").replace(/^@/,"")
    const matches=row=>clean(row?.asset_id || row?.id)===clean(assetId)
    const subject=shot.subjects?.find(matches)
    const kinds={characters:"front",scenes:"scene",props:"prop"}
    const kind=Object.keys(kinds).find(k=>project.assets?.[k]?.some(matches))
    if (!subject && !kind) reject("参考资产不在当前项目中")
    const role=deriveReferenceRole({view})
    if (!role || (kind==="scenes" ? view!=="scene" : kind==="props" ? view!=="prop" : !["front","side","back","outfit"].includes(view))) reject("请选择与资产匹配的视角")
    const previous=shot.reference_images?.find(matches)
    if (Number(previous?.version || 0)!==Number(version || 0)) reject("参考图版本已变化，请刷新")
    const bytes=Buffer.from(String(png || ""),"base64")
    const info=inspectReferencePng(bytes)
    const asset={...info,asset_id:assetId,asset_type:"reference_image",view,role,name:subject?.name || project.assets?.[kind]?.find(matches)?.name,
      single_subject:true,clean_background:true,face_count:Number.isInteger(face_count)?face_count:null,
      status:"approved",approved_at:new Date().toISOString(),version:Number(version || 0)+1,approval_source:"host_review"}
    const errors=referenceErrors(asset)
    if (errors.length) reject(errors.join("，"))
    const folder=join(this.dir,"reference-images",id)
    await mkdir(folder,{recursive:true})
    asset.file=join(folder,randomUUID()+".png")
    await writeFile(asset.file,bytes,{flag:"wx"})
    try {
      if (this.getProject(id)!==project) reject("分镜已变化，请刷新")
      const refs=[...(shot.reference_images || []).filter(r=>!matches(r)),asset]
      const updated={...shot,reference_images:refs,prompts:{},compiled_prompts:{},compilation_reports:[],retry_plan:[],generation_status:"draft"}
      const assets={...project.assets}
      if (kind) assets[kind]=assets[kind].map(row=>matches(row)?{...row,...asset,id:row.id,reference_views:[view]}:row)
      return await this.saveProject({...project,assets,shots:project.shots.map(row=>row===shot?updated:row)})
    } catch(error) {await unlink(asset.file).catch(()=>{});throw error}
  }

  /** Read one assigned reference image without accepting a caller-supplied path. */
  async readReferenceImage({ projectId, shotId, assetId } = {}) {
    const projectKey = String(projectId || '')
    const shotKey = String(shotId || '')
    const assetKey = String(assetId || '').replace(/^@/,'')
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(projectKey) || !/^[A-Za-z0-9_.-]{1,120}$/.test(shotKey) || !/^[A-Za-z0-9_.:-]{1,160}$/.test(assetKey)) return null
    const project = this.state.projects.items[projectKey]
    const shot = (project?.shots || []).find((item) => String(item.shot_id || item.id) === shotKey)
    if (!shot) return null
    const references = Array.isArray(shot.reference_images) ? shot.reference_images : Array.isArray(shot.reference_assets) ? shot.reference_assets : []
    const reference = references.find((item) => String(typeof item === 'string' ? item : item?.asset_id || item?.id || '').replace(/^@/,'') === assetKey)
    if (!reference) return null
    const flatten = (value) => Array.isArray(value) ? value : Object.values(value || {})
    const savedAssets = [
      ...flatten(project.assets?.characters),
      ...flatten(project.assets?.scenes),
      ...flatten(project.assets?.props),
      ...flatten(this.state.assets?.characters),
      ...flatten(this.state.assets?.scenes),
      ...flatten(this.state.assets?.props),
    ]
    const storedAsset = savedAssets.find((item) => String(item?.asset_id || item?.id || '').replace(/^@/,'') === assetKey) || {}
    const source = typeof reference === 'object' ? reference : storedAsset
    const file = String(source?.file || source?.path || source?.image_path || source?.reference_file || storedAsset.file || storedAsset.image_path || storedAsset.reference_file || '')
    if (!file || /^https?:\/\//iu.test(file)) return null
    for (const rootName of this.referenceRoots) {
      try {
        const root = await realpath(rootName)
        const candidate = isAbsolute(file) ? resolve(file) : resolve(root, file)
        const sourcePath = await realpath(candidate)
        const contained = relative(root, sourcePath)
        if (!contained || contained === '..' || contained.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`) || isAbsolute(contained)) continue
        const info = await stat(sourcePath)
        if (!info.isFile() || info.size <= 0 || info.size > 20 * 1024 * 1024) continue
        const bytes = await readFile(sourcePath)
        const extension = extname(sourcePath).toLowerCase()
        const signature = bytes.subarray(0, 12)
        let mimeType = ''
        if (extension === '.png' && PNG_SIGNATURE.equals(signature.subarray(0, 8))) mimeType = 'image/png'
        else if (['.jpg', '.jpeg'].includes(extension) && signature[0] === 0xff && signature[1] === 0xd8 && signature[2] === 0xff) mimeType = 'image/jpeg'
        else if (extension === '.webp' && signature.subarray(0, 4).toString() === 'RIFF' && signature.subarray(8, 12).toString() === 'WEBP') mimeType = 'image/webp'
        if (!mimeType) continue
        if (source?.sha256 && createHash('sha256').update(bytes).digest('hex') !== source.sha256) return null
        return { bytes, mimeType }
      } catch { /* try the next configured project root */ }
    }
    return null
  }

  /** Store the human's final decision for the current pair of frame images. */
  async decideFramePair({ projectId, shotId, decision, note = '' } = {}) {
    if (!['approved', 'needs_revision'].includes(decision)) throw new Error('首尾帧判定必须是 approved 或 needs_revision')
    const project = this.state.projects.items[String(projectId || '')]
    if (!project) throw new Error('分镜项目不存在')
    const records = (project.frame_images || []).filter((item) => String(item.shot_id) === String(shotId))
    const latest = (boundary) => records.filter((item) => item.boundary === boundary).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0]
    const start = latest('start')
    const end = latest('end')
    if (!start || !end) throw new Error('首帧和尾帧都生成后才能提交检查结论')
    const [startImage, endImage] = await Promise.all([this.readFrameImage(project.id, start.frame_id), this.readFrameImage(project.id, end.frame_id)])
    if (!startImage || !endImage) throw new Error('首尾帧文件缺失或 SHA-256 校验失败，请重新生成')
    if (decision === 'approved' && (!start.width || !start.height || !end.width || !end.height || start.width !== end.width || start.height !== end.height)) throw new Error('首帧和尾帧分辨率不一致，不能通过检查')
    const ids = new Set([start.frame_id, end.frame_id])
    const frameImages = (project.frame_images || []).map((item) => ids.has(item.frame_id)
      ? { ...item, review_status: decision, review_note: String(note).slice(0, 500), reviewed_at: new Date().toISOString() }
      : item)
    return this.saveProject({ ...project, frame_images: frameImages })
  }

  latestArtifactVersions(projectId) {
    if (!this.db) return {}
    const rows = this.db.prepare('SELECT artifact_id, MAX(version) AS version FROM artifacts WHERE project_id=? GROUP BY artifact_id').all(projectId)
    return Object.fromEntries(rows.map((row) => [row.artifact_id, row.version]))
  }

  artifactFreshness(projectId, artifactId, version = null) {
    if (!this.db) return { valid: false, stale_dependencies: [] }
    const sql = version == null
      ? 'SELECT document FROM artifacts WHERE project_id=? AND artifact_id=? ORDER BY version DESC LIMIT 1'
      : 'SELECT document FROM artifacts WHERE project_id=? AND artifact_id=? AND version=?'
    const row = version == null ? this.db.prepare(sql).get(projectId, artifactId) : this.db.prepare(sql).get(projectId, artifactId, version)
    if (!row) return { valid: false, stale_dependencies: [] }
    const artifact = JSON.parse(row.document)
    const latest = this.latestArtifactVersions(projectId)
    const edgeRows = this.db.prepare('SELECT depends_on_id,depends_on_version,status FROM artifact_dependencies WHERE project_id=? AND artifact_id=? AND version=?').all(projectId, artifactId, artifact.version)
    const stale = (artifact.dependencies || []).filter((item) => Number(latest[item.artifact_id] || 0) !== Number(item.version))
    for (const edge of edgeRows) if (edge.status === 'stale' && !stale.some((item) => item.artifact_id === edge.depends_on_id && Number(item.version) === edge.depends_on_version)) stale.push({ artifact_id: edge.depends_on_id, version: edge.depends_on_version })
    return { valid: stale.length === 0, stale_dependencies: stale }
  }

  async saveCheckpoint({ checkpointId, projectId = '', kind, inputHash, document }) {
    if (!this.db) throw new Error('artifact database is not open')
    this.db.prepare(`INSERT INTO checkpoints(checkpoint_id,project_id,kind,input_hash,document,updated_at) VALUES(?,?,?,?,?,?)
      ON CONFLICT(checkpoint_id) DO UPDATE SET document=excluded.document,updated_at=excluded.updated_at`)
      .run(checkpointId, projectId, kind, inputHash, JSON.stringify(document), new Date().toISOString())
  }

  async saveArtifactFile({ artifactId, projectId, artifactType, version, status = 'draft', content, dependencies = [], inputCompleteness, quality } = {}) {
    const artifact = createArtifact({ artifactId, artifactType, projectId, version, status, dependencies, content, inputCompleteness, quality, createdBy: 'storyboard-storage' })
    const saved = this.#saveArtifactRecord(artifact)
    return { ...artifact, input_hash: saved.input_hash }
  }

  async saveJob(job) {
    if (!this.db) throw new Error('artifact database is not open')
    const updatedAt = job.updated_at || new Date().toISOString()
    this.db.prepare(`INSERT INTO jobs(job_id,project_id,kind,status,payload,updated_at) VALUES(?,?,?,?,?,?)
      ON CONFLICT(job_id) DO UPDATE SET status=excluded.status,payload=excluded.payload,updated_at=excluded.updated_at`)
      .run(job.job_id, job.project_id || '', job.kind || '', job.status || '', JSON.stringify(job), updatedAt)
  }

  getJob(jobId) {
    const row = this.db?.prepare('SELECT payload FROM jobs WHERE job_id=?').get(jobId)
    return row ? JSON.parse(row.payload) : null
  }

  listJobs(projectId, { status = '' } = {}) {
    if (!this.db) return []
    const rows = this.db.prepare(`SELECT payload FROM jobs WHERE project_id=? AND (?='' OR status=?) ORDER BY updated_at DESC`).all(projectId, status, status)
    return rows.map((row) => JSON.parse(row.payload))
  }


  loadCheckpoint(checkpointId, inputHash = '') {
    if (!this.db) return null
    const row = this.db.prepare('SELECT document,input_hash FROM checkpoints WHERE checkpoint_id=?').get(checkpointId)
    if (!row || (inputHash && row.input_hash !== inputHash)) return null
    return JSON.parse(row.document)
  }

  linkLearnedPrompt(sampleId, promptId) {
    if (!this.db) throw new Error('artifact database is not open')
    if (!sampleId || !promptId) throw new Error('sampleId and promptId are required')
    this.db.prepare('INSERT OR IGNORE INTO learned_prompt_links(sample_id,prompt_id) VALUES(?,?)').run(String(sampleId), String(promptId))
  }

  recordOutcome(feedback) {
    if (!this.db) throw new Error('artifact database is not open')
    return recordOutcomeFeedback(this.db, feedback)
  }

  outcomeAdjustedHints({ vendor = '', genre = '', modality = '', minSamples = 5 } = {}) {
    const rate = this.outcomeRates({ vendor, genre, modality })
    const genes = this.learnedGeneHints({ vendor, genre, modality, minSamples: Math.min(3, minSamples) })
    const ranked = (genes.hints || []).map((item) => ({ ...item, priority: item.weight >= 0.65 ? 'prefer' : item.weight < 0.45 ? 'downrank' : 'neutral' }))
    if ((rate.total < minSamples || rate.success_rate == null) && !ranked.length) return { eligible: false, reason: 'insufficient_samples', sample_count: rate.total, hints: [], genes: [] }
    return { eligible: true, sample_count: Math.max(rate.total, genes.sample_count || 0), success_rate: rate.success_rate, hints: ranked.filter((item) => item.priority === 'prefer').map((item) => item.gene), genes: ranked }
  }

  outcomeRates(filters) {
    if (!this.db) return { counts: {}, total: 0, success_rate: null }
    return outcomeRates(this.db, filters)
  }

  learnedGeneHints({ vendor = '', genre = '', modality = '', minSamples = 3 } = {}) {
    if (!this.db) return { eligible: false, reason: 'storage_unavailable', sample_count: 0, hints: [] }
    const rows = this.db.prepare(`SELECT g.sample_id,g.genes,COUNT(DISTINCT o.feedback_id) AS samples,SUM(CASE WHEN o.outcome='success' THEN 1 ELSE 0 END) AS successes
      FROM learned_genes g JOIN learned_prompt_links l ON l.sample_id=g.sample_id JOIN outcome_feedback o ON o.prompt_id=l.prompt_id
      WHERE (?='' OR o.vendor=?) AND (?='' OR o.genre=?) AND (?='' OR o.modality=?)
      GROUP BY g.sample_id,g.genes HAVING COUNT(DISTINCT o.feedback_id)>=?`).all(vendor, vendor, genre, genre, modality, modality, minSamples)
    const hints = []
    for (const row of rows) {
      let genes = []
      try { genes = JSON.parse(row.genes) } catch { /* skip corrupt legacy record */ }
      const samples = Number(row.samples || 0), successes = Number(row.successes || 0), weight = (successes + 1) / (samples + 2)
      for (const gene of genes) if (String(gene).trim()) hints.push({ gene: String(gene).trim(), sample_id: row.sample_id, samples, success_rate: successes / samples, weight })
    }
    hints.sort((a, b) => b.weight - a.weight)
    return { eligible: hints.length > 0, sample_count: rows.reduce((sum, row) => sum + Number(row.samples || 0), 0), hints: hints.slice(0, 10) }
  }

  recordMetric(metric) {
    if (!this.db) throw new Error('artifact database is not open')
    return recordRunMetric(this.db, metric)
  }

  summarizeMetrics(filters) {
    if (!this.db) return []
    return summarizeRunMetrics(this.db, filters)
  }

  cachedScore(fingerprint) { return this.db ? getScoreCache(this.db, fingerprint) : null }
  cacheScore(fingerprint, response) { if (this.db) saveScoreCache(this.db, fingerprint, response) }
  cachedCompilation(cacheKey) { return this.db ? getPromptCompileCache(this.db, cacheKey) : null }
  cacheCompilation(input) { if (this.db) savePromptCompileCache(this.db, input) }
  calibrateScore(input) { return this.db ? recordScoreCalibration(this.db, input) : null }
  scoreCalibration(modelId = '') { return this.db ? scoreCalibrationSummary(this.db, modelId) : [] }

  /**
   * Insert or replace one project.
   * @returns {Promise<object>} the stored document.
   */
  async saveProject(input) {
    const now = new Date().toISOString()
    const id = typeof input?.id === 'string' && input.id.trim() ? input.id.trim() : `proj_${randomUUID().slice(0, 8)}`
    const existing = this.state.projects.items[id]
    const version = Number(existing?.version ?? 0) + 1
    const incomingShots = Array.isArray(input?.shots) ? input.shots : existing?.shots ?? []
    const previousShots = Array.isArray(existing?.shots) ? existing.shots : []
    const changedFrameShots = new Set()
    const shots = incomingShots.map((shot) => {
      const prior = previousShots.find((item) => String(item?.shot_id ?? item?.id) === String(shot?.shot_id ?? shot?.id))
      if (!prior) return { ...shot, versions: Array.isArray(shot?.versions) ? shot.versions : [] }
      const frameSourceFields = ['subjects','actions','action_phases','camera_motion','composition','reference_images','handoff','action', 'image_description', 'lighting', 'expression', 'start_state', 'end_state', 'start_frame_prompt', 'end_frame_prompt']
      const visualStateChanged = frameSourceFields.some((key) => shot?.[key] !== undefined && JSON.stringify(shot[key]) !== JSON.stringify(prior[key]))
      const nextShot = visualStateChanged
        ? (({ first_frame_image: _first, first_frame_sha256: _firstHash, last_frame_image: _last, last_frame_sha256: _lastHash, ...rest }) => rest)({ ...prior, ...shot })
        : {
            ...prior,
            ...shot,
            first_frame_image: shot?.first_frame_image || prior.first_frame_image,
            first_frame_sha256: shot?.first_frame_sha256 || prior.first_frame_sha256,
            last_frame_image: shot?.last_frame_image || prior.last_frame_image,
            last_frame_sha256: shot?.last_frame_sha256 || prior.last_frame_sha256,
          }
      if (visualStateChanged) changedFrameShots.add(String(shot?.shot_id ?? shot?.id))
      const history = [...(Array.isArray(prior.versions) ? prior.versions : []), {
        version: Number(existing?.version ?? 0) || 1,
        updatedAt: existing?.updatedAt,
        prompts: prior.prompts,
        action: prior.action,
        start_state: prior.start_state,
        end_state: prior.end_state,
      }].slice(-20)
      return { ...nextShot, versions: history }
    })
    const incomingFrameImages = input?.frame_images ?? existing?.frame_images ?? []
    const frameImages = changedFrameShots.size
      ? incomingFrameImages.map((frame) => changedFrameShots.has(String(frame.shot_id))
        ? { ...frame, review_status: 'pending', review_note: 'Shot IR changed; review the regenerated keyframe pair.', invalidated_at: now }
        : frame)
      : incomingFrameImages
    const document = {
      id,
      project_id: input?.meta?.filmProjectId || input?.meta?.project_id || id,
      version,
      title: String(input?.title ?? existing?.title ?? '未命名项目').slice(0, 120),
      script: String(input?.script ?? existing?.script ?? ''),
      meta: input?.meta ?? existing?.meta ?? {},
      assets: input?.assets ?? existing?.assets ?? { characters: [], scenes: [], props: [] },
      shots,
      frame_images: frameImages,
      learnedHints: input?.learnedHints ?? existing?.learnedHints ?? [],
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      versions: [
        ...(Array.isArray(existing?.versions) ? existing.versions : []),
        {
          version,
          updatedAt: now,
          partial: Boolean(input?.meta?.partial),
          shots: Array.isArray(input?.shots) ? input.shots.length : 0,
          frame_images: Array.isArray(input?.frame_images) ? input.frame_images.length : (existing?.frame_images || []).length,
          assets: {
            characters: input?.assets?.characters?.length ?? 0,
            scenes: input?.assets?.scenes?.length ?? 0,
            props: input?.assets?.props?.length ?? 0,
          },
        },
      ].slice(-20),
    }
    this.state.projects.items[id] = document
    await this.#write('projects')
    const artifactId = `storyboard:${id}`
    const artifactVersion = this.#nextArtifactVersion(document.project_id, artifactId)
    const artifact = createArtifact({
      artifactId,
      artifactType: 'storyboard',
      projectId: document.project_id,
      version: artifactVersion,
      status: document.meta?.partial ? 'generating' : 'draft',
      createdBy: 'storyboard-engine',
      sourceArtifacts: document.meta?.source_artifacts || [],
      dependencies: document.meta?.dependencies || [],
      content: { shots: document.shots, assets: document.assets, frame_images: document.frame_images, script_hash: createHash('sha256').update(document.script || '').digest('hex') },
      inputCompleteness: document.meta?.input_completeness,
      quality: { score: null, review_status: document.meta?.partial ? 'pending' : 'pending' },
    })
    this.#saveArtifactRecord(artifact)
    return document
  }

  /** Remove one project. */
  async deleteProject(id) {
    if (!this.state.projects.items[id]) return false
    delete this.state.projects.items[id]
    await this.#write('projects')
    return true
  }

  // --------------------------------------------------------------- assets ---

  /** The whole locked asset library. */
  lockedAssets() {
    return this.state.assets
  }

  /**
   * Lock one asset for cross-project reuse. Re-locking by name replaces it, so
   * a refined character sheet wins without duplicating the entry.
   */
  async lockAsset({ kind, asset, projectId }) {
    const table = KIND_TABLE[kind]
    if (!table) throw new Error(`未知资产类型：${kind}`)
    const name = String(asset?.name ?? '').trim()
    if (!name) throw new Error('资产必须有名称')
    const document = {
      ...asset,
      id: String(asset.id ?? '').trim() || `${table.slice(0, 4)}_${randomUUID().slice(0, 6)}`,
      name,
      kind: table,
      sourceProjectId: projectId ?? null,
      lockedAt: new Date().toISOString(),
    }
    this.state.assets[table][name] = document
    await this.#write('assets')
    return document
  }

  /** Unlock one asset by name. */
  async unlockAsset({ kind, name }) {
    const table = KIND_TABLE[kind]
    if (!table || !this.state.assets[table][name]) return false
    delete this.state.assets[table][name]
    await this.#write('assets')
    return true
  }

  /** The locked library as the three flat arrays the engine consumes. */
  lockedAssetLists() {
    return {
      characters: Object.values(this.state.assets.characters),
      scenes: Object.values(this.state.assets.scenes),
      props: Object.values(this.state.assets.props),
    }
  }

  // -------------------------------------------------------------- learned ---

  /** Every learned category, for the page. */
  learnedCategories() {
    return Object.values(this.state.learned.categories).map((category) => ({
      key: category.key,
      label: category.label ?? category.key,
      taxonomy: category.taxonomy ?? {},
      golden: category.golden ?? [],
      samples: (category.samples ?? []).map((sample) => ({
        id: sample.id,
        genes: sample.genes ?? [],
        skeleton: sample.skeleton ?? '',
        tags: sample.tags ?? [],
        enabled: sample.enabled !== false,
        createdAt: sample.createdAt ?? null,
      })),
    }))
  }

  /** Enabled genes only, as prompt context. */
  enabledLearned() {
    return this.learnedCategories()
      .map((category) => ({
        key: category.key,
        label: category.label,
        golden: category.golden,
        genes: category.samples.filter((sample) => sample.enabled).flatMap((sample) => sample.genes ?? []),
      }))
      .filter((category) => category.genes.length > 0 || category.golden.length > 0)
  }

  /** Add one distilled sample; returns the category and its new size. */
  async addLearned({ taxonomy, genes, skeleton, tags }) {
    const key = categoryKey(taxonomy)
    const category = this.state.learned.categories[key] ?? {
      key,
      label: key,
      taxonomy,
      golden: [],
      samples: [],
      createdAt: new Date().toISOString(),
    }
    const sample = {
      id: `learn_${randomUUID().slice(0, 8)}`,
      genes: Array.isArray(genes) ? genes.map((gene) => String(gene).trim()).filter(Boolean) : [],
      skeleton: String(skeleton ?? '').trim(),
      tags: Array.isArray(tags) ? tags.map((tag) => String(tag).trim()).filter(Boolean) : [],
      enabled: true,
      createdAt: new Date().toISOString(),
    }
    const normalizedTaxonomy = { ...taxonomy, vendor: taxonomy.vendor || 'any-vendor', genre: (taxonomy.genres || []).join('+') || 'any-genre', modality: taxonomy.modality || 'any-modality' }
    sample.taxonomy = normalizedTaxonomy
    category.samples.push(sample)
    category.taxonomy = taxonomy
    this.state.learned.categories[key] = category
    await this.#write('learned')
    if (this.db) this.db.prepare(`INSERT OR REPLACE INTO learned_genes(sample_id,vendor,genre,modality,genes,created_at) VALUES(?,?,?,?,?,?)`).run(sample.id, normalizedTaxonomy.vendor, normalizedTaxonomy.genre, normalizedTaxonomy.modality, JSON.stringify(sample.genes), sample.createdAt)
    for (const promptId of taxonomy.prompt_ids || []) this.linkLearnedPrompt(sample.id, promptId)
    return { key, sampleId: sample.id, count: category.samples.length, threshold: this.goldenThreshold }
  }

  /** Patch one sample (`enabled`, `genes`, `skeleton`, `tags`) or delete it. */
  async updateLearned({ key, sampleId, patch, remove }) {
    const category = this.state.learned.categories[key]
    if (!category) throw new Error('分类不存在')
    const index = (category.samples ?? []).findIndex((sample) => sample.id === sampleId)
    if (index < 0) throw new Error('样本不存在')
    if (remove) {
      category.samples.splice(index, 1)
      this.db?.prepare('DELETE FROM learned_genes WHERE sample_id=?').run(sampleId)
      if (category.samples.length === 0) delete this.state.learned.categories[key]
    } else {
      const sample = category.samples[index]
      if (patch && typeof patch === 'object') {
        if (typeof patch.enabled === 'boolean') sample.enabled = patch.enabled
        if (Array.isArray(patch.genes)) sample.genes = patch.genes.map((gene) => String(gene).trim()).filter(Boolean)
        if (typeof patch.skeleton === 'string') sample.skeleton = patch.skeleton.trim()
        if (Array.isArray(patch.tags)) sample.tags = patch.tags.map((tag) => String(tag).trim()).filter(Boolean)
        sample.updatedAt = new Date().toISOString()
        this.db?.prepare('UPDATE learned_genes SET genes=? WHERE sample_id=?').run(JSON.stringify(sample.genes || []), sampleId)
      }
    }
    await this.#write('learned')
    return this.state.learned.categories[key] ?? null
  }

  /** Store the distilled Top 5 golden rules for one category. */
  async setGolden(key, golden) {
    const category = this.state.learned.categories[key]
    if (!category) return null
    category.golden = (Array.isArray(golden) ? golden : []).map((rule) => String(rule).trim()).filter(Boolean).slice(0, 5)
    await this.#write('learned')
    return category.golden
  }

  /** All genes of one category, for golden-rule distillation. */
  categoryGenes(key) {
    const category = this.state.learned.categories[key]
    if (!category) return []
    return (category.samples ?? []).flatMap((sample) => sample.genes ?? [])
  }

  /** The page's bootstrap snapshot of dynamic state. */
  snapshot() {
    return {
      projects: this.listProjects(),
      assets: this.lockedAssetLists(),
      learned: this.learnedCategories(),
      goldenThreshold: this.goldenThreshold,
      dataDir: this.dir,
    }
  }
}
