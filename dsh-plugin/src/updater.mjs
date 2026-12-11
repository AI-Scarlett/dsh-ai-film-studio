import { execFile } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

export const PACKAGE_NAME = "dsh-ai-film-studio"
export const DEFAULT_UPDATE_REPO = "github:AI-Scarlett/dsh-ai-film-studio"
export const DEFAULT_UPDATE_API = "https://api.github.com/repos/AI-Scarlett/dsh-ai-film-studio/releases/latest"

const REPO_SPEC_PATTERN = /^[A-Za-z0-9._:/@#-]{3,220}$/

function parseGitHubRef(spec) {
  const normalized = String(spec || "").replace(/^github:/, "https://github.com/")
  const match = normalized.match(/(?:https?:\/\/github\.com\/)([^/]+)\/([^/#]+?)(?:\.git)?#([^#]+)$/i)
  return match ? { owner: match[1], repo: match[2], ref: match[3] } : null
}

async function resolvePinnedCommit(spec, fetchImpl = globalThis.fetch) {
  const parsed = parseGitHubRef(spec)
  if (!parsed) throw Object.assign(new Error("更新源必须是带固定版本标签或 commit 的 GitHub 仓库。"), { code: "INVALID_REPO_SPEC" })
  if (/^[0-9a-f]{7,40}$/i.test(parsed.ref)) return parsed.ref.toLowerCase()
  const url = `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/commits/${encodeURIComponent(parsed.ref)}`
  const response = await fetchImpl(url, { headers: { accept: "application/vnd.github+json", "user-agent": "dsh-ai-film-studio-updater" } })
  if (!response?.ok) throw Object.assign(new Error(`无法将固定标签 ${parsed.ref} 解析为 commit (${response?.status || "network"})。`), { code: "PINNED_COMMIT_LOOKUP_FAILED" })
  const payload = await response.json()
  const sha = String(payload?.sha || "").toLowerCase()
  if (!/^[0-9a-f]{40}$/.test(sha)) throw Object.assign(new Error(`固定标签 ${parsed.ref} 未返回有效 commit SHA。`), { code: "PINNED_COMMIT_LOOKUP_FAILED" })
  return sha
}

function commitFromLock(lockContent) {
  const text = String(lockContent || "")
  const patterns = [
    /codeload\.github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/tar\.gz\/([0-9a-f]{7,40})(?:[?#\s:]|$)/ig,
    /github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/archive\/([0-9a-f]{7,40})\.tar\.gz(?:[?#\s:]|$)/ig,
  ]
  for (const pattern of patterns) {
    const match = pattern.exec(text)
    if (match) return match[1].toLowerCase()
  }
  return ""
}

export function resolvePinnedUpdateSpec({ release, currentVersion = readPluginVersion(), repo = DEFAULT_UPDATE_REPO } = {}) {
  const tag = typeof release?.tag_name === "string" ? release.tag_name.trim() : ""
  const version = typeof release?.version === "string" ? release.version.trim() : tag.replace(/^v/, "")
  const draft = Boolean(release?.draft)
  const prerelease = Boolean(release?.prerelease)
  const normalizedTag = tag.startsWith("v") ? tag.slice(1) : tag
  if (!/^v?\d+\.\d+\.\d+$/.test(tag) || !/^\d+\.\d+\.\d+$/.test(version) || normalizedTag !== version || draft || prerelease) {
    const error = new Error("GitHub latest release metadata is invalid, draft, or prerelease.")
    error.code = "INVALID_RELEASE_METADATA"
    throw error
  }
  const pinnedTag = tag.startsWith("v") ? tag : `v${version}`
  return { upToDate: version === currentVersion, version, tag: pinnedTag, spec: `${repo}#${pinnedTag}` }
}

export async function resolveLatestUpdate({ fetchImpl = globalThis.fetch, apiUrl = DEFAULT_UPDATE_API, currentVersion = readPluginVersion(), repo = DEFAULT_UPDATE_REPO } = {}) {
  if (typeof fetchImpl !== "function") throw Object.assign(new Error("Fetch is unavailable for release lookup."), { code: "RELEASE_LOOKUP_UNAVAILABLE" })
  const response = await fetchImpl(apiUrl, { headers: { accept: "application/vnd.github+json", "user-agent": "dsh-ai-film-studio-updater" } })
  if (!response?.ok) throw Object.assign(new Error(`GitHub latest release lookup failed (${response?.status || "network"}).`), { code: "RELEASE_LOOKUP_FAILED" })
  const release = await response.json()
  const pinned = resolvePinnedUpdateSpec({ release, currentVersion, repo })
  const commit = pinned.upToDate ? "" : await resolvePinnedCommit(pinned.spec, fetchImpl)
  return { ...pinned, commit, available: true, htmlUrl: release.html_url || "", publishedAt: release.published_at || "" }
}

export function readPluginVersion(packageUrl = new URL("../../package.json", import.meta.url)) {
  try {
    const parsed = JSON.parse(readFileSync(packageUrl, "utf8"))
    return typeof parsed?.version === "string" ? parsed.version : ""
  } catch {
    return ""
  }
}

export function resolveDshHome(env = process.env) {
  const configured = typeof env?.DSH_HOME === "string" ? env.DSH_HOME.trim() : ""
  return configured || join(homedir(), ".dsh")
}

export function resolveDshNode({
  dshHome = resolveDshHome(),
  exists = existsSync,
  platform = process.platform,
  execPath = process.execPath,
} = {}) {
  const binName = platform === "win32" ? "node.exe" : "node"
  const candidates = [
    join(dshHome, "dsh-runtimes", "dsh-primary-runtime", "dependencies", "node", "bin", binName),
    join(dshHome, "dsh-runtimes", "dsh-primary-runtime", "dependencies", "node", binName),
  ]
  for (const candidate of candidates) {
    if (exists(candidate)) return candidate
  }
  return execPath
}

export function resolveDshPnpm({
  dshHome = resolveDshHome(),
  env = process.env,
  resourcesPath = process.resourcesPath,
  exists = existsSync,
} = {}) {
  const candidates = [
    typeof env?.DSH_PNPM_BIN === "string" ? env.DSH_PNPM_BIN.trim() : "",
    typeof env?.PNPM_BIN === "string" ? env.PNPM_BIN.trim() : "",
    join(dshHome, "dsh-runtimes", "dsh-primary-runtime", "dependencies", "pnpm", "bin", "pnpm.mjs"),
    join(dshHome, "dsh-runtimes", "dsh-primary-runtime", "dependencies", "pnpm", "bin", "pnpm.cjs"),
    join(dshHome, "dsh-runtimes", "dsh-primary-runtime", "dependencies", "pnpm", "dist", "pnpm.mjs"),
    resourcesPath ? join(resourcesPath, "runtime", "primary-runtime", "dependencies", "pnpm", "bin", "pnpm.cjs") : "",
    resourcesPath ? join(resourcesPath, "runtime", "primary-runtime", "dependencies", "pnpm", "bin", "pnpm.mjs") : "",
    "/Applications/DeepSeek Harness.app/Contents/Resources/runtime/primary-runtime/dependencies/pnpm/bin/pnpm.cjs",
    "/Applications/DeepSeek Harness.app/Contents/Resources/runtime/primary-runtime/dependencies/pnpm/dist/pnpm.mjs",
    "/Applications/DeepSeek Harness.app/Contents/Resources/runtime/primary-runtime/dependencies/pnpm/bin/pnpm.mjs",
    env?.LOCALAPPDATA
      ? join(env.LOCALAPPDATA, "Programs", "DeepSeek Harness", "resources", "runtime", "primary-runtime", "dependencies", "pnpm", "bin", "pnpm.cjs")
      : "",
  ].filter(Boolean)
  for (const candidate of candidates) {
    if (exists(candidate)) return candidate
  }
  return null
}

function profileUsesFilmStudio(packageJsonPath, readFile = readFileSync) {
  try {
    const parsed = JSON.parse(readFile(packageJsonPath, "utf8"))
    const deps = parsed?.dependencies && typeof parsed.dependencies === "object" ? parsed.dependencies : {}
    if (Object.prototype.hasOwnProperty.call(deps, PACKAGE_NAME)) return true
    const bundles = Array.isArray(parsed?.dsh?.profile?.bundles) ? parsed.dsh.profile.bundles : []
    return bundles.includes(PACKAGE_NAME)
  } catch {
    return false
  }
}

export function resolveDshProfiles({
  dshHome = resolveDshHome(),
  exists = existsSync,
  readFile = readFileSync,
} = {}) {
  const base = join(dshHome, "profiles")
  const found = []
  for (const name of ["desktop", "web"]) {
    const dir = join(base, name)
    const pkgPath = join(dir, "package.json")
    if (exists(pkgPath)) {
      found.push({
        name,
        dir,
        installed: profileUsesFilmStudio(pkgPath, readFile),
      })
    }
  }
  const matched = found.filter((profile) => profile.installed)
  return (matched.length > 0 ? matched : found).map(({ name, dir }) => ({ name, dir }))
}

export async function executePluginUpdate({
  repoSpec = "",
  dshHome,
  execFileImpl = execFile,
  exists = existsSync,
  readFile = readFileSync,
  env = process.env,
  resourcesPath = process.resourcesPath,
  execPath = process.execPath,
  platform = process.platform,
  timeoutMs = 90000,
  fetchImpl = globalThis.fetch,
  currentVersion = readPluginVersion(),
} = {}) {
  const activeDshHome = dshHome || resolveDshHome(env)
  let targetSpec = typeof repoSpec === "string" ? repoSpec.trim() : ""
  if (targetSpec && !/(?:^|#)(?:[0-9a-f]{7,40}|v?\d+\.\d+\.\d+)$/.test(targetSpec)) {
    const error = new Error("更新源必须锁定 commit 或版本标签，不能安装浮动的最新代码。")
    error.code = "UNPINNED_REPO_SPEC"
    throw error
  }
  if (targetSpec && !REPO_SPEC_PATTERN.test(targetSpec)) {
    const error = new Error("Invalid plugin repository specification.")
    error.code = "INVALID_REPO_SPEC"
    throw error
  }
  const profiles = resolveDshProfiles({ dshHome: activeDshHome, exists, readFile })
  if (profiles.length === 0) {
    const error = new Error("未检测到 DSH 本地 Profile 目录（~/.dsh/profiles/desktop 或 web）")
    error.code = "DSH_PROFILE_MISSING"
    throw error
  }
  let resolvedRelease = null
  if (!targetSpec) {
    resolvedRelease = await resolveLatestUpdate({ fetchImpl, currentVersion })
    if (resolvedRelease.upToDate) {
      const pinnedSpec = `${DEFAULT_UPDATE_REPO}#${resolvedRelease.tag}`
      const alreadyPinned = profiles.every((profile) => {
        try {
          const profilePackage = JSON.parse(readFile(join(profile.dir, "package.json"), "utf8"))
          const currentSpec = profilePackage?.dependencies?.[PACKAGE_NAME] || profilePackage?.devDependencies?.[PACKAGE_NAME] || ""
          return currentSpec === pinnedSpec
        } catch { return false }
      })
      if (alreadyPinned) return { success: true, upToDate: true, targetSpec: pinnedSpec, release: resolvedRelease, results: [], note: `所有检测到的Profile均已锁定最新版本 ${currentVersion}。` }
    }
    targetSpec = resolvedRelease.spec
  }
  const targetTag = targetSpec.match(/#(v?\d+\.\d+\.\d+)$/)?.[1] || ""
  const expectedVersion = targetTag.replace(/^v/, "")
  if (!/#(?:[0-9a-f]{7,40}|v?\d+\.\d+\.\d+)$/.test(targetSpec)) {
    const error = new Error("更新源必须锁定 commit 或版本标签，不能安装浮动的最新代码。")
    error.code = "UNPINNED_REPO_SPEC"
    throw error
  }
  if (!REPO_SPEC_PATTERN.test(targetSpec)) {
    const error = new Error("Invalid plugin repository specification.")
    error.code = "INVALID_REPO_SPEC"
    throw error
  }
  const pnpmPath = resolveDshPnpm({ dshHome: activeDshHome, env, resourcesPath, exists })
  const nodeBin = resolveDshNode({ dshHome: activeDshHome, exists, platform, execPath })
  const results = []
  for (const profile of profiles) {
    const args = pnpmPath
      ? [pnpmPath, "--dir", profile.dir, "add", targetSpec]
      : ["--dir", profile.dir, "add", targetSpec]
    const execCommand = pnpmPath ? nodeBin : "pnpm"
    const output = await new Promise((resolve, reject) => {
      execFileImpl(execCommand, args, {
        env: { ...env, DSH_HOME: activeDshHome },
        timeout: timeoutMs,
      }, (err, stdout, stderr) => {
        if (err) {
          reject(new Error(`[${profile.name}] DSH 插件更新失败: ${err.message}\n${stderr || stdout || ""}`.trim()))
        } else {
          resolve({ stdout: stdout || "", stderr: stderr || "" })
        }
      })
    })
    let updatedVersion = null
    let commit = null
    try {
      const pkgPath = join(profile.dir, "node_modules", PACKAGE_NAME, "package.json")
      if (exists(pkgPath)) {
        const pkgData = JSON.parse(readFile(pkgPath, "utf8"))
        if (typeof pkgData?.version === "string" && pkgData.version) updatedVersion = pkgData.version
      }
    } catch { /* non-fatal: version check after install */ }
    try {
      const lockPath = join(profile.dir, "pnpm-lock.yaml")
      if (exists(lockPath)) {
        const lockContent = readFile(lockPath, "utf8")
        const match = lockContent.match(/dsh-ai-film-studio\/tar\.gz\/([0-9a-f]{7,40})/)
        if (match) commit = match[1]
      }
    } catch { /* non-fatal: commit lookup */ }
    results.push({
      profile: profile.name,
      updatedVersion,
      commit,
      stdout: String(output.stdout || "").slice(-300),
    })
  }
  const enforcedVersion = resolvedRelease?.version || expectedVersion
  const expectedCommit = resolvedRelease?.commit || await resolvePinnedCommit(targetSpec, fetchImpl)
  for (const profile of profiles) {
    // The DSH package manager records git dependencies as a fixed tarball in
    // pnpm-lock.yaml. Package metadata alone cannot prove which commit landed.
    const index = results.findIndex((item) => item.profile === profile.name)
    if (index < 0) continue
    const lockPath = join(profile.dir, "pnpm-lock.yaml")
    let installedCommit = ""
    try { if (exists(lockPath)) installedCommit = commitFromLock(readFile(lockPath, "utf8")) } catch { /* checked below */ }
    results[index].commit = installedCommit || null
    results[index].expectedCommit = expectedCommit
    if (!results[index].updatedVersion || (enforcedVersion && results[index].updatedVersion !== enforcedVersion)) {
      throw Object.assign(new Error(`[${profile.name}] 安装后版本校验失败：期望 ${enforcedVersion || "固定版本"}，实际 ${results[index].updatedVersion || "缺失"}`), { code: "INSTALLED_VERSION_MISMATCH" })
    }
    if (!installedCommit || installedCommit !== expectedCommit) {
      throw Object.assign(new Error(`[${profile.name}] pnpm-lock.yaml commit 校验失败：期望 ${expectedCommit}，实际 ${installedCommit || "缺失"}`), { code: "INSTALLED_COMMIT_MISMATCH" })
    }
  }
  const inconsistent = enforcedVersion && results.some((item) => !item.updatedVersion || item.updatedVersion !== enforcedVersion)
  if (inconsistent) {
    const error = new Error(`Pinned release ${enforcedVersion} installed inconsistent package versions: ${results.map((item) => item.updatedVersion).join(", ")}`)
    error.code = "INSTALLED_VERSION_MISMATCH"
    throw error
  }
  return {
    success: true,
    results,
    targetSpec,
    release: resolvedRelease,
    note: `已通过 DSH 内置包管理器安装固定版本 ${enforcedVersion || results[0]?.updatedVersion || "unknown"}。请完全退出并重启 DSH 后生效。`,
  }
}
