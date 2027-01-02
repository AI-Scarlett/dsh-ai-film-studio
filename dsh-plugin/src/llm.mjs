import {possibleWork,bindTask} from './production/recovery.mjs'
import { AsyncLocalStorage } from "node:async_hooks"

// A UTF-8 byte count is a conservative upper bound for token counts in
// byte-based tokenizers. Keep its identity in metrics so it is never reported
// as provider-observed usage.
function estimateTokenUpperBound(text) {
  return Buffer.byteLength(String(text), "utf8")
}
estimateTokenUpperBound.id = "utf8-byte-upper-bound-v1"

/**
 * DSH model bridge for the Film Studio workbench.
 *
 * Every model call runs on this composition's own `llm` service with the
 * provider/model the page picked for that step; the browser never sees a
 * provider key. Adapted from the Storyboard Studio bridge so both plugins
 * speak one model-selection contract.
 */

/** Turn provider-specific failures into an actionable, non-raw message. */
function classifyProviderFailure(failure) {
  // Provider errors can include circular request objects and credentials. Keep
  // only the classification, never surface raw HTTP headers or payloads.
  let hints = ''
  try { hints = JSON.stringify(failure ?? {}) } catch { /* classify from message/code */ }
  const raw = `${failure?.message ?? ""} ${failure?.code ?? ''} ${hints}`
  // Some clients (Antigravity, for example) return an HTML/plain-text upgrade
  // notice instead of an API error. Do not mislabel that as "model returned
  // non-JSON"; the actionable problem is the provider client itself.
  if (/antigravity|no longer supported|download and install the latest|latest version|版本过旧|停止支持|请更新|请升级/i.test(raw)
    && /antigravity|version|版本|update|upgrade|download|更新|升级|support|支持/i.test(raw)) {
    return {
      code: "LLM_PROVIDER_OUTDATED",
      message: "当前模型提供方版本过旧或已停止支持（例如 Antigravity）；请更新到最新版，或改用其他模型",
    }
  }
  if (/insufficient_balance|insufficient balance|余额不足|"code"\s*:\s*"?1008|quota exceeded|out of credit|billing/i.test(raw)) {
    return { code: "LLM_INSUFFICIENT_BALANCE", message: "模型账户余额不足，请充值或改用其他模型" }
  }
  if (/401|unauthorized|invalid api key|鉴权失败|认证失败|access denied|permission denied/i.test(raw)) {
    return { code: "LLM_AUTH_FAILED", message: "模型鉴权失败，请检查该提供商的 API Key" }
  }
  if (/429|rate limit|too many requests|请求过多|限流/i.test(raw)) {
    return { code: "LLM_RATE_LIMITED", message: "模型请求被限流，请稍后重试或改用其他模型" }
  }
  if (/context length|context window|too many tokens|maximum context|超出上下文/i.test(raw)) {
    return { code: "LLM_CONTEXT_LIMIT", message: "输入超出模型上下文长度，请缩短剧本/提示词或改用更大上下文的模型" }
  }
  if (/content policy|safety|blocked by|内容审核|违规内容/i.test(raw)) {
    return { code: "LLM_CONTENT_BLOCKED", message: "内容被模型安全策略拦截，请调整提示词或改用其他模型" }
  }
  if (/model.*(not found|not available|unavailable|does not exist)|no such model|模型不存在|模型不可用/i.test(raw)) {
    return { code: "LLM_MODEL_UNAVAILABLE", message: "所选模型不可用，请重新选择模型或更新提供商" }
  }
  if (/response[_ -]?format|json[_ -]?schema|schema.{0,20}(unsupported|not supported|invalid)|unsupported.{0,20}schema/i.test(raw)) {
    return { code: "SCHEMA_UNSUPPORTED", message:"当前模型不支持指定 JSON Schema response_format" }
  }
  // A gateway deadline is different from our own stream timer. Only
  // classify structured statuses, never numbers embedded in model text.
  const http=recoveryEvidence(failure)?.status
  if(http===408 || http===504)
    return {code:'LLM_UPSTREAM_TIMEOUT',message:'上游模型请求超时（HTTP '+http+'），请核对该次请求回执与计费状态'}
  return { code: "LLM_CALL_FAILED", message: "模型调用失败，请核对所选模型的可用性和请求状态" }
}

/**
 * A provider can put an error message in the text channel with HTTP 200. Keep
 * this list narrow so a real screenplay containing words like "quota" is not
 * mistaken for a failure.
 */
