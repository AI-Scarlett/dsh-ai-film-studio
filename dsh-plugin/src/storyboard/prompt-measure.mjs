/**
 * Single source of truth for prompt length measurement and special duration
 * resolution shared by video-prompt-compiler.mjs and vendor-preflight.mjs.
 */

export function measurePrompt(text, counting = "characters", { tokenizer = null } = {}) {
  const valueText = String(text ?? "")
  if (counting === "characters") {
    return { value: [...valueText].length, counting: "characters", unknown: false }
  }
  if (counting === "words") {
    const count = valueText.trim() ? valueText.trim().split(/\s+/u).filter(Boolean).length : 0
    return { value: count, counting: "words", unknown: false }
  }
  if (counting === "tokens") {
    if (typeof tokenizer === "function") {
      const count = Number(tokenizer(valueText))
      if (Number.isFinite(count) && count >= 0) {
        return { value: count, counting: "tokens", unknown: false }
      }
    }
    return { value: null, counting: "tokens", unknown: true }
  }
  return { value: null, counting: String(counting || "unknown"), unknown: true }
}

export function resolveDuration(profile = {}, mode = "", raw) {
  const duration = profile?.duration || {}
  const special = Array.isArray(duration.special_values) ? duration.special_values : []
  const matchesSpecial = special.some((entry) => entry === raw || (typeof entry === "number" && Number(raw) === entry && String(raw).trim() !== ""))
  if (matchesSpecial) {
    const specialValue = special.find((entry) => entry === raw || (typeof entry === "number" && Number(raw) === entry))
    const allowedModes = Array.isArray(duration.special_modes) ? duration.special_modes : []
    if (!allowedModes.includes(mode)) {
      return { ok: false, special: null, seconds: null, error: `特殊时长 ${raw} 不支持模式 ${mode || "<empty>"}` }
    }
    return { ok: true, special: specialValue, seconds: null, error: null }
  }
  const n = typeof raw === "number" ? raw : Number(String(raw ?? "").trim())
  if (!Number.isInteger(n) || n <= 0) {
    return { ok: false, special: null, seconds: null, error: "duration_sec 须为正整数或档案声明的特殊值" }
  }
  if (Array.isArray(duration.enum) && duration.enum.length && !duration.enum.includes(n)) {
    return { ok: false, special: null, seconds: null, error: `duration_sec ${n} is not in ${duration.enum.join(",")}` }
  }
  if (duration.min != null && duration.max != null && (n < duration.min || n > duration.max)) {
    return { ok: false, special: null, seconds: null, error: `duration_sec ${n} is outside ${duration.min}-${duration.max}` }
  }
  return { ok: true, special: null, seconds: n, error: null }
}
