import test from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { tmpdir } from "node:os"
import { join, win32 as win32Path } from "node:path"
import { createPluginUpdateFetchHandler } from '../src/proxy.mjs'
import { createClientTransport } from '../client-src/client-transport.mjs'

import {
  DEFAULT_UPDATE_REPO,
  createManagedPluginUpdatePlan,
  executeManagedPluginUpdate,
  createPluginUpdatePlan,
  resolvePinnedUpdateSpec,
  resolveLatestUpdate,
  executePluginUpdate,
  readPluginVersion,
  resolveDshCli,
  resolveDshPnpm,
  resolveDshProfiles,
} from "../src/updater.mjs"

const PINNED_SHA = "0123456789abcdef0123456789abcdef01234567"
const priorSHA = 'a'.repeat(40)
function managed(overrides={}) {
  const bundle={name:'dsh-ai-film-studio',installed:true,availability:'profile',official:false,removable:true,enabled:true,
    version:'0.12.0',source:`git+ssh://git@github.com/AI-Scarlett/dsh-ai-film-studio.git#${priorSHA}`,update:'git',...overrides}
  const calls=[]
  const pluginManager={async listBundles(){return [{...bundle}]},async updateBundle(name,version,opts){
    calls.push(opts); Object.assign(bundle,{version,source:opts.spec});return {step:'install',result:{version,application:'restart-required'}}
  }}
  return {bundle,calls,pluginManager,fetchImpl:updateFetch({tag_name:'v0.13.0'})}
}

test('same 0.13.0 has no target, modal or executable plan even on a tag or read-only profile',async()=>{
  for(const overrides of [{},{source:`${DEFAULT_UPDATE_REPO}#v0.13.0`,update:undefined},{source:'C:\\private\\local',removable:false}]) {
    const state=managed({...overrides,version:'0.13.0'})
    const handler=createPluginUpdateFetchHandler({...state,config:{}})
    const reply=await (await handler(new Request('https://localhost/update'))).json()
    assert.equal(reply.ok,true);assert.equal(reply.result.upToDate,true)
    for(const key of ['planId','version','commit','targetSpec','manual']) assert.ok(!(key in reply.result))
    assert.deepEqual(state.calls,[])
  }
  const old={ok:true,result:{planId:'legacy',version:'0.13.0',currentVersion:'0.13.0'}}
  const client=createClientTransport({fetchImpl:async()=>Response.json(old)})
  const checked=await client.apiCreateUpdatePlan('0.13.0')
  assert.equal(checked.upToDate,true);assert.equal(checked.planId,undefined);assert.equal(checked.version,undefined)
  for(const version of ['0.13','v0.13.0']) {
    const state=managed({version,source:'file:C:\\local'})
    const plan=await createManagedPluginUpdatePlan(state)
    assert.equal(plan.summary.upToDate,true);assert.equal(plan.id,undefined)
    assert.equal((await resolveLatestUpdate({...state,currentVersion:version})).available,false)
  }
})

test('tag, Windows local path, unsupported manager and invalid origins get precise read-only diagnostics',async()=>{
  for(const [source,update,reason] of [[`${DEFAULT_UPDATE_REPO}#v0.12.0`,undefined,'tag'],['file:C:\\private\\film',undefined,'local'],['C:\\private\\film',undefined,'local'],['\\\\server\\private\\film',undefined,'local'],[`${DEFAULT_UPDATE_REPO}#${priorSHA}`,undefined,'notGit'],[`${DEFAULT_UPDATE_REPO}#${priorSHA}&path:private`,'git','unknown'],[`${DEFAULT_UPDATE_REPO}#%FF`,'git','unknown'],['https://github.com/other/private#v0.12.0','git','unknown']]) {
    const state=managed({source,update})
    const plan=await createManagedPluginUpdatePlan(state)
    assert.equal(plan.id,undefined);assert.equal(plan.summary.manual,true);assert.equal(plan.summary.installation.blocked,reason)
    assert.equal(plan.summary.targetSpec,`${DEFAULT_UPDATE_REPO}#${PINNED_SHA}`)
    assert.doesNotMatch(JSON.stringify(plan),/private/);assert.deepEqual(state.calls,[])
  }
})

