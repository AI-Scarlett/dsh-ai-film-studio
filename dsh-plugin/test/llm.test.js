import test from "node:test"
import assert from "node:assert/strict"
import { LlmBridge, LlmBridgeError, parseJsonLoose } from "../src/llm.mjs"

test("the loose JSON reader strips fences and prose", () => {
  assert.deepEqual(parseJsonLoose('说明：\n```json\n{"a": 1}\n```\n完'), { a: 1 })
  assert.deepEqual(parseJsonLoose('{"a": 1,}'), { a: 1 })
  assert.deepEqual(parseJsonLoose('{a: 1}'), { a: 1 })
  assert.deepEqual(parseJsonLoose('[{"a":1}]'), [{ a: 1 }])
  assert.throws(() => parseJsonLoose(""), (error) => error.code === "LLM_BAD_JSON")
  assert.throws(() => parseJsonLoose("no json here"), (error) => error.code === "LLM_BAD_JSON")
})

test("the bridge prefers an explicit selection and falls back to the default", () => {
  const bridge = new LlmBridge({ llm: {}, defaultSelection: () => ({ provider: "p", model: "m" }) })
  assert.deepEqual(bridge.resolve({ provider: "q", model: "n" }), { provider: "q", model: "n" })
  assert.deepEqual(bridge.resolve(), { provider: "p", model: "m" })
  const bare = new LlmBridge({ llm: {}, defaultSelection: () => undefined })
  assert.throws(() => bare.resolve(), (error) => error.code === "LLM_NO_MODEL")
})

test("complete joins text deltas and rejects an error finish", async () => {
  const llm = {
    async *stream() {
      yield { type: "text-delta", text: "ab" }
      yield { type: "text-delta", text: "cd" }
      yield { type: "finish", reason: { kind: "stop" } }
    },
  }
  const bridge = new LlmBridge({ llm, defaultSelection: () => ({ provider: "p", model: "m" }) })
  assert.equal(await bridge.complete({ prompt: "x" }), "abcd")

  const failing = {
    async *stream() {
      yield { type: "finish", reason: { kind: "error", failure: { message: "quota" } } }
    },
  }
  const failingBridge = new LlmBridge({ llm: failing, defaultSelection: () => ({ provider: "p", model: "m" }) })
  await assert.rejects(() => failingBridge.complete({ prompt: "x" }), (error) => error.code === "LLM_CALL_FAILED")

  const noBalance = {
    async *stream() {
      yield { type: "finish", reason: { kind: "error", failure: { message: "402 {\"error\":{\"type\":\"insufficient_balance_error\",\"code\":1008}}" } } }
    },
  }
  const noBalanceBridge = new LlmBridge({ llm: noBalance, defaultSelection: () => ({ provider: "p", model: "m" }) })
  await assert.rejects(() => noBalanceBridge.complete({ prompt: "x" }), (error) => {
    assert.equal(error.code, "LLM_INSUFFICIENT_BALANCE")
    assert.match(error.message, /余额不足/)
    return true
  })
})

test("listProviders and listModels degrade to empty on a broken llm service", async () => {
  const bridge = new LlmBridge({ llm: { listProviders: () => { throw new Error("no") } } })
  assert.deepEqual(bridge.listProviders(), [])
  assert.deepEqual(await bridge.listModels("p"), [])
})

test("the bridge error keeps its machine code", () => {
  const error = new LlmBridgeError("bad", "LLM_BAD_JSON")
  assert.equal(error.code, "LLM_BAD_JSON")
  assert.equal(error.name, "LlmBridgeError")
})
