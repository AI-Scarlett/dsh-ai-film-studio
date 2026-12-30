#!/usr/bin/env node
import { spawnSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { testBatches } from "./test-batches.mjs"
import { cleanupDeferredTempDirs } from "./temp-cleanup.mjs"

const testDirectory = dirname(dirname(fileURLToPath(import.meta.url)))
const plugin = dirname(testDirectory)
const root = dirname(plugin)
const scope = process.argv[2]
if (process.argv.length > 3 || scope && !["--root", "--plugin"].includes(scope))
  throw new Error("Expected --root or --plugin")

// Preserve the no-argument command used by root-package release checks.
// The standalone npm command never loads a surrounding project's tests.
function nestedPlugin() {
  const file = join(root, "package.json")
  if (basename(plugin) !== "dsh-plugin" || !existsSync(file)) return false
  const pkg = JSON.parse(readFileSync(file, "utf8"))
  return pkg.name === "dsh-ai-film-studio" && pkg.exports?.["./client"] === "./dsh-plugin/src/client.js"
}
const full = scope === "--root" || (!scope && nestedPlugin())
const directories = full ? [testDirectory, join(root, "test")] : [testDirectory]
const files = directories.flatMap(dir => {
  const names = readdirSync(dir).filter(file => file.endsWith(".test.js")).sort()
  if (!names.length) throw new Error("Missing tests in " + dir)
  return names.map(file => join(dir, file))
})
console.log(`Running ${full ? "plugin and root integration" : "standalone plugin"} tests (${files.length} files)`)
for (const batch of testBatches(files)) {
  const tests = spawnSync(process.execPath, ["--test", ...batch], { stdio: "inherit" })
  cleanupDeferredTempDirs()
  if (tests.error) throw tests.error
  if (tests.status !== 0) process.exitCode = tests.status ?? 1
}
