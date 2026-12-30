import test from "node:test"
import assert from "node:assert/strict"
import { testBatches } from "./helpers/test-batches.mjs"

test("Windows command budget keeps long test paths in order without losing files", () => {
  const exe = "C:\\Program Files\\nodejs\\node.exe"
  const paths = Array.from({ length: 800 }, (_, i) =>
    `D:\\workspace with spaces\\影视🎬\\dsh-plugin\\test\\example-${i}.test.js`)
  const groups = testBatches(paths, exe)
  assert.ok(groups.length > 1)
  assert.deepEqual(groups.flat(), paths)
  for (const group of groups) {
    assert.ok(group.length)
    assert.ok([`"${exe}"`, "--test", ...group.map(p => `"${p}"`)].join(" ").length + 1 <= 24000)
  }
  assert.deepEqual(testBatches([], exe), [])
  assert.deepEqual(testBatches(paths.slice(0, 2), exe), [paths.slice(0, 2)])
  assert.throws(() => testBatches(["x".repeat(24000)], exe), RangeError)
})
