import {dialogueLines,speechLength,scriptRows} from './dialogue-lines.mjs'
import {literaryQuestions} from './literary-review.mjs'
export {dialogueLines}

/**
 * Defense line 1, zero-cost script gate.
 * Dialogue over 18 hanzi, literary diction, slang and anachronisms fail closed.
 */

const LITERARY = /竟然|倘若|宛如|不可理喻|毋庸置疑|显而易见|罢了|不禁/

/**
 * @param {string} script
 * @param {{ anachronismBlacklist?: string[], forbiddenSlang?: string[], lockedDialogueLines?: number[] }} [locks]
 */
export function precheckScript(script, locks = {}) {
  const failures = [], warnings = []
  const text = String(script ?? "")
  const turns=dialogueLines(text)
  const markedLocks=turns.some(t=>t.locked)
  if (!turns.length && !locks.allowSilent) failures.push({rule:"DIALOGUE_UNREADABLE",detail:"未识别到发言，无法核验对白。已确认的无对白剧本可设置 allowSilent"})
  if (!markedLocks && locks.lockedDialogueLines?.some(n=>!turns.some(t=>t.line===n)))
    failures.push({rule:"LOCKED_LINE_MISSING",detail:"锁定行未匹配到对白，请按原文物理行号核对"})
  for (const item of turns) {
    const words = speechLength(item.text)
    // Locked source lines go to a performance/timing review, never to automatic shortening.
    const notices = (item.voiceOver || item.locked || (!markedLocks && locks.lockedDialogueLines?.includes(item.line))) ? warnings : failures
    if (words > 18) {
      notices.push({ rule: "DIALOGUE_TOO_LONG", line: item.line, detail: `${words} 字：${item.text}` })
    }
    if (LITERARY.test(item.text)) {
      notices.push({ rule: "LITERARY_DICTION", line: item.line, detail: item.text })
    }
  }
  const rows=scriptRows(text.split(/\r?\n/u))
  for(const [rule,words] of [['FORBIDDEN_SLANG',locks.forbiddenSlang],['ANACHRONISM',locks.anachronismBlacklist]]){
    for(const word of words??[]){
      const hit=word && rows.find(row=>row.raw.includes(word))
      if(hit)failures.push({rule,line:hit.index+1,detail:word})
    }
  }
  const questions=literaryQuestions(turns,locks.character_bios)
  return { ok: failures.length === 0, failures, warnings,...(questions.length?{literaryQuestions:questions}:{}),
    ...(locks.lockedDialogueLines?.length?{lockSource:markedLocks?'inline':'lines'}:{}),
    dialogueCount:turns.filter(t=>!t.voiceOver).length,voiceOverCount:turns.filter(t=>t.voiceOver).length,speechCount:turns.length, lockedCount:turns.filter(t=>t.locked || (!markedLocks && locks.lockedDialogueLines?.includes(t.line))).length }
}
