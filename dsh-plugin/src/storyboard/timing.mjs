/**
 * Chinese dialogue timing model.
 *
 * A shot's duration is not only a camera budget: a line of dialogue or an inner
 * monologue has to be spoken. This module estimates the spoken duration from
 * character count, tone/pace and punctuation pauses, then tells the caller
 * whether the planned shot duration is long enough.
 */

/** Base speaking rates in Chinese characters per second. */
export const SPEECH_RATES = {
  slow: 3.2,
  normal: 4.2,
  fast: 5.2,
  very_fast: 6.0,
}

/** Tone changes both speed and pause length. */
export const TONE_PROFILES = {
  平静: { rate: 1.0, pause: 1.0 },
  压抑: { rate: 0.9, pause: 1.15 },
  低语: { rate: 0.8, pause: 1.2 },
  哽咽: { rate: 0.75, pause: 1.35 },
  冷笑: { rate: 0.9, pause: 1.15 },
  急促: { rate: 1.2, pause: 0.8 },
  爆发: { rate: 1.25, pause: 0.9 },
  独白: { rate: 0.85, pause: 1.2 },
  旁白: { rate: 0.9, pause: 1.15 },
}

const PUNCTUATION = /[，。！？；：、,.!?;:]/
const ELLIPSIS = /……|\.\.\./g
const DASH = /——|—/g

/** Pick a tone from explicit metadata first, then from punctuation/speaker. */
export function inferTone(text, { tone, speaker, isOS } = {}) {
  if (tone && TONE_PROFILES[tone]) return tone
  if (isOS || /独白|旁白|内心|画外/i.test(String(speaker ?? ""))) return '独白'
  const value = String(text ?? '')
  if (/……|\.\.\./.test(value)) return '哽咽'
  if (/！|!/.test(value)) return '爆发'
  if (/？|\?/.test(value)) return '急促'
  if (/冷笑|哼|呵/.test(value)) return '冷笑'
  return '平静'
}

/** Strip speaker prefixes and parenthetical action notes before counting. */
function spokenText(text) {
  return String(text ?? '')
    .replace(/^[^：:\n]{1,24}[：:]\s*/, '')
    .replace(/（[^）]*）|\([^)]*\)/g, '')
    .trim()
}

/** Count spoken Chinese/alphanumeric characters, ignoring punctuation. */
export function countSpeechChars(text) {
  return [...spokenText(text)].filter((char) => !/\s/.test(char) && !PUNCTUATION.test(char)).length
}

const round1 = (value) => Math.round(Number(value) * 10) / 10

/**
 * Parse a shot duration into an integer number of seconds (no decimals).
 * Accepts numbers and strings like `"4.5"`, `"5s"`, `"5秒"`.
 */
export function parseDurationInteger(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value) : NaN
  if (typeof value === 'string') {
    const cleaned = value.trim().replace(/(秒|sec|seconds|s)$/i, '').trim()
    if (!cleaned) return NaN
    const num = Number(cleaned)
    return Number.isFinite(num) ? Math.round(num) : NaN
  }
  return NaN
}

/**
 * Clamp and round a shot duration to a positive integer second count.
 * @param {unknown} value
 * @param {{min?: number, max?: number, fallback?: number}} [options]
 */
export function normalizeShotDuration(value, { min = 1, max = 20, fallback } = {}) {
  const lower = Math.max(1, Math.round(Number(min) || 1))
  const upper = Math.max(lower, Math.round(Number(max) || 20))
  const parsed = parseDurationInteger(value)
  if (!Number.isFinite(parsed) || parsed <= 0) {
    const defaultValue = Number.isFinite(Number(fallback)) ? Math.round(Number(fallback)) : Math.min(upper, lower + 1)
    return Math.min(upper, Math.max(lower, defaultValue))
  }
  return Math.min(upper, Math.max(lower, parsed))
}

/**
 * Estimate one line's spoken duration.
 * @param {string} text dialogue/monologue, optionally prefixed with "角色：".
 * @param {object} options `{ tone, speaker, isOS, rate: 'slow'|'normal'|'fast'|'very_fast'|number }`.
 * @returns {{characters:number, rate:number, speech_seconds:number, pause_seconds:number, total_seconds:number, tone:string}}
 */