function providerTextFailure(text) {
  const value = String(text ?? "").trim()
  if (!value || value.length > 1200) return null
  // A broken checks array still belongs to the JSON parser. Only
  // remove this exact data field from the notice probe; retain the
  // original text for parsing and all independent rejection signals.
  const notice=/"checks"\s*:\s*\[/u.test(value) && !/"error"\s*:/u.test(value)
    ?value.replace(/"rule_id"\s*:\s*"AI_SAFETY_VIOLATION"/gu,'')
    :value
  if (!/antigravity|no longer supported|download and install the latest|version.*(not supported|outdated)|insufficient balance|余额不足|invalid api key|unauthorized|rate limit|too many requests|model.*(not found|not available|unavailable|does not exist)|no such model|context length|content policy|safety|blocked by|内容审核|违规内容/i.test(notice)) return null
  // A Gate 0 rule such as AI_SAFETY_VIOLATION can appear in a short
  // successful JSON response. Only inspect the error in a provider envelope.
  // Keep plain-text notices and actual stream failures actionable.
  const payload=stripThinkingTags(value).replace(/^```(?:json)?\s*|\s*```$/gi,'').trim()
  if (/^[{[]/.test(payload)) {
    try {
      const parsed=JSON.parse(payload)
      if (parsed.error) return classifyProviderFailure(typeof parsed.error==='string'?{message:parsed.error}:parsed.error)
      if (!parsed.message || Object.keys(parsed).some(k=>!['message','code','status','type'].includes(k))) return null
    } catch { /* classify notices with a non-JSON payload below */ }
  }
  return classifyProviderFailure({ message: notice })
}

// Keep only service rejection evidence. Never propagate a raw endpoint, headers,
// generated text or reasoning through the recovery state or an error card.
function recoveryEvidence(failure) {
  const result={}
  const rows=[failure,failure?.details,failure?.cause,failure?.response,failure?.cause?.response].filter(Boolean)
  for(const row of rows){
    const status=Number(row.status ?? row.statusCode ?? row.status_code ?? row.http_status)
    if(Number.isInteger(status) && status>=400 && status<=599){
      if(result.status && result.status!==status)result.retryable=false
      result.status??=status
    }
    const code=String(row.code || '').toUpperCase()
    if(/^(?:EAI_AGAIN|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|UND_ERR_CONNECT_TIMEOUT|SERVICE_UNAVAILABLE|TEMPORARILY_UNAVAILABLE|OVERLOADED_ERROR|PROVIDER_OVERLOADED)$/u.test(code))result.provider_code=code
    const after=Number(row.retryAfterMs ?? row.retry_after_ms)
    if(Number.isSafeInteger(after) && after>0)result.retry_after_ms=Math.max(after,result.retry_after_ms||0)
    // Retry-After is in seconds or an HTTP date. Retain only the delay.
    try {
      const headers=row.headers
      const retry=headers?.get?.('retry-after') ?? headers?.['retry-after'] ?? headers?.['Retry-After'] ?? row.retryAfter ?? row.retry_after
      if(retry!=null){
        const ms=/^\d+(?:\.\d+)?$/u.test(String(retry))?Math.ceil(Number(retry)*1000):Date.parse(String(retry))-Date.now()
        if(Number.isSafeInteger(ms) && ms>0)result.retry_after_ms=Math.max(result.retry_after_ms||0,ms)
      }
    }catch { /* malformed transport metadata must not replace the error */ }
    if(row.dispatched===false || row.not_dispatched===true)result.not_dispatched=true
    if(row.accepted===false || row.safeToRetry===true || row.safe_to_retry===true)result.safe_to_retry=true
    if(possibleWork(row))result.retryable=false
  }
  if(result.retryable===false)delete result.safe_to_retry
  return Object.keys(result).length ? result : undefined
}

// Never serialize unfinished output in error.details, task receipts or logs.
// Only an explicit transport interruption can offer text for a fresh,
// independently metered reconstruction. No retry of an uncertain request.
const interrupted=new WeakMap()
export function takeInterruptedJson(error){
  const text=interrupted.get(error)
  interrupted.delete(error)
  return text
}

// Narrative Markdown recovery needs the failed replies in their original
// order. Keep them off the error, including its stack and serialized details.
// Only a locally rejected, completed response can be sent for separate
// formatting work. Error codes and HTTP 200 alone cannot establish that.
const parsedCompletions=new WeakSet()
const confirmedFormatFailures=new WeakSet()
export function confirmFormatFailure(error,usage){
  if(!parsedCompletions.delete(error) || error.code!=='LLM_BAD_JSON' ||
    usage?.status!=='success' || usage.error_code || usage.output_chars!==error.details?.output_chars ||
    !Number.isSafeInteger(usage.output_chars) || usage.output_chars<=0 || usage.output_chars>32000 ||
    !Number.isSafeInteger(usage.observed_output_tokens) || usage.observed_output_tokens<=0 ||
    [error,error.details,usage].some(v=>v.billing_uncertain || v.billingUnknown || v.mayHaveBilled ||
      v.maybeCharged || v.billingRisk || v.billing_risk || v.partial || v.partial_output || v.partialOutput ||
      v.task_id || v.prediction_id || v.taskId || v.predictionId || v.retryable===false))return false
  confirmedFormatFailures.add(error)
  return true
}
export function takeFormatFailure(error){
  return confirmedFormatFailures.delete(error)
}

const jsonFallbacks = new WeakMap()
export function takeJsonRecoveryCandidates(error) {
  const candidates = jsonFallbacks.get(error)
  jsonFallbacks.delete(error)
  return candidates || []
}

/** Error raised for one failed model call, carrying a stable machine code. */
export class LlmBridgeError extends Error {
  constructor(message, code = "LLM_CALL_FAILED", details = undefined) {
    super(message)
    this.name = "LlmBridgeError"
    this.code = code
    this.details = details
  }
}

const validMs = value => Number.isSafeInteger(Number(value)) && Number(value)>0 && Number(value)<=2_147_483_647 ? Number(value) : 0

// Only stage metadata, never the script itself, selects the time policy.
export function completionTiming(request={}, context={}, config={}) {
  const stage = `${request.stage || context.stage || ''} ${request.label || ''}`
  const role = String(request.role_id || context.role_id || stage.match(/(?:虚拟剧组\s*|crew:|空间会审 · )(\d\d)/u)?.[1] || '')
  let totalMs = 180_000
  if (/审核|审计|复审|复核|评审|audit|review|score|continuity/iu.test(stage)) totalMs = 300_000
  else if (/分类|参数判断|classif|metadata/iu.test(stage)) totalMs = 60_000
  else if (['05','06'].includes(role) || /摄影|表演|camera|performance/iu.test(stage)) totalMs = 240_000
  // Full crew deliveries may include every asset in both languages. Only
  // lightweight extraction (not the whole art department) gets 120 seconds.
  else if (/^(0[1-9]|1[0-2])$/u.test(role)) totalMs = 300_000
  else if (/提取|extract|\bassets?\b/iu.test(stage)) totalMs = 120_000
  else if (/剧本|导演|分镜|故事|提示词|screenplay|story|director|shots|prompt|decompose|preproduction/iu.test(stage)) totalMs = 300_000
  totalMs = validMs(config.llmTimeoutMs ?? config.requestTimeoutMs) || totalMs
  totalMs = Math.min(totalMs,validMs(request.timeoutMs) || totalMs)
  const idleMs = Math.min(totalMs,validMs(config.llmIdleTimeoutMs ?? config.requestIdleTimeoutMs) || 90_000,validMs(request.idleTimeoutMs) || totalMs)
  return {totalMs,idleMs,role}
}

// Providers may ignore abort while blocked in iterator.next(). Race once per
// stream (not once per delta), cancel the provider and discard late output.
async function readStream(llm, options, parent, timing, receive) {
  const controller = new AbortController()
  const {signal}=controller
  let idle, total, stop
  const interrupted = new Promise((_,reject)=>{stop=reject})
  const abort = (message,code)=>{
    if(signal.aborted) return
    const error=new LlmBridgeError(message,code,{timeout_ms:timing.totalMs,idle_timeout_ms:timing.idleMs})
    stop(error)
    controller.abort(error)
  }
  const cancel=()=>abort('模型调用已取消','LLM_ABORTED')
  const touch=()=>{
    if(timing.idleMs>=timing.totalMs)return
    clearTimeout(idle)
    idle=setTimeout(()=>abort('模型流长时间无有效输出，已中止本次请求','LLM_IDLE_TIMEOUT'),timing.idleMs)
  }
  const consume=async()=>{
    const stream=await llm.stream({...options,signal})
    for await (const chunk of stream) {
      if(signal.aborted) break
      if (!chunk || typeof chunk!=='object') continue
      if ((chunk.type==='text-delta' && chunk.text) || (chunk.type==='reasoning-delta' && (chunk.text || chunk.delta))) touch()
      receive(chunk)
    }
  }
  parent?.addEventListener('abort',cancel,{once:true})
  try {
    if(parent?.aborted) throw new LlmBridgeError('模型调用已取消','LLM_ABORTED')
    total=setTimeout(()=>abort('模型调用超过本次任务总时限，建议仅拆分未完成批次','LLM_TIMEOUT'),timing.totalMs)
    touch()
    await Promise.race([interrupted,consume()])
  } finally {
    clearTimeout(total)
    clearTimeout(idle)
    parent?.removeEventListener('abort',cancel)
  }
}

/** Strip leading/inline reasoning wrapper tags when real answer text exists outside them. */
function stripThinkingTags(text) {
  const stripped = text
    .replace(/<(?:think|thinking|reasoning)>[\s\S]*?<\/(?:think|thinking|reasoning)>/gi, "")
    .trim()
  return stripped || text
}

/** Transform non-string regions while keeping double-quoted JSON strings intact. */
function mapOutsideStrings(text, transformGap) {
  const parts = []
  const stringPattern = /"(?:\\.|[^"\\])*"/g
  let last = 0
  for (const match of text.matchAll(stringPattern)) {
    const at = match.index ?? 0
    if (at > last) parts.push(transformGap(text.slice(last, at)))
    parts.push(match[0])
    last = at + match[0].length
  }
  if (last < text.length) parts.push(transformGap(text.slice(last)))
  return parts.join("")
}

/** Best-effort textual repair of common LLM JSON issues without corrupting string literals. */
function repair(text) {
  let out = ""
  let i = 0
  const n = text.length
  let inString = false
  let quoteChar = "\""
  while (i < n) {
    const ch = text[i]
    if (inString) {
      if (ch === "\\") {
        if (i + 1 < n) {
          out += ch + text[i + 1]
          i += 2
        } else {
          out += "\\\\"
          i += 1
        }
        continue
      }
      if (ch === quoteChar || (quoteChar === "\u201c" && ch === "\u201d")) {
        inString = false
        out += "\""
        i += 1
        continue
      }
      if (ch === "\n") { out += "\\n"; i += 1; continue }
      if (ch === "\r") { out += "\\r"; i += 1; continue }
      if (ch === "\t") { out += "\\t"; i += 1; continue }
      out += ch
      i += 1
      continue
    }
    if (ch === "\"" || ch === "\u201c" || ch === "\u201d") {
      inString = true
      quoteChar = ch === "\u201c" ? "\u201c" : ch
      out += "\""
      i += 1
      continue
    }
    if (ch === "/" && text[i + 1] === "/") {
      i += 2
      while (i < n && text[i] !== "\n") i += 1
      continue
    }
    if (ch === "/" && text[i + 1] === "*") {
      i += 2
      while (i < n && !(text[i] === "*" && text[i + 1] === "/")) i += 1
      i += 2
      continue
    }
    out += ch
    i += 1
  }
  return mapOutsideStrings(out, (gap) => gap
    .replace(/,\s*([}\]])/g, "$1")
    .replace(/([{,]\s*)([A-Za-z_$][\w$]*)\s*:/g, "$1\"$2\":"))
}