test('old managed plan sees newly installed target before dispatch; cannot replay',async()=>{
  const state=managed(), handler=createPluginUpdateFetchHandler({...state,config:{}})
  const get=await (await handler(new Request('https://localhost/update'))).json()
  assert.ok(get.result.planId)
  const post=()=>handler(new Request('https://localhost/update',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({confirm:true,planId:get.result.planId})}))
  Object.assign(state.bundle,{version:'0.13.0',source:DEFAULT_UPDATE_REPO+'#v0.13.0',update:undefined})
  const res=await (await post()).json();assert.equal(res.result.upToDate,true);assert.equal(res.result.targetSpec,undefined)
  assert.equal((await post()).status,409);assert.deepEqual(state.calls,[])
})

test('managed update verifies commit, version and manager restoration without retry',async()=>{
  for (const source of [`git+https://github.com/AI-Scarlett/dsh-ai-film-studio.git#${priorSHA}`,`git@github.com:AI-Scarlett/dsh-ai-film-studio.git#${priorSHA}`,`${DEFAULT_UPDATE_REPO}#${priorSHA}&path:/`]) {
    const state=managed({source}),plan=await createManagedPluginUpdatePlan(state)
    const result=await executeManagedPluginUpdate({...state,plan})
    assert.equal(result.success,true);assert.equal(result.results[0].restartRequired,true);assert.equal(state.calls.length,1)
  }
  for(const outcome of ['wrongCommit','restored','failedRestore','interrupted']) {
    const state=managed(),plan=await createManagedPluginUpdatePlan(state)
    state.pluginManager.updateBundle=async()=>{
      state.calls.push(outcome)
      if(outcome==='wrongCommit'){state.bundle.version='0.13.0';return {step:'install',result:{application:'applied'}}}
      if(outcome==='interrupted'){state.bundle.installed=false;throw new Error('private')}
      if(outcome==='failedRestore')state.bundle.installed=false
      return {step:'install',result:{application:'failed'},restore:{application:'applied'}}
    }
    await assert.rejects(()=>executeManagedPluginUpdate({...state,plan}),e=>e.code===(outcome==='restored'?'DSH_MANAGER_OPERATION_FAILED':'UPDATE_RECOVERY_REQUIRED') && !e.message.includes('private'))
    assert.equal(state.calls.length,1)
  }
})
const updateFetch = (release) => async (url) => ({
  ok: true,
  json: async () => String(url).includes("/commits/") ? { sha: PINNED_SHA } : release,
})

function prepareProfile(dir, name, version, spec = `${DEFAULT_UPDATE_REPO}#v${version}`) {
  const profile = join(dir, "profiles", name)
  const packageDir = join(profile, "node_modules", "dsh-ai-film-studio")
  mkdirSync(packageDir, { recursive: true })
  writeFileSync(join(profile, "package.json"), JSON.stringify({ dependencies: { "dsh-ai-film-studio": spec } }))
  writeFileSync(join(profile, "pnpm-lock.yaml"), `lockfileVersion: '9.0'\n# ${version}\n`)
  writeFileSync(join(packageDir, "package.json"), JSON.stringify({ version }))
  return { profile, packageDir }
}

function prepareDshCli(dir) {
  const cliName = process.platform === "win32" ? "dsh.exe" : "dsh"
  const cli = join(dir, "dsh-runtimes", "dsh-primary-runtime", "dependencies", "cli", "bin", cliName)
  mkdirSync(join(dir, "dsh-runtimes", "dsh-primary-runtime", "dependencies", "cli", "bin"), { recursive: true })
  writeFileSync(cli, "")
  return cli
}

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

