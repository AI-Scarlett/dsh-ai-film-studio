/**
 * Per-project crew output store.
 *
 * One JSON document under the plugin data directory:
 * { version: 1, projects: { [project_id]: { roles: { [role_id]: output } } } }
 * Writes are serialized and atomic so a long crew run cannot leave a
 * half-written document.
 */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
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
    try {
      const parsed = JSON.parse(await readFile(this.path, "utf8"))
      if (parsed && typeof parsed === "object" && parsed.projects && typeof parsed.projects === "object") {
        this.state = { ...INITIAL, ...parsed }
      }
    } catch {
      this.state = JSON.parse(JSON.stringify(INITIAL))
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
    return entry
  }
}