/** Collect fenced code blocks (explicit json fences first, then untagged, then unclosed). */
function extractFencedBlocks(text) {
  const jsonFences = []
  const otherFences = []
  for (const match of text.matchAll(/```(json|JSON|[a-zA-Z]*)[ \t]*\r?\n?([\s\S]*?)```/g)) {
    const lang = (match[1] || "").toLowerCase()
    const body = (match[2] || "").trim()
    if (!body) continue
    if (lang === "json") jsonFences.push(body)
    else otherFences.push(body)
  }
  if (jsonFences.length === 0 && otherFences.length === 0) {
    const unclosed = text.match(/```(?:json|JSON)?[ \t]*\r?\n?([\s\S]+)$/)
    if (unclosed?.[1]?.trim()) otherFences.push(unclosed[1].trim())
  }
  return [...jsonFences, ...otherFences]
}

/**
 * Scan for balanced top-level `{...}` / `[...]` slices while ignoring prose
 * before each block and respecting JSON string escaping inside the block.
 */
function extractBalancedSlices(text) {
  const slices = []
  const n = text.length
  let i = 0
  while (i < n) {
    const startCh = text[i]
    if (startCh !== "{" && startCh !== "[") {
      i += 1
      continue
    }
    const stack = [startCh]
    let inString = false
    let j = i + 1
    let closedAt = -1
    while (j < n) {
      const ch = text[j]
      if (inString) {
        if (ch === "\\") { j += 2; continue }
        if (ch === "\"") inString = false
        j += 1
        continue
      }
      if (ch === "\"") {
        inString = true
        j += 1
        continue
      }
      if (ch === "{" || ch === "[") {
        stack.push(ch)
      } else if (ch === "}" || ch === "]") {
        const expected = stack[stack.length - 1] === "{" ? "}" : "]"
        if (ch !== expected) break
        stack.pop()
        if (stack.length === 0) {
          closedAt = j
          break
        }
      }
      j += 1
    }
    if (closedAt >= i) {
      slices.push({ type: startCh, text: text.slice(i, closedAt + 1) })
      i = closedAt + 1
    } else {
      // A broken JSON envelope still owns its children. Restarting at
      // the next brace could promote a nested patch or approval to root.
      if (looksStructured(text.slice(i))) return []
      i += 1
    }
  }
  // Prefer object literals over array footnotes like `[1]`, and longer structures over short snippets.
  slices.sort((a, b) => {
    if (a.type !== b.type) return a.type === "{" ? -1 : 1
    return b.text.length - a.text.length
  })
  return slices.map((entry) => entry.text)
}

const looksStructured = text => /^(?:\{\s*(?:["“”]|[a-zA-Z_$][\w$]*\s*:)|\[\s*[[{])/u.test(text)

function tryParseJsonCandidate(candidate) {
  for (const variant of [candidate, repair(candidate)]) {
    try {
      return { ok: true, value: JSON.parse(variant) }
    } catch { /* try repaired variant */ }
  }
  return { ok: false }
}

/**
 * Loose JSON reader: strips thinking tags, Markdown fences and prose around
 * the object, skips `[footnote]` markers in prose, repairs common syntax bugs,
 * and retries once after quoting bare keys. It never invents fields; a body it
 * cannot repair raises `LLM_BAD_JSON` with content-free diagnostics.
 */
export function parseJsonLoose(raw) {
  const source = String(raw ?? "")
  const rawText = source.trim()
  let position
  if (!rawText) throw new LlmBridgeError("模型返回为空", "LLM_BAD_JSON", { kind: "empty", output_chars: source.length })
  // For a complete JSON body, Markdown and thinking tags inside strings
  // are data. Do not scan them as independent provider responses.
  if (rawText.startsWith("{") || rawText.startsWith("[")) {
    try { return JSON.parse(rawText) } catch (err) {
      // Only expose the numeric offset, never the engine's raw input excerpt.
      const match=String(err.message).match(/\bposition (\d+)\b/u)
      if(match && Number(match[1])<rawText.length)position=Number(match[1])+source.indexOf(rawText)
    }
  }
  const text = stripThinkingTags(rawText)

  const candidates = []
  const fenced = looksStructured(text) ? [] : extractFencedBlocks(text)
  candidates.push(...fenced)

  const searchBody = fenced.length > 0 ? `${fenced.join("\n")}\n${text}` : text
  const balanced = extractBalancedSlices(searchBody)
  for (const slice of balanced) {
    if (!candidates.includes(slice)) candidates.push(slice)
  }

  const start = text.search(/[[{]/)
  const fallbackSlice = (() => {
    if (start < 0) return ""
    const open = text[start]
    const close = open === "{" ? "}" : "]"
    const end = text.lastIndexOf(close)
    return end > start ? text.slice(start, end + 1) : text.slice(start)
  })()
  if (fallbackSlice && !candidates.includes(fallbackSlice)) candidates.push(fallbackSlice)

  for (const candidate of candidates) {
    const parsed = tryParseJsonCandidate(candidate)
    if (parsed.ok) return parsed.value
  }

  const friendly = providerTextFailure(text)
  if (friendly) throw new LlmBridgeError(friendly.message, friendly.code, { kind: "provider_notice", output_chars: source.length })
  const kind = start < 0 ? "non_json" : "bad_syntax"
  const reason = start < 0 ? "模型返回不是 JSON" : "模型返回的 JSON 无法解析"
  const error = new LlmBridgeError(`${reason}（${source.length} 字符）`, "LLM_BAD_JSON", { kind, output_chars: source.length, ...(position!=null?{position}:{}) })
  jsonFallbacks.set(error, [text])
  throw error
}

/** Extract the JSON field/schema guidance from a system/user prompt when present. */
function extractJsonSchemaSection(systemText = "", promptText = "") {
  const combined = `${systemText}\n${promptText}`
  const idx = combined.search(/(?:输出\s*JSON\s*字段|只输出\s*JSON|返回\s*JSON\s*格式|输出格式)/)
  if (idx >= 0) return combined.slice(idx, idx + 4000).trim()
  const brace = combined.indexOf("{")
  if (brace >= 0) return combined.slice(brace, brace + 4000).trim()
  return ""
}

function buildJsonRecoveryRequest(request, raw, kind) {
  const schemaHint = request.jsonSchemaHint || extractJsonSchemaSection(request.system, request.prompt)
  if (kind === "non_json") {
    return {
      selection: request.selection,
      signal: request.signal,
      temperature: 0.1,
      maxTokens: request.maxTokens || 8192,
      label: `${request.label ?? "生成"} · JSON转换`,
      system: [
        "你是严格的 JSON 格式转换器。",
        "任务：把用户提供的回复原文完整转换为严格合法的 JSON，不要漏掉字段，不要编造原文没有的内容。",
        "硬性规则：",
        "1. 只输出一个完整闭合的 JSON 对象（或要求的 JSON 数组）。",
        "2. 第一个字符必须是 {（或 [），最后一个字符必须是 }（或 ]）。",
        "3. 严禁输出 Markdown 标题（###）、列表、代码块围栏（```）、开场白或任何解释文字。",
        "4. 字符串内的换行请转义为 \\n，双引号请转义为 \\\"。",
        schemaHint ? `\n目标 JSON 字段结构参考：\n${schemaHint}` : "",
      ].filter(Boolean).join("\n"),
      prompt: `请把下面这段回复严格转换为目标结构的合法 JSON（只输出纯 JSON，不要任何解释或 Markdown）：\n\n${String(raw ?? "").slice(0, 24_000)}`,
    }
  }
  return {
    selection: request.selection,
    signal: request.signal,
    temperature: 0.1,
    maxTokens: request.maxTokens || 8192,
    label: `${request.label ?? "生成"} · JSON修复重试`,
    system: `${request.system ? `${request.system}\n\n` : ""}【JSON 严格修复模式】上一次输出出现了 JSON 语法错误或截断。请精简每条文本的长度，确保输出一个完整闭合的合法 JSON 对象，以 { 开头、以 } 结尾；严禁任何 Markdown 标题、解释文字或未转义换行。`,
    prompt: `${request.prompt}\n\n【严格输出要求】只输出一个完整闭合的纯 JSON 对象，不要任何前后说明或 Markdown。`,
  }
}

