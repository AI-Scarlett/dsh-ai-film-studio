#!/usr/bin/env node
import { spawnSync } from "node:child_process"

const cwd = new URL("../", import.meta.url)
for (const args of [["scripts/build-client.mjs"], ["dsh-plugin/test/helpers/run-tests.mjs", "--root"]]) {
  const step = spawnSync(process.execPath, args, { cwd, stdio: "inherit" })
  if (step.error) throw step.error
  if (step.status !== 0) process.exit(step.status ?? 1)
}
