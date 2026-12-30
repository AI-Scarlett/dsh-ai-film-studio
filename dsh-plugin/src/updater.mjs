import { execFile } from "node:child_process"
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from "node:fs"
import { createHash, randomUUID } from "node:crypto"
import { homedir } from "node:os"
import { delimiter, join, win32 as win32Path } from "node:path"

export const PACKAGE_NAME = "dsh-ai-film-studio"
export const DEFAULT_UPDATE_REPO = "github:AI-Scarlett/dsh-ai-film-studio"
export const DEFAULT_UPDATE_API = "https://api.github.com/repos/AI-Scarlett/dsh-ai-film-studio/releases/latest"

const REPO_SPEC_PATTERN = /^[A-Za-z0-9._:/@#-]{3,220}$/
const UPDATE_PLAN_TTL_MS = 5 * 60 * 1000
const MAX_PROFILE_FILE_BYTES = 16 * 1024 * 1024

function sha256(value) {
  return createHash("sha256").update(value).digest("hex")
}

function updatePaths(dshHome) {
  const root = join(dshHome, "plugin-update-transactions")
  return { root, journal: join(root, "current.json"), lock: join(dshHome, "plugin-update-transaction.lock") }
}

function readUpdateJournal(dshHome) {
  const { journal, lock } = updatePaths(dshHome)
  if (existsSync(journal)) {
    try {
      const value = JSON.parse(readFileSync(journal, "utf8"))
      if (value?.schemaVersion === 1) return value
    } catch {
      throw Object.assign(new Error("插件更新记录损坏，已停止新的 Profile 修改。请在 DSH 插件管理器中重新安装原固定版本。"), { code: "UPDATE_JOURNAL_CORRUPT" })
    }
    throw Object.assign(new Error("插件更新记录版本无法识别，已停止新的 Profile 修改。请在 DSH 插件管理器中重新安装原固定版本。"), { code: "UPDATE_JOURNAL_CORRUPT" })
  }
  if (existsSync(lock)) {
    throw Object.assign(new Error("检测到中断的插件更新锁；为避免覆盖 Profile，请通过 DSH 插件管理器恢复原固定版本后再试。"), { code: "UPDATE_RECOVERY_REQUIRED" })
  }
  return null
}

function assertNoInterruptedUpdate(dshHome) {
  const journal = readUpdateJournal(dshHome)
  if (journal && ["queued", "running", "rolling-back", "recovery-required"].includes(journal.status)) {
    throw Object.assign(new Error("上次插件更新未完成，Profile 需要恢复；请通过 DSH 插件管理器安装更新前的固定版本后再重试。"), { code: "UPDATE_RECOVERY_REQUIRED" })
  }
}

function atomicWrite(path, content) {
  const temporary = `${path}.${randomUUID()}.tmp`
  writeFileSync(temporary, content, { encoding: "utf8", mode: 0o600, flag: "wx" })
  renameSync(temporary, path)
}

function atomicJson(path, value) {
  atomicWrite(path, `${JSON.stringify(value, null, 2)}\n`)
}

function readBoundedFile(path, exists, readFile) {
  if (!exists(path)) return { present: false, content: "", hash: null }
  const content = readFile(path, "utf8")
  if (Buffer.byteLength(content, "utf8") > MAX_PROFILE_FILE_BYTES) {
    throw Object.assign(new Error("Profile package metadata exceeds the safe update limit."), { code: "UPDATE_PROFILE_INVALID" })
  }
  return { present: true, content, hash: sha256(content) }
}

function currentInstalledVersion(profile, exists = existsSync, readFile = readFileSync) {
  const packagePath = join(profile.dir, "node_modules", PACKAGE_NAME, "package.json")
  if (!exists(packagePath)) return ""
  try {
    const parsed = JSON.parse(readFile(packagePath, "utf8"))
    return typeof parsed?.version === "string" ? parsed.version : ""
  } catch { return "" }
}

function inspectProfile(profile, { exists = existsSync, readFile = readFileSync } = {}) {
  const packagePath = join(profile.dir, "package.json")
  const lockPath = join(profile.dir, "pnpm-lock.yaml")
  const packageJson = readBoundedFile(packagePath, exists, readFile)
  const lock = readBoundedFile(lockPath, exists, readFile)
  if (!packageJson.present || !lock.present) {
    throw Object.assign(new Error(`[${profile.name}] Profile 缺少 package.json 或 pnpm-lock.yaml，已停止更新。`), { code: "UPDATE_PROFILE_INVALID" })
  }
  return {
    name: profile.name,
    dir: profile.dir,
    packagePath,
    lockPath,
    packageJson,
    lock,
    installedVersion: currentInstalledVersion(profile, exists, readFile),
  }
}

function updateTargetFromRepoSpec(repoSpec, fetchImpl, execFileImpl) {
  const spec = String(repoSpec || "").trim()
  if (!spec || !REPO_SPEC_PATTERN.test(spec) || !/(?:^|#)(?:[0-9a-f]{7,40}|v?\d+\.\d+\.\d+)$/.test(spec)) {
    throw Object.assign(new Error("更新源必须锁定固定 GitHub 标签或 commit。"), { code: "UNPINNED_REPO_SPEC" })
  }
  const parsed = parseGitHubRef(spec)
  if (!parsed) throw Object.assign(new Error("更新源必须是固定版本或 commit 的 GitHub 仓库。"), { code: "INVALID_REPO_SPEC" })
  const version = /^v?\d+\.\d+\.\d+$/.test(parsed.ref) ? parsed.ref.replace(/^v/, "") : ""
  return resolvePinnedCommit(spec, fetchImpl, execFileImpl).then((commit) => ({
    spec: `${parsed.owner === "AI-Scarlett" && parsed.repo === "dsh-ai-film-studio" ? DEFAULT_UPDATE_REPO : `github:${parsed.owner}/${parsed.repo}`}#${parsed.ref}`,
    tag: version ? (parsed.ref.startsWith("v") ? parsed.ref : `v${parsed.ref}`) : "",
    version,
    commit,
    latestRelease: null,
  }))
}

function parseGitHubRef(spec) {
  const normalized = String(spec || "").replace(/^github:/, "https://github.com/")
  const match = normalized.match(/(?:https?:\/\/github\.com\/)([^/]+)\/([^/#]+?)(?:\.git)?#([^#]+)$/i)
  return match ? { owner: match[1], repo: match[2], ref: match[3] } : null
}

function errorSummary(error) {
  const message = String(error?.message || error || "unknown error").replace(/\s+/gu, " ").slice(0, 240)
  const code = error?.cause?.code || error?.code
  return code && !message.includes(code) ? `${message} (${code})` : message
}

function resolveGitHubRepository(repo) {
  const normalized = String(repo || "").replace(/^github:/, "https://github.com/").replace(/\.git$/i, "")
  const match = normalized.match(/^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/i)
  if (!match) throw Object.assign(new Error("更新源必须是固定 GitHub 仓库。"), { code: "INVALID_REPO_SPEC" })
  return { owner: match[1], repo: match[2] }
}

async function resolveLatestReleaseFromRedirect({ fetchImpl, repo = DEFAULT_UPDATE_REPO }) {
  const { owner, repo: repository } = resolveGitHubRepository(repo)
  const latestUrl = `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/releases/latest`
  const response = await fetchImpl(latestUrl, {
    redirect: "follow",
    cache: "no-store",
    headers: { accept: "text/html", "user-agent": "dsh-ai-film-studio-updater" },
    signal: AbortSignal.timeout(30_000),
  })
  if (!response?.ok) throw Object.assign(new Error(`GitHub releases/latest lookup failed (${response?.status || "network"}).`), { code: "RELEASE_LOOKUP_FAILED" })
  let finalUrl
  try { finalUrl = new URL(response.url) } catch {
    throw Object.assign(new Error("GitHub releases/latest did not return its final redirect URL."), { code: "RELEASE_LOOKUP_FAILED" })
  }
  const pathParts = finalUrl.pathname.split("/").map((part) => decodeURIComponent(part))
  const tag = pathParts[5] || ""
  const matchesRepository = pathParts.length === 6
    && pathParts[1]?.toLowerCase() === owner.toLowerCase()
    && pathParts[2]?.toLowerCase() === repository.toLowerCase()
    && pathParts[3] === "releases"
    && pathParts[4] === "tag"
  if (finalUrl.origin !== "https://github.com" || !matchesRepository || !/^v?\d+\.\d+\.\d+$/.test(tag)) {
    throw Object.assign(new Error("GitHub releases/latest did not resolve to a fixed semantic-version tag."), { code: "INVALID_RELEASE_METADATA" })
  }
  return { tag_name: tag, draft: false, prerelease: false, html_url: finalUrl.href, published_at: "" }
}

/** Last-resort latest-tag lookup through git (works when api.github.com fetch is rate-limited/failing). */
function resolveLatestReleaseViaGit({ execFileImpl = execFile, repo = DEFAULT_UPDATE_REPO } = {}) {
  const { owner, repo: repository } = resolveGitHubRepository(repo)
  const repositoryUrl = `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}.git`
  return new Promise((resolve, reject) => {
    execFileImpl("git", ["ls-remote", "--tags", repositoryUrl], { timeout: 20000, maxBuffer: 4 * 1024 * 1024, windowsHide: true, shell: false }, (error, stdout) => {
      if (error) {
        reject(Object.assign(new Error(`git ls-remote --tags failed (${error.code || error.message || "unknown error"}).`), { code: "RELEASE_LOOKUP_FAILED", cause: error }))
        return
      }
      const tags = [...new Set(String(stdout || "").split(/\r?\n/u).map((line) => line.trim().match(/refs\/tags\/(v\d+\.\d+\.\d+)(?:\^\{\})?$/u)?.[1]).filter(Boolean))]
      if (!tags.length) {
        reject(Object.assign(new Error("git ls-remote returned no semantic-version tags."), { code: "RELEASE_LOOKUP_FAILED" }))
        return
      }
      const tag = tags.sort((a, b) => compareStableVersions(b.replace(/^v/u, ""), a.replace(/^v/u, "")))[0]
      resolve({
        tag_name: tag, draft: false, prerelease: false, assets: [],
        html_url: `https://github.com/${owner}/${repository}/releases/tag/${tag}`, published_at: "",
      })
    })
  })
}

function resolveGitTagCommit(parsed, execFileImpl = execFile) {
  const repositoryUrl = `https://github.com/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}.git`
  const tagRef = `refs/tags/${parsed.ref}`
  return new Promise((resolve, reject) => {
    execFileImpl("git", ["ls-remote", repositoryUrl, tagRef, `${tagRef}^{}`], {
      timeout: 20000,
      maxBuffer: 1024 * 1024,
      windowsHide: true,
      shell: false,
    }, (error, stdout) => {
      if (error) {
        reject(Object.assign(new Error(`git ls-remote failed (${error.code || error.message || "unknown error"}).`), { code: "GIT_REF_LOOKUP_FAILED", cause: error }))
        return
      }
      const refs = new Map(String(stdout || "").trim().split(/\r?\n/u).filter(Boolean).map((line) => {
        const [sha, ref] = line.trim().split(/\s+/u)
        return [ref, sha]
      }))
      const sha = refs.get(`${tagRef}^{}`) || refs.get(tagRef) || ""
      if (!/^[a-f0-9]{40}$/i.test(sha)) {
        reject(Object.assign(new Error(`git ls-remote did not return the fixed tag ${parsed.ref}.`), { code: "GIT_REF_LOOKUP_FAILED" }))
        return
      }
      resolve(sha.toLowerCase())
    })
  })
}

async function resolvePinnedCommit(spec, fetchImpl = globalThis.fetch, execFileImpl = execFile) {
  const parsed = parseGitHubRef(spec)
  if (!parsed) throw Object.assign(new Error("更新源必须是带固定版本标签或 commit 的 GitHub 仓库。"), { code: "INVALID_REPO_SPEC" })
  if (/^[0-9a-f]{40}$/i.test(parsed.ref)) return parsed.ref.toLowerCase()
  let apiError
  try {
    const url = `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/commits/${encodeURIComponent(parsed.ref)}`
    const response = await fetchImpl(url, { cache: "no-store", headers: { accept: "application/vnd.github+json", "user-agent": "dsh-ai-film-studio-updater" }, signal: AbortSignal.timeout(30_000) })
    if (!response?.ok) throw Object.assign(new Error(`GitHub commit lookup failed (${response?.status || "network"}).`), { code: "PINNED_COMMIT_LOOKUP_FAILED" })
    const payload = await response.json()
    const sha = String(payload?.sha || "").toLowerCase()
    if (!/^[0-9a-f]{40}$/.test(sha)) throw Object.assign(new Error(`GitHub did not return a valid commit SHA for ${parsed.ref}.`), { code: "PINNED_COMMIT_LOOKUP_FAILED" })
    return sha
  } catch (error) {
    apiError = error
  }
  if (/^v?\d+\.\d+\.\d+$/.test(parsed.ref)) {
    try { return await resolveGitTagCommit(parsed, execFileImpl) } catch (gitError) {
      throw Object.assign(new Error(`无法将固定标签 ${parsed.ref} 解析为 commit。GitHub API: ${errorSummary(apiError)}；git ls-remote: ${errorSummary(gitError)}。`), { code: "PINNED_COMMIT_LOOKUP_FAILED", cause: apiError })
    }
  }
  throw Object.assign(new Error(`无法将固定引用 ${parsed.ref} 解析为 commit。GitHub API: ${errorSummary(apiError)}。`), { code: "PINNED_COMMIT_LOOKUP_FAILED", cause: apiError })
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
  return { upToDate: compareStableVersions(version,currentVersion)===0, version, tag: pinnedTag, spec: `${repo}#${pinnedTag}` }
}

async function verifyReleaseArchive(release, version, fetchImpl) {
  const assets = Array.isArray(release?.assets) ? release.assets : null
  if (!assets || assets.length === 0) return { verified: false, reason: "legacy_release_without_asset_metadata" }
  const archiveName = `dsh-ai-film-studio-${version}.zip`
  const checksumName = `${archiveName}.sha256`
  const manifestName = "manifest.json"
  const findAsset = name => assets.find(asset => asset.name === name && Number(asset.size || 0) > 0)
  const archive = findAsset(archiveName)
  const checksum = findAsset(checksumName)
  const manifestAsset = findAsset(manifestName)
  if (!archive || !checksum || !manifestAsset) throw Object.assign(new Error("Release is missing its ZIP, SHA-256 file, or manifest asset."), { code: "RELEASE_ASSET_MISSING" })
  const getUrl = asset => {
    const url = new URL(asset.browser_download_url || "")
    if (url.protocol !== "https:" || !["github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com"].includes(url.hostname)) {
      throw Object.assign(new Error("Release asset URL is outside GitHub's HTTPS hosts."), { code: "RELEASE_ASSET_URL_INVALID" })
    }
    return url.toString()
  }
  const readAsset = async (asset, maxBytes) => {
    const response = await fetchImpl(getUrl(asset), { cache: "no-store", headers: { accept: "application/octet-stream", "user-agent": "dsh-ai-film-studio-updater" }, signal: AbortSignal.timeout(60_000) })
    if (!response?.ok) throw Object.assign(new Error(`Release asset download failed (${response?.status || "network"}).`), { code: "RELEASE_ASSET_DOWNLOAD_FAILED" })
    const data = Buffer.from(await response.arrayBuffer())
    if (data.length > maxBytes || Number(asset.size) !== data.length) throw Object.assign(new Error("Release asset size does not match GitHub metadata."), { code: "RELEASE_ASSET_SIZE_MISMATCH" })
    return data
  }
  const [zip, shaText, manifestText] = await Promise.all([
    readAsset(archive, 100 * 1024 * 1024),
    readAsset(checksum, 4096).then(bytes => bytes.toString("utf8")),
    readAsset(manifestAsset, 1024 * 1024).then(bytes => bytes.toString("utf8")),
  ])
  const actualHash = sha256(zip)
  const expectedSidecar = String(shaText).trim().match(/^([a-f0-9]{64})\s+([^\s]+)$/iu)
  let manifest
  try { manifest = JSON.parse(manifestText) } catch { throw Object.assign(new Error("Release manifest is invalid JSON."), { code: "RELEASE_MANIFEST_INVALID" }) }
  if (!expectedSidecar || expectedSidecar[1].toLowerCase() !== actualHash || expectedSidecar[2] !== archiveName
    || manifest?.distributionVersion !== version || manifest?.artifact?.file !== archiveName
    || manifest?.artifact?.sha256 !== actualHash || Number(manifest?.artifact?.bytes) !== zip.length) {
    throw Object.assign(new Error("Release ZIP hash does not match its checksum and manifest."), { code: "RELEASE_HASH_MISMATCH" })
  }
  return { verified: true, file: archiveName, bytes: zip.length, sha256: actualHash }
}

export async function resolveLatestUpdate({ fetchImpl = globalThis.fetch, execFileImpl = execFile, apiUrl = DEFAULT_UPDATE_API, currentVersion = readPluginVersion(), repo = DEFAULT_UPDATE_REPO } = {}) {
  if (typeof fetchImpl !== "function") throw Object.assign(new Error("Fetch is unavailable for release lookup."), { code: "RELEASE_LOOKUP_UNAVAILABLE" })
  let release
  let apiError
  try {
    const response = await fetchImpl(apiUrl, { cache: "no-store", headers: { accept: "application/vnd.github+json", "user-agent": "dsh-ai-film-studio-updater" }, signal: AbortSignal.timeout(30_000) })
    if (!response?.ok) throw Object.assign(new Error(`GitHub latest release lookup failed (${response?.status || "network"}).`), { code: "RELEASE_LOOKUP_FAILED" })
    release = await response.json()
  } catch (error) {
    apiError = error
    try {
      release = await resolveLatestReleaseFromRedirect({ fetchImpl, repo })
    } catch (fallbackError) {
      try {
        release = await resolveLatestReleaseViaGit({ execFileImpl, repo })
      } catch (gitError) {
        throw Object.assign(new Error(`GitHub latest release lookup failed: ${errorSummary(apiError)}; releases/latest fallback failed: ${errorSummary(fallbackError)}; git ls-remote fallback failed: ${errorSummary(gitError)}. You can install a fixed release through the DSH plugin manager.`), { code: "RELEASE_LOOKUP_FAILED", cause: apiError })
      }
    }
  }
  // GitHub's releases/latest HTML redirect can lag behind a brand-new release
  // (especially after an API 403 fallback). If the API failed, compare against
  // the git tag list; a newer stable tag always wins.
  let pinned = resolvePinnedUpdateSpec({ release, currentVersion, repo })
  if (apiError) {
    try {
      const gitLatest = await resolveLatestReleaseViaGit({ execFileImpl, repo })
      const gitVersion = String(gitLatest.tag_name || "").replace(/^v/u, "")
      if (compareStableVersions(gitVersion, pinned.version) > 0) {
        release = { ...release, tag_name: gitLatest.tag_name, html_url: gitLatest.html_url, assets: [] }
        pinned = resolvePinnedUpdateSpec({ release, currentVersion, repo })
      }
    } catch { /* best effort: keep the redirect result */ }
  }
  // The release archive/checksum is an optional supply-chain verification. Its
  // download can fail behind a firewall even when the tag lookup worked; that
  // must not block the plan (the official DSH plugin manager still owns the
  // install and its own package integrity checks).
  let artifact
  if (pinned.upToDate) return { ...pinned, commit: '', artifact:{verified:false,reason:'already_installed'}, available:false, htmlUrl:release.html_url || '', publishedAt:release.published_at || '' }
  try {
    artifact = await verifyReleaseArchive(release, pinned.version, fetchImpl)
  } catch (artifactError) {
    artifact = { verified: false, reason: "artifact_check_failed", message: errorSummary(artifactError) }
  }
  const commit = pinned.upToDate ? "" : await resolvePinnedCommit(pinned.spec, fetchImpl, execFileImpl)
  return { ...pinned, commit, artifact, available: true, htmlUrl: release.html_url || "", publishedAt: release.published_at || "" }
}

// The distribution root contains dsh-plugin/src, whereas the standalone
// distribution contains src. Never take a Host profile's version as ours.
export function readPluginVersion(packageUrl, moduleUrl = import.meta.url) {
  if (packageUrl === undefined) {
    const local = new URL("../package.json", moduleUrl)
    const candidates = local.pathname.endsWith("/dsh-plugin/package.json")
      ? [new URL("../../package.json", moduleUrl), local] : [local]
    for (const url of candidates) {
      try {
        const parsed = JSON.parse(readFileSync(url, "utf8"))
        if (parsed?.name === PACKAGE_NAME && typeof parsed.version === "string" && parsed.version) return parsed.version
      } catch { /* a root install does not carry the nested package manifest */ }
    }
    return ""
  }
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

export function resolveDshCli({
  dshHome = resolveDshHome(),
  env = process.env,
  resourcesPath = process.resourcesPath,
  exists = existsSync,
  platform = process.platform,
} = {}) {
  const executable = platform === "win32" ? "dsh.exe" : "dsh"
  const platformJoin = platform === "win32" ? win32Path.join : join
  const platformDelimiter = platform === "win32" ? ";" : delimiter
  const candidates = [
    typeof env?.DSH_CLI_BIN === "string" ? env.DSH_CLI_BIN.trim() : "",
    platformJoin(dshHome, "dsh-runtimes", "dsh-primary-runtime", "dependencies", "cli", "bin", executable),
    resourcesPath ? platformJoin(resourcesPath, "runtime", "cli", "bin", executable) : "",
    ...(platform === "darwin" ? ["/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh"] : []),
    env?.LOCALAPPDATA ? platformJoin(env.LOCALAPPDATA, "Programs", "DeepSeek Harness", "resources", "runtime", "cli", "bin", executable) : "",
    ...(typeof env?.PATH === "string" ? env.PATH.split(platformDelimiter).map((directory) => platformJoin(directory, executable)) : []),
  ].filter(Boolean)
  for (const candidate of candidates) if (exists(candidate)) return candidate
  return null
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
    for (const field of ["dependencies", "devDependencies", "optionalDependencies"]) {
      const deps = parsed?.[field] && typeof parsed[field] === "object" ? parsed[field] : {}
      if (Object.prototype.hasOwnProperty.call(deps, PACKAGE_NAME)) return true
    }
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
  return found.filter((profile) => profile.installed).map(({ name, dir }) => ({ name, dir }))
}

export async function createPluginUpdatePlan({
  repoSpec = "",
  dshHome,
  exists = existsSync,
  readFile = readFileSync,
  env = process.env,
  resourcesPath = process.resourcesPath,
  execPath = process.execPath,
  platform = process.platform,
  fetchImpl = globalThis.fetch,
  execFileImpl = execFile,
  currentVersion = readPluginVersion(),
  now = Date.now,
} = {}) {
  const activeDshHome = dshHome || resolveDshHome(env)
  assertNoInterruptedUpdate(activeDshHome)
  if (repoSpec && !/(?:^|#)(?:[0-9a-f]{7,40}|v?\d+\.\d+\.\d+)$/.test(String(repoSpec).trim())) {
    throw Object.assign(new Error("更新源必须锁定固定 GitHub 标签或 commit。"), { code: "UNPINNED_REPO_SPEC" })
  }
  if (repoSpec && !REPO_SPEC_PATTERN.test(String(repoSpec).trim())) {
    throw Object.assign(new Error("Invalid plugin repository specification."), { code: "INVALID_REPO_SPEC" })
  }
  const profiles = resolveDshProfiles({ dshHome: activeDshHome, exists, readFile })
  if (profiles.length === 0) {
    throw Object.assign(new Error("没有检测到已安装 DSH AI Film Studio 的 Profile。请先通过 DSH 插件管理器安装插件。"), { code: "DSH_PLUGIN_NOT_INSTALLED" })
  }
  const snapshots = profiles.map((profile) => inspectProfile(profile, { exists, readFile }))
  const installed = snapshots[0].installedVersion
  const sameVersion = version => version && snapshots.every(s => s.installedVersion === version)
  if (sameVersion(parseFilmStudioGitSource(repoSpec)?.version)) return currentPlan(installed)
  let target
  if (repoSpec) target = await updateTargetFromRepoSpec(repoSpec, fetchImpl, execFileImpl)
  else {
    const release = await resolveLatestUpdate({ fetchImpl, execFileImpl, currentVersion: installed })
    if (sameVersion(release.version)) return currentPlan(installed)
    target = {
      spec: release.spec,
      tag: release.tag,
      version: release.version,
      commit: release.commit || await resolvePinnedCommit(release.spec, fetchImpl, execFileImpl),
      latestRelease: release,
    }
  }
  for (const snapshot of snapshots) {
    if (!snapshot.installedVersion) {
      throw Object.assign(new Error(`[${snapshot.name}] 已配置插件但本地安装文件缺失，已停止更新。`), { code: "UPDATE_PACKAGE_MISSING" })
    }
    if (target.version && compareStableVersions(target.version, snapshot.installedVersion) !== 1) {
      throw Object.assign(new Error("存在同版或更高版本的 Profile，请通过官方插件管理器分别处理。"), {code:"INVALID_UPDATE_TARGET"})
    }
  }
  const id = randomUUID()
  const createdAt = now()
  return {
    id,
    createdAt,
    expiresAt: createdAt + UPDATE_PLAN_TTL_MS,
    dshHome: activeDshHome,
    target,
    snapshots,
    summary: {
      planId: id,
      currentVersion: installed,
      version: target.version || "fixed commit",
      tag: target.tag,
      commit: target.commit,
      targetSpec: target.spec,
      profiles: snapshots.map(({ name, installedVersion }) => ({ name, currentVersion: installedVersion })),
      expiresAt: createdAt + UPDATE_PLAN_TTL_MS,
    },
  }
}

function parseFilmStudioGitSource(value) {
  // Recognise only this repository root. No credentials, queries, subdirectories or decoded paths.
  const spec = String(value || '').trim()
  const match = spec.match(/^(?:github:|git@github\.com:|(?:git\+)?(?:https:\/\/|ssh:\/\/(?:git@)?)github\.com\/)(AI-Scarlett\/dsh-ai-film-studio)(?:\.git)?\/?#([^#]+)$/iu)
  if (!match) return null
  const parts = match[2].split('&')
  if (parts.length === 2 && parts.some(s => /^path:\/*$/u.test(s))) parts.splice(parts.findIndex(s => /^path:\/*$/u.test(s)), 1)
  if (parts.length !== 1) return null
  const ref = parts[0]
  if (/^v?\d+\.\d+\.\d+$/u.test(ref)) return { ref, version: ref.replace(/^v/u, ""), kind: "tag" }
  if (/^[a-f0-9]{40}$/iu.test(ref)) return { ref: ref.toLowerCase(), version: "", kind: "commit" }
  return null
}

function currentPlan(currentVersion, installation) {
  return { summary: { upToDate:true, currentVersion, ...(installation && {installation}) } }
}

function installationInfo(bundle, pluginManager) {
  const source = parseFilmStudioGitSource(bundle.source)
  const kind = source?.kind || (/^(?:file:|link:|portal:|[a-z]:[\\/]|[\\/])/iu.test(bundle.source || '') ? 'local' : bundle.update === 'registry' ? 'registry' : 'unknown')
  const update = ['git','registry'].includes(bundle.update) ? bundle.update : 'none'
  const blocked = bundle.readOnlyReason || bundle.removable !== true ? 'readonly'
    : typeof pluginManager.updateBundle !== 'function' ? 'unavailable'
    : kind !== 'commit' ? kind : update !== 'git' ? 'notGit' : ''
  // Never expose local paths or URL parameters to the browser.
  return {kind, ref:source?.ref || '', update, blocked, canUpdate:!blocked}
}

function compareStableVersions(left, right) {
  const parse = value => {
    const match=String(value || '').trim().match(/^v?(\d+)\.(\d+)(?:\.(\d+))?$/iu)
    return match ? [+match[1],+match[2],Number(match[3] || 0)] : null
  }
  const a = parse(left), b = parse(right)
  if (!a || !b) return null
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] > b[index] ? 1 : -1
  }
  return 0
}

async function readManagedFilmStudioBundle(pluginManager) {
  if (!pluginManager || typeof pluginManager.listBundles !== "function") {
    throw Object.assign(new Error("当前无法读取 DSH 插件管理器清单，请重新检查更新。"), { code: "DSH_PLUGIN_MANAGER_UNAVAILABLE" })
  }
  let bundles
  try { bundles = await pluginManager.listBundles({ names: [PACKAGE_NAME] }) } catch {
    throw Object.assign(new Error("无法读取当前 DSH Profile 的插件状态，请在 DSH 插件管理器中检查 Film Studio 安装。"), { code: "DSH_PLUGIN_STATE_UNAVAILABLE" })
  }
  const bundle = Array.isArray(bundles) ? bundles.find(item => item?.name === PACKAGE_NAME) : null
  if (!bundle?.installed || bundle.availability !== "profile" || bundle.official || !bundle.version) {
    throw Object.assign(new Error("当前 DSH Profile 中没有可更新的 Film Studio 安装，请先通过 DSH 插件管理器安装固定版本。"), { code: "DSH_PLUGIN_NOT_INSTALLED" })
  }
  return { bundle, installation:installationInfo(bundle,pluginManager) }
}

export async function createManagedPluginUpdatePlan({
  pluginManager,
  repoSpec = "",
  fetchImpl = globalThis.fetch,
  execFileImpl = execFile,
  now = Date.now,
} = {}) {
  // Older Hosts may not expose listBundles. Read only our package version; never
  // substitute a CLI, inspect other profiles or mutate files from a browser route.
  const { bundle, installation } = typeof pluginManager?.listBundles === 'function'
    ? await readManagedFilmStudioBundle(pluginManager)
    : {bundle:{version:readPluginVersion()},installation:{kind:'unknown',ref:'',update:'none',blocked:pluginManager?'noInventory':'managerMissing',canUpdate:false}}
  let target
  if (repoSpec) {
    const requested = parseGitHubRef(repoSpec)
    if (!requested || requested.owner.toLowerCase() !== "ai-scarlett" || requested.repo.toLowerCase() !== "dsh-ai-film-studio") {
      throw Object.assign(new Error("自动更新只允许使用 AI-Scarlett/dsh-ai-film-studio 的正式版本。"), { code: "UPDATE_SOURCE_MISMATCH" })
    }
    if (parseFilmStudioGitSource(repoSpec)?.version === bundle.version) return currentPlan(bundle.version,installation)
    target = await updateTargetFromRepoSpec(repoSpec, fetchImpl, execFileImpl)
    if (!target.version) {
      if (installation.kind === 'commit' && installation.ref === target.commit) return currentPlan(bundle.version,installation)
      const latest = await resolveLatestUpdate({fetchImpl, execFileImpl, currentVersion:''})
      if (latest.commit !== target.commit) throw Object.assign(new Error('配置的提交不是最新正式版，请核对更新来源。'),{code:'INVALID_UPDATE_TARGET'})
      target = {...target, version:latest.version, tag:latest.tag, latestRelease:latest}
    }
  } else {
    const release = await resolveLatestUpdate({ fetchImpl, execFileImpl, currentVersion: bundle.version })
    target = {
      spec: release.spec,
      tag: release.tag,
      version: release.version,
      commit: release.commit,
      latestRelease: release,
    }
  }
  const versionOrder = compareStableVersions(target.version, bundle.version)
  if (versionOrder === 0) return currentPlan(bundle.version,installation)
  if (versionOrder !== 1 || !/^[a-f0-9]{40}$/iu.test(target.commit || "")) {
    throw Object.assign(new Error("目标 Release 不是比当前安装更新的、带固定 commit 的正式版本。"), { code: "INVALID_UPDATE_TARGET" })
  }
  const installSpec = `${DEFAULT_UPDATE_REPO}#${target.commit}`
  if (!installation.canUpdate) return {summary:{manual:true,installation,currentVersion:bundle.version,version:target.version,targetSpec:installSpec}}
  const sourceCommit = installation.ref
  const id = randomUUID()
  const createdAt = now()
  const plan = {
    id,
    createdAt,
    expiresAt: createdAt + UPDATE_PLAN_TTL_MS,
    hostManaged: true,
    target: {
      ...target,
      commit: target.commit.toLowerCase(),
      installSpec,
      currentVersion: bundle.version,
      currentSource: bundle.source,
      currentSourceCommit: sourceCommit,
      currentEnabled: bundle.enabled === true,
      currentUpdate: bundle.update || "",
    },
  }
  plan.summary = {
    installation,
    planId: id,
    currentVersion: bundle.version,
    version: target.version,
    tag: target.tag,
    commit: plan.target.commit,
    targetSpec: installSpec,
    profiles: [{ name: "当前运行的 Profile", currentVersion: bundle.version }],
    expiresAt: plan.expiresAt,
  }
  return plan
}

function managedOperationError(result, fallback) {
  const raw = result?.error?.code || result?.packageResult?.kind
  const code = /^[a-z-]{1,60}$/u.test(raw || '') ? raw : 'operation-error'
  return Object.assign(new Error(`${fallback}（${code}）。请在 DSH 插件管理器查看安装结果。`), { code: "DSH_MANAGER_OPERATION_FAILED", managerCode: code })
}

function managedSuccess(change, expectedVersion) {
  return Boolean(change && ["applied", "restart-required"].includes(change.application)
    && (!change.version || change.version === expectedVersion))
}

const updatingManagers = new WeakSet()
export async function executeManagedPluginUpdate(options = {}) {
  const manager = options.pluginManager
  if (!manager || typeof manager.listBundles !== 'function') throw Object.assign(new Error('DSH 官方管理器不可用。'),{code:'DSH_PLUGIN_MANAGER_UNAVAILABLE'})
  if (updatingManagers.has(manager)) throw Object.assign(new Error('另一项插件更新正在运行。'),{code:'UPDATE_BUSY'})
  updatingManagers.add(manager)
  try { return await applyManagedUpdate(options) } finally { updatingManagers.delete(manager) }
}

async function applyManagedUpdate({
  plan,
  pluginManager,
  fetchImpl = globalThis.fetch,
  execFileImpl = execFile,
  now = Date.now,
} = {}) {
  if (!plan?.hostManaged || typeof plan.id !== "string" || plan.expiresAt <= now()) {
    throw Object.assign(new Error("插件更新计划已过期或无效，请重新检查并确认。"), { code: "UPDATE_PLAN_EXPIRED" })
  }
  const target = plan.target
  if (!target?.installSpec || target.installSpec !== `${DEFAULT_UPDATE_REPO}#${target.commit}` || !/^\d+\.\d+\.\d+$/u.test(target.version || "") || !/^[a-f0-9]{40}$/iu.test(target.commit || "")) {
    throw Object.assign(new Error("固定版本更新计划无效。"), { code: "INVALID_UPDATE_PLAN" })
  }
  const before = await readManagedFilmStudioBundle(pluginManager)
  if (compareStableVersions(before.bundle.version,target.version)===0) return currentPlan(target.version,before.installation).summary
  if (compareStableVersions(target.version,before.bundle.version)!==1) throw Object.assign(new Error('已安装版本高于目标或版本无法核实，已停止。'),{code:'UPDATE_PLAN_STALE'})
  if (target.latestRelease) {
    const latest = await resolveLatestUpdate({ fetchImpl, execFileImpl, currentVersion: "" })
    if (latest.tag !== target.tag || latest.version !== target.version || latest.commit !== target.commit) {
      throw Object.assign(new Error("GitHub 正式版在确认后发生变化，请重新检查并确认更新计划。"), { code: "UPDATE_PLAN_STALE" })
    }
  } else if (await resolvePinnedCommit(target.spec, fetchImpl, execFileImpl) !== target.commit) {
    throw Object.assign(new Error("固定 GitHub 引用已变化，请重新检查并确认更新计划。"), { code: "UPDATE_PLAN_STALE" })
  }
  const { bundle, installation } = await readManagedFilmStudioBundle(pluginManager)
  if (compareStableVersions(bundle.version,target.version)===0) return currentPlan(target.version,installation).summary
  if (plan.expiresAt <= now() || !installation.canUpdate || bundle.version !== target.currentVersion || bundle.source !== target.currentSource || (bundle.enabled === true) !== target.currentEnabled || (bundle.update || "") !== target.currentUpdate) {
    throw Object.assign(new Error("当前 Profile 的插件状态在确认后发生变化，请重新检查并确认。"), { code: "UPDATE_PLAN_STALE" })
  }
  if (installation.ref !== target.currentSourceCommit) {
    throw Object.assign(new Error("当前安装源在确认后发生变化，请重新检查并确认。"), { code: "UPDATE_PLAN_STALE" })
  }

  let result
  try {
    result = await pluginManager.updateBundle(PACKAGE_NAME, target.version, { spec: target.installSpec, requestId: plan.id })
  } catch { /* Operation may have reached the host. Never retry a mutation; inspect its outcome. */ }
  const after = await readManagedFilmStudioBundle(pluginManager).catch(() => null)
  const matches = (version,commit) => after?.bundle.version === version && after.installation.kind === 'commit'
    && after.installation.ref === commit && after.bundle.enabled === target.currentEnabled && !after.bundle.error
  const recovery = () => Object.assign(new Error(`无法核实安装或恢复结果，请先在 DSH 插件管理器检查版本和来源，勿重复提交。原版本 v${target.currentVersion}：${DEFAULT_UPDATE_REPO}#${target.currentSourceCommit}`),{code:'UPDATE_RECOVERY_REQUIRED'})
  if (!managedSuccess(result?.result, target.version) || result?.restore || result?.step !== 'install') {
    if (!matches(target.currentVersion,target.currentSourceCommit) || (result?.restore && !managedSuccess(result.restore,target.currentVersion))) throw recovery()
    throw managedOperationError(result?.result, result?.restore ? '更新失败，管理器已恢复原版本并核对提交号' : '更新未完成，仍为原版本')
  }
  if (!matches(target.version,target.commit)) throw recovery()
  return {
    success: true,
    targetSpec: target.installSpec,
    release: { version: target.version, tag: target.tag, htmlUrl: target.latestRelease?.htmlUrl || "" },
    results: [{
      profile: "当前运行的 Profile",
      updatedVersion: target.version,
      commit: target.commit,
      application: result.result.application,
      restartRequired: result.result.application === "restart-required",
    }],
    note: "更新通过 DSH 官方插件管理器应用到当前运行的 Profile。",
  }
}

function execPackageManager(execFileImpl, command, args, env, dshHome, timeoutMs, profileName, label) {
  return new Promise((resolve, reject) => {
    execFileImpl(command, args, {
      env: { ...env, DSH_HOME: dshHome },
      timeout: timeoutMs,
      shell: false,
    }, (err) => {
      if (err) reject(Object.assign(new Error(`[${profileName}] ${label} failed.`), { code: label === "rollback" ? "UPDATE_ROLLBACK_FAILED" : "UPDATE_INSTALL_FAILED" }))
      else resolve()
    })
  })
}

function writeProfileFile(path, file) {
  if (!file.present) {
    if (existsSync(path)) unlinkSync(path)
    return
  }
  atomicWrite(path, file.content)
}

function readProfileVersion(snapshot, exists, readFile) {
  return currentInstalledVersion({ name: snapshot.name, dir: snapshot.dir }, exists, readFile)
}

function makeJournal(plan, snapshots) {
  return {
    schemaVersion: 1,
    operationId: plan.id,
    status: "queued",
    createdAt: plan.createdAt,
    updatedAt: plan.createdAt,
    target: { version: plan.target.version, tag: plan.target.tag, commit: plan.target.commit },
    profiles: snapshots.map((snapshot) => ({
      name: snapshot.name,
      status: "queued",
      previousVersion: snapshot.installedVersion,
      packageJsonSha256: snapshot.packageJson.hash,
      lockSha256: snapshot.lock.hash,
      packageBackup: `${snapshot.name}-package.json.bak`,
      lockBackup: `${snapshot.name}-pnpm-lock.yaml.bak`,
    })),
  }
}

function persistJournal(path, journal) {
  journal.updatedAt = Date.now()
  atomicJson(path, journal)
}

function writeBackup(path, content) {
  writeFileSync(path, content, { encoding: "utf8", mode: 0o600, flag: "wx" })
}

async function rollbackProfiles({ journal, snapshots, backupDir, journalPath, cliPath, env, dshHome, execFileImpl, timeoutMs, exists, readFile }) {
  const failures = []
  journal.status = "rolling-back"
  persistJournal(journalPath, journal)
  for (const journalProfile of [...journal.profiles].reverse()) {
    if (!["running", "updated"].includes(journalProfile.status)) continue
    const snapshot = snapshots.find((item) => item.name === journalProfile.name)
    try {
      const packageBackup = join(backupDir, journalProfile.packageBackup)
      const lockBackup = join(backupDir, journalProfile.lockBackup)
      atomicWrite(snapshot.packagePath, readFileSync(packageBackup, "utf8"))
      atomicWrite(snapshot.lockPath, readFileSync(lockBackup, "utf8"))
      await execPackageManager(execFileImpl, cliPath, ["plugin", "--profile", snapshot.name, "install", "--frozen-lockfile"], env, dshHome, timeoutMs, snapshot.name, "rollback")
      const packageRestored = readBoundedFile(snapshot.packagePath, exists, readFile)
      const lockRestored = readBoundedFile(snapshot.lockPath, exists, readFile)
      const installedVersion = readProfileVersion(snapshot, exists, readFile)
      if (packageRestored.hash !== snapshot.packageJson.hash || lockRestored.hash !== snapshot.lock.hash || installedVersion !== snapshot.installedVersion) {
        throw Object.assign(new Error("rollback postcondition failed"), { code: "UPDATE_ROLLBACK_FAILED" })
      }
      journalProfile.status = "rolled-back"
      persistJournal(journalPath, journal)
    } catch {
      journalProfile.status = "recovery-required"
      failures.push(journalProfile.name)
      persistJournal(journalPath, journal)
    }
  }
  journal.status = failures.length ? "recovery-required" : "rolled-back"
  journal.recoveryProfiles = failures
  persistJournal(journalPath, journal)
  return failures
}

export async function executePluginUpdate({
  plan,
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
  now = Date.now,
} = {}) {
  const updatePlan = plan || await createPluginUpdatePlan({ repoSpec, dshHome, exists, readFile, env, resourcesPath, execPath, platform, fetchImpl, execFileImpl, currentVersion, now })
  if (updatePlan.summary?.upToDate) return updatePlan.summary
  const activeDshHome = dshHome || updatePlan.dshHome || resolveDshHome(env)
  if (!updatePlan || typeof updatePlan.id !== "string" || !Array.isArray(updatePlan.snapshots) || updatePlan.expiresAt <= now()) {
    throw Object.assign(new Error("插件更新计划已失效，请重新检查更新并确认。"), { code: "UPDATE_PLAN_EXPIRED" })
  }
  assertNoInterruptedUpdate(activeDshHome)
  const target = updatePlan.target
  if (!target || !target.spec || !/^[0-9a-f]{40}$/.test(target.commit || "")) {
    throw Object.assign(new Error("固定版本更新计划无效。"), { code: "INVALID_UPDATE_PLAN" })
  }
  if (target.latestRelease) {
    const latest = await resolveLatestUpdate({ fetchImpl, execFileImpl, currentVersion: "" })
    if (latest.tag !== target.tag || await resolvePinnedCommit(`${DEFAULT_UPDATE_REPO}#${target.tag}`, fetchImpl, execFileImpl) !== target.commit) {
      throw Object.assign(new Error("GitHub 正式版在确认后发生变化，请重新检查并确认更新计划。"), { code: "UPDATE_PLAN_STALE" })
    }
  } else if (await resolvePinnedCommit(target.spec, fetchImpl, execFileImpl) !== target.commit) {
    throw Object.assign(new Error("固定 GitHub 引用已变化，请重新检查更新计划。"), { code: "UPDATE_PLAN_STALE" })
  }
  const profiles = resolveDshProfiles({ dshHome: activeDshHome, exists, readFile })
  const currentSnapshots = profiles.map((profile) => inspectProfile(profile, { exists, readFile }))
  if (target.version && currentSnapshots.length && currentSnapshots.every(s=>s.installedVersion===target.version)) return currentPlan(target.version).summary
  if (target.version && currentSnapshots.some(s=>compareStableVersions(target.version,s.installedVersion)!==1)) throw Object.assign(new Error('部分 Profile 已为同版或更高版本，停止更新。'),{code:'UPDATE_PLAN_STALE'})
  const names = currentSnapshots.map((item) => item.name).sort()
  const plannedNames = updatePlan.snapshots.map((item) => item.name).sort()
  if (JSON.stringify(names) !== JSON.stringify(plannedNames)) {
    throw Object.assign(new Error("插件已安装的 Profile 集合在确认后发生变化，请重新检查更新计划。"), { code: "UPDATE_PLAN_STALE" })
  }
  for (const current of currentSnapshots) {
    const before = updatePlan.snapshots.find((item) => item.name === current.name)
    if (!before || current.packageJson.hash !== before.packageJson.hash || current.lock.hash !== before.lock.hash || current.installedVersion !== before.installedVersion) {
      throw Object.assign(new Error(`[${current.name}] Profile 在确认后发生变化，请重新检查更新计划。`), { code: "UPDATE_PLAN_STALE" })
    }
  }
  const cliPath = resolveDshCli({ dshHome: activeDshHome, env, resourcesPath, exists, platform })
  if (!cliPath) throw Object.assign(new Error("未找到 DSH 官方命令行，无法安全更新。请先修复 DSH 安装或 PATH 后重试。"), { code: "DSH_CLI_MISSING" })
  const { root, journal: journalPath, lock: lockPath } = updatePaths(activeDshHome)
  mkdirSync(root, { recursive: true, mode: 0o700 })
  let lockFd
  try {
    lockFd = openSync(lockPath, "wx", 0o600)
    writeFileSync(lockFd, JSON.stringify({ operationId: updatePlan.id, pid: process.pid, createdAt: now() }))
    fsyncSync(lockFd)
  } catch (error) {
    if (error?.code === "EEXIST") throw Object.assign(new Error("另一项插件更新正在运行，请稍后再试。"), { code: "UPDATE_BUSY" })
    throw error
  } finally {
    if (lockFd !== undefined) closeSync(lockFd)
  }
  const backupDir = join(root, updatePlan.id)
  const journal = makeJournal(updatePlan, currentSnapshots)
  const results = []
  let currentProfile = ""
  try {
    mkdirSync(backupDir, { recursive: false, mode: 0o700 })
    for (const snapshot of currentSnapshots) {
      writeBackup(join(backupDir, `${snapshot.name}-package.json.bak`), snapshot.packageJson.content)
      writeBackup(join(backupDir, `${snapshot.name}-pnpm-lock.yaml.bak`), snapshot.lock.content)
    }
    persistJournal(journalPath, journal)
    for (const snapshot of currentSnapshots) {
      currentProfile = snapshot.name
      const profileJournal = journal.profiles.find((item) => item.name === snapshot.name)
      profileJournal.status = "running"
      journal.status = "running"
      persistJournal(journalPath, journal)
      await execPackageManager(execFileImpl, cliPath, ["plugin", "--profile", snapshot.name, "add", target.spec], env, activeDshHome, timeoutMs, snapshot.name, "install")
      const updatedVersion = readProfileVersion(snapshot, exists, readFile)
      const installedCommit = exists(snapshot.lockPath) ? commitFromLock(readFile(snapshot.lockPath, "utf8")) : ""
      if (!updatedVersion || (target.version && updatedVersion !== target.version)) {
        throw Object.assign(new Error(`[${snapshot.name}] 安装后版本校验失败。`), { code: "INSTALLED_VERSION_MISMATCH" })
      }
      if (installedCommit !== target.commit) {
        throw Object.assign(new Error(`[${snapshot.name}] 安装后固定 commit 校验失败。`), { code: "INSTALLED_COMMIT_MISMATCH" })
      }
      // Health check: a profile is only successful after both installed version and fixed lockfile commit match.
      profileJournal.status = "updated"
      profileJournal.installedVersion = updatedVersion
      profileJournal.installedCommit = installedCommit
      persistJournal(journalPath, journal)
      results.push({ profile: snapshot.name, updatedVersion, commit: installedCommit })
    }
    journal.status = "succeeded"
    persistJournal(journalPath, journal)
    rmSync(backupDir, { recursive: true, force: true })
    return {
      success: true,
      results,
      targetSpec: target.spec,
      release: target.latestRelease,
      operationId: updatePlan.id,
      note: `已按固定版本 ${target.version || target.commit} 更新，并校验所有 Profile 的版本与 commit。请完全退出并重启 DSH 后生效。`,
    }
  } catch (error) {
    const originalCode = error?.code || "UPDATE_FAILED"
    const recoveryProfiles = await rollbackProfiles({ journal, snapshots: currentSnapshots, backupDir, journalPath, cliPath, env, dshHome: activeDshHome, execFileImpl, timeoutMs, exists, readFile })
    if (recoveryProfiles.length === 0) rmSync(backupDir, { recursive: true, force: true })
    if (recoveryProfiles.length) {
      throw Object.assign(new Error(`插件更新失败，Profile 自动回滚未完成：${recoveryProfiles.join(", ")}。请通过 DSH 插件管理器重新安装更新前固定版本。`), { code: "UPDATE_RECOVERY_REQUIRED", cause: originalCode })
    }
    throw Object.assign(new Error(`插件更新失败；已恢复 ${currentProfile || "受影响"} Profile 的原版本和锁文件。`), { code: originalCode })
  } finally {
    try { unlinkSync(lockPath) } catch { /* keep the journal as the recovery authority */ }
  }
}

export function publicUpdateTransactionStatus(dshHome = resolveDshHome()) {
  const journal = readUpdateJournal(dshHome)
  if (!journal) return { status: "idle" }
  return {
    operationId: journal.operationId,
    status: journal.status,
    target: journal.target,
    profiles: (journal.profiles || []).map(({ name, status, previousVersion, installedVersion }) => ({ name, status, previousVersion, installedVersion })),
    recoveryProfiles: journal.recoveryProfiles || [],
  }
}
