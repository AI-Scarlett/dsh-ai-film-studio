import test from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  DEFAULT_UPDATE_REPO,
  resolvePinnedUpdateSpec,
  resolveLatestUpdate,
  executePluginUpdate,
  readPluginVersion,
  resolveDshPnpm,
  resolveDshProfiles,
} from "../src/updater.mjs"

const PINNED_SHA = "0123456789abcdef0123456789abcdef01234567"
const updateFetch = (release) => async (url) => ({
  ok: true,
  json: async () => String(url).includes("/commits/") ? { sha: PINNED_SHA } : release,
})

test("readPluginVersion reads the root package version and handles missing files", () => {
  const version = readPluginVersion()
  assert.match(version, /^\d+\.\d+\.\d+$/)
  assert.equal(readPluginVersion(new URL("file:///nonexistent/package.json")), "")
})

test("resolveDshProfiles targets profiles that install dsh-ai-film-studio", () => {
  const dir = mkdtempSync(join(tmpdir(), "film-studio-profiles-"))
  try {
    const desktop = join(dir, "profiles", "desktop")
    const web = join(dir, "profiles", "web")
    mkdirSync(desktop, { recursive: true })
    mkdirSync(web, { recursive: true })
    writeFileSync(join(desktop, "package.json"), JSON.stringify({
      dependencies: { "dsh-ai-film-studio": "github:AI-Scarlett/dsh-ai-film-studio" },
    }))
    writeFileSync(join(web, "package.json"), JSON.stringify({
      dependencies: { "dsh-x-bot-ops-console": "github:AI-Scarlett/x-bot-ops-console" },
    }))
    const profiles = resolveDshProfiles({ dshHome: dir })
    assert.deepEqual(profiles, [{ name: "desktop", dir: desktop }])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("resolveDshProfiles falls back to all existing profiles when none explicitly list the plugin", () => {
  const dir = mkdtempSync(join(tmpdir(), "film-studio-profiles-fallback-"))
  try {
    const desktop = join(dir, "profiles", "desktop")
    const web = join(dir, "profiles", "web")
    mkdirSync(desktop, { recursive: true })
    mkdirSync(web, { recursive: true })
    writeFileSync(join(desktop, "package.json"), "{}")
    writeFileSync(join(web, "package.json"), "{}")
    const profiles = resolveDshProfiles({ dshHome: dir })
    assert.deepEqual(profiles, [
      { name: "desktop", dir: desktop },
      { name: "web", dir: web },
    ])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("resolveDshPnpm locates the bundled pnpm script under DSH_HOME", () => {
  const dir = mkdtempSync(join(tmpdir(), "film-studio-pnpm-"))
  try {
    const pnpmMjs = join(dir, "dsh-runtimes", "dsh-primary-runtime", "dependencies", "pnpm", "bin", "pnpm.mjs")
    mkdirSync(join(dir, "dsh-runtimes", "dsh-primary-runtime", "dependencies", "pnpm", "bin"), { recursive: true })
    writeFileSync(pnpmMjs, "")
    assert.equal(resolveDshPnpm({ dshHome: dir, env: {}, resourcesPath: "" }), pnpmMjs)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("release resolver pins the latest stable tag and treats malformed metadata as blocked", async () => {
  const pinned = resolvePinnedUpdateSpec({ release: { tag_name: "v0.10.21", draft: false, prerelease: false }, currentVersion: "0.10.18" })
  assert.deepEqual(pinned, { upToDate: false, version: "0.10.21", tag: "v0.10.21", spec: `${DEFAULT_UPDATE_REPO}#v0.10.21` })
  const current = resolvePinnedUpdateSpec({ release: { tag_name: "v0.10.21", draft: false, prerelease: false }, currentVersion: "0.10.21" })
  assert.equal(current.upToDate, true)
  assert.throws(() => resolvePinnedUpdateSpec({ release: { tag_name: "main", draft: false } }), /invalid|prerelease/i)
  await assert.rejects(() => resolveLatestUpdate({ fetchImpl: async () => ({ ok: false, status: 503 }) }), /lookup failed/)
  const latest = await resolveLatestUpdate({ currentVersion: "0.10.18", fetchImpl: updateFetch({ tag_name: "v0.10.21", draft: false, prerelease: false, html_url: "https://github.com/example/release" }) })
  assert.equal(latest.spec, `${DEFAULT_UPDATE_REPO}#v0.10.21`)
  assert.equal(latest.commit, PINNED_SHA)
})

test("executePluginUpdate pins and installs the latest stable release", async () => {
  const dir = mkdtempSync(join(tmpdir(), "film-studio-update-"))
  try {
    const desktop = join(dir, "profiles", "desktop")
    const pkgDir = join(desktop, "node_modules", "dsh-ai-film-studio")
    const pnpmBin = join(dir, "dsh-runtimes", "dsh-primary-runtime", "dependencies", "pnpm", "bin", "pnpm.mjs")
    const nodeBin = join(dir, "dsh-runtimes", "dsh-primary-runtime", "dependencies", "node", "bin", "node")
    mkdirSync(pkgDir, { recursive: true })
    mkdirSync(join(dir, "dsh-runtimes", "dsh-primary-runtime", "dependencies", "pnpm", "bin"), { recursive: true })
    mkdirSync(join(dir, "dsh-runtimes", "dsh-primary-runtime", "dependencies", "node", "bin"), { recursive: true })
    writeFileSync(pnpmBin, "")
    writeFileSync(nodeBin, "")
    writeFileSync(join(desktop, "package.json"), JSON.stringify({
      dependencies: { "dsh-ai-film-studio": `${DEFAULT_UPDATE_REPO}#v0.10.17` },
    }))

    const calls = []
    const result = await executePluginUpdate({
      currentVersion: "0.10.19",
      fetchImpl: updateFetch({ tag_name: "v0.10.21", draft: false, prerelease: false }),
      dshHome: dir,
      env: {},
      resourcesPath: "",
      platform: "darwin",
      execFileImpl: (command, args, opts, cb) => {
        calls.push({ command, args, opts })
        writeFileSync(join(pkgDir, "package.json"), JSON.stringify({ version: "0.10.21" }))
        writeFileSync(
          join(desktop, "pnpm-lock.yaml"),
          `dsh-ai-film-studio@https://codeload.github.com/AI-Scarlett/dsh-ai-film-studio/tar.gz/${PINNED_SHA}:\n`,
        )
        cb(null, "Done in 1.2s", "")
      },
    })

    assert.equal(calls.length, 1)
    assert.equal(calls[0].command, nodeBin)
    assert.deepEqual(calls[0].args, [pnpmBin, "--dir", desktop, "add", `${DEFAULT_UPDATE_REPO}#v0.10.21`])
    assert.equal(result.success, true)
    assert.equal(result.targetSpec, `${DEFAULT_UPDATE_REPO}#v0.10.21`)
    assert.equal(result.release.version, "0.10.21")
    assert.equal(result.results[0].profile, "desktop")
    assert.equal(result.results[0].updatedVersion, "0.10.21")
    assert.equal(result.results[0].commit, PINNED_SHA)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("default auto-update repairs a floating legacy Profile spec even when the release package version is already current", async () => {
  const dir = mkdtempSync(join(tmpdir(), "film-studio-legacy-update-"))
  try {
    const desktop = join(dir, "profiles", "desktop")
    const packageDir = join(desktop, "node_modules", "dsh-ai-film-studio")
    const pnpmBin = join(dir, "dsh-runtimes", "dsh-primary-runtime", "dependencies", "pnpm", "bin", "pnpm.mjs")
    const nodeBin = join(dir, "dsh-runtimes", "dsh-primary-runtime", "dependencies", "node", "bin", "node")
    mkdirSync(packageDir, { recursive: true })
    mkdirSync(join(dir, "dsh-runtimes", "dsh-primary-runtime", "dependencies", "pnpm", "bin"), { recursive: true })
    mkdirSync(join(dir, "dsh-runtimes", "dsh-primary-runtime", "dependencies", "node", "bin"), { recursive: true })
    writeFileSync(pnpmBin, "")
    writeFileSync(nodeBin, "")
    writeFileSync(join(desktop, "package.json"), JSON.stringify({ dependencies: { ["dsh-ai-film-studio"]: DEFAULT_UPDATE_REPO } }))
    const calls = []
    const result = await executePluginUpdate({
      dshHome: dir,
      currentVersion: "0.10.21",
      fetchImpl: updateFetch({ tag_name: "v0.10.21", draft: false, prerelease: false }),
      env: {},
      resourcesPath: "",
      execFileImpl: (command, args, _opts, callback) => {
        calls.push({ command, args })
        writeFileSync(join(packageDir, "package.json"), JSON.stringify({ version: "0.10.21" }))
        writeFileSync(join(desktop, "pnpm-lock.yaml"), `dsh-ai-film-studio@https://codeload.github.com/AI-Scarlett/dsh-ai-film-studio/tar.gz/${PINNED_SHA}:\n`)
        callback(null, "Done", "")
      },
    })
    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0].args, [pnpmBin, "--dir", desktop, "add", `${DEFAULT_UPDATE_REPO}#v0.10.21`])
    assert.equal(result.success, true)
    assert.equal(result.release.version, "0.10.21")
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test("executePluginUpdate rejects invalid repo specs and missing profiles", async () => {
  const emptyDir = mkdtempSync(join(tmpdir(), "film-studio-empty-"))
  try {
    await assert.rejects(() => executePluginUpdate({ repoSpec: "bad spec with spaces", dshHome: emptyDir }), /锁定 commit|Invalid plugin repository/)
    await assert.rejects(() => executePluginUpdate({ repoSpec: DEFAULT_UPDATE_REPO, dshHome: emptyDir }), /锁定 commit/)
    await assert.rejects(() => executePluginUpdate({ repoSpec: `${DEFAULT_UPDATE_REPO}#v0.10.17`, dshHome: emptyDir }), /未检测到 DSH 本地 Profile/)
  } finally {
    rmSync(emptyDir, { recursive: true, force: true })
  }
})
