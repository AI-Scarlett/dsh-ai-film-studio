// Script rows only. An exported production document may also contain QA text,
// prompts, time sheets and JSON copies of the same dialogue.
// Digit strings (numbers, years, IDs) use a conservative digit-by-digit
// reading. Count the decimal point and 百分之, and preserve foreign words.
export function speechCounts(text){
  const raw=String(text).normalize('NFKC').replace(/(\d+(?:\.\d+)?)%/gu,'百分之$1').replace(/(?<=\d)\.(?=\d)/gu,'点')
  const chars=(raw.match(/[\p{Script=Han}\d]/gu)||[]).length
  const words=(raw.replace(/[\p{Script=Han}\d]/gu,' ').match(/\p{L}+(?:['’]\p{L}+)*/gu)||[]).length
  return {chars,words}
}
export function speechLength(text){
  const {chars,words}=speechCounts(text)
  return chars+words
}

const marker=/\[(对白|OS(?:\/画外音)?|画外音|旁白)\]/iu
const speakerName=/^[\p{L}\p{N}·_ ]{1,24}$/u
const ignore=/^(?:动作|音效|说明|场景|结论|画面|对白|提示词|Sound|LOCKS|备注|质检|审核|示例|台词|对白统计|时长|证据)$/iu
const cleanName=name=>name.replace(/[（(][^）)]*[）)]\s*$/u,'').trim()
const quotes=/“([^”]+)”|「([^」]+)」|『([^』]+)』|"([^"]+)"/gu
// Preserve original line indices for evidence. Prefer a named screenplay
// section, then recognizable scene fences, then plain script input.
export function scriptRows(lines){
  const rows=[],sections=[]
  let fence=null
  const scene=/^\s*(?:#{1,6}\s*)?(?:第\s*[\d一二三四五六七八九十百零〇]+\s*场|场景\s*[\d一二三四五六七八九十百零〇]+|【人物】|(?:INT|EXT)\.)/iu
  for(const [index,raw] of lines.entries()){
    const delimiter=raw.match(/^\s*(\x60{3,}|~{3,})[ \t]*(.*)$/u)
    if(delimiter){
      if(!fence)fence={lang:delimiter[2].trim(),token:delimiter[1],scene:false,prompt:false}
      else if(delimiter[1].startsWith(fence.token) && !delimiter[2].trim())fence=null
      continue
    }
    const head=!fence && raw.match(/^\s*(#{1,6})\s+(.+)$/u)
    if(head){
      const level=head[1].length,title=head[2].replace(/[*_\x60]/gu,'')
      sections.length=level
      const skip=level>1 && /附录|示例|质检|审核|审查|分镜|提示词|回溯|删戏测试记录|故事圣经|资产清单|自检|复盘/u.test(title)
      const named=!skip && /(?:场次|分场|拍摄|正片|完整|终版)剧本|(?:^|[、\s.])剧本(?:$|正文|[（(：:\s])|screenplay|screenwriter/iu.test(title)
      const possible=scene.test(raw)||/^四、\s*$/u.test(title)
      if(named && !sections.some(s=>s.appendix))sections.length=0
      sections[level]={skip,named,possible,appendix:/附录|示例/u.test(title)}
      continue
    }
    // A divider can end a nested note inside a screenplay. Explicitly
    // marked new turns resume the enclosing script, never an appendix.
    if(!fence && /^---+\s*$/u.test(raw) && sections.some(s=>s.named) &&
      !sections.some(s=>s.appendix))sections.length=sections.findIndex(s=>s?.named)+1
    if(sections.some(s=>s.skip))continue
    if(fence){
      if(!/^(?:text|txt|剧本|screenplay|markdown|md)?$/iu.test(fence.lang))continue
      if(scene.test(raw) || /^(?:剧本|screenplay)$/iu.test(fence.lang))fence.scene=true
      if(/^\s*(?:绑定图 |References @|\[\s*\d[\d.:]*\s*(?:s|秒)?\s*[-–—])/iu.test(raw))fence.prompt=true
    }
    if(raw.trim() && !/^\s*[|>#]/u.test(raw))rows.push({index,raw,fence,possible:sections.some(s=>s.possible),named:sections.some(s=>s.named)})
  }
  const available=rows.filter(r=>!r.fence?.prompt)
  const named=available.some(r=>r.named)
  const scope=named?'named':available.some(r=>r.possible)?'possible':null
  const scoped=scope?available.filter(r=>r[scope]):available
  const framed=scoped.some(r=>r.fence?.scene)
  return framed?scoped.filter(r=>r.fence?.scene || named && (r.fence || marker.test(r.raw) || /^\s*△/u.test(r.raw))):scoped
}

// Separate adjacent labelled turns without inventing new physical lines.
function labelledParts(raw){
  const marks=[...raw.matchAll(new RegExp(marker,'giu'))]
  if(marks.length<2)return [raw]
  const offsets=[0]
  for(const m of marks.slice(1)){
    const prefix=raw.slice(0,m.index)
    const speaker=prefix.match(/(?:^|[\s。！？；!?.”」])([\p{L}\p{N}·_]{1,24}(?:[（(][^）)]*[）)])?\s*[：:]\s*)$/u)
    offsets.push(m.index-(speaker?.[1].length||0))
  }
  return offsets.map((start,i)=>raw.slice(start,offsets[i+1]))
}

export function dialogueLines(script) {
  const lines=String(script).split(/\r?\n/u)
  const result=[]
  for(const {index,raw:row} of scriptRows(lines))for(const raw of labelledParts(row)){
    const line=raw.replace(/\\?\*{1,2}/gu,'').trim().replace(/^(?:[-+•]|\d+[.、])\s*/u,'')
    const locked=/\bLOCKED\b/iu.test(line)
    const add=(speaker,text,os=false)=>{
      text=text.trim()
      if(text) result.push({line:index+1,locked,speaker,text,...(os?{voiceOver:true}:{})})
    }
    const mark=line.match(marker)
    if(mark){
      const prefix=line.slice(0,mark.index).trim()
      if(prefix && !/[：:]$/u.test(prefix))continue
      let name=cleanName(prefix.replace(/[：:]$/u,''))
      if(name && (!speakerName.test(name)||ignore.test(name)))continue
      const os=mark[1]!=='对白'
      let text=line.slice(mark.index+mark[0].length).split(/\[(?:OS|对白|音效|SFX|旁白|画外音)|\x60?LOCKED\b/iu)[0].trim()
      if(!name){
        const inner=text.match(/^([\p{L}\p{N}·_ ]{1,24}(?:[（(][^）)]*[）)])?)[：:]\s*(.+)$/u)
        // A clock in a voiceover (e.g. "凌晨两点：…") is spoken too.
        if(inner && !/(?:点|分|秒)$|^(?:凌晨|上午|下午|早晨|晚上)/u.test(inner[1])){
          name=cleanName(inner[1]);text=inner[2]
        }
      }
      const pieces=[...text.matchAll(quotes)]
      if(os && pieces.length && /^(?:.*(?:童声|语音|说|喊|念|声响|录音|一句))?[「“"『]/u.test(text))
        text=pieces.map(m=>m.slice(1).find(Boolean)).join('')
      add(name,text,os)
      continue
    }
    const speaker=line.match(/^([\p{L}\p{N}·_ ]{1,24}?)(?:[（(][^）)]*[）)])?\s*[：:]\s*([“「『"].*)$/u)
    if(!speaker || ignore.test(speaker[1].trim()))continue
    for(const m of speaker[2].matchAll(quotes))add(speaker[1].trim(),m.slice(1).find(Boolean))
  }
  return result
}
