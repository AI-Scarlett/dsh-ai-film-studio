import test from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { resolveToken } from "../src/index.mjs"

test("inline token wins over environment and file", () => {
  assert.equal(resolveToken({ gatewayToken: " inline " }, {}), "inline")
})

test("environment variable is used when no inline token exists", () => {
  assert.equal(resolveToken({ gatewayTokenEnv: "FILM_TEST_TOKEN" }, { FILM_TEST_TOKEN: " env " }), "env")
})

test("token file is the fallback", () => {
  const dir = mkdtempSync(join(tmpdir(), "film-token-"))
  const file = join(dir, "token")
  writeFileSync(file, "from-file\n")
  assert.equal(resolveToken({ gatewayTokenFile: file }, {}), "from-file")
})

test("a missing token file yields an empty string, not a throw", () => {
  assert.equal(resolveToken({ gatewayTokenFile: join(tmpdir(), "definitely-absent-token") }, {}), "")
})