export function estimateDialogueTiming(text, options = {}) {
  const body = spokenText(text)
  const characters = countSpeechChars(body)
  const tone = inferTone(text, options)
  const profile = TONE_PROFILES[tone] ?? TONE_PROFILES.平静
  const baseRate = Number(options.rate) > 0
    ? Number(options.rate)
    : (SPEECH_RATES[options.rate] ?? SPEECH_RATES.normal)
  const rate = baseRate * profile.rate
  if (characters === 0) {
    return { characters: 0, rate: round1(rate), speech_seconds: 0, pause_seconds: 0, total_seconds: 0, tone }
  }
  const punctuation = (body.match(/[，。！？；、,.!?;]/g) ?? []).length
  const ellipsis = (body.match(ELLIPSIS) ?? []).length
  const dash = (body.match(DASH) ?? []).length
  const speech = characters / rate
  const pause = Math.min(3, 0.2 + punctuation * 0.18 + ellipsis * 0.35 + dash * 0.2) * profile.pause
  return {
    characters,
    rate: round1(rate),
    speech_seconds: round1(speech),
    pause_seconds: round1(pause),
    total_seconds: round1(speech + pause),
    tone,
  }
}

/**
 * Estimate the duration a shot needs for its dialogue plus a small action buffer.
 * @param {object} input `{ dialogue, action, tone, budget: {min,max}, rate }`.
 */
export function recommendShotDuration({ dialogue, action = '', tone, budget = {}, rate } = {}) {
  const timing = estimateDialogueTiming(dialogue, { tone, rate })
  const clauses = String(action ?? '').split(/[，。；,;]/).filter((piece) => piece.trim()).length
  const actionBuffer = Math.min(1.4, 0.45 + clauses * 0.15)
  const needed = timing.total_seconds > 0 ? timing.total_seconds + actionBuffer : 0
  const lower = Math.max(1, Math.round(Number(budget.min) || 1))
  const upper = Math.max(lower, Math.round(Number(budget.max) || 10))
  const recommended = needed > 0 ? Math.max(lower, Math.min(upper, Math.ceil(needed))) : lower
  return {
    timing,
    action_buffer: round1(actionBuffer),
    needed_seconds: round1(needed),
    recommended_seconds: recommended,
    over_budget: needed > upper + 0.15,
  }
}

/**
 * Compare a shot's planned duration with the timing estimate.
 * @returns audit `{ timing, needed_seconds, recommended_seconds, over_budget, shortfall_seconds, warning }`.
 */
export function auditShotTiming({ dialogue, action, duration_sec, tone, rate, budget } = {}) {
  const parsedDuration = parseDurationInteger(duration_sec)
  const duration = Number.isFinite(parsedDuration) && parsedDuration > 0 ? Math.max(1, parsedDuration) : 0
  const normalizedBudget = budget ?? { min: 1, max: Math.max(10, duration || 10) }
  const recommendation = recommendShotDuration({ dialogue, action, tone, rate, budget: normalizedBudget })
  const shortfall = recommendation.needed_seconds > duration
    ? round1(recommendation.needed_seconds - duration)
    : 0
  return {
    ...recommendation,
    duration_seconds: duration,
    shortfall_seconds: shortfall,
    warning: shortfall > 0.15,
  }
}

/** Only retime a complete, contiguous source timeline. Never hide invalid source ranges. */
export function retimePhases(phases, from, to, offset = 0) {
  if (!Array.isArray(phases) || !phases.length || !(from > 0 && to > 0)) return phases
  let cursor = 0
  const result = []
  for (const phase of phases) {
    const match = String(phase?.t || '').match(/^(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)s?$/u)
    if (!match || Number(match[1]) !== cursor || Number(match[2]) <= cursor) return phases
    const scale = n => Math.round((offset + n * to / from) * 1000) / 1000
    const start = scale(cursor)
    cursor = Number(match[2])
    result.push({ ...phase, t: `${start}-${scale(cursor)}s` })
  }
  return cursor === from ? result : phases
}
