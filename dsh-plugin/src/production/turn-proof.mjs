// Compare executable speech only. A character in a title or in a review
// cannot pay for a missing line. Boundaries may move between generated clips.
import {dialogueLines,speechBudget} from './dialogue-lines.mjs'
import {speechQuotes} from './speech-quotes.mjs'

const norm=s=>String(s??'').normalize('NFKC').replace(/[\s\p{P}]/gu,(c,i,t)=>c==='.' && /\d/u.test(t[i-1]) && /\d/u.test(t[i+1])?c:'')
const off=s=>/画外|旁白|\bOS\b/iu.test(s)
const same=(a,b)=>a.speaker===b.speaker && !!a.voiceOver===!!b.voiceOver
const key=t=>JSON.stringify([t.speaker,!!t.voiceOver,norm(t.text)])
const brief=t=>t?(t.id||'行'+t.line)+' '+(t.speaker||'未署名')+(t.voiceOver?'画外':'画内'):'结束'
function runs(turns){
  const result=[]
  for(const t of turns){
    const text=norm(t.text)
    if(!text)continue
    const last=result.at(-1)
    if(last && same(last,t))last.text+=text
    else result.push({...t,text})
  }
  return result
}
function originRows(raw){
  const lines=raw.split(/\r?\n/u),found=[]
  let shot='',fence=false,active=false
  for(const [i,line] of lines.entries()){
    if(/^\s*(?:\x60{3}|~~~)/u.test(line)){fence=!fence;continue}
    if(fence)continue
    if(/^#{1,6}\s/u.test(line) && !/^#{1,6}\s+\**(?:镜头\s*|S)\d/u.test(line)){active=/分镜剧本|逐镜剧本/u.test(line);shot=''}
    const marker=line.match(/^\s*(?:#{1,6}\s*)?\**(?:镜头\s*|S)(\d+)\**\s*(?:[｜|]|$)/u)
    if(marker){shot='S'+marker[1];continue}
    if(!shot || !active)continue
    const m=line.match(/^\s*\**([\p{L}\p{N}·_]{1,32})\**\s*([（(][^）)]*[）)])?\s*[：:]\s*["“「『](.+)["”」』]\s*$/u)
    if(m && !/^(?:字卡|字幕|音效|拟音|画面|动作|配乐)$/u.test(m[1]))
      found.push({speaker:m[1],text:m[3],voiceOver:off(m[2]||''),line:i+1,id:shot,continuation:/承接上一镜|接上镜|接前句/u.test(m[2])})
  }
  const script=dialogueLines(raw)
  if(found.length && script.length && runs(found).map(key).join('|')!==runs(script).map(key).join('|')){
    const a=runs(found),b=runs(script)
    const i=a.findIndex((v,j)=>!b[j]||key(v)!==key(b[j]))
    found.conflict='分镜与剧本或逐句表冲突，首个差异 '+brief(a[i<0?a.length:i])+' → '+brief(b[i<0?a.length:i])
  }
  return found.length?found:script
}
export function compareSpeech(expected,actual,label,failures,warnings){
  const src=typeof expected==='string'?originRows(expected):expected
  const pool=new Map()
  for(const row of actual)pool.set(key(row),(pool.get(key(row))||0)+1)
  let matched=0,joined=0
  const source=src.map(t=>({...t,text:norm(t.text)}))
  const exact=source.map((t,i)=>{
    const k=key(t),left=pool.get(k)||0
    if(left){matched++;pool.set(k,left-1)}
    return !!left
  })
  // A repeated tail explicitly marked as continuation may be recorded once.
  // Require both turns, the same speaker and an exact adjoining prefix.
  for(let i=1;i<source.length;i++){
    const a=source[i-1],b=source[i]
    if(!b.continuation || a.speaker!==b.speaker || !b.text || !a.text.endsWith(b.text))continue
    const prefix=a.text.slice(0,-b.text.length)
    if(prefix && actual.some((v,j)=>same(v,a)&&norm(v.text)===prefix && actual[j+1] && same(actual[j+1],b)&&norm(actual[j+1].text)===b.text)){
      a.text=prefix;joined++
    }else if(exact[i] && exact[i-1])warnings.push(label+' '+brief(b)+' 承接的尾词已在前句出现，请核实重读或回声')
  }
  const left=runs(source),right=runs(actual)
  const textEqual=left.map(t=>t.text).join('')===right.map(t=>t.text).join('')
  const index=left.findIndex((t,i)=>!right[i] || key(t)!==key(right[i]))
  const silent=typeof expected==='string' && /^(?:-\s*)?(?:全片|本片|本集)?(?:无对白且无旁白|无对白|无发声|纯默片)[。.]?\s*$/mu.test(expected) &&
    !/[:：]\s*(?:\[|[“「])/u.test(expected) && !left.length && !right.length
  const equal=!src.conflict && (silent || !!left.length && index<0 && left.length===right.length)
  if(src.conflict)failures.push(label+' '+src.conflict)
  if(silent)return {expected:0,actual:0,matchedTurns:0,continuations:0,textEqual:true,aligned:true,silent:true}
  if(!left.length){
    const lines=typeof expected==='string'?expected.split(/\r?\n/u):[]
    const names=lines.filter(s=>/^#+ /u.test(s)).slice(0,6).map(s=>s.slice(0,30))
    const candidates=lines.filter(s=>/[:：]\s*(?:\[|[“「])/u.test(s))
    failures.push(label+' 未识别可核对的发言，请提供分镜剧本或逐句剧本。扫描 '+names.join('、')+'，候选 '+candidates.length+' 句，未找到有效署名与正文，示例 '+(candidates[0]||'无').slice(0,50))
  }
  else if(!equal){
    const i=index<0?left.length:index
    let a=left[i],b=right[i]
    if(textEqual && a && b && same(a,b)){
      if(a.text.length<b.text.length)a=left[i+1]
      else b=right[i+1]
    }
    failures.push(label+' '+(textEqual?'字面连续但发言人或画内外不符':'投喂对白内容或顺序不符')+'，首个差异 '+brief(a)+' → '+brief(b))
  }
  // Count ownership over source turns even when several were flattened
  // into one quote. Never align by offsets after an insertion or deletion.
  const result={expected:src.length,actual:actual.length,matchedTurns:matched,continuations:joined,textEqual,aligned:equal}
  if(textEqual){
    let i=0,offset=0,end=right[0]?.text.length||0,speakerConflicts=0,routeConflicts=0
    for(const t of source){
      const stop=offset+t.text.length
      let wrongSpeaker=false,wrongRoute=false
      while(offset<stop && i<right.length){
        wrongSpeaker||=right[i].speaker!==t.speaker
        wrongRoute||=!!right[i].voiceOver!==!!t.voiceOver
        offset=Math.min(stop,end)
        if(offset===end){i++;end+=right[i]?.text.length||0}
      }
      if(wrongSpeaker)speakerConflicts++
      if(wrongRoute)routeConflicts++
    }
    Object.assign(result,{speakerConflicts,routeConflicts})
  }
  return result
}

export function nativeTurns(c){
  const prompt=c.prompt||'',rows=[]
  let last=0
  for(const {index,end,text} of speechQuotes(prompt)){
    const prefix=prompt.slice(last,index).split(/[。；\n]/u).at(-1)
    last=end
    const on=prefix.match(/(?:^|[，,])\s*([\p{L}\p{N}_·]+?)(?:以[^，]{1,16}入镜)?，嘴唇清晰张合.*开口说道[：:]\s*$/u)
    const vo=prefix.match(/原生画外音，不驱动口型，([^，,]+)[，,]/u)
    if(on||vo)rows.push({id:c.id,speaker:(on||vo)[1],voiceOver:!!vo,text})
  }
  if(rows.length)return rows
  if(c.speechWindows?.length)return c.speechWindows.map(w=>({...w,id:c.id}))
  if(c.audio?.speechRoute==='post')return [{id:c.id,speaker:c.audio.speaker,text:c.audio.dialogue,voiceOver:c.mode==='voice_over'}]
  return c.dialogue?[{id:c.id,speaker:c.speaker||'',text:c.dialogue,voiceOver:c.mode==='voice_over'}]:[]
}
export function executableTurns(clips){
  return clips.flatMap(c=>c.unit?c.turns.map(t=>({...t,id:c.id})):nativeTurns(c))
}

// The native shot summary is additional evidence, never a source of dialogue
// for the script gate. Compare only an explicitly named table and shot IDs.
export function auditNativeTable(input,clips,failures,warnings){
  const rows=new Map()
  let cols=null,fence=false
  for(const line of input.split(/\r?\n/u)){
    if(/^\s*(?:\x60{3}|~~~)/u.test(line)){fence=!fence;cols=null;continue}
    if(fence||!line.startsWith('|')){cols=null;continue}
    const cells=line.split('|').slice(1,-1).map(s=>s.replace(/[*\x60]/gu,'').trim())
    if(cells.includes('镜号')&&cells.includes('原时长')&&cells.includes('生成时长')&&cells.includes('台词')){cols=cells;continue}
    if(!cols)continue
    const get=k=>cells[cols.indexOf(k)]||''
    const id=get('镜号')
    if(!/^S\d+$/u.test(id))continue
    if(rows.has(id))failures.push(id+' 分镜表镜号重复')
    const parts=get('台词').split(/[；;]\s*(?=[\p{L}\p{N}·_]{1,32}[：:])/u)
    const turns=parts.flatMap(p=>{
      const m=p.trim().match(/^([\p{L}\p{N}·_]{1,32})([（(][^）)]*[）)])?[：:](.+)$/u)
      return m?[{speaker:m[1],text:m[3],marked:!!m[2],voiceOver:off(m[2]||'')}]:[]
    })
    rows.set(id,{turns,sec:parseFloat(get('原时长')),title:/标题卡|片名卡/u.test(get('原景别'))})
  }
  if(!rows.size)return
  let total=0,mismatched=0,short=0,checked=0
  for(const c of clips){
    const row=rows.get(c.id)
    if(!row)continue
    checked++
    const {turns,sec,title}=row
    const actual=nativeTurns(c)
    if(title && !turns.length && !/开口说道|原生画外音|声音设计[：:]|音轨[：:]/u.test(c.prompt)){
      if(/(?:片名卡|标题卡)[：:]\s*[「“"]/u.test(c.prompt) && [...speechQuotes(c.prompt)].length===1){
        c.dialogue='';c.mode='none'
      }
      if(/仅.{1,16}入镜|手持.{1,12}[；，。]/u.test(c.prompt))warnings.push(c.id+' 字卡夹带人物或持物动作，须独立排版')
    }
    if(!turns.length){
      if(title && sec<3)warnings.push(c.id+' 分镜表片名卡仅 '+sec+' 秒，建议独立排版并预留至少 3 秒')
      continue
    }
    total+=turns.length
    const src=turns.map(t=>norm(t.text)).join('')
    if(norm(actual.map(t=>t.text).join(''))!==src){
      failures.push(c.id+' 投喂台词与分镜表原词或顺序不同')
      continue
    }
    let start=0
    const spans=actual.map(t=>{
      const from=start
      start+=norm(t.text).length
      return {...t,from,to:start}
    })
    start=0
    for(const [i,t] of turns.entries()){
      const end=start+norm(t.text).length
      const other=spans.find(v=>v.from<end && v.to>start && (v.speaker!==t.speaker || t.marked && v.voiceOver!==t.voiceOver))
      if(other){
        mismatched++
        const msg=c.id+' 第'+(i+1)+'句分镜表声源 '+t.speaker+' 与投喂 '+(other.speaker||'未署名')+' 不符，请按发言轮次拆分'
        if(other.speaker)failures.push(msg)
        else warnings.push(msg)
      }
      start=end
    }
    if(!c.speechWindows?.length && c.speechWindow==null)warnings.push(c.id+' 无逐句净发声窗，整段生成时长不能证明剪入可行')
    if(Number.isFinite(sec)&&sec>0&&c.editSec==null&&c.durationSec>sec+.0005){
      short++
      if(speechBudget(src,sec).message)warnings.push(c.id+' 按分镜表原时长 '+sec+' 秒剪回可能截词，请给出取用和后配安排')
    }
  }
  if(short)warnings.push(short+' 个有声镜生成时长超过原时长，缺明确取用，时间线按全段估计')
  return {rows:rows.size,checked,turns:total,speakerConflicts:mismatched,unmappedTrims:short}
}
