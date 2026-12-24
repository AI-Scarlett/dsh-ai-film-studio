/**
 * Defense line 1, zero-cost script gate.
 * Dialogue over 18 hanzi, literary diction, slang and anachronisms fail closed.
 */

const LITERARY = /竟然|倘若|宛如|不可理喻|毋庸置疑|显而易见|罢了|不禁/

function hanCount(text) {
  return (String(text).match(/[\u4e00-\u9fff]/g) ?? []).length
}

function dialogueLines(script) {
  return String(script).split(/\r?\n/).flatMap((line, index) => {
    const marked = line.split("[对白]").slice(1)
    return marked.map((chunk) => ({
      line: index + 1,
      text: chunk.split(/\[(?:OS|音效|SFX)/)[0].trim(),
    }))
  }).filter((item) => item.text)
}

/**
 * @param {string} script
 * @param {{ anachronismBlacklist?: string[], forbiddenSlang?: string[], lockedDialogueLines?: number[] }} [locks]
 */
export function precheckScript(script, locks = {}) {
  const failures = [], warnings = []
  const text = String(script ?? "")
  for (const item of dialogueLines(text)) {
    const words = hanCount(item.text)
    // Locked source lines go to a performance/timing review, never to automatic shortening.
    const notices = locks.lockedDialogueLines?.includes(item.line) ? warnings : failures
    if (words > 18) {
      notices.push({ rule: "DIALOGUE_TOO_LONG", line: item.line, detail: `${words} 字：${item.text}` })
    }
    if (LITERARY.test(item.text)) {
      notices.push({ rule: "LITERARY_DICTION", line: item.line, detail: item.text })
    }
  }
  for (const word of locks.forbiddenSlang ?? []) {
    if (word && text.includes(word)) failures.push({ rule: "FORBIDDEN_SLANG", detail: word })
  }
  for (const word of locks.anachronismBlacklist ?? []) {
    if (word && text.includes(word)) failures.push({ rule: "ANACHRONISM", detail: word })
  }
  return { ok: failures.length === 0, failures, warnings }
}