test("resolveDshProfiles never adds the plugin to Profiles that do not already install it", () => {
  const dir = mkdtempSync(join(tmpdir(), "film-studio-profiles-fallback-"))
  try {
    const desktop = join(dir, "profiles", "desktop")
    const web = join(dir, "profiles", "web")
    mkdirSync(desktop, { recursive: true })
    mkdirSync(web, { recursive: true })
    writeFileSync(join(desktop, "package.json"), "{}")
    writeFileSync(join(web, "package.json"), "{}")
    const profiles = resolveDshProfiles({ dshHome: dir })
    assert.deepEqual(profiles, [])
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

test("resolveDshCli locates the official DSH CLI under DSH_HOME and app resources", () => {
  const dir = mkdtempSync(join(tmpdir(), "film-studio-cli-"))
  try {
    const bundled = prepareDshCli(dir)
    assert.equal(resolveDshCli({ dshHome: dir, env: {}, resourcesPath: "" }), bundled)
    const resources = join(dir, "app-resources")
    const appCli = join(resources, "runtime", "cli", "bin", process.platform === "win32" ? "dsh.exe" : "dsh")
    mkdirSync(join(resources, "runtime", "cli", "bin"), { recursive: true })
    writeFileSync(appCli, "")
    assert.equal(resolveDshCli({ dshHome: join(dir, "empty-home"), env: {}, resourcesPath: resources }), appCli)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test("resolveDshCli uses Windows executable names and native resource paths", () => {
  const localAppData = win32Path.join("C:\\Users\\producer", "AppData", "Local")
  const resources = win32Path.join("C:\\Program Files", "DeepSeek Harness", "resources")
  const expected = win32Path.join(resources, "runtime", "cli", "bin", "dsh.exe")
  assert.equal(resolveDshCli({
    dshHome: win32Path.join("C:\\Users\\producer", ".dsh"),
    env: { LOCALAPPDATA: localAppData, PATH: "C:\\Windows\\System32;C:\\Tools" },
    resourcesPath: resources,
    exists: (path) => path === expected,
    platform: "win32",
  }), expected)

  const localInstall = win32Path.join(localAppData, "Programs", "DeepSeek Harness", "resources", "runtime", "cli", "bin", "dsh.exe")
  assert.equal(resolveDshCli({
    dshHome: win32Path.join("C:\\Users\\producer", ".dsh"),
    env: { LOCALAPPDATA: localAppData },
    resourcesPath: "",
    exists: (path) => path === localInstall,
    platform: "win32",
  }), localInstall)
})

test("release resolver pins the latest stable tag and treats malformed metadata as blocked", async () => {
  const pinned = resolvePinnedUpdateSpec({ release: { tag_name: "v0.10.21", draft: false, prerelease: false }, currentVersion: "0.10.18" })
  assert.deepEqual(pinned, { upToDate: false, version: "0.10.21", tag: "v0.10.21", spec: `${DEFAULT_UPDATE_REPO}#v0.10.21` })
  const current = resolvePinnedUpdateSpec({ release: { tag_name: "v0.10.21", draft: false, prerelease: false }, currentVersion: "0.10.21" })
  assert.equal(current.upToDate, true)
  assert.throws(() => resolvePinnedUpdateSpec({ release: { tag_name: "main", draft: false } }), /invalid|prerelease/i)
  await assert.rejects(() => resolveLatestUpdate({
    fetchImpl: async () => ({ ok: false, status: 503 }),
    execFileImpl: (command, args, options, callback) => callback(Object.assign(new Error("git unavailable"), { code: "ENOENT" })),
  }), /lookup failed/)
  const latest = await resolveLatestUpdate({ currentVersion: "0.10.18", fetchImpl: updateFetch({ tag_name: "v0.10.21", draft: false, prerelease: false, html_url: "https://github.com/example/release" }) })
  assert.equal(latest.spec, `${DEFAULT_UPDATE_REPO}#v0.10.21`)
  assert.equal(latest.commit, PINNED_SHA)
})

test("latest release lookup falls back to the GitHub redirect and git tag when API fetch fails", async () => {
  const requests = []
  const fetchImpl = async (url) => {
    requests.push(String(url))
    if (new URL(url).hostname === "api.github.com") {
      throw Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("connection reset"), { code: "ECONNRESET" }) })
    }
    return {
      ok: true,
      status: 200,
      url: "https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/tag/v0.10.23",
      json: async () => ({}),
    }
  }
  const gitCalls = []
  const execFileImpl = (command, args, options, callback) => {
    gitCalls.push({ command, args, options })
    if (args.includes("--tags")) {
      callback(null, `${"f".repeat(40)}\trefs/tags/v0.10.22\n${"f".repeat(40)}\trefs/tags/v0.10.23\n`, "")
    } else {
      callback(null, `${"f".repeat(40)}\trefs/tags/v0.10.23\n${PINNED_SHA}\trefs/tags/v0.10.23^{}\n`, "")
    }
  }
  const result = await resolveLatestUpdate({ fetchImpl, execFileImpl, currentVersion: "0.10.22" })
  assert.equal(result.version, "0.10.23")
  assert.equal(result.tag, "v0.10.23")
  assert.equal(result.commit, PINNED_SHA)
  assert.equal(result.htmlUrl, "https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/tag/v0.10.23")
  assert.equal(requests.some((url) => url === "https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/latest"), true)
  assert.equal(gitCalls.length, 2)
  assert.ok(gitCalls.some((call) => call.args.includes("--tags")))
  const tagLookup = gitCalls.find((call) => !call.args.includes("--tags"))
  assert.equal(tagLookup.command, "git")
  assert.deepEqual(tagLookup.args, ["ls-remote", "https://github.com/AI-Scarlett/dsh-ai-film-studio.git", "refs/tags/v0.10.23", "refs/tags/v0.10.23^{}"])
  assert.equal(tagLookup.options.shell, false)
})

test("newer git tag beats a stale releases/latest redirect after API failure", async () => {
  const fetchImpl = async (url) => {
    if (new URL(url).hostname === "api.github.com") throw new TypeError("fetch failed")
    return { ok: true, status: 200, url: "https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/tag/v0.10.23", json: async () => ({}) }
  }
  const execFileImpl = (command, args, options, callback) => {
    if (args.includes("--tags")) callback(null, `${"a".repeat(40)}\trefs/tags/v0.10.23\n${"b".repeat(40)}\trefs/tags/v0.10.24\n`, "")
    else callback(null, `${PINNED_SHA}\trefs/tags/v0.10.24\n`, "")
  }
  const result = await resolveLatestUpdate({ fetchImpl, execFileImpl, currentVersion: "0.10.22" })
  assert.equal(result.version, "0.10.24")
  assert.equal(result.tag, "v0.10.24")
  assert.equal(result.commit, PINNED_SHA)
})

test("latest release lookup explains every failure path when API, redirect and git all fail", async () => {
  await assert.rejects(() => resolveLatestUpdate({
    currentVersion: "0.10.22",
    fetchImpl: async () => { throw Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("connection reset"), { code: "ECONNRESET" }) }) },
    execFileImpl: (command, args, options, callback) => callback(Object.assign(new Error("git denied"), { code: "EACCES" })),
  }), (error) => error.code === "RELEASE_LOOKUP_FAILED"
    && error.message.includes("ECONNRESET")
    && error.message.includes("releases/latest fallback failed")
    && error.message.includes("git ls-remote fallback failed")
    && error.message.includes("fixed release"))
})

