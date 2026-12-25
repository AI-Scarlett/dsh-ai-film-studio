// Read Markdown speaker turns and legacy marked lines without mistaking an
// action's quoted sound effect or a quality checklist for spoken dialogue.
export function dialogueLines(script) {
  return String(script).split(/\r?\n/).flatMap((raw,index) => {
    const line=raw.replace(/\\?\*{1,2}/gu,"").trim().replace(/^(?:[-+•]|\d+[.、])\s*/u,"")
    const locked=/\bLOCKED\b/iu.test(line)
    const marked=line.split("[对白]")
    if(marked.length>1) return marked.slice(1).map(chunk=>({
      line:index+1,locked,speaker:marked[0].split(/[：:（(]/u)[0].trim(),
      text:chunk.split(/\[(?:OS|音效|SFX)|\x60?LOCKED\b/iu)[0].trim()
    }))
    const speaker=line.match(/^([\p{L}\p{N}·_ ]{1,24}?)(?:[（(][^）)]*[）)])?\s*[：:]\s*([“「『"].*)$/u)
    if(!speaker || /^(?:动作|音效|说明|场景|结论|画面|对白|提示词|Sound|LOCKS)$/iu.test(speaker[1].trim()))return []
    return [...speaker[2].matchAll(/“([^”]+)”|「([^」]+)」|『([^』]+)』|"([^"]+)"/gu)].map(m=>({
      line:index+1,locked,speaker:speaker[1].trim(),text:m.slice(1).find(Boolean).trim()
    }))
  }).filter(item=>item.text)
}