/** Model enumeration plus one streamed completion. */
export class LlmBridge {
  /**
   * @param {object} deps `{ llm, defaultSelection }` from the Host context.
   * @param {object} config plugin config (`requestTimeoutMs`, `temperature`).
   */
  constructor(deps, config = {}) {
    this.stageReview = true
    this.llm = deps.llm
    this.defaultSelection = deps.defaultSelection
    this.timeoutMs = config.llmTimeoutMs ?? config.requestTimeoutMs
    this.idleTimeoutMs = config.llmIdleTimeoutMs ?? config.requestIdleTimeoutMs
    this.onUsage = deps.onUsage
    this.usageWriteFailed = false
    this.temperature = Number(config.temperature ?? 0.6)
    this.usageStore = deps.usageStore || null
    this.usageReady = deps.usageReady || null
    this.projectBudgetChars = Number(config.projectBudgetChars ?? 0)
    this.projectBudgetTokens = Number(config.projectBudgetTokens ?? 0)
    this.dailyBudgetTokens = Number(config.dailyBudgetTokens ?? 0)
    this.projectBudgetUsd = Number(config.projectBudgetUsd ?? 0)
    this.dailyBudgetUsd = Number(config.dailyBudgetUsd ?? 0)
    this.qualityAuditMaxCostUsd = Number(config.qualityAuditMaxCostUsd ?? 0)
    this.modelPricing = config.modelPricing && typeof config.modelPricing === "object" ? config.modelPricing : {}
    this.tokenizer = typeof deps.tokenizer === "function" ? deps.tokenizer : typeof config.tokenizer === "function" ? config.tokenizer : estimateTokenUpperBound
    this.reservedTokens = new Map()
    this.reservedDailyTokens = new Map()
    this.reservedCosts = new Map()
    this.reservedDailyCosts = new Map()
    this.contextStorage = new AsyncLocalStorage()
    this.reservedChars = new Map()
  }

