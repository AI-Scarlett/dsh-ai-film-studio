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

import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

const INITIAL = {
  projects: { version: 1, items: {} },
  learned: { version: 1, goldenThreshold: 15, categories: {} },
  assets: { version: 1, characters: {}, scenes: {}, props: {} },
}

/** Field names the locked asset library keeps, per kind. */
const KIND_TABLE = { char: 'characters', characters: 'characters', scene: 'scenes', scenes: 'scenes', prop: 'props', props: 'props' }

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
    this.goldenThreshold = 15
    this.state = JSON.parse(JSON.stringify(INITIAL))
    this.pending = new Map()
  }

  /** Path of one document inside the data directory. */
  #path(name) {
    return join(this.dir, `${name}.json`)
  }

  /** Create the directory and load every document, repairing what is broken. */
  async open() {
    await mkdir(this.dir, { recursive: true })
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
      const merged = { ...JSON.parse(JSON.stringify(initial)), ...parsed }
      return merged
    } catch {
      return JSON.parse(JSON.stringify(initial))
    }
  }

  async #flush(name) {
    const document = this.state[name]
    const target = this.#path(name)
    const temporary = `${target}.${process.pid}.tmp`
    await writeFile(temporary, `${JSON.stringify(document, null, 2)}\n`, 'utf8')
    await rename(temporary, target)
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

  /**
   * Insert or replace one project.
   * @returns {Promise<object>} the stored document.
   */
  async saveProject(input) {
    const now = new Date().toISOString()
    const id = typeof input?.id === 'string' && input.id.trim() ? input.id.trim() : `proj_${randomUUID().slice(0, 8)}`
    const existing = this.state.projects.items[id]
    const version = Number(existing?.version ?? 0) + 1
    const document = {
      id,
      version,
      title: String(input?.title ?? existing?.title ?? '未命名项目').slice(0, 120),
      script: String(input?.script ?? existing?.script ?? ''),
      meta: input?.meta ?? existing?.meta ?? {},
      assets: input?.assets ?? existing?.assets ?? { characters: [], scenes: [], props: [] },
      shots: Array.isArray(input?.shots) ? input.shots : existing?.shots ?? [],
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
    category.samples.push(sample)
    category.taxonomy = taxonomy
    this.state.learned.categories[key] = category
    await this.#write('learned')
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
      if (category.samples.length === 0) delete this.state.learned.categories[key]
    } else {
      const sample = category.samples[index]
      if (patch && typeof patch === 'object') {
        if (typeof patch.enabled === 'boolean') sample.enabled = patch.enabled
        if (Array.isArray(patch.genes)) sample.genes = patch.genes.map((gene) => String(gene).trim()).filter(Boolean)
        if (typeof patch.skeleton === 'string') sample.skeleton = patch.skeleton.trim()
        if (Array.isArray(patch.tags)) sample.tags = patch.tags.map((tag) => String(tag).trim()).filter(Boolean)
        sample.updatedAt = new Date().toISOString()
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