test("latest release lookup falls back to git tags when both API and redirect fetch fail", async () => {
  const fetchImpl = async () => { throw new TypeError("fetch failed") }
  const execFileImpl = (command, args, options, callback) => {
    if (args.includes("--tags")) callback(null, `${"a".repeat(40)}\trefs/tags/v0.10.22\n${"a".repeat(40)}\trefs/tags/v0.10.23\n`, "")
    else callback(null, `${PINNED_SHA}\trefs/tags/v0.10.23\n`, "")
  }
  const result = await resolveLatestUpdate({ fetchImpl, execFileImpl, currentVersion: "0.10.22" })
  assert.equal(result.version, "0.10.23")
  assert.equal(result.tag, "v0.10.23")
  assert.equal(result.commit, PINNED_SHA)
})

test("release asset download failure does not block the update plan", async () => {
  const release = {
    tag_name: "v0.10.21", draft: false, prerelease: false,
    assets: [
      { name: "dsh-ai-film-studio-0.10.21.zip", size: 1, browser_download_url: "https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/download/v0.10.21/dsh-ai-film-studio-0.10.21.zip" },
      { name: "dsh-ai-film-studio-0.10.21.zip.sha256", size: 1, browser_download_url: "https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/download/v0.10.21/dsh-ai-film-studio-0.10.21.zip.sha256" },
      { name: "manifest.json", size: 1, browser_download_url: "https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/download/v0.10.21/manifest.json" },
    ],
  }
  const fetchImpl = async (url) => {
    if (String(url).includes("/commits/")) return { ok: true, json: async () => ({ sha: PINNED_SHA }) }
    if (String(url).includes("/releases/download/")) throw new TypeError("fetch failed")
    return { ok: true, json: async () => release }
  }
  const result = await resolveLatestUpdate({ currentVersion: "0.10.18", fetchImpl })
  assert.equal(result.available, true)
  assert.equal(result.artifact.verified, false)
  assert.equal(result.artifact.reason, "artifact_check_failed")
})

