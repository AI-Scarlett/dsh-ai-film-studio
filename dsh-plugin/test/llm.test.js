import test from "node:test"
import assert from "node:assert/strict"
import { inspect } from "node:util"
import { LlmBridge, LlmBridgeError, parseJsonLoose, takeJsonRecoveryCandidates } from "../src/llm.mjs"

const marker = "只供测试的剧本片段"
function checkPrivate(error) {
  for (const output of [String(error), error.stack, JSON.stringify(error), inspect(error, {showHidden:true, depth:null})]) {
    assert.ok(!output.includes(marker))
  }
  for (const key of ["raw", "head", "tail", "text", "firstRaw", "recoveredRaw"]) assert.equal(error.details[key], undefined)
}

test("JSON diagnostics retain the category and size without quoting the body or provider notice", () => {
  for (const [raw, kind, code = "LLM_BAD_JSON"] of [
    ["  ", "empty"],
    [marker + "首行", "non_json"],
    ['{"script":"' + marker + "头" + "甲".repeat(900) + marker + "尾", "bad_syntax"],
    [marker + " invalid api key", "provider_notice", "LLM_AUTH_FAILED"],
    ['{"secret":"' + marker + ' invalid api key', "provider_notice", "LLM_AUTH_FAILED"],
  ]) {
    assert.throws(() => parseJsonLoose(raw), error => {
      checkPrivate(error)
      assert.equal(error.code, code)
      assert.deepEqual(error.details, {kind, output_chars:raw.length})
      if (kind === "provider_notice" || kind === "empty") assert.deepEqual(takeJsonRecoveryCandidates(error), [])
      return true
    })
  }
  assert.deepEqual(parseJsonLoose('{title:"' + marker + '",}'), {title:marker})
})

test("failed JSON recovery reports both attempts and exposes fallback candidates once, in order", async () => {
  for (const first of [marker + "首轮", '{"title":"' + marker + "截断"]) {
    const second = "<think>" + marker + "推理</think>" + marker + "第二轮"
    const answers = [first, second]
    const stub = {complete:async () => answers.shift()}
    await assert.rejects(LlmBridge.prototype.completeJson.call(stub, {prompt:marker, retryOnSyntaxError:true}), error => {
      assert.equal(error.code, "LLM_BAD_JSON")
      assert.deepEqual(error.details, {kind:"non_json", output_chars:second.length, retried:true,
        first_kind:first.startsWith("{") ? "bad_syntax" : "non_json", first_output_chars:first.length})
      checkPrivate(error)
      assert.deepEqual(takeJsonRecoveryCandidates(error), [first, second, marker + "第二轮"])
      assert.deepEqual(takeJsonRecoveryCandidates(error), [])
      return true
    })
    assert.equal(answers.length, 0)
  }
})

test("disabled retries and syntax errors retain the original single-attempt behavior", async () => {
  for (const [raw, options] of [[marker, {retryOnBadJson:false}], ['{"title":"' + marker, {}]]) {
    let calls = 0
    const stub = {complete:async () => {calls++; return raw}}
    await assert.rejects(LlmBridge.prototype.completeJson.call(stub, {prompt:marker, ...options}), error => {
      checkPrivate(error)
      assert.equal(error.code, "LLM_BAD_JSON")
      assert.equal(error.details.retried, undefined)
      assert.deepEqual(takeJsonRecoveryCandidates(error), [raw])
      return true
    })
    assert.equal(calls, 1)
  }
})

test("the loose JSON reader strips fences and prose", () => {
  assert.deepEqual(parseJsonLoose('说明：\n```json\n{"a": 1}\n```\n完'), { a: 1 })
  assert.deepEqual(parseJsonLoose('{"a": 1,}'), { a: 1 })
  assert.deepEqual(parseJsonLoose('{a: 1}'), { a: 1 })
  assert.deepEqual(parseJsonLoose('[{"a":1}]'), [{ a: 1 }])
  assert.deepEqual(
    parseJsonLoose('基于[单集3-5分钟]与参考[1]说明：\n{"genre": "爽文逆袭", "url": "https://example.com//x"}'),
    { genre: "爽文逆袭", url: "https://example.com//x" },
  )
  assert.deepEqual(
    parseJsonLoose('<think>先构思{"draft": true}</think>\n```json\n{\n  // 注释\n  "title": "旧琴箱",\n  "note": "第一行\n第二行"\n}\n```'),
    { title: "旧琴箱", note: "第一行\n第二行" },
  )
  assert.throws(() => parseJsonLoose(""), (error) => error.code === "LLM_BAD_JSON")
  assert.throws(() => parseJsonLoose("no json here"), (error) => error.code === "LLM_BAD_JSON")
})

