// Script rows only. An exported production document may also contain QA text,
// prompts, time sheets and JSON copies of the same dialogue.
export function speechLength(text) {
  return (String(text).match(/\p{Script=Han}|[a-zA-Z]+(?:['’][a-zA-Z]+)*|\d/gu)||[]).length
}

const marker=/\[(对白|OS(?:\/画外音)?|画外音|旁白)\]/iu
const speakerName=/^[\p{L}\p{N}·_ ]{1,24}$/u
const ignore=/^(?:动作|音效|说明|场景|结论|画面|对白|提示词|Sound|LOCKS|备注|质检|审核|示例|台词|对白统计|时长|证据)$/iu
const cleanName=name=>name.replace(/[（(][^）)]*[）)]\s*$/u,'').trim()
const quotes=/“([^”]+)”|「([^」]+)」|『([^』]+)』|"([^"]+)"/gu
export function dialogueLines(script) {
  const lines=String(script).split(/\r?\n/u)
  const result=[]
  const fencedScript=/^\x60{3}(?:text|txt|剧本|screenplay)?[ \t]*\r?\n(?:第[^\n]{1,14}场|【人物】)/imu.test(script)
  let fence=false,skip=false,section=''
  for(const [index,raw] of lines.entries()){
    if(/^\s*\x60{3}/u.test(raw)){
      if(!fence){
        const lang=raw.trim().slice(3).trim()
        const body=[]
        for(let j=index+1;j<lines.length && !/^\s*\x60{3}/u.test(lines[j]);j++)body.push(lines[j])
        skip=!/^(?:text|txt|剧本|screenplay)?$/iu.test(lang) || /附录|示例|质检报告/u.test(section) ||
          body.some(s=>/^\s*(?:绑定图 |References @|\[\d+(?::\d+)?(?:\.\d+)?s?\s*[-–—])/u.test(s))
      }
      fence=!fence
      continue
    }
    if(!fence && /^#{1,6}\s/u.test(raw)){section=raw;continue}
    if(fencedScript && !fence || fence && skip || /^\s*[|>]/u.test(raw))continue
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
