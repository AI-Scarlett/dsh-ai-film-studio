#!/usr/bin/env node
import { spawnSync } from "node:child_process"

const build = spawnSync(process.execPath, ["scripts/build-client.mjs"], { stdio: "inherit" })
if (build.status !== 0) process.exit(build.status || 1)

const tests = spawnSync(process.execPath, ["dsh-plugin/test/helpers/run-tests.mjs"], { stdio: "inherit" })
if (tests.error) throw tests.error
process.exit(tests.status || 0)