test("completeJson automatically converts Markdown prose replies into JSON", async () => {
  const calls = []
  const llm = {
    async *stream(options) {
      calls.push(options)
      if (calls.length === 1) {
        yield {
          type: "text-delta",
          text: "基于您提供的【故事梗概】，以下为您设计《三块钱的旧琴箱》完整叙事方案。\n\n### 一、题材判定\n* 主题材：爽文逆袭",
        }
      } else {
        yield { type: "text-delta", text: '{"genre":"爽文逆袭","sub_genre":"都市逆袭"}' }
      }
      yield { type: "finish", reason: { kind: "stop" } }
    },
  }
  const bridge = new LlmBridge({ llm, defaultSelection: () => ({ provider: "p", model: "m" }) })
  const result = await bridge.completeJson({
    system: '输出 JSON 字段：\n{"genre": "主题材", "sub_genre": "子题材"}',
    prompt: "设计叙事",
    label: "叙事设计",
  })
  assert.deepEqual(result, { genre: "爽文逆袭", sub_genre: "都市逆袭" })
  assert.equal(calls.length, 2)
  assert.match(calls[1].messages[0].content[0].text, /三块钱的旧琴箱/)
  assert.match(calls[1].system, /JSON 格式转换器/)
})

test("completeJson retries syntax errors when retryOnSyntaxError is enabled", async () => {
  let count = 0
  const llm = {
    async *stream() {
      count += 1
      if (count === 1) {
        yield { type: "text-delta", text: '{"genre": "爽文逆袭", "items": [' }
      } else {
        yield { type: "text-delta", text: '{"genre": "爽文逆袭", "items": ["a"]}' }
      }
      yield { type: "finish", reason: { kind: "stop" } }
    },
  }
  const bridge = new LlmBridge({ llm, defaultSelection: () => ({ provider: "p", model: "m" }) })
  const result = await bridge.completeJson({ prompt: "x", retryOnSyntaxError: true })
  assert.deepEqual(result, { genre: "爽文逆袭", items: ["a"] })
  assert.equal(count, 2)
})

test("plain-text provider notices become actionable errors, not JSON errors", async () => {
  const notice = "This version of Antigravity is no longer supported. Please download and install the latest version at https://antigravity.google/download to continue using the app."
  assert.throws(() => parseJsonLoose(notice), (error) => {
    assert.equal(error.code, "LLM_PROVIDER_OUTDATED")
    assert.match(error.message, /更新到最新版/)
    return true
  })
  assert.throws(() => parseJsonLoose("401 unauthorized: invalid api key"), (error) => error.code === "LLM_AUTH_FAILED")
  assert.throws(() => parseJsonLoose("model not found: gemini-x"), (error) => error.code === "LLM_MODEL_UNAVAILABLE")

  const llm = {
    async *stream() {
      yield { type: "text-delta", text: notice }
      yield { type: "finish", reason: { kind: "stop" } }
    },
  }
  const bridge = new LlmBridge({ llm, defaultSelection: () => ({ provider: "p", model: "m" }) })
  await assert.rejects(() => bridge.complete({ prompt: "x" }), (error) => error.code === "LLM_PROVIDER_OUTDATED")
  await assert.rejects(() => bridge.completeJson({ prompt: "x" }), (error) => error.code === "LLM_PROVIDER_OUTDATED")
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

test("complete records project text usage and trips the configured character budget", async () => {
  const metrics = []
  let calls = 0
  const usageStore = {
    summarizeMetrics({ projectId }) {
      return metrics.filter((item) => item.project_id === projectId).map((item) => ({
        count: 1,
        avg_input_chars: item.input_chars,
        avg_output_chars: item.output_chars,
      }))
    },
    recordMetric(metric) { metrics.push(metric) },
  }
  const llm = {
    async *stream() {
      calls += 1
      yield { type: "text-delta", text: "ok" }
      yield { type: "finish", reason: { kind: "stop" } }
    },
  }
  const bridge = new LlmBridge(
    { llm, usageStore, defaultSelection: () => ({ provider: "p", model: "m" }) },
    { projectBudgetChars: 6 },
  )
  const answer = await bridge.withContext({ projectId: "p1", stage: "storyboard" }, () => bridge.complete({ prompt: "ab", maxTokens: 1 }))
  assert.equal(answer, "ok")
  assert.equal(metrics[0].project_id, "p1")
  assert.equal(metrics[0].stage, "storyboard")
  assert.equal(metrics[0].input_chars, 2)
  assert.equal(metrics[0].output_chars, 2)
  await assert.rejects(
    () => bridge.withContext({ projectId: "p1", stage: "storyboard" }, () => bridge.complete({ prompt: "x", maxTokens: 1 })),
    (error) => error.code === "BUDGET_EXCEEDED" && error.details.used_chars === 4,
  )
  assert.equal(calls, 1)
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

test('short Gate0 reports are data, provider rejections still stop production',async()=>{
  const report={checks:[{rule_id:'AI_SAFETY_VIOLATION',status:'PASS',evidence:['原话']}]}
  let text=JSON.stringify(report)
  const llm={async *stream(){
    yield {type:'text-delta',text}
    yield {type:'finish',reason:{kind:'stop'}}
  }}
  const bridge=new LlmBridge({llm,defaultSelection:()=>({provider:'p',model:'m'})})
  assert.deepEqual(await bridge.completeJson({prompt:'x'}),report)
  text='\x60\x60\x60json\n'+JSON.stringify(report)+'\n\x60\x60\x60'
  assert.deepEqual(await bridge.completeJson({prompt:'x'}),report)
  for(text of ['blocked by safety policy','{"error":{"message":"content policy"}}','{"message":"safety rejection"}']){
    await assert.rejects(()=>bridge.completeJson({prompt:'x'}),{code:'LLM_CONTENT_BLOCKED'})
  }
})