  /** Carry a project and pipeline-stage label through nested streamed calls. */
  withContext(context, callback) {
    const parent = this.contextStorage.getStore() || {}
    return this.contextStorage.run({ ...parent, ...context }, callback)
  }

  /** Providers this composition can call. */
  listProviders() {
    try {
      return this.llm.listProviders() ?? []
    } catch {
      return []
    }
  }

  /** The composition's default model selection, or undefined without one. */
  current() {
    try {
      const selection = this.defaultSelection?.()
      return selection && selection.provider && selection.model ? selection : undefined
    } catch {
      return undefined
    }
  }

  /** Resolve the route one request uses. */
  resolve(requested = {}) {
    if (requested.provider && requested.model) {
      return { provider: requested.provider, model: requested.model }
    }
    const fallback = this.current()
    if (!fallback) {
      throw new LlmBridgeError(
        "DSH 还没有可用的默认模型，请先在 AI 评审页选择模型或在 DSH 设置里配置一个模型路由。",
        "LLM_NO_MODEL",
      )
    }
    return {
      provider: requested.provider || fallback.provider,
      model: requested.model || fallback.model,
    }
  }

  /** Models advertised by one provider route. */
  async listModels(provider) {
    if (!provider) return []
    try {
      return (await this.llm.listModels(provider)) ?? []
    } catch {
      return []
    }
  }

