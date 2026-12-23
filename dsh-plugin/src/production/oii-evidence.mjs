// Names remain tied to source evidence. A part of a performer is not a new
// actor, and an unnamed group in the background is not a voice or image slot.
export const trimName=s=>String(s||'').trim().replace(/[。.!！;；]+$/u,'').trim()
export const groupName=s=>/^(?:全家|一家)[一二三四五六七八九十0-9]+口(?:背影|剪影)?$/u.test(s) || /^(?:一排|一群|一众|几名|数名|大量|部分|若干)?(?:围观|旁观|背景)?(?:群众|路人|人群|行人|群演|看客)$/u.test(s)
const part=/(?:的)?(?:左手|右手|双手|手部|手臂|背影|侧脸|脚部|双脚|肩膀|袖口|衣袖|衣角|裤脚|鞋尖)$/u
const unique=items=>items.length===1?items[0]:null
const labels=c=>[c.name,...(c.aliases||[])]
export function castCandidates(doc,name){
  const direct=doc.characters.filter(c=>labels(c).includes(name))
  if(direct.length)return direct
  const base=name.replace(/(?:的)?(?:手部|手腕|手中|腕上|手上)(?:的)?[^，。；、\s]{1,12}$/u,'').replace(part,'')
  if(base.length<2 || base.length>64 || /照片|画外|画像|旁白|画中|遗照|海报|[（()）]/u.test(base))return []
  // Shortened descriptors keep both ends of the declared name. A suffix
  // alone must still identify one and only one registered performer.
  return doc.characters.filter(c=>[c.name,c.name.split(/[（(]/u)[0]].some(n=>{
    if(n.endsWith(base))return true
    for(let i=2;i<=base.length-2;i++){
      if(n.length>base.length && n.startsWith(base.slice(0,i)) && n.endsWith(base.slice(i)))return true
    }
    return false
  }))
}

// A generic money reference cannot identify one of several banknotes.
// Return null for other assets and false for a mismatched denomination.
export function banknoteMention(name,text){
  const label=name.match(/^(\d+|一?百)\s*元\s*(?:人民币\s*)?(?:纸币|钞票|大钞)/u)
  if(!label)return null
  const value=s=>s.endsWith('百')?'100':s
  return [...text.matchAll(/(?<![\d.一二三四五六七八九十百千])(\d+|一?百)\s*元\s*(?:人民币\s*)?(?:纸币|钞票|钱币|大钞|现金|钱)/gu)]
    .some(m=>value(m[1])===value(label[1]))
}

const caption=/^(?:画面(?:浮现|出现|显示))?(?:手语翻译字幕|字幕翻译手语|手语字幕|字幕翻译|字幕卡|字幕|片尾字幕|结尾字幕卡)[：:]?\s*/u
const quotes=/“([^”]+)”|「([^」]+)」|『([^』]+)』|"([^"\n]+)"/gu
const cue=/((?:轻声|低声|温柔|轻柔|急促|轻微|哽咽|呜咽|抽泣|哭泣|颤抖|沙哑|含泪){0,4}的?(?:呜咽声|气音|哭声|喘息声))$/u
const isSpeaker=s=>typeof s==='string' && s.trim() && !/[“”「」『』"：:]/u.test(s)

// Parse only complete, labelled fields. Unknown tails and unlabelled extra
// quotes are errors, not text to drop or merge into a previous speaker.
export function speechFields(value,speech){
  const lines=[],captions=[]
  const spans=[...value.matchAll(quotes)]
  if(!spans.length){
    if(caption.test(value))return {lines,captions:[value]}
    const turn=speech(value)
    return turn && !/[“”「」『』"]/u.test(value)?{lines:[turn],captions}:null
  }
  // A single label immediately followed by a contiguous run of quoted
  // sentences binds them together. Do not infer across whitespace, an
  // intervening cue, a second label or a switch in quote style.
  if(spans.length>1 && spans.every((m,i)=>!i || m[0][0]===spans[0][0][0] &&
    m.index===spans[i-1].index+spans[i-1][0].length) &&
    /^[^“”「」『』"：:，,、；;\s]{1,32}[：:]\s*$/u.test(value.slice(0,spans[0].index)) &&
    /^[。.\s]*$/u.test(value.slice(spans.at(-1).index+spans.at(-1)[0].length))){
    const prefix=value.slice(0,spans[0].index)
    if(!caption.test(prefix) && !/众人|两人|合声|轮流|依次|分别|字幕|无对白/u.test(prefix)){
      const turns=spans.map(m=>speechFields(prefix+m[0],speech))
      if(turns.every(t=>t?.lines?.length===1))return {lines:turns.flatMap(t=>t.lines),captions}
    }
  }
  let pos=0
  for(const [i,m] of spans.entries()){
    let head=value.slice(pos,m.index).trim().replace(/^[+＋/／、；;，,。]+\s*/u,'')
    pos=m.index+m[0].length
    if(caption.test(head) && !head.replace(caption,'').trim()){
      captions.push(head+m[0]);continue
    }
    // Keep directions before a quote outside the spoken text as well.
    head=head.replace(/[：:]\s*([（(][^（）()]+[）)])$/u,'$1：')
    const lead=head.replace(/[：:]\s*$/u,'').trim()
    if(!isSpeaker(lead))return null
    const direction=lead.match(cue)?.[1]
    const speaker=direction?lead.slice(0,-direction.length).trim():lead
    if(!speaker || !/[：:]$/u.test(head) && !/(说|道|答|问|喊)$/u.test(lead))return null
    const text=m.slice(1).find(x=>x!=null)
    const turn=speech(speaker+'：“'+text+'”')
    if(!turn || turn.text!==text)return null
    const tail=value.slice(pos,spans[i+1]?.index).match(/^\s*[（(]([^（）()]+)[）)][。.]?/u)
    const notes=[turn.direction,direction]
    if(tail){
      pos+=tail[0].length
      if(caption.test(tail[1]))captions.push(tail[1])
      else notes.push(tail[1])
    }
    turn.direction=notes.filter(Boolean).join('，')
    lines.push(turn)
  }
  return /^[。.\s]*$/u.test(value.slice(pos))?{lines,captions}:null
}

// Model-assisted recovery is deliberately narrower than authoring. Only a
// registered subject and a verbatim, explicitly delimited quote can be restored.
// The source, not a model-provided patch, supplies every persisted field.
function confirmedTurn(doc,prefix,quote,turn){
  if(quote!==turn?.text || !isSpeaker(turn.speaker))return
  const actor=unique(castCandidates(doc,turn.speaker))
  if(!actor)return
  const name=labels(actor).filter(n=>prefix.startsWith(n) && unique(castCandidates(doc,n))===actor).sort((a,b)=>b.length-a.length)[0]
  if(!name)return
  const gap=prefix.slice(name.length).trim()
  if(!/^(?:[（(](?:画外音?|旁白|低声|轻声)[）)])?\s*(?:[：:|｜—]|(?:轻声|低声|大声)?(?:回应|回答|喊道|说道|说|问道)[：:]?)$/u.test(gap))return
  const mode=/画外|旁白/u.test(gap)?'voice_over':'on_screen'
  if(turn.mode!==mode)return
  return {speaker:name,text:turn.text,mode,direction:gap.replace(/[|｜—：:]/gu,'').trim()}
}

export function adjudicate(doc,issues,reply){
  const fixes=[]
  if(!doc.oii || !Array.isArray(reply?.turns) || !Array.isArray(reply.shots))return fixes
  for(const {line,kind} of issues){
    if(kind==='dialogue'){
      const rows=reply.turns.filter(t=>t?.line===line)
      if(!rows.length || doc.dialogues.some(d=>d.line===line))continue
      const raw=doc.issues.find(i=>i.line===line && i.code==='unparsed_turn')?.value
      if(!raw)continue
      const spans=[...raw.matchAll(quotes)]
      if(spans.length!==rows.length)continue
      let pos=0
      const turns=spans.map((m,i)=>{
        const prefix=raw.slice(pos,m.index).trim().replace(/^[，,、；;。/／]+\s*/u,'')
        pos=m.index+m[0].length
        // On a re-read only, one explicit label can ground subsequent
        // quotes separated by spaces. Require the same identified speaker
        // and mode, no cue or other label, and every quote in source order.
        if(!prefix && i && !raw.slice(spans[i-1].index+spans[i-1][0].length,m.index).trim() &&
            rows[i]?.speaker===rows[0]?.speaker && rows[i]?.mode===rows[0]?.mode &&
            spans.slice(0,i+1).every((s,j)=>s[0][0]===m[0][0] && (!j || !raw.slice(spans[j-1].index+spans[j-1][0].length,s.index).trim())))
          return confirmedTurn(doc,raw.slice(0,spans[0].index).trim(),m.slice(1).find(x=>x!=null),rows[i])
        return confirmedTurn(doc,prefix,m.slice(1).find(x=>x!=null),rows[i])
      })
      if(turns.every(Boolean) && /^[。.\s]*$/u.test(raw.slice(pos)))fixes.push({kind,line,turns})
    }
    if(kind==='cast'){
      const shot=doc.shots.find(s=>s.line===line)
      const rows=reply.shots.filter(x=>x?.line===line)
      if(rows.length!==1 || !Array.isArray(rows[0].visible))continue
      for(const raw of shot?.oii?.unmatchedCast||[]){
        // A bare title alone is insufficient. Require an explicit subject
        // in the action, plus the reader's unique, matching visible person.
        const candidates=castCandidates(doc,raw)
        if(candidates.length>1){
          const action=shot.action.replace(quotes,'')
          const stated=unique(candidates.filter(c=>action.includes(c.name)))
          const confirmed=unique(candidates.filter(c=>rows[0].visible.includes(c.name)))
          if(stated && stated===confirmed && action.startsWith(stated.name) &&
              !/照片|画外|画像|背后的|没有|不在|未见|不见|想象|回忆中/u.test(action) &&
              !/^(?:的(?:照片|遗像|画像|海报|声音)|说起|从未)/u.test(action.slice(stated.name.length)))
            fixes.push({kind,line,raw,id:stated.id})
          continue
        }
        // A descriptive modifier may prefix a registered name in the cast
        // field. Never infer a person by proximity, pronoun or count.
        const m=raw.match(/^(?:撑伞|打伞|戴帽|戴眼镜|持伞|抱花|站在门口|坐在车内|穿[一-龥]{1,5}衣)的(.+)$/u)
        const who=m && unique(castCandidates(doc,m[1]))
        if(who && rows[0].visible.some(n=>typeof n==='string' && labels(who).includes(n) && unique(castCandidates(doc,n))===who)){
          fixes.push({kind,line,raw,id:who.id})
        }
      }
    }
  }
  return fixes
}

// A transcript may print the same tail again under the reaction shot.
// Retain both records. Flag a possible shared performance for review only
// with explicit continuation, contiguous time and an identified speaker.
export function voiceCarryovers(source){
  if(!source?.oii || !Array.isArray(source.dialogues) || !Array.isArray(source.shots))return []
  const turns=new Map(source.dialogues.map(d=>[d.id,d]))
  const links=[]
  for(const [i,shot] of source.shots.entries()){
    const prev=source.shots[i-1]
    if(!prev || !Number.isFinite(prev.endSec) || prev.endSec!==shot.startSec)continue
    const a=turns.get(prev.dialogueIds?.at(-1)),b=turns.get(shot.dialogueIds?.[0])
    if(!a?.characterId || a.characterId!==b?.characterId || b.mode!=='voice_over' ||
       !/承接|接上句|延续上句/u.test(b.direction) || /重复|重说|再说|重念|再念|回声|回放/u.test(b.direction))continue
    const words=s=>s.trim().replace(/[。！？!?….]+$/u,'')
    const tail=words(b.text),prior=words(a.text)
    if(tail.length<4 || prior.length<=tail.length || !prior.endsWith(tail))continue
    links.push({fromShot:prev.id,from:a.id,shot:shot.id,id:b.id})
  }
  return links
}
