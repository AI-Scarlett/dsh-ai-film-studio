import {speechFields} from './oii-evidence.mjs'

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
export function speechBudget(text,span,direction=''){
  const {chars,words}=speechCounts(text)
  const slow=/慢拍|放慢|缓慢|慢速|慢半拍|慢悠悠|童声|儿童|低语|温厚平缓|哽咽|\bslow\b/iu.test(direction)
  const minimum=chars/(slow?3:4.2)+words/(slow?2.2:2.8)
  const rate=(chars+words)/span
  // This safety bound is an editorial sanity check, not a vendor restriction.
  const extreme=chars/8.4+words/5.6>span+.0005
  const message=minimum>span+.0005
    ? (chars+words)+' 字 / '+rate.toFixed(2)+' 字每秒，净发声窗 '+Number(span.toFixed(3))+' 秒，'+(slow?'慢速或童声':'常速')+'估时 '+Number(minimum.toFixed(3))+' 秒，'+(extreme?'严重超速，请重排或拆句':'请试读')
    : ''
  return {minimum,message,extreme}
}

export function speechLength(text){
  const {chars,words}=speechCounts(text)
  return chars+words
}

const marker=/\[(对白|OS(?:\/画外音)?|画外音|旁白)\]/iu
export const hasSpeechMark=text=>marker.test(text)
const speakerName=/^[\p{L}\p{N}·_ ]{1,24}$/u
const ignore=/^(?:动作|音效|说明|场景|结论|画面|对白|提示词|Sound|LOCKS|备注|质检|审核|示例|台词|对白统计|时长|证据)$/iu
// Stage directions belong to the performance. Read them before removing
// quote delimiters, so a literal parenthesis inside the line stays audible.
export function splitSpeechLine(line){
  const before=line.match(/^[（(]([^）)]+)[）)]\s*(?=\S)/u)
  const body=line.slice(before?.[0].length||0).trim()
  const text=body.replace(/^(?:“([\s\S]+)”|「([\s\S]+)」|『([\s\S]+)』|"([\s\S]+)")[。.]?$/u,(_,a,b,c,d)=>a||b||c||d)
  return {body,text,direction:before?.[1]||''}
}
// Keep an explicit narrative description out of the speaker's name.
// Do not infer a speaker for an unattributed quote or a bare pronoun.
export function narrativeLabel(value){
  const found=value.match(/^([\p{Script=Han}]{2,4}?)((?:立刻|马上|瞬间|忽然|突然|随即|赶紧|连忙|急忙|慢慢)?(?:换上|露出|摆出|收起|挤出).{0,12}(?:表情|笑容|神色|笑脸|笑意))$/u)
  return found?{name:found[1],direction:found[2]}:null
}
const quotes=/“([^”]+)”|「([^」]+)」|『([^』]+)』|"([^"]+)"/gu
// A screen cue labels visible text, even when its payload looks like a
// speaker turn. Split only at boundaries outside quotes, retaining the
// physical line and leaving ordinary dialogue, including quoted UI, intact.
const screenCue=/^(?:\*{1,2}|【)?(?:屏显|(?:手机|电脑|电视)?屏幕(?:上)?(?:显示|文字|字幕|提示|弹出|写着)?|手机(?:显示|弹出)|(?:上|下)方显示)(?:\*{1,2}|】)?\s*(?:[：:](?!\s*\[(?:对白|画外音|旁白|OS))|(?=[「“『"]))/u
const nextTurn=/^(?:\[(?:对白|旁白|画外音|OS)|(?:\*{1,2})?[\p{L}\p{N}·_／/ -]{1,24}(?:[（(][^）)]*[）)])?(?:\*{1,2})?\s*[：:])/u
const quoteEnds=new Map([['「','」'],['“','”'],['『','』'],['"','"'],['（','）'],['(',')']])
export function screenParts(value){
  if(!/屏幕|屏显|手机|方显示/u.test(value) || timedRow.test(value) || shotRow.test(value))return
  const visible=[],rest=[],stack=[]
  let start=0,screen=screenCue.test(value)
  function push(end){
    const part=value.slice(start,end).trim()
    if(part)(screen?visible:rest).push(part)
  }
  for(let i=0;i<value.length;i++){
    const ch=value[i]
    if(stack.at(-1)===ch){stack.pop();continue}
    if(quoteEnds.has(ch)){stack.push(quoteEnds.get(ch));continue}
    if(stack.length || !/[；;。，,！？]/u.test(ch))continue
    const next=value.slice(i+1).trimStart()
    const nextScreen=screenCue.test(next)
    if(!nextScreen && !(screen && nextTurn.test(next)))continue
    push(!screen && /[。！？]/u.test(ch) && !/[」”』"]$/u.test(value[i-1])?i+1:i)
    start=i+1
    screen=nextScreen
  }
  push(value.length)
  if(visible.length)return {visible,rest}
}

const dialogueField=/^(?:【(?:台词对白|人物对话|人物对白|人物台词|对白|台词)】\s*[：:]?|(?:台词对白|人物对话|人物对白|人物台词|对白|台词)\s*[：:])\s*/u
const voiceLabel=/^(?:画外音|旁白|独白)\s*[/／·-]\s*/u
const voice=/(?:画外音?|旁白|独白|心声|内心|\b(?:V\.?O|O\.?S)\b|voice[-_ ]?over)/iu

// Old shot ledgers interleave dialogue and blocking in one physical row.
// Require an explicit speaker label or a repeated, locally attested name.
// Unattributed quotations stay unresolved for independent reading.
// Keep recognition and conversion on the same matcher. Do not consume
// just the numeric prefix of malformed clocks such as 00:65.
const stamp=String.raw`(?:\d{1,3}[:：](?:[0-5]\d[:：])?[0-5]\d|\d+)(?:\.\d{1,3})?`
const wholeStamp=new RegExp('^'+stamp+'$','u')
export const timedRow=new RegExp(String.raw`^(\d{1,3})\s+(${stamp})\s*(?:秒|s)?\s*[-–—至~～]\s*(${stamp})(?![\d:：.])(?:\s*(?:秒|s(?![a-z])))?\s*`,'iu')
export function sourceSeconds(t){
  if(!wholeStamp.test(t))return NaN
  const [clock,fraction='']=t.split('.')
  const ms=clock.split(/[:：]/u).reduce((v,part)=>v*60+Number(part),0)*1000+Number(fraction.padEnd(3,'0'))
  return Number.isSafeInteger(ms)?ms/1000:NaN
}
export function ledgerWindow(value){
  const m=value.match(timedRow)
  return m && {index:Number(m[1]),startSec:sourceSeconds(m[2]),endSec:sourceSeconds(m[3])}
}
export const shotRow=/^S\d{2,4}\s+/u
// Stage directions such as "轻声说" recur on many lines and are not
// consequently character names. Require a separately attested speaker.
const deliveryOnly=/^(?:轻声|低声|小声|高声|大声|齐声|柔声|沉声|哽咽|笑着|哭着|缓缓|慢慢|急忙|随后|接着|平静地|小心地|轻轻地?)$/u
const describedSpeech=/(?:同时|一边|轻声|低声|小声|高声|大声|齐声|柔声|沉声|哽咽|笑着|哭着|缓缓|慢慢|急忙|随后|接着|平静地|小心地|轻轻地?|笑)?(?:说|劝|问|答|叫|喊|道)$/u
// A conversation can change speakers every row. Require a second, independent
// mention in the setting or another row, never in the spoken words. Start
// again after sentence punctuation so an earlier listener cannot take a turn.
const beforeLedger=/^(?:\d+[:：]\d|9[:：](?:16|21))\s*[。；;，,]\s*(.+)$/u
export function ledgerSetting(rows,marker=timedRow){
  const i=rows.findIndex(v=>marker.test(v))
  return i>0?rows[i-1].match(beforeLedger)?.[1]?.replace(quotes,'')||'':''
}
const kin=/^(?:父亲|母亲|爸爸|妈妈|老爸|老妈|女儿|儿子|老人|奶奶|爷爷|老太太|弟弟|妹妹|姐姐|哥哥|丈夫|妻子|外公|外婆|孩子|老师|司机)$/u
const subject=/^(?:把|向|望|仍|抬|站|坐|说|问|答|低|轻|笑|哭|摸|看|抚|拉|伸|蹲|转|摇|点|收|端|捧|推|拿|喘|尝|眼|叫|凑|睁|闭|指|拍|替|冲|举|靠|朝|抓|扶|握|喊|放|躺|走|跑|停|拎|摘|系|对|在|，|：|:)/u
function settingSpeakers(sentence,setting){
  if(!setting)return []
  const found=[]
  for(const n of [2,3,4]){
    const name=sentence.slice(0,n)
    if(!/^[\p{Script=Han}]{2,4}$/u.test(name) || !setting.includes(name) || deliveryOnly.test(name) || !subject.test(sentence.slice(n)))continue
    if(kin.test(name) || /^(?:[老小阿][\p{Script=Han}]|[\p{Script=Han}](?:师傅|医生|老师|大爷|大娘|奶奶|爷爷|阿姨|叔叔|警官))$/u.test(name) ||
       !/^(?:他|她|这|那|在|从|把|只|然后|接着|两人|对方|窗外|门外|画外|声音|此时)/u.test(name) && setting.split(name).slice(1).some(t=>/^(?:[，。；、]|$|穿|戴|坐|站|在|和|与|正|手|身)/u.test(t)))found.push(name)
  }
  return found
}
function ledgerTurns(value,names,setting){
  const marker=value.match(timedRow)||value.match(shotRow)
  if(!marker)return
  const turns=[]
  let last=marker[0].length
  for(const match of value.matchAll(/“([^”]+)”|「([^」]+)」|『([^』]+)』/gu)){
    const prefix=value.slice(last,match.index).trim()
    last=match.index+match[0].length
    const sentence=prefix.split(/[。！？；]/u).at(-1).trim()
    const label=sentence.split(/[，,]/u).at(-1).replace(/[：:]$/u,'').trim()
    if(screenCue.test(label+'：'))continue
    const off=label.match(/^([\p{Script=Han}]{2,6}?)(?:的)?(?:画外音(?:又|再|接着)?(?:说|问|答|响起)?|声音从画外传来)$/u)
    const voiced=off && (/^(?:成年|年幼|年轻)?(?:父亲|母亲|爸爸|妈妈|女儿|儿子|老人|奶奶|爷爷|丈夫|妻子)$/u.test(off[1]) || names.includes(off[1]) || setting.includes(off[1]))?off[1]:null
    if(!voiced && !/(?:[：:]|说|问|劝|答|喊|道|叫|叫了?一声|喊了?一声)$/u.test(prefix))continue
    const aged=label.match(/^(\d{1,3}岁(?:老)?(?:母亲|父亲|女儿|儿子|老人|男孩|女孩|爷爷|奶奶|姐姐|妹妹|哥哥|弟弟))/u)?.[1]
    // A separate action in this row and the cast description can both
    // attest a one-off speaker. Do not learn names from spoken quotes.
    const exact=label.replace(/^同时/u,'').replace(describedSpeech,'')
    // The second 一边 may follow a complete action on the same line.
    // Require the name to be attested in the setting, never inside a quote.
    const parallel=sentence.match(/^([\p{Script=Han}]{2,4})一边[^。！？]{1,70}一边(?:说|问|答|喊)[：:]?$/u)?.[1]
    const synchronous=parallel && setting.includes(parallel) && !deliveryOnly.test(parallel) &&
      !/^(?:两人|他们|她们|大家|有人|对方|画外|旁白|声音)$/u.test(parallel)?parallel:null
    const actor=label!==exact && /^[\p{Script=Han}]{2,4}$/u.test(exact) && setting.includes(exact) &&
      !deliveryOnly.test(exact) && !/^(?:她们|他们|有人|大家|两人|对方|画外|旁白|同时|一起|随后|接着|突然|立刻|马上|慢慢|转身|然后|此时|声音|只听|一边)/u.test(exact) &&
      prefix.slice(0,-sentence.length).includes(exact)
    const pool=[...new Set([...names,...settingSpeakers(label,setting),...settingSpeakers(sentence,setting),...(actor?[exact]:[])])]
    const named=pool.filter(n=>label.startsWith(n) && (describedSpeech.test(label.slice(n.length)) || subject.test(label.slice(n.length)) || label===n))
    const candidates=named.length?named:pool.filter(n=>sentence.startsWith(n) || label.startsWith(n))
    const concurrent=actor && label.startsWith('同时'+exact)?exact:synchronous
    const speaker=voiced || aged || (concurrent && candidates.every(n=>n===concurrent)?concurrent:candidates.length===1?candidates[0]:null)
    if(!speaker)return
    turns.push({speaker,mode:voiced || voice.test(label)?'voice_over':'on_screen',text:match[1]||match[2]||match[3],direction:prefix})
  }
  return turns.length?turns:undefined
}
export function numberedTurns(numbered,setting=''){
  const names=new Set(),starts=new Map(),mentions=new Map()
  // Build an index once. Require the same candidate in two distinct rows.
  const bodies=numbered.map(row=>row.replace(timedRow,'').replace(shotRow,''))
  for(const body of bodies){
    const prefix=body.slice(0,2)
    starts.set(prefix,(starts.get(prefix)||0)+1)
    const found=new Set()
    for(const m of body.matchAll(/[\p{Script=Han}]{2,}/gu))for(let i=0;i<m[0].length;i++){
      for(let n=2;n<=4 && i+n<=m[0].length;n++)found.add(m[0].slice(i,i+n))
    }
    for(const name of found)mentions.set(name,(mentions.get(name)||0)+1)
  }
  if(numbered.length>=2)for(const body of bodies){
    const familiar=body.match(/^(?:老|小|阿)[\p{Script=Han}](?=把|向|说|笑|看|转|摇|抬|低|点|伸|拿|走|跑|答|问|劝|站|坐)/u)?.[0]
    if(familiar && starts.get(familiar)>1)names.add(familiar)
    const titled=body.match(/^([\p{Script=Han}](?:师傅|医生|老师|大爷|大娘|奶奶|爷爷|阿姨|叔叔|警官))(?=[，。；：]|把|向|望|看|仍|抬|站|坐|说|问|答|低|轻|笑)/u)?.[1]
    if(titled && mentions.get(titled)>1)names.add(titled)
    for(const m of body.matchAll(/(?:^|[。，；！？])([\p{Script=Han}]{2,10})[：:]?[“「『]/gu)){
      const name=m[1].replace(describedSpeech,'')
      if(name!==m[1] && name.length>=2 && name.length<=4 && !deliveryOnly.test(name) && mentions.get(name)>1)names.add(name)
    }
  }
  const candidates=[...names]
  return new Map(numbered.map(v=>[v,ledgerTurns(v,candidates,timedRow.test(v)?setting:'')]))
}

const notSpeaker=/^(?:无(?:台词|对白|对话)?|静音|无声|无人说话|字幕(?:提示)?|镜头叙事功能|分镜功能|叙事功能|画面描述|人物动作|人物表情与微动作|声音|音乐与音效|环境音|配乐|SFX|BGM)$/iu
const productionField=/^(?:角色|人物|道具|时间|地点|场次|场景|情绪|状态锁|光影|转场|摄影|机位|镜头|景别|画幅|运镜|音乐|旁注|环境|字卡|叙事字幕|片尾字幕|结尾钩子|音效|动作|灯光|表演|内外景|风格|标题|画面|背景|时空信息|服装|叙事功能|字幕)(?:设定|说明|提示|标注|介绍|信息|参数|描述|要求|清单|关系|小传|动作|设计)?$/u
const stripBullet=row=>row.trim().replace(/^(?:[-+⚬●○•◆►]|\d+[.、])\s*/u,'')
const stripMarkup=row=>stripBullet(row.replace(/\\?\*{1,2}/gu,''))
function castVoice(previous,turn){
  if(!previous || /画内|同步口型/u.test(turn.direction))return false
  // A role qualifier applies only on the adjacent cast row of this shot.
  const row=stripMarkup(previous).match(/^(?:角色|人物)\s*[：:]\s*(.+)$/u)
  return !!row && row[1].split(/[、；;]/u).some(field=>{
    const cast=field.trim().match(/^([^（(]+)[（(]([^）)]+)[）)]$/u)
    return cast && cast[1].trim()===turn.speaker && voice.test(cast[2])
  })
}
// The OII reader handles quote boundaries, direction tails, captions and
// several speakers on one row. Keep this callback independent of source.mjs
// (which itself calls dialogueLines when it sees a bracketed cue).
function fieldTurn(value){
  const m=value.match(/^([\p{L}\p{N}·_ .／/-]{1,32}?)(?:[（(]([^）)]*)[）)])?\s*[：:]\s*(.+)$/u)
  if(!m)return null
  const raw=m[1].trim(),direction=m[2]||''
  const speaker=raw.replace(voiceLabel,'')
    .replace(/(?:画外音|旁白|[ ·/／-](?:V\.?O\.?|O\.?S\.?))$/iu,'').trim()||raw
  if(!speakerName.test(speaker) || ignore.test(speaker) || notSpeaker.test(speaker))return null
  return {speaker,text:m[3].replace(/^“(.*)”$/u,'$1'),direction,voiceOver:voice.test(raw+' '+direction)}
}
// Preserve original line indices for evidence. Prefer a named screenplay
// section, then recognizable scene fences, then plain script input.
export function scriptRows(lines,voiceOnly){
  const rows=[],sections=[]
  // Keep original line numbers. A dialogue appendix is secondary only
  // when the same document actually contains a screenplay outside fences.
  let delimiter=''
  let inScript=false,hasLedger=false
  const hasScript=lines.some(line=>{
    const fence=line.match(/^\s*(\x60{3,}|~{3,})/u)?.[1]
    if(fence){if(!delimiter)delimiter=fence;else if(fence.startsWith(delimiter))delimiter='';return false}
    if(delimiter)return false
    if(/^#{1,6}\s/u.test(line)){
      if(/(?:分场|场次|拍摄|锁定|完整|终版)剧本/u.test(line) && !/质检|复盘|审核|示例/u.test(line))inScript=true
      else if(/逐句|对白清单|台词清单|分镜|质检|附录/u.test(line)){
        if(/逐句台词|逐句对白|对白清单|台词清单|对白汇总/u.test(line))hasLedger=true
        inScript=false
      }
      return false
    }
    return inScript && /[:：]\s*\S|无对白|无发声/u.test(line)
  })
  let fence=null,plainScene=false
  const scene=/^\s*(?:#{1,6}\s*)?(?:第\s*[\d一二三四五六七八九十百零〇]+\s*场|场景\s*[\d一二三四五六七八九十百零〇]+|【人物】|(?:INT|EXT)\.)/iu
  const board=/^(?:[一二三四五六七八九十\d]+[、.]\s*)?(?:导演|参考|完整)?分镜(?:脚本|视频提示词|表)?(?:[：:\s（(]|$)/u
  for(const [index,raw] of lines.entries()){
    const delimiter=raw.match(/^\s*(\x60{3,}|~{3,})[ \t]*(.*)$/u)
    if(delimiter){
      if(!fence)fence={lang:delimiter[2].trim(),token:delimiter[1],scene:false,prompt:false}
      else if(delimiter[1].startsWith(fence.token) && !delimiter[2].trim())fence=null
      continue
    }
    if(!fence && /^\s*(?:模块[\d一二三四五六七八九十]+\s*[：:]\s*)?附录(?:\s*$|[：:、\s])/u.test(raw)){
      sections.length=1
      sections[1]={skip:true,appendix:true}
      continue
    }
    const head=!fence && raw.match(/^\s*(#{1,6})\s+(.+)$/u)
    if(head){
      plainScene=false
      const level=head[1].length,title=head[2].replace(/[*_\x60]/gu,'')
      sections.length=level
      const skip=hasScript && /^(?:[一二三四五六七八九十\d]+[、.]\s*)?(?:逐句台词|对白清单|台词清单|逐句对白|对白汇总)(?:$|[（(：:])/u.test(title) || /^附录/u.test(title) || board.test(title) || level>1 && !scene.test(raw) && /回溯/u.test(title) || level>1 && /附录|示例|质检|审核|审查|分镜|提示词|删戏测试记录|故事圣经|资产清单|自检|复盘/u.test(title)
      const ledger=!hasScript && hasLedger && /逐句台词|逐句对白|对白清单|台词清单|对白汇总/u.test(title)
      const named=!skip && (ledger||/(?:场次|分场|拍摄|正片|完整|终版)剧本|(?:^|[、\s.])剧本(?:$|正文|[（(：:\s])|screenplay|screenwriter/iu.test(title))
      const possible=scene.test(raw)||/^四、\s*$/u.test(title)
      if(named && !sections.some(s=>s.appendix))sections.length=0
      sections[level]={skip,named,possible,appendix:/附录|示例/u.test(title),board:skip && /分镜/u.test(title)}
      continue
    }
    if(!fence && board.test(stripMarkup(raw))){
      sections.push({skip:true,board:true})
      continue
    }
    // A divider can end a nested note inside a screenplay. Explicitly
    // marked new turns resume the enclosing script, never an appendix.
    if(!fence && /^---+\s*$/u.test(raw) && sections.some(s=>s.named) &&
      !sections.some(s=>s.appendix||s.board))sections.length=sections.findIndex(s=>s?.named)+1
    if(sections.some(s=>s.skip))continue
    if(!fence){
      if(scene.test(raw))plainScene=true
      if(voiceOnly && !plainScene && !sections.some(s=>s.named||s.possible)){
        for(const m of stripMarkup(raw).matchAll(/(?:^|[。；;])\s*([\p{L}\p{N}·]{1,12})[，,：:]\s*只(?:出|有|用)画外音/gu))voiceOnly.add(m[1])
      }
    }
    if(fence){
      if(!/^(?:text|txt|剧本|screenplay|markdown|md)?$/iu.test(fence.lang))continue
      if(scene.test(raw) || /^(?:剧本|screenplay)$/iu.test(fence.lang))fence.scene=true
      if(/^\s*(?:绑定图 |References @|\[\s*\d[\d.:]*\s*(?:s|秒)?\s*[-–—])/iu.test(raw))fence.prompt=true
    }
    if(raw.trim() && !/^\s*[|>#]/u.test(raw))rows.push({index,raw,fence,plainScene,possible:sections.some(s=>s.possible),named:sections.some(s=>s.named)})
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
  // OII workbooks can quote the same lines in their introductory analysis.
  // Prefer an explicit screenplay when one exists in a combined delivery.
  const shots=lines.findIndex(s=>/^\s*(?:#{1,6}\s*)?模块[一二三四五六七八九十\d]+\s*[：:]\s*(?:全片逐镜头|完整脚本)/u.test(s))
  const voiceOnly=new Set()
  const rows=scriptRows(lines,voiceOnly).filter(r=>r.index>=shots || r.named)
  const inScript=r=>r.named || r.possible || r.plainScene || r.fence?.scene
  // Index names only in the selected screenplay. Never infer them from
  // examples, a later storyboard, or a second copy of the same script.
  const numbered=rows.flatMap(r=>{
    const v=stripMarkup(r.raw)
    return timedRow.test(v) || inScript(r) && shotRow.test(v)?[v]:[]
  })
  const ledger=numberedTurns(numbered,ledgerSetting(rows.map(r=>stripMarkup(r.raw))))
  for(const row of rows)for(const raw of (screenParts(stripBullet(row.raw))?.rest??[row.raw]).flatMap(labelledParts)){
    const {index}=row
    const stripped=stripMarkup(raw)
    const line=stripped.replace(dialogueField,'')
    const locked=/\bLOCKED\b/iu.test(line)
    const add=(speaker,text,os=false,direction='')=>{
      text=text.trim()
      if(text) result.push({line:index+1,locked,speaker,text,...(direction?{direction}:{}),...(os?{voiceOver:true}:{})})
    }
    if(timedRow.test(stripped) || shotRow.test(stripped)){
      if(timedRow.test(stripped) || inScript(row))for(const turn of ledger.get(stripped)||[])
        add(turn.speaker,turn.text,turn.mode==='voice_over')
      continue
    }
    const mark=line.match(marker)
    if(mark){
      const prefix=line.slice(0,mark.index).trim()
      if(prefix && !/[：:]$/u.test(prefix))continue
      let label=prefix.replace(/[：:]$/u,'').trim()
      const os=mark[1]!=='对白'
      let body=line.slice(mark.index+mark[0].length).split(/\[(?:OS|对白|音效|SFX|旁白|画外音)|\x60?LOCKED\b/iu)[0].trim()
      if(!label){
        const inner=body.match(/^([\p{L}\p{N}·_ ]{1,24}(?:[（(][^）)]*[）)])?)\s*[：:]\s*(.+)$/u)
        // A clock in a voiceover (e.g. "凌晨两点：…") is spoken too.
        if(inner && !/(?:点|分|秒)$|^(?:凌晨|上午|下午|早晨|晚上)/u.test(inner[1])){
          label=inner[1].trim();body=inner[2]
        }
      }
      const direct=label.match(/[（(]([^）)]*)[）)]$/u)
      let name=direct?label.slice(0,direct.index).trim():label
      if(name && (!speakerName.test(name)||ignore.test(name)||notSpeaker.test(name)))continue
      const spoken=splitSpeechLine(body)
      const direction=[direct?.[1],spoken.direction].filter(Boolean).join('，')
      const off=os || voice.test(direction) || voiceOnly.has(name) && !/画内|同步口型/u.test(direction)
      let text=spoken.text
      // Only attribute a recording outside the quotes. A quoted name
      // or parenthesis is dialogue, not a second attribution.
      if(os){
        const recorded=spoken.body
        if(!name)name=recorded.match(/^([\p{Script=Han}]{1,8}?)(?=(?:脆生生|轻轻|低声|大声|稚嫩|清脆)?(?:说|喊|念|的一句|的声音|的录音)[「“"『])/u)?.[1] || ''
        const pieces=[...recorded.matchAll(quotes)]
        if(pieces.length && /^(?:.*(?:童声|语音|说|喊|念|声响|录音|一句))?[「“"『]/u.test(recorded))
          text=pieces.map(m=>m.slice(1).find(Boolean)).join('')
      }
      add(name,text,off,direction)
      continue
    }
    if(line!==stripped){
      const parsed=speechFields(line.replace(/\s+\x60?LOCKED\x60?\s*$/iu,''),fieldTurn)
      for(const turn of parsed?.lines||[])add(turn.speaker,turn.text,turn.voiceOver || castVoice(lines[index-1],turn))
      continue
    }
    const named=line.replace(voiceLabel,'')
    // Unquoted speech is accepted only under a script/scene heading with
    // an explicit bold name. Markdown production fields are not dialogue.
    if(inScript(row) && /^\s*\*\*[^*]+\*\*\s*[：:]\s*[^\s“「『"]/u.test(raw)){
      const parsed=fieldTurn(line.replace(/\s+\x60?LOCKED(?:\s*#\d+)?\x60?\s*$/iu,''))
      if(parsed && !productionField.test(parsed.speaker)){
        add(parsed.speaker,parsed.text,parsed.voiceOver || voiceOnly.has(parsed.speaker) && !/画内|同步口型/u.test(parsed.direction))
        continue
      }
    }
    const speaker=named.match(/^([\p{L}\p{N}·_ ]{1,24}?)(?:[（(]([^）)]*)[）)])?\s*[：:]\s*([“「『"].*)$/u)
    if(!speaker || ignore.test(speaker[1].trim()) || notSpeaker.test(speaker[1].trim()))continue
    const name=named!==line?speaker[1].trim().replace(/(?<=.)(?:惊呼|喊道|说道|问道|答道)$/u,''):speaker[1].trim()
    const off=named!==line || voice.test(speaker[2]||'') || voiceOnly.has(name) && !/画内|同步口型/u.test(speaker[2]||'')
    for(const m of speaker[3].matchAll(quotes))add(narrativeLabel(name)?.name||name,m.slice(1).find(Boolean),off)
  }
  return result
}
