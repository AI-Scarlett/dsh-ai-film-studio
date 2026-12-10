import { execFile } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

export const PACKAGE_NAME = "dsh-ai-film-studio"
export const DEFAULT_UPDATE_REPO = "github:AI-Scarlett/dsh-ai-film-studio"

const REPO_SPEC_PATTERN = /^[A-Za-z0-9._:/@#-]{3,220}$/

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
  repoSpec = DEFAULT_UPDATE_REPO,
  dshHome,
  execFileImpl = execFile,
  exists = existsSync,
  readFile = readFileSync,
  env = process.env,
  resourcesPath = process.resourcesPath,
  execPath = process.execPath,
  platform = process.platform,
  timeoutMs = 90000,
} = {}) {
  const targetSpec = typeof repoSpec === "string" ? repoSpec.trim() : ""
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
  const activeDshHome = dshHome || resolveDshHome(env)
  const profiles = resolveDshProfiles({ dshHome: activeDshHome, exists, readFile })
  if (profiles.length === 0) {
    const error = new Error("未检测到 DSH 本地 Profile 目录（~/.dsh/profiles/desktop 或 web）")
    error.code = "DSH_PROFILE_MISSING"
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
  return {
    success: true,
    results,
    targetSpec,
    note: "已通过 DSH 内置包管理器成功更新至 GitHub 最新版本！请完全退出并重启 DSH（Cmd+R 仅刷新前端页面，宿主 AI/后端代码需重启 DSH 才会生效）。",
  }
}
