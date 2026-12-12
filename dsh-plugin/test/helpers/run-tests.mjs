#!/usr/bin/env node
import { spawnSync } from "node:child_process"
import { readdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { cleanupDeferredTempDirs } from "./temp-cleanup.mjs"

const testDirectory = dirname(dirname(fileURLToPath(import.meta.url)))
const files = readdirSync(testDirectory).filter((file) => file.endsWith(".test.js")).sort().map((file) => join(testDirectory, file))
const tests = spawnSync(process.execPath, ["--test", ...files], { stdio: "inherit" })
cleanupDeferredTempDirs()
if (tests.error) throw tests.error
process.exit(tests.status || 0)
