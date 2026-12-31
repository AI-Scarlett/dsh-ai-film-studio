// Keep offsets in the original JS string. A nested quotation is part of
// its parent. Never let a missing quote hide a later template section.
const paired = new Map([['“','”'],['「','」'],['『','』']])
const closes = new Set(paired.values())
export function promptQuotes(text,audio) {
  // A source quotation inside native narration can continue in the next
  // shot. Trust only the exact narration enclosed by the renderer, never
  // infer a missing delimiter from a free-form rewrite or visible caption.
  const line=audio?.speechRoute==='native' && audio.mode==='voice_over' && typeof audio.dialogue==='string'
    ? audio.dialogue.trim() : ''
  const native=line && /[“”「」『』]/u.test(line) && !/[\n\r]/u.test(line)
    ? ['：“'+line+'”',': "'+line+'"'].find(token=>text.includes(token)) : null
  const at=native?text.indexOf(native):-1
  const cue=native?.startsWith('：')?'画外音，画内人物不驱动对白口型':'Off-screen voice of '
  const bound=at>=0 && at===text.lastIndexOf(native) && text.slice(text.lastIndexOf('\n',at)+1,at).includes(cue)
    ? at+native.length-line.length-2 : -1
  const stack = [], spans = [], errors = new Set()
  let start = 0
  const fail = ch => errors.add(ch === '"' ? '提示词英文双引号未闭合' : '提示词中文引号未闭合或配对错误（请检查“”、「」与『』）')
  for (let i=0; i<text.length; i++) {
    if(i===bound && !stack.length) {
      spans.push({start:i,end:i+line.length+2,body:line})
      i+=line.length+1
      continue
    }
    const ch = text[i]
    if (ch === '\\' && stack.at(-1) === '"' && /["\\]/u.test(text[i+1])) { i++; continue }
    if (ch === '\n' || ch === '\r') {
      if (stack.length) fail(stack.at(-1))
      stack.length=0
    } else if (paired.has(ch) || (ch === '"' && stack.at(-1) !== '"')) {
      if (!stack.length) start=i
      stack.push(paired.get(ch) || ch)
    } else if (closes.has(ch) || ch === '"') {
      if (stack.pop() !== ch) fail(ch)
      else if (!stack.length) spans.push({start,end:i+1,body:text.slice(start+1,i)})
    }
  }
  if (stack.length) fail(stack.at(-1))
  return {spans,errors:[...errors]}
}

export function mapPromptQuotes(text, quoted=()=>'', outside=s=>s, spans=promptQuotes(text).spans) {
  let result='', at=0
  for(const span of spans) {
    result+=outside(text.slice(at,span.start),span)+quoted(text.slice(span.start,span.end),span)
    at=span.end
  }
  return result+outside(text.slice(at))
}

// Exact registered words alone do not distinguish a sign from a person
// reading it aloud. Require a local visual label and a bound first frame.
const visualCue=/(?:招牌|店招|门牌|路牌|标牌|牌匾|告示牌|指示牌|标语牌|广告牌|屏幕|海报|纸条|信封|纸面|牌面)(?:上|中)?(?:清楚地?|清晰地?)?(?:(?:写着|印着|显示|写有|印有|标有|刻着|刻有|标注|可见|为|是)\s*[：:]?|[：:])\s*$|\b(?:sign|signboard|placard|poster|screen|label)\s*(?:reads|shows|displays|:)\s*:?\s*$/iu
export function hasVisualCue(text,span) {
  const prefix=text.slice(text.lastIndexOf('\n',span.start)+1,span.start)
  return !/^(?:overall_soundscape|non_diegetic_music):/iu.test(prefix) && visualCue.test(prefix)
}

export function visualQuote(text,span,shot) {
  return !shot.no_text && shot.text_delivery==='first_frame' && !!shot.first_frame_image &&
    !!span.body.trim() && span.body===shot.text_in_frame && hasVisualCue(text,span)
}
