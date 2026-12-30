#!/usr/bin/env node
import { readdirSync, statSync } from "node:fs"
import { join, extname } from "node:path"
import { execFileSync } from "node:child_process"

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    const info = statSync(full)
    if (info.isDirectory()) walk(full, out)
    else if (extname(entry) === ".mjs" || extname(entry) === ".js") out.push(full)
  }
  return out
}

execFileSync(process.execPath, ["scripts/build-client.mjs", "--check"], { stdio: "inherit" })
execFileSync(process.execPath, ["scripts/verify-package-contract.mjs"], { stdio: "inherit" })

const files = [
  ...walk("dsh-plugin/src"),
  ...walk("dsh-plugin/client-src"),
  ...walk("dsh-plugin/test"),
  ...walk("test"),
  ...walk("scripts"),
  ...walk("src"),
]
for (const file of files) {
  execFileSync(process.execPath, ["--check", file], { stdio: "inherit" })
}
console.log(`lint ok: ${files.length} source, build, and test files syntax-checked`)