  /** One streamed completion, returned as text. */
  async complete(request) {
    if(request.signal?.aborted) throw new LlmBridgeError('模型调用已取消','LLM_ABORTED')
    const route = this.resolve(request.selection)
    const options = {
      provider: route.provider,
      model: route.model,
      messages: [{ role: "user", content: [{ type: "text", text: request.prompt }] }],
      temperature: request.temperature ?? (request.json ? Math.min(this.temperature, 0.2) : this.temperature),
    }
    if (request.sceneImage) {
      const image=request.sceneImage
      if (!image.attachmentId || image.mediaType!=='image/png' || request.role_id!=='08')throw new LlmBridgeError('场景图片引用无效','INVALID_SCENE_IMAGE')
      options.messages[0].content.push({type:'image',attachment:image})
    }
    if (request.system) options.system = request.system
    if (request.responseFormat && typeof request.responseFormat === "object") options.response_format = request.responseFormat
    if (request.maxTokens) options.maxTokens = Number(request.maxTokens)
    const context = this.contextStorage.getStore() || {}
    const timing = completionTiming(request,context,{llmTimeoutMs:this.timeoutMs,llmIdleTimeoutMs:this.idleTimeoutMs})
    const projectId = String(request.project_id || request.projectId || context.projectId || "")
    const stage = String(request.stage || context.stage || request.label || "")
    const inputChars = String(request.system || "").length + String(request.prompt || "").length
    const limits=[request.budget_chars,context.budgetChars,this.projectBudgetChars===0 ? null : this.projectBudgetChars]
      .filter(v=>v!=null).map(Number)
    if(limits.some(n=>!Number.isFinite(n) || n<0))throw new LlmBridgeError('字符预算无效','BUDGET_INVALID')
    const budget=limits.length ? Math.min(...limits) : null
    let reservation = 0
    let tokenReservation = 0
    let costReservation = 0
    let charsReservedAfterChecks = 0
    let tokensReservedAfterChecks = 0
    let dailyTokenReservation = 0
    let dailyCostReservation = 0
    const budgetKey = projectId || "__unattributed__"
    let usageRows = null
    const callCostLimit = Number(request.maxCostUsd ?? 0)
    if([this.projectBudgetTokens,this.dailyBudgetTokens,this.projectBudgetUsd,this.dailyBudgetUsd,callCostLimit].some(n=>!Number.isFinite(n)||n<0)) throw new LlmBridgeError('Token 或金额预算无效','BUDGET_INVALID')
    const hasCallCostLimit = Number.isFinite(callCostLimit) && callCostLimit > 0
    const needsUsageLedger = Boolean(budget!==null
      || this.projectBudgetTokens > 0 || this.dailyBudgetTokens > 0
      || this.projectBudgetUsd > 0 || this.dailyBudgetUsd > 0 || hasCallCostLimit)
    if(this.usageReady) {
      try { await this.usageReady } catch { this.usageWriteFailed=true }
    }
    if(request.signal?.aborted) throw new LlmBridgeError('模型调用已取消','LLM_ABORTED')
    const dailyKey = new Date().toISOString().slice(0, 10)
    if (needsUsageLedger) {
      if (this.usageWriteFailed || !this.usageStore || typeof this.usageStore.summarizeMetrics !== "function" || typeof this.usageStore.recordMetric !== 'function') {
        throw Object.assign(new Error("模型用量账本不可用，已停止本次模型调用"), { code: "USAGE_STORE_UNAVAILABLE" })
      }
      const ledgerProjectId = projectId || "__unattributed__"
      usageRows = this.usageStore.summarizeMetrics({ projectId: ledgerProjectId, modality: "text" })
    } else {
      usageRows = []
    }
    if (budget !== null) {
      const used = usageRows.reduce((sum, row) => sum + Number(row.count || 0) * (Number(row.avg_input_chars || 0) + Number(row.avg_output_chars || 0)), 0)
      const reserved = this.reservedChars.get(budgetKey) || 0
      // Requests without a token cap must not reserve zero output under a
      // configured limit. Bound the real provider request to the same amount.
      options.maxTokens ??= Math.max(1,Math.min(8192,Math.floor((budget-used-reserved-inputChars)/4)))
      if(!Number.isSafeInteger(options.maxTokens) || options.maxTokens<=0) throw new LlmBridgeError('输出预算无效','BUDGET_INVALID')
      reservation = inputChars + options.maxTokens * 4
      if (used + reserved + reservation > budget) {
        throw Object.assign(new Error(`已达到显式文本预算：已用约 ${Math.round(used)} 字符，并发预留 ${reserved}，本次输入和输出预留 ${reservation}，预算 ${budget}。未发送请求。`), {
          code: "BUDGET_EXCEEDED",
          details: { project_id: projectId || budgetKey, used_chars: Math.round(used), requested_chars: inputChars, reserved_chars: reserved, output_reservation_chars:options.maxTokens*4, budget_chars: budget },
        })
      }
      charsReservedAfterChecks = reserved + reservation
    }

    if (this.projectBudgetTokens > 0 || this.dailyBudgetTokens > 0 || this.projectBudgetUsd > 0 || this.dailyBudgetUsd > 0 || hasCallCostLimit) {
      if (!this.tokenizer) throw Object.assign(new Error("已配置 Token 预算，但没有配置可验证的 tokenizer；本次模型调用已停止"), { code: "TOKENIZER_UNAVAILABLE" })
      const rows = usageRows
      const unknownRuns = rows.reduce((sum, row) => sum + Number(row.unknown_token_runs || 0), 0)
      if (this.projectBudgetTokens > 0 && unknownRuns > 0) throw Object.assign(new Error("历史模型调用缺少可靠 Token 用量，无法保证预算；请先补齐账本"), { code: "TOKEN_USAGE_UNKNOWN" })
      const used = rows.reduce((sum, row) => sum + Number(row.total_tokens ?? (Number(row.observed_tokens || 0) + Number(row.estimated_tokens || 0)), 0), 0)
      options.maxTokens ??= 8192
      if(!Number.isSafeInteger(options.maxTokens) || options.maxTokens<=0) throw new LlmBridgeError('输出预算无效','BUDGET_INVALID')
      const tokenEstimate = Number(this.tokenizer(String(request.system || "") + String(request.prompt || "")))
      if (!Number.isFinite(tokenEstimate) || tokenEstimate < 0 || (inputChars && tokenEstimate===0)) throw new LlmBridgeError("Tokenizer 未能返回有效计数，已停止本次模型调用", "TOKENIZER_INVALID")
      tokenReservation = Math.ceil(tokenEstimate) + options.maxTokens
      const reserved = this.reservedTokens?.get(budgetKey) || 0
      const dailySince = new Date(); dailySince.setUTCHours(0,0,0,0)
      const dailyRows = this.dailyBudgetTokens > 0 || this.dailyBudgetUsd > 0
        ? this.usageStore.summarizeMetrics({ modality: "text", since: dailySince.toISOString() }) : []
      const dailyUnknownTokens = dailyRows.reduce((sum,row)=>sum+Number(row.unknown_token_runs || 0),0)
      if (this.dailyBudgetTokens > 0 && dailyUnknownTokens > 0) throw Object.assign(new Error("今日存在 Token 用量未知的调用，无法保证日预算；已停止本次模型调用"), { code: "TOKEN_USAGE_UNKNOWN" })
      const dailyTokens = dailyRows.reduce((sum,row)=>sum+Number(row.total_tokens ?? (Number(row.observed_tokens || 0)+Number(row.estimated_tokens || 0)),0),0)
      const reservedDailyTokens = this.reservedDailyTokens.get(dailyKey) || 0
      if (this.projectBudgetTokens > 0 && used + reserved + tokenReservation > this.projectBudgetTokens) throw Object.assign(new Error(`项目 Token 预算将超限：已用 ${used}，本次预留 ${tokenReservation}，预算 ${this.projectBudgetTokens}`), { code: "TOKEN_BUDGET_EXCEEDED" })
      if (this.dailyBudgetTokens > 0 && dailyTokens + reservedDailyTokens + tokenReservation > this.dailyBudgetTokens) throw Object.assign(new Error(`今日 Token 预算将超限：已用 ${dailyTokens}，本次预留 ${tokenReservation}，预算 ${this.dailyBudgetTokens}`), { code: "DAILY_TOKEN_BUDGET_EXCEEDED" })
      if (this.dailyBudgetTokens > 0) dailyTokenReservation = tokenReservation

      const price = this.modelPricing[`${route.provider}/${route.model}`] || this.modelPricing[route.model]
      const inputRate = Number(price?.input_per_million_usd)
      const outputRate = Number(price?.output_per_million_usd)
      if ((this.projectBudgetUsd > 0 || this.dailyBudgetUsd > 0 || hasCallCostLimit) &&
        (!Number.isFinite(inputRate) || inputRate < 0 || !Number.isFinite(outputRate) || outputRate < 0)) {
        throw Object.assign(new Error(`模型 ${route.provider}/${route.model} 缺少可核验的单价，金额预算无法保证；已停止本次模型调用`), { code: "MODEL_PRICING_UNAVAILABLE" })
      }
      if (this.projectBudgetUsd > 0 || this.dailyBudgetUsd > 0 || hasCallCostLimit) {
        const unknownCost = rows.reduce((sum,row)=>sum+Number(row.unknown_cost_runs || 0),0)
        const dailyUnknownCost = dailyRows.reduce((sum,row)=>sum+Number(row.unknown_cost_runs || 0),0)
        if ((this.projectBudgetUsd>0 && unknownCost>0) || (this.dailyBudgetUsd>0 && dailyUnknownCost>0)) throw Object.assign(new Error("历史调用金额未知，无法保证金额预算；已停止本次模型调用"), { code: "COST_USAGE_UNKNOWN" })
        const projectSpent = rows.reduce((sum,row)=>sum+Number(row.total_cost_usd || 0),0)
        const dailySpent = dailyRows.reduce((sum,row)=>sum+Number(row.total_cost_usd || 0),0)
        const conservativeRate = Math.max(inputRate,outputRate)
        costReservation = tokenReservation * conservativeRate / 1_000_000
        const reservedUsd = this.reservedCosts?.get(budgetKey) || 0
        const reservedDailyUsd = this.reservedDailyCosts.get(dailyKey) || 0
        if (hasCallCostLimit && costReservation > callCostLimit) throw Object.assign(new Error(`本次调用预估成本 ${costReservation.toFixed(6)} USD，超过单次上限 ${callCostLimit} USD`), { code: "CALL_COST_LIMIT_EXCEEDED" })
        if (this.projectBudgetUsd > 0 && projectSpent + reservedUsd + costReservation > this.projectBudgetUsd) throw Object.assign(new Error("项目金额预算将超限，已停止本次模型调用"), { code: "COST_BUDGET_EXCEEDED" })
        if (this.dailyBudgetUsd > 0 && dailySpent + reservedDailyUsd + costReservation > this.dailyBudgetUsd) throw Object.assign(new Error("今日金额预算将超限，已停止本次模型调用"), { code: "DAILY_COST_BUDGET_EXCEEDED" })
        this.reservedCosts.set(budgetKey,reservedUsd + costReservation)
        if (this.dailyBudgetUsd > 0) {
          dailyCostReservation = costReservation
          this.reservedDailyCosts.set(dailyKey,reservedDailyUsd + costReservation)
        }
      }
      tokensReservedAfterChecks = reserved + tokenReservation
    }
    if (charsReservedAfterChecks) this.reservedChars.set(budgetKey, charsReservedAfterChecks)
    if (tokensReservedAfterChecks) this.reservedTokens.set(budgetKey, tokensReservedAfterChecks)
    if (dailyTokenReservation) this.reservedDailyTokens.set(dailyKey, (this.reservedDailyTokens.get(dailyKey) || 0) + dailyTokenReservation)

    const startedAt = Date.now()
    let text = ""
    let status = "failed"
    let providerUsage = null
    let failureCode = ''
    let observedCost = null
    let generated = false
    try {
      let failure
      try {
        await readStream(this.llm,options,request.signal,timing,chunk=>{
          if (chunk.type === "text-delta") text += chunk.text ?? ""
          if (text || (chunk.type==='reasoning-delta' && (chunk.text || chunk.delta)) || chunk.type==='tool-call') generated=true
          const usage = chunk.usage || chunk.totalUsage || chunk.response?.usage
          const totalTokens = Number(usage?.totalTokens ?? usage?.total_tokens ?? usage?.totalTokenCount ?? NaN)
          if (Number.isFinite(totalTokens) && totalTokens >= 0) {
            const input=usage.inputTokens ?? usage.input_tokens ?? usage.prompt_tokens ?? usage.promptTokenCount
            const output=usage.outputTokens ?? usage.output_tokens ?? usage.completion_tokens ?? usage.candidatesTokenCount
            providerUsage={...(providerUsage?.totalTokens===totalTokens?providerUsage:{}),totalTokens, tokenizerId: String(usage?.tokenizer || usage?.provider || route.provider),
              ...(Number.isSafeInteger(input)&&input>=0?{input}:{}),...(Number.isSafeInteger(output)&&output>=0?{output}:{})}
          }
          const cost=usage?.cost_usd ?? usage?.costUsd
          if(Number.isFinite(cost) && cost>=0) observedCost=cost
          if (chunk.type === "finish") {
            if (chunk.reason?.kind === "error") failure = chunk.reason.failure ?? { message: "模型调用失败", code: "error" }
            else if (chunk.reason?.kind === "aborted") throw new LlmBridgeError('模型调用已中断','LLM_ABORTED')
          }
        })
      } catch (error) {
        if(error instanceof LlmBridgeError) throw error
        if (error?.name === "AbortError" || request.signal?.aborted) {
          throw new LlmBridgeError(`${request.label ?? "生成"} 已取消`, "LLM_ABORTED")
        }
        const friendly = classifyProviderFailure(error)
        const reported=new LlmBridgeError(`${request.label ?? "生成"} 失败：${friendly.message}`,friendly.code,recoveryEvidence(error))
        if(request.json && friendly.code==='LLM_CALL_FAILED' && text.trim().startsWith('{') &&
           text.length<=32000 && !error?.status && !error?.statusCode &&
           /stream (?:disconnected before completion|closed before response\.completed|ended without finish)|premature close|UND_ERR_SOCKET/iu.test(String(error?.message||'')+' '+String(error?.code||'')))
          interrupted.set(reported,text)
        throw bindTask(reported,error)
      }
      if (failure) {
        const friendly = classifyProviderFailure(failure)
        throw bindTask(new LlmBridgeError(`${request.label ?? "生成"} 失败：${friendly.message}`, friendly.code,recoveryEvidence(failure)),failure)
      }
      if (!text.trim()) throw new LlmBridgeError(`${request.label ?? "生成"} 没有返回文本`, "LLM_EMPTY")
      const plainFailure = providerTextFailure(text)
      if (plainFailure) {
        throw new LlmBridgeError(`${request.label ?? "生成"} 失败：${plainFailure.message}`, plainFailure.code)
      }
      status = "success"
      return text
    } catch(error) {
      failureCode=error?.code || 'LLM_CALL_FAILED'
      if(error instanceof LlmBridgeError && (generated || providerUsage?.totalTokens>0 || observedCost>0)){
        error.details={...error.details,retryable:false,output_chars:text.length}
      }
      if(error instanceof LlmBridgeError && ['LLM_TIMEOUT','LLM_IDLE_TIMEOUT','LLM_ABORTED'].includes(failureCode)) {
        error.details={...error.details,input_chars:inputChars,output_chars:text.length,elapsed_ms:Date.now()-startedAt}
      }
      throw error
    } finally {
      try {
        let estimatedTokens = null
        if (!providerUsage && this.tokenizer) {
          const inputTokens = Number(this.tokenizer(String(request.system || "") + String(request.prompt || "")))
          const outputTokens = status === "success" ? Number(this.tokenizer(text)) : Math.max(Number(this.tokenizer(text)),Number(options.maxTokens ?? 0))
          if (Number.isFinite(inputTokens) && inputTokens >= 0 && Number.isFinite(outputTokens) && outputTokens >= 0) {
            estimatedTokens = Math.ceil(inputTokens + outputTokens)
          }
        }
        const accountedTokens = providerUsage?.totalTokens ?? estimatedTokens
        const price = this.modelPricing[`${route.provider}/${route.model}`] || this.modelPricing[route.model]
        const inputRate = Number(price?.input_per_million_usd)
        const outputRate = Number(price?.output_per_million_usd)
        const estimatedCost = Number.isFinite(accountedTokens) && Number.isFinite(inputRate) && inputRate >= 0
          && Number.isFinite(outputRate) && outputRate >= 0
          ? accountedTokens * Math.max(inputRate, outputRate) / 1_000_000 : null
        const metric={
          project_id: budgetKey,
          stage,
          vendor: `${route.provider}/${route.model}`,
          modality: "text",
          status,
          error_code: failureCode,
          timeout_ms: timing.totalMs,
          idle_timeout_ms: timing.idleMs,
          role_id: timing.role,
          shot_id: String(request.shot_id || context.shot_id || ''),
          input_chars: inputChars,
          output_chars: text.length,
          ...(providerUsage?.input!=null?{observed_input_tokens:providerUsage.input}:{}),
          ...(providerUsage?.output!=null?{observed_output_tokens:providerUsage.output}:{}),
          ...(options.maxTokens?{max_output_tokens:options.maxTokens}:{}),
          ...(providerUsage?.output>options.maxTokens?{excess_output_tokens:providerUsage.output-options.maxTokens}:{}),
          elapsed_ms: Date.now() - startedAt,
          retries: Number.isSafeInteger(request.retries) && request.retries>0 ? request.retries : 0,
          ...(providerUsage ? { tokens_used: providerUsage.totalTokens, token_count_status: "observed", tokenizer_id: providerUsage.tokenizerId } : estimatedTokens !== null ? {
            estimated_tokens: estimatedTokens,
            token_count_status: "estimated",
            tokenizer_id: String(this.tokenizer.id || this.tokenizer.name || "configured"),
          } : { token_count_status: "unknown" }),
          ...(observedCost!==null ? {observed_cost_usd:observedCost,cost_status:'observed'} : estimatedCost === null ? {cost_status:'unknown'} : { estimated_cost_usd: estimatedCost, cost_status: "estimated", pricing_id: String(price.id || `${route.provider}/${route.model}`) }),
        }
        if(this.usageStore?.recordMetric) await this.usageStore.recordMetric(metric)
        const report=request.onUsage ?? this.onUsage
        if(typeof report==='function') {
          try { Promise.resolve(report({...metric})).catch(()=>{}) } catch { /* diagnostics never change a result */ }
        }
      } catch {
        // Never hide a completed result, but do not spend against an incomplete ledger.
        this.usageWriteFailed=true
      }
      if (reservation) {
        const remaining = Math.max(0, (this.reservedChars.get(budgetKey) || 0) - reservation)
        if (remaining) this.reservedChars.set(budgetKey, remaining)
        else this.reservedChars.delete(budgetKey)
      }
      if (tokenReservation) {
        const remaining = Math.max(0, (this.reservedTokens?.get(budgetKey) || 0) - tokenReservation)
        if (remaining) this.reservedTokens.set(budgetKey, remaining)
        else this.reservedTokens.delete(budgetKey)
      }
      const releaseReservation = (map, key, amount) => {
        if (!amount) return
        const remaining = Math.max(0, (map.get(key) || 0) - amount)
        if (remaining) map.set(key, remaining)
        else map.delete(key)
      }
      releaseReservation(this.reservedDailyTokens, dailyKey, dailyTokenReservation)
      releaseReservation(this.reservedCosts, budgetKey, costReservation)
      releaseReservation(this.reservedDailyCosts, dailyKey, dailyCostReservation)
    }
  }

