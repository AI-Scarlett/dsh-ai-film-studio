// Dialogue can itself contain a style label. It is never a template field.
const quotes = /“[^”\n]*”|「[^」\n]*」|『[^』\n]*』|"[^"\n]*"/gu
const tag = /(?:影调风格|Tone & Style)[：:]|【风格】/iu
const clean = value => String(value || '').trim().replace(/[。.\s]+$/u,'')

export function readStyle(text) {
  const visual = String(text || '').replace(quotes,'')
  return clean(visual.match(/【风格】([^【\n]*)【场景】/u)?.[1] ?? visual.match(/(?:影调风格|Tone & Style)[：:][ \t]*([^\n]+)/iu)?.[1])
}

// Only fill an absent field before review. Never overwrite a conflicting style,
// append a seventh section, or put untranslated Chinese into an English prompt.
export function restoreStyle(text, tone, dialect) {
  const value = clean(tone)
  const visual = text.replace(quotes,'')
  if (!text.trim() || !value || /[\r\n]/u.test(value) || tag.test(visual)) return text
  if (dialect.lang==='en' && /\p{Script=Han}/u.test(value)) return text
  if (dialect.template==='directing') {
    if (!/【人物】[^【]+【场景】/u.test(visual)) return text
    return text.replace(/【人物】[^【]+(?=【场景】)/u, row=>`${row}【风格】${value}。`)
  }
  const style = dialect.lang==='en' ? `Tone & Style: ${value}.` : `影调风格：${value}。`
  if (dialect.multiline) return text.replace(/^summary:[ \t]*\S[^\r\n]*/mu,row=>`${clean(row)}。${style}`)
  return `${clean(text)}${dialect.lang==='en'?'. ':'。'}${style}`
}
