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
  const raw = `${failure?.message ?? ""} ${JSON.stringify(failure ?? {})}`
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
  return { code: "LLM_CALL_FAILED", message: String(failure?.message ?? failure?.code ?? "模型调用失败") }
}

/**
 * A provider can put an error message in the text channel with HTTP 200. Keep
 * this list narrow so a real screenplay containing words like "quota" is not
 * mistaken for a failure.
 */
function providerTextFailure(text) {
  const value = String(text ?? "").trim()
  if (!value || value.length > 1200) return null
  if (!/antigravity|no longer supported|download and install the latest|version.*(not supported|outdated)|insufficient balance|余额不足|invalid api key|unauthorized|rate limit|too many requests|model.*(not found|not available|unavailable|does not exist)|no such model|context length|content policy|safety|blocked by/i.test(value)) {
    return null
  }
  return classifyProviderFailure({ message: value })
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

/** One stage deadline, merged with the caller's own cancellation signal. */
function deadline(signal, timeoutMs) {
  const signals = []
  if (signal) signals.push(signal)
  if (typeof AbortSignal.timeout === "function" && timeoutMs > 0) {
    signals.push(AbortSignal.timeout(timeoutMs))
  }
  if (signals.length === 0) return undefined
  if (signals.length === 1) return signals[0]
  try {
    return AbortSignal.any(signals)
  } catch {
    return signals[0]
  }
}

/** Best-effort textual repair of the two failures chat models produce most. */
function repair(text) {
  return text
    .replace(/,\s*([}\]])/g, "$1")
    .replace(/([{,]\s*)([A-Za-z_$][\w$]*)\s*:/g, "$1\"$2\":")
    .replace(/[\u201c\u201d]/g, "\"")
}

/**
 * Loose JSON reader: strips Markdown fences and prose around the object, drops
 * trailing commas, and retries once after quoting bare keys. It never invents
 * fields; a body it cannot repair raises `LLM_BAD_JSON` with the head of the
 * offending text so the page can show what the model actually said.
 */
export function parseJsonLoose(raw) {
  const text = String(raw ?? "").trim()
  if (!text) throw new LlmBridgeError("模型返回为空", "LLM_BAD_JSON")
  const fenced = text.match(/```(?:json|JSON)?\s*([\s\S]*?)```/)
  const body = (fenced ? fenced[1] : text).trim()
  const start = body.search(/[[{]/)
  if (start < 0) {
    const friendly = providerTextFailure(body)
    if (friendly) throw new LlmBridgeError(friendly.message, friendly.code, { text: body.slice(0, 800) })
    throw new LlmBridgeError(`模型返回不是 JSON：${body.slice(0, 160)}`, "LLM_BAD_JSON")
  }
  const open = body[start]
  const close = open === "{" ? "}" : "]"
  const end = body.lastIndexOf(close)
  const slice = end > start ? body.slice(start, end + 1) : body.slice(start)
  for (const candidate of [slice, repair(slice)]) {
    try {
      return JSON.parse(candidate)
    } catch { /* try the repaired candidate */ }
  }
  throw new LlmBridgeError(
    `模型返回的 JSON 无法解析（末尾：${slice.slice(-160)}）`,
    "LLM_BAD_JSON",
    { head: slice.slice(0, 400), tail: slice.slice(-400) },
  )
}

/** Model enumeration plus one streamed completion. */
export class LlmBridge {
  /**
   * @param {object} deps `{ llm, defaultSelection }` from the Host context.
   * @param {object} config plugin config (`requestTimeoutMs`, `temperature`).
   */
  constructor(deps, config = {}) {
    this.llm = deps.llm
    this.defaultSelection = deps.defaultSelection
    this.timeoutMs = Number(config.requestTimeoutMs ?? 180_000)
    this.temperature = Number(config.temperature ?? 0.6)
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
    const route = this.resolve(request.selection)
    const signal = deadline(request.signal, this.timeoutMs)
    const options = {
      provider: route.provider,
      model: route.model,
      messages: [{ role: "user", content: [{ type: "text", text: request.prompt }] }],
      temperature: request.temperature ?? this.temperature,
    }
    if (request.system) options.system = request.system
    if (request.maxTokens) options.maxTokens = request.maxTokens
    if (signal) options.signal = signal

    let text = ""
    let failure
    try {
      for await (const chunk of this.llm.stream(options)) {
        if (!chunk || typeof chunk !== "object") continue
        if (chunk.type === "text-delta") text += chunk.text ?? ""
        else if (chunk.type === "finish") {
          if (chunk.reason?.kind === "error") {
            failure = chunk.reason.failure ?? { message: "模型调用失败", code: "error" }
          } else if (chunk.reason?.kind === "aborted") {
            failure = chunk.reason.failure ?? { message: "模型调用已中断", code: "aborted" }
          }
        }
      }
    } catch (error) {
      if (error?.name === "AbortError" || signal?.aborted) {
        throw new LlmBridgeError(`${request.label ?? "生成"} 超时或已取消`, "LLM_ABORTED")
      }
      const friendly = classifyProviderFailure(error)
      throw new LlmBridgeError(`${request.label ?? "生成"} 失败：${friendly.message}`, friendly.code, error)
    }
    if (failure) {
      const friendly = classifyProviderFailure(failure)
      throw new LlmBridgeError(
        `${request.label ?? "生成"} 失败：${friendly.message}`,
        friendly.code,
        failure,
      )
    }
    if (!text.trim()) {
      throw new LlmBridgeError(`${request.label ?? "生成"} 没有返回文本`, "LLM_EMPTY")
    }
    const plainFailure = providerTextFailure(text)
    if (plainFailure) {
      throw new LlmBridgeError(
        `${request.label ?? "生成"} 失败：${plainFailure.message}`,
        plainFailure.code,
        { text: text.slice(0, 800) },
      )
    }
    return text
  }

  /** One streamed completion parsed as JSON, with the loose reader applied. */
  async completeJson(request) {
    return parseJsonLoose(await this.complete(request))
  }
}
