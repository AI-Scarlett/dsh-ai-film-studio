import { createHash } from "node:crypto"
import { appendFileSync, readFileSync, rmSync, unlinkSync } from "node:fs"
import { rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { isAbsolute, relative, resolve, sep } from "node:path"

const cleanupList = resolve(tmpdir(), `dsh-film-studio-test-cleanup-${createHash("sha256").update(process.cwd()).digest("hex").slice(0, 12)}.jsonl`)

export async function removeTempDir(target, options = {}) {
  try {
    await rm(target, { ...options, maxRetries: 1, retryDelay: 50 })
  } catch (error) {
    if (process.platform !== "win32" || !["EBUSY", "EPERM"].includes(error?.code)) throw error
    const absolute = resolve(target)
    const relativeToTemp = relative(tmpdir(), absolute)
    const tempRoot = relativeToTemp.split(sep)[0]
    if (!isAbsolute(relativeToTemp) && relativeToTemp !== ".." && !relativeToTemp.startsWith(`..${sep}`)
      && tempRoot.startsWith("film-")) {
      appendFileSync(cleanupList, `${JSON.stringify(absolute)}\n`)
      return
    }
    throw error
  }
}

export function cleanupDeferredTempDirs() {
  let lines = []
  try { lines = readFileSync(cleanupList, "utf8").split(/\r?\n/u).filter(Boolean) } catch { return [] }
  const removed = []
  for (const line of lines) {
    try {
      const target = JSON.parse(line)
      const relativeToTemp = relative(tmpdir(), target)
      const tempRoot = relativeToTemp.split(sep)[0]
      if (isAbsolute(relativeToTemp) || relativeToTemp === ".." || relativeToTemp.startsWith(`..${sep}`) || !tempRoot.startsWith("film-")) continue
      rmSync(target, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 })
      removed.push(target)
    } catch { /* leave unrelated or already removed paths alone */ }
  }
  try { unlinkSync(cleanupList) } catch { /* another test runner may not have written it */ }
  return removed
}
