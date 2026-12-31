import {imageRequestFields} from './prompt-facts.mjs'
export const MAX_FRAME_IMAGE_BYTES = 20 * 1024 * 1024

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

function configError(code, message) {
  return Object.assign(new Error(message), { code, status: 503 })
}

function endpointFrom(value) {
  let url
  try { url = new URL(value) } catch { throw configError("IMAGE_PROVIDER_UNAVAILABLE", "首尾帧图像服务未配置有效的 imageApiBaseUrl") }
  const local = ["localhost", "127.0.0.1", "::1"].includes(url.hostname.toLowerCase())
  if (!(["https:"].includes(url.protocol) || (url.protocol === "http:" && local)) || url.username || url.password) {
    throw configError("IMAGE_PROVIDER_CONFIG_INVALID", "图像服务地址必须使用 HTTPS；本机服务可使用 localhost HTTP，且地址不能含账号密码")
  }
  if (!/\/images\/generations\/?$/u.test(url.pathname)) {
    url.pathname = `${url.pathname.replace(/\/$/u, "")}/images/generations`
  }
  return url.toString()
}

function sizeForAspect(aspect) {
  if (aspect === "9:16" || aspect === "3:4") return "1024x1536"
  if (aspect === "16:9" || aspect === "4:3") return "1536x1024"
  return "1024x1024"
}

function imageDimensions(bytes, mimeType) {
  if (mimeType === "image/png" && bytes.length >= 24 && PNG_SIGNATURE.equals(bytes.subarray(0, 8))) {
    const width = bytes.readUInt32BE(16)
    const height = bytes.readUInt32BE(20)
    if (width < 1 || height < 1 || width > 8192 || height > 8192 || width * height > 40_000_000) {
      throw Object.assign(new Error("首尾帧 PNG 尺寸无效或超过 40 MP 限制"), { code: "IMAGE_DIMENSIONS_INVALID", status: 502 })
    }
    return { width, height }
  }
  return { width: null, height: null }
}

async function readJsonCapped(response, maxBytes) {
  const declared = Number(response.headers?.get?.("content-length"))
  if (Number.isFinite(declared) && declared > maxBytes) throw Object.assign(new Error("图像服务响应超过 29 MiB 限制"), { code: "IMAGE_RESPONSE_TOO_LARGE", status: 502 })
  if (!response.body?.getReader) {
    const buffer = Buffer.from(await response.arrayBuffer())
    if (buffer.length > maxBytes) throw Object.assign(new Error("图像服务响应超过 29 MiB 限制"), { code: "IMAGE_RESPONSE_TOO_LARGE", status: 502 })
    return JSON.parse(buffer.toString("utf8"))
  }
  const reader = response.body.getReader()
  const chunks = []
  let total = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      const chunk = Buffer.from(value)
      total += chunk.length
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        throw Object.assign(new Error("图像服务响应超过 29 MiB 限制"), { code: "IMAGE_RESPONSE_TOO_LARGE", status: 502 })
      }
      chunks.push(chunk)
    }
  } finally {
    reader.releaseLock?.()
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"))
}

/**
 * Generate one PNG using an OpenAI-compatible Images API.
 * The API key is read only from the Host process environment, never from the
 * browser payload or the plugin's persisted configuration.
 */