test("executePluginUpdate pins and installs the latest stable release", async () => {
  const dir = mkdtempSync(join(tmpdir(), "film-studio-update-"))
  try {
    const desktop = join(dir, "profiles", "desktop")
    const { packageDir: pkgDir } = prepareProfile(dir, "desktop", "0.10.19", `${DEFAULT_UPDATE_REPO}#v0.10.17`)
    const cliBin = prepareDshCli(dir)
    const calls = []
    const result = await executePluginUpdate({
      currentVersion: "0.10.19",
      fetchImpl: updateFetch({ tag_name: "v0.10.21", draft: false, prerelease: false }),
      dshHome: dir,
      env: {},
      resourcesPath: "",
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
    assert.equal(calls[0].command, cliBin)
    assert.deepEqual(calls[0].args, ["plugin", "--profile", "desktop", "add", `${DEFAULT_UPDATE_REPO}#v0.10.21`])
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

test("legacy same-version installs are not rewritten even when floating", async () => {
  const dir = mkdtempSync(join(tmpdir(), "film-studio-legacy-update-"))
  try {
    prepareProfile(dir, "desktop", "0.10.21", DEFAULT_UPDATE_REPO)
    const calls = []
    const result = await executePluginUpdate({
      dshHome: dir,
      currentVersion: "0.10.21",
      fetchImpl: updateFetch({ tag_name: "v0.10.21", draft: false, prerelease: false }),
      env: {},
      resourcesPath: "",
      execFileImpl: () => { calls.push('unexpected'); throw new Error('unexpected write') },
    })
    assert.deepEqual(calls, [])
    assert.deepEqual(result,{upToDate:true,currentVersion:'0.10.21'})
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test("executePluginUpdate rejects invalid repo specs and missing profiles", async () => {
  const emptyDir = mkdtempSync(join(tmpdir(), "film-studio-empty-"))
  try {
    await assert.rejects(() => executePluginUpdate({ repoSpec: "bad spec with spaces", dshHome: emptyDir }), /固定 GitHub 标签或 commit|Invalid plugin repository/)
    await assert.rejects(() => executePluginUpdate({ repoSpec: DEFAULT_UPDATE_REPO, dshHome: emptyDir }), /固定 GitHub 标签或 commit/)
    await assert.rejects(() => executePluginUpdate({ repoSpec: `${DEFAULT_UPDATE_REPO}#v0.10.17`, dshHome: emptyDir }), (error) => error.code === "DSH_PLUGIN_NOT_INSTALLED")
  } finally {
    rmSync(emptyDir, { recursive: true, force: true })
  }
})

test("update plans bind the fixed release, installed Profiles, and file preconditions", async () => {
  const dir = mkdtempSync(join(tmpdir(), "film-studio-update-plan-"))
  try {
    prepareProfile(dir, "web", "0.10.21", `${DEFAULT_UPDATE_REPO}#v0.10.21`)
    const plan = await createPluginUpdatePlan({
      dshHome: dir,
      currentVersion: "0.10.22",
      fetchImpl: updateFetch({ tag_name: "v0.10.22", draft: false, prerelease: false }),
    })
    assert.equal(plan.summary.version, "0.10.22")
    assert.equal(plan.summary.tag, "v0.10.22")
    assert.equal(plan.summary.commit, PINNED_SHA)
    assert.deepEqual(plan.summary.profiles, [{ name: "web", currentVersion: "0.10.21" }])
    assert.match(plan.snapshots[0].packageJson.hash, /^[a-f0-9]{64}$/)
    assert.match(plan.snapshots[0].lock.hash, /^[a-f0-9]{64}$/)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test("a changed Profile invalidates its plan before the package manager runs", async () => {
  const dir = mkdtempSync(join(tmpdir(), "film-studio-stale-plan-"))
  try {
    const { profile } = prepareProfile(dir, "web", "0.10.21")
    prepareDshCli(dir)
    const plan = await createPluginUpdatePlan({ dshHome: dir, currentVersion: "0.10.21", fetchImpl: updateFetch({ tag_name: "v0.10.22", draft: false, prerelease: false }) })
    writeFileSync(join(profile, "pnpm-lock.yaml"), "concurrent package-manager change\n")
    let calls = 0
    await assert.rejects(() => executePluginUpdate({ plan, dshHome: dir, fetchImpl: updateFetch({ tag_name: "v0.10.22", draft: false, prerelease: false }), execFileImpl: (...args) => { calls += 1; args.at(-1)(null, "", "") } }), (error) => error.code === "UPDATE_PLAN_STALE")
    assert.equal(calls, 0)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test("a failed update rolls changed Profile files and installed package back", async () => {
  const dir = mkdtempSync(join(tmpdir(), "film-studio-update-rollback-"))
  try {
    const { profile, packageDir } = prepareProfile(dir, "web", "0.10.21")
    prepareDshCli(dir)
    const originalManifest = readFileSync(join(profile, "package.json"), "utf8")
    const originalLock = readFileSync(join(profile, "pnpm-lock.yaml"), "utf8")
    const plan = await createPluginUpdatePlan({ dshHome: dir, currentVersion: "0.10.21", fetchImpl: updateFetch({ tag_name: "v0.10.22", draft: false, prerelease: false }) })
    await assert.rejects(() => executePluginUpdate({
      plan, dshHome: dir, fetchImpl: updateFetch({ tag_name: "v0.10.22", draft: false, prerelease: false }),
      env: {}, resourcesPath: "", execFileImpl: (_command, args, _opts, callback) => {
        if (args.includes("add")) {
          writeFileSync(join(packageDir, "package.json"), JSON.stringify({ version: "0.10.22" }))
          writeFileSync(join(profile, "pnpm-lock.yaml"), `dsh-ai-film-studio@https://codeload.github.com/AI-Scarlett/dsh-ai-film-studio/tar.gz/${PINNED_SHA}:\n`)
          callback(new Error("simulated package-manager failure"), "", "private output must not escape")
        } else {
          writeFileSync(join(packageDir, "package.json"), JSON.stringify({ version: "0.10.21" }))
          callback(null, "restored", "")
        }
      },
    }), (error) => error.code === "UPDATE_INSTALL_FAILED" && /已恢复/.test(error.message))
    assert.equal(readFileSync(join(profile, "package.json"), "utf8"), originalManifest)
    assert.equal(readFileSync(join(profile, "pnpm-lock.yaml"), "utf8"), originalLock)
    assert.equal(JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8")).version, "0.10.21")
    const journal = JSON.parse(readFileSync(join(dir, "plugin-update-transactions", "current.json"), "utf8"))
    assert.equal(journal.status, "rolled-back")
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test("failed rollback records recovery-required and blocks another update", async () => {
  const dir = mkdtempSync(join(tmpdir(), "film-studio-update-recovery-"))
  try {
    const { profile, packageDir } = prepareProfile(dir, "web", "0.10.21")
    prepareDshCli(dir)
    const plan = await createPluginUpdatePlan({ dshHome: dir, currentVersion: "0.10.21", fetchImpl: updateFetch({ tag_name: "v0.10.22", draft: false, prerelease: false }) })
    await assert.rejects(() => executePluginUpdate({
      plan, dshHome: dir, fetchImpl: updateFetch({ tag_name: "v0.10.22", draft: false, prerelease: false }), env: {}, resourcesPath: "",
      execFileImpl: (_command, args, _opts, callback) => {
        if (args.includes("add")) {
          writeFileSync(join(packageDir, "package.json"), JSON.stringify({ version: "0.10.22" }))
          writeFileSync(join(profile, "pnpm-lock.yaml"), "wrong pinned commit\n")
          callback(null, "", "")
        } else callback(new Error("rollback fault"), "", "")
      },
    }), (error) => error.code === "UPDATE_RECOVERY_REQUIRED")
    const journal = JSON.parse(readFileSync(join(dir, "plugin-update-transactions", "current.json"), "utf8"))
    assert.equal(journal.status, "recovery-required")
    await assert.rejects(() => createPluginUpdatePlan({ dshHome: dir, currentVersion: "0.10.21", fetchImpl: updateFetch({ tag_name: "v0.10.22", draft: false, prerelease: false }) }), (error) => error.code === "UPDATE_RECOVERY_REQUIRED")
  } finally { rmSync(dir, { recursive: true, force: true }) }
})


test('checks discover late manager, distinguish unavailable inventory and respect Git capabilities',async()=>{
  let current
  const handler=createPluginUpdateFetchHandler({getPluginManager:()=>current,fetchImpl:updateFetch({tag_name:'v9.0.0'})})
  const check=async()=> (await (await handler(new Request('https://localhost/update'))).json()).result
  assert.equal((await check()).installation.blocked,'managerMissing')
  current={}
  assert.equal((await check()).installation.blocked,'noInventory')
  const state=managed({source:DEFAULT_UPDATE_REPO+'#'+priorSHA,update:undefined})
  current={listBundles:state.pluginManager.listBundles}
  assert.equal((await check()).installation.blocked,'unavailable')
  current=state.pluginManager
  const manual=await check()
  assert.equal(manual.installation.kind,'commit')
  assert.equal(manual.installation.blocked,'notGit')
  assert.equal(manual.planId,undefined)
  state.bundle.update='git'
  assert.ok((await check()).planId)
  assert.deepEqual(state.calls,[])
})

test('confirmation rechecks replacement manager and never dispatches to a stale manager',async()=>{
  const state=managed(),replacement=managed({removable:false})
  let current=state.pluginManager
  const handler=createPluginUpdateFetchHandler({fetchImpl:state.fetchImpl,getPluginManager:()=>current})
  const {result}=await (await handler(new Request('https://localhost/update'))).json()
  current=replacement.pluginManager
  const post=()=>handler(new Request('https://localhost/update',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({confirm:true,planId:result.planId})}))
  assert.equal((await (await post()).json()).error.code,'UPDATE_PLAN_STALE')
  assert.equal((await post()).status,409)
  assert.deepEqual([...state.calls,...replacement.calls],[])
})

test("version lookup isolates the standalone plugin from its enclosing Host", t => {
  const dir = mkdtempSync(join(tmpdir(), "film-package-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const set = (folder,name,version) => {
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder,"package.json"),JSON.stringify({name,version}))
  }
  const own = "dsh-ai-film-studio"
  const plugin = join(dir,"dsh-plugin")
  const url = pathToFileURL(join(plugin,"src","updater.mjs"))
  set(dir,"host-profile","99.0.0")
  assert.equal(readPluginVersion(undefined,url),"")
  set(plugin,own,"1.2.3")
  assert.equal(readPluginVersion(undefined,url),"1.2.3")
  set(dir,own,"1.2.4")
  assert.equal(readPluginVersion(undefined,url),"1.2.4")
  rmSync(join(plugin,"package.json"))
  assert.equal(readPluginVersion(undefined,url),"1.2.4")
  const standalone = join(dir,"package")
  set(standalone,own,"1.2.5")
  assert.equal(readPluginVersion(undefined,pathToFileURL(join(standalone,"src","updater.mjs"))),"1.2.5")
})