  /** One streamed completion parsed as JSON, recovering prose/Markdown replies automatically. */
  async completeJson(request) {
    let raw
    try {
      raw = await this.complete({ ...request, json: true })
    } catch (error) {
      if (!request.responseFormat || !/response[_ -]?format|json[_ -]?schema|schema.{0,20}(unsupported|not supported|invalid)|unsupported.{0,20}schema/i.test(String(error?.message || ""))) throw error
      throw Object.assign(new Error("The selected model does not support the required JSON Schema response format."), { code: "SCHEMA_UNSUPPORTED", cause: error })
    }
    try {
      return parseJsonLoose(raw)
    } catch (error) {
      if (!(error instanceof LlmBridgeError) || error.code !== "LLM_BAD_JSON") throw error
      if (request.retryOnBadJson === false) {
        if (error.details?.kind==='bad_syntax' && typeof raw==='string' &&
            /^\s*\{[\s\S]*\}\s*$/u.test(raw) && !request.signal?.aborted && !this.usageWriteFailed)
          parsedCompletions.add(error)
        throw error
      }
      const kind = error.details?.kind
      const shouldRetry = kind === "non_json" || request.retryOnSyntaxError === true
      if (!shouldRetry) throw error
      const recovery = {...request, ...buildJsonRecoveryRequest(request, raw, kind), retries:(Number(request.retries)||0)+1}
      const recoveredRaw = await this.complete(recovery)
      try {
        return parseJsonLoose(recoveredRaw)
      } catch (retryError) {
        if (retryError instanceof LlmBridgeError && retryError.code === "LLM_BAD_JSON") {
          jsonFallbacks.set(retryError, [raw, recoveredRaw, ...takeJsonRecoveryCandidates(retryError)].filter(Boolean))
          retryError.details = {
            ...retryError.details,
            retried: true,
            first_kind: kind,
            first_output_chars: error.details.output_chars,
          }
        }
        throw retryError
      }
    }
  }
}