export async function generateFrameImage({
  prompt,
  negativePrompt,
  aspect = "16:9",
  config = {},
  env = process.env,
  fetchImpl = fetch,
  signal: externalSignal,
} = {}) {
  const text = String(prompt || "").trim()
  if (!text) throw Object.assign(new Error("首尾帧提示词为空"), { code: "FRAME_PROMPT_MISSING", status: 400 })
  if (text.length > 12_000) throw Object.assign(new Error("首尾帧提示词超过 12000 字符"), { code: "FRAME_PROMPT_TOO_LONG", status: 413 })

  const baseUrl = String(config.imageApiBaseUrl || env.FILM_STUDIO_IMAGE_API_BASE_URL || "").trim()
  const model = String(config.imageModel || env.FILM_STUDIO_IMAGE_MODEL || "").trim()
  const keyEnv = String(config.imageApiKeyEnv || "FILM_STUDIO_IMAGE_API_KEY").trim()
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/u.test(keyEnv)) throw configError("IMAGE_PROVIDER_CONFIG_INVALID", "imageApiKeyEnv 不是有效的环境变量名")
  const apiKey = String(env[keyEnv] || "").trim()
  if (!baseUrl || !model || !apiKey) {
    throw configError("IMAGE_PROVIDER_UNAVAILABLE", `首尾帧服务尚未配置。请设置 imageApiBaseUrl、imageModel 和环境变量 ${keyEnv}。`)
  }

  const timeoutMs = Math.max(1_000, Math.min(300_000, Number(config.imageTimeoutMs) || 180_000))
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  timer.unref?.()
  const abortFromExternal = () => controller.abort(externalSignal?.reason)
  if (externalSignal?.aborted) abortFromExternal()
  else externalSignal?.addEventListener?.("abort", abortFromExternal, { once: true })
  let response
  let payload
  try {
    response = await fetchImpl(endpointFrom(baseUrl), {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ model, ...imageRequestFields(text,negativePrompt,config.imageNegativeField), n: 1, size: sizeForAspect(aspect), output_format: "png" }),
      signal: controller.signal,
    })
    payload = await readJsonCapped(response, Math.ceil(MAX_FRAME_IMAGE_BYTES * 4 / 3) + 1024 * 1024)
  } catch (error) {
    if (controller.signal.aborted) throw Object.assign(new Error("首尾帧图像生成超时"), { code: "IMAGE_GENERATION_TIMEOUT", status: 504 })
    if (error?.code) throw error
    if (error instanceof SyntaxError) throw Object.assign(new Error("图像服务返回的 JSON 无效"), { code: "IMAGE_RESPONSE_INVALID", status: 502 })
    throw Object.assign(new Error(`首尾帧图像服务连接失败：${String(error?.message || error)}`), { code: "IMAGE_PROVIDER_CONNECTION_FAILED", status: 502 })
  } finally {
    clearTimeout(timer)
    externalSignal?.removeEventListener?.("abort", abortFromExternal)
  }

  if (!response.ok) {
    const message = String(payload?.error?.message || payload?.message || `图像服务返回 HTTP ${response.status}`).slice(0, 500)
    throw Object.assign(new Error(message), { code: "IMAGE_GENERATION_FAILED", status: 502 })
  }
  const item = Array.isArray(payload?.data) ? payload.data[0] : null
  if (!item || typeof item.b64_json !== "string") {
    throw Object.assign(new Error("图像服务没有返回 b64_json 图片内容"), { code: "IMAGE_RESPONSE_INVALID", status: 502 })
  }
  if (item.b64_json.length > Math.ceil(MAX_FRAME_IMAGE_BYTES * 4 / 3) + 16) {
    throw Object.assign(new Error("首尾帧图片超过 20 MiB 限制"), { code: "FRAME_IMAGE_TOO_LARGE", status: 413 })
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/u.test(item.b64_json) || item.b64_json.length % 4 !== 0) {
    throw Object.assign(new Error("图像服务返回的 Base64 图片内容无效"), { code: "IMAGE_RESPONSE_INVALID", status: 502 })
  }
  const bytes = Buffer.from(item.b64_json, "base64")
  if (!bytes.length || bytes.length > MAX_FRAME_IMAGE_BYTES) {
    throw Object.assign(new Error("首尾帧图片为空或超过 20 MiB 限制"), { code: "FRAME_IMAGE_TOO_LARGE", status: 413 })
  }
  const mimeType = String(item.mime_type || "image/png").toLowerCase()
  if (mimeType !== "image/png" || !PNG_SIGNATURE.equals(bytes.subarray(0, 8))) {
    throw Object.assign(new Error("图像服务必须按 image/png 返回有效 PNG 内容"), { code: "IMAGE_FORMAT_UNSUPPORTED", status: 502 })
  }
  return { bytes, mimeType, model, ...imageDimensions(bytes, mimeType) }
}
