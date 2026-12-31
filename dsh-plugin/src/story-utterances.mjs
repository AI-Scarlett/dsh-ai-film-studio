import {omittedAgentIssues,encounterIssues} from './source-obligations.mjs'
import {registerIssues,inquiryNames} from './classical-register.mjs'
import {classicalRelationshipIssues,classicalCoverageIssues} from './classical-relationships.mjs'
import {sensorySourceIssues,sensoryContext} from './sensory-source.mjs'
import {openingContextIssue,waterBackground} from './prose-context.mjs'
// Keep offsets in UTF-16, as used by indexOf() in event extraction. A quoted
// phrase inside an utterance belongs to that turn. A caption has no voice.
const pairs=new Map([['「','」'],['『','』'],['“','”'],['〈','〉']])
const closers=new Set(pairs.values())
function parseQuotes(body,includeCaptions){
  const turns=[],errors=[],stack=[]
  let index=-1
  for(let i=0;i<body.length;i++){
    const c=body[i]
    if(pairs.has(c)){
      if(!stack.length)index=i
      stack.push(pairs.get(c))
    }else if(closers.has(c)){
      if(stack.at(-1)!==c){
        errors.push(i)
        stack.length=0
        continue
      }
      stack.pop()
      if(!stack.length && (includeCaptions || body[index]!=='〈')){
        const text=body.slice(index+1,i)
        if(!text.trim())errors.push(index)
        else turns.push({index,text,opening:body[index]})
      }
    }else if((c==='\n'||c==='\r') && stack.length){
      errors.push(index)
      stack.length=0
    }
  }
  if(stack.length)errors.push(index)
  return {turns,errors}
}

// A narrative name in quotation marks is neither dialogue nor a caption.
// Preserve the original offsets and punctuation. Never classify nested
// speech, malformed text, speaker cues with a colon, or quoted sentences.
// Preserve the outer delimiters and offsets; a written quotation nested
// inside a speech turn must never be scheduled as a separate speaking turn.
export function sourceSegments(body){
  const all=parseQuotes(body,true)
  if(all.errors.length)return []
  const spoken=new Set(storyUtterances(body).turns.map(t=>t.index))
  const rows=[]
  let at=0
  for(const {index,text,opening} of all.turns){
    if(index>at)rows.push({start:at,end:index,kind:'narrative'})
    at=index+text.length+2
    rows.push({start:index,end:at,kind:opening==='〈'?'written':spoken.has(index)?'speech':'quoted_name'})
  }
  if(at<body.length)rows.push({start:at,end:body.length,kind:'narrative'})
  return rows
}
export function storyUtterances(body){
  const parsed=parseQuotes(body,false)
  if(parsed.errors.length)return parsed
  parsed.turns=parsed.turns.filter(({index,text})=>{
    if(!/^[\p{Script=Han}]{2,12}$/u.test(text))return true
    const left=body.slice(Math.max(0,index-20),index)
    const right=body.slice(index+text.length+2)
    return !/(?:^|[，。；！？\n」』”])(?:或谓之|(?:有人|人们|世人|时人|当地人)(?:又|亦|也)?(?:称之为|称其为|称作|谓之))$/u.test(left) ||
      !/^(?:也)?(?:[。；\n]|$)/u.test(right)
  })
  return parsed
}

// Identify only a possible collective lead-in on an outer quotation.
// The model must still resolve names and pronouns in the full context.
// Never use a matching quote string as an identity or as a speaker lock.
export function groupSpeechCues(body){
  if(!/[咸皆俱][云曰言]/u.test(body))return []
  const {turns,errors}=storyUtterances(body)
  if(errors.length)return []
  return turns.flatMap(({index},i)=>{
    const start=Math.max(0,index-24)
    const prefix=(start?'':'\n')+body.slice(start,index)
    const match=/[。！？；，,;!?」』”\n]\s*([咸皆俱][云曰言])\s*[:：]?\s*$/u.exec(prefix)
    if(!match)return []
    return [{turn:i+1,cue:match[1]}]
  })
}

export function groupSpeechGuidance(body){
  const cues=groupSpeechCues(body)
  if(!cues.length)return ''
  const words=[...new Set(cues.map(c=>c.cue))].join('、')
  return '原文引语提示“'+words+'”可能表示众人说。核对前文是否确有同名人物或简称，勿机械拆成姓名。群体未指明时保留范围不明，不能擅指前场的某人或某批人。按有据称谓登记，无法确定则明确退回核实。'
}

// A positive comparison establishes literal agreement only. Ambiguous
// quotation marks, captions, fragments and omitted lines get no certificate.
export function identicalQuoteCount(original,body,events){
  if(typeof original!=='string' || !original || !Array.isArray(events))return 0
  const a=storyUtterances(original),b=storyUtterances(body)
  if(!a.turns.length || a.errors.length || b.errors.length || a.turns.length!==b.turns.length)return 0
  const lines=events.flatMap(e=>Array.isArray(e?.speech)?e.speech:[])
  if(lines.length!==a.turns.length)return 0
  return a.turns.every(({text},i)=>text===b.turns[i].text && text===lines[i]?.text)?a.turns.length:0
}

// A cue can justify asking the author, never assigning a speaker.
// Require one unique outer turn and the same explicit lead-in in both texts.
export function collectiveSpeakerCue(original,body,events,{speaker,text}){
  if(!/^(?:乡人|鄉人|众人|眾人|村人|众客|眾客|众僧|眾僧)$/u.test(speaker) ||
    !identicalQuoteCount(original,body,events))return false
  function lead(source){
    const matches=storyUtterances(source).turns.filter(t=>t.text===text)
    if(matches.length!==1)return
    const prefix=source.slice(0,matches[0].index)
    const cue=/(?:^|[。！？；\n])\s*([^，。！？；\s]{2})((?:(?:积恨|積恨|大惊|大驚|大笑|不解|惊惧|驚懼)[，,])?(?:乃|皆|咸|俱)?[云曰言])\s*[:：]?\s*$/u.exec(prefix)
    if(cue && cue[1]===speaker)return cue[2]
  }
  const first=lead(original)
  return !!first && first===lead(body)
}

// Literary quotation marks also delimit names and examination titles.
// Inspect outer quotes in narration only. Never strip a turn, reinterpret
// an inner quote, or insert source words into the reviewer's instructions.
// A standing opinion is not an independently filmable action. Require
// a known subject and an exact, unquoted sentence before requesting review.
export function staticRelationshipEvents(draft){
  if(!Array.isArray(draft?.events) || !Array.isArray(draft.character_bios))return []
  const names=new Set(draft.character_bios.map(b=>b?.name).filter(Boolean))
  const narration=placeNarration(draft.body)
  return draft.events.flatMap((line,i)=>{
    if(typeof line!=='string' || !narration.includes(line))return []
    // Do not detach the clause from a time cue such as “从此”.
    const pair=/^([\p{Script=Han}]{1,10}?)(?:与|和|同)([\p{Script=Han}]{1,10}?)(?:素来|向来|一直|一向)?(?:交恶|不睦|不和)[。.]?$/u.exec(line)
    if(pair && pair[1]!==pair[2] && names.has(pair[1]) && names.has(pair[2]) &&
       narration.split(/[。！？\n]/u).some(s=>s.trim()===line.replace(/[。.]$/u,'')))
      return ['events['+i+'] 仅写关系背景，未见当场行动。核对是否确有关系变化的时点和行为。保留原文及小传依据，静态关系不单列成镜，不补造同场、冲突动作或旁白。重交完整事件摘录。']
    const hit=/^([\p{Script=Han}]{1,10}?)(?:(?:一向|素来|向来|一直)(?:就|都)?(?:很|十分|非常|颇为)?|很|十分|非常|颇为)(?:赏识|器重|信任|敬重|看重)(?:(?:并且|而且|并|且|、)?(?:赏识|器重|信任|敬重|看重))?([\p{Script=Han}]{1,10})[。.]?$/u.exec(line)
    if(!hit || !names.has(hit[1]) || !(names.has(hit[2]) || /^(?:他|她|他们|她们)$/u.test(hit[2])))return []
    const attitude=/^(?:一向|素来|向来|一直)/u.test(line.slice(hit[1].length))?'一贯态度':'人物态度'
    return ['events['+i+'] 仅写'+attitude+'，属于关系背景。保留在正文及有据的小传中，不单列成镜。按原文将同场有据的行动与背景连续摘录，或仅从事件表移除此背景项，不能补造动作、对白或旁白。']
  })
}

function definitions(seed){
  return new Set(Array.from(placeNarration(seed).matchAll(/者[，,]谓之([\p{Script=Han}]{2,12})。(?=言|盖|即|意为)/gu),m=>m[1]))
}

export function definitionErrors(seed,body){
  const terms=definitions(seed)
  if(!terms.size || typeof body!=='string')return []
  const {turns,errors}=storyUtterances(body)
  if(errors.length)return []
  const original=storyUtterances(seed).turns
  return turns.flatMap(({index,text},i)=>{
    const left=body.slice(Math.max(0,index-10),index)
    if(terms.has(text) && /(?:称作|称为|谓之|叫作|叫做)\s*$/u.test(left))
      return ['第'+(i+1)+'处外层引语与原稿定义的称谓一致。若为叙述请直接写称谓，同步摘录，不得改动人物真正说出的原话。']
    // An explanatory gloss on words from an earlier locked verse is not
    // another performance. Never rewrite or strip the source quotation.
    if(/诗(?:句)?中的$/u.test(left) && /^[\p{Script=Han}]{2,12}$/u.test(text) &&
       /^(?:借|指|意为|是指|说的是)/u.test(body.slice(index+text.length+2)) &&
       [...terms].some(t=>t.includes(text)) && !original.some(t=>t.text===text) &&
       turns.slice(0,i).some(t=>t.text.includes(text) && original.some(q=>q.text===t.text)))
      return ['第'+(i+1)+'处是前诗用词的解释。叙述中直接写该词，勿换另一种对白引号，不得改动原诗、答诗或真正的发言。']
    return []
  })
}

export function proseLabelCues(body){
  if(typeof body!=='string' || !/(?:[名试試]|又叫|也叫)/u.test(body))return []
  const {turns,errors}=storyUtterances(body)
  if(errors.length)return []
  return turns.flatMap(({index,text},i)=>{
    if(!/^[\p{Script=Han}]{1,20}$/u.test(text))return []
    const before=body.slice(Math.max(0,index-12),index)
    const after=body.slice(index+text.length+2)
    if(after && !/^[，。、；！者云\s]/u.test(after))return []
    if(/(?:(?:犬|狗|猫|兽|獸|马|馬|鸟|鳥|神|食|俗|又|故)名|(?:景象|景观|景致|现象|地方|此地|此山|这座山)(?:又叫|也叫))\s*$/u.test(before))
      return [{turn:i+1,kind:'名称',text}]
    if(/(?:^|[。；，\s]|应|應)[试試]\s*$/u.test(before) && /[赋賦诗詩策论論]$/u.test(text))
      return [{turn:i+1,kind:'试题',text}]
    return []
  })
}

export function proseLabelGuide(cues){
  if(!cues.length)return ''
  const labels=cues.slice(0,12).map(c=>'第'+c.turn+'处疑为'+c.kind)
  return '原稿外层引语按出现顺序计，'+labels.join('、')+'。对照上下文核实。叙述中的名称直接保留称谓，试题名用《》，不当作发言或虚构题字画面。同词出现于真实发言时仍须逐字保留完整原话。'
}

export function proseLabelErrors(cues,body){
  if(!cues.length)return []
  const titles=typeof body==='string'?cues.filter(c=>c.kind==='名称' &&
    ['又名','又叫','也叫'].some(mark=>body.includes(mark+'《'+c.text+'》'))):[]
  return titles.map(()=> '原稿中的名称被当成书名或试题。核对命名语境，保留原称，不加书名号、对白引号或题字标记，同步核对结尾与事件。').concat(proseLabelCues(body).flatMap(({turn,kind,text})=>
    cues.some(c=>c.kind===kind && c.text===text)?
      ['原稿与本版均为'+kind+'语境，正文第'+turn+'处外层引语仍标成发言。核实'+kind+'标记，保留原词，同步引文和事件。确属原话且无法消歧时请说明冲突。']:[]))
}

// A repeated narrative opening is only a cue to check attribution.
// Keep the words themselves in the source, outside system instructions.
function narrativeOpenings(body){
  if(typeof body!=='string' || !/[尝曾]/u.test(body) || /["‘’《》]/u.test(body))return []
  const {turns,errors}=parseQuotes(body,true)
  if(errors.length)return []
  const found=[]
  for(const m of body.matchAll(/(?:^|[。！？；\n])\s*([尝曾]\p{Script=Han}{3,32})(?=[，。！？；：\n]|$)/gu)){
    const at=m.index+m[0].length-m[1].length
    if(!turns.some(t=>t.index<at && at<=t.index+t.text.length))found.push(m[1])
  }
  return found
}
// A passive clause supplies an agent for that clause only. Compare
// the original and reviewed prose before flagging a newly joined action.
function passiveBoundary(original,body){
  const raw=placeNarration(original),draft=placeNarration(body)
  const match=/为(\p{Script=Han}{1,5}者)所(?:诮|讥|笑|嘲)[，,](追而耻之|惭而去之|愧而去之)(?=[，,。；])/u.exec(raw)
  if(!match)return
  const [,agent,action]=match
  if(!new RegExp('(?:被|遭)'+agent+'(?:讥笑|嘲笑|讥讽|耻笑)[，,]'+action+'[，,。；]','u').test(draft))return
  return {agent,action}
}

const passiveHint='被动句只交代前一个动作的施事。后句省略主语时保留原文歧义，不用“并”把后续动作归给前一施事。核对事件描述、动作和画面依据。'
export function passiveSubjectErrors(original,body,bible){
  const pair=passiveBoundary(original,body)
  if(!pair||!Array.isArray(bible?.visual_events))return []
  const joined=new RegExp('(?:^|[，,。；：])(?:遭|被)?'+pair.agent+'(?:讥笑|嘲笑|讥讽|耻笑)(?:并且|并|又|随后|继而)'+pair.action+'(?=$|[，,。；])','u')
  const issues=[]
  bible.visual_events.forEach((event,i)=>{
    for(const key of ['description','required_actions','required_visual_evidence']){
      const value=event?.[key]
      if((Array.isArray(value)?value:[value]).some(s=>joined.test(placeNarration(s))))
        issues.push({field:'visual_events.'+i+'.'+key,code:'IMPLICIT_SUBJECT',message:passiveHint})
    }
  })
  return issues
}

function hasNestedReport(text){
  return typeof text==='string' && storyUtterances(text).turns.some(t=>/(?:曰|告云|说道)[：:]/u.test(t.text))
}

// In a command followed by a reading of the same work, the person
// addressed by the command is not necessarily the person reading aloud.
function unnamedReader(source){
  if(typeof source!=='string' || !source.includes('令于'))return
  const plain=source.replace(/「[^」]*」|“[^”]*”|『[^』]*』|〈[^〉]*〉/gu,'。')
  const m=/(?:^|[，；。])令于\p{Script=Han}{1,14}读(《[^《》\n]{1,24}》)[，；。][^「」]{0,56}?(?:大引声|高声|大声|朗)读\1/u.exec(plain)
  return m?.[1]
}
const readerHint='“令于”未明示受命读书者。保留原句的省略，区分后文实际朗读者和受命人，不凭代词指定读者。同步核对事件和小传。'

export function implicitSubjectGuide(original,body){
  const passive=(passiveBoundary(original,body)?passiveHint:'')+
    (hasNestedReport(original) && hasNestedReport(body)?
      '转引他人原话时，保留外层说话人和完整原话。内层人物、器物与动作须另有现场依据才列入出镜、动作、可见证据和道具状态，夸口不等于行动。':'')
  const openings=new Set(narrativeOpenings(original))
  if(!openings.size || !narrativeOpenings(body).some(s=>openings.has(s)))return passive
  return passive+'句首“尝”或“曾”可能省略主语。核对 description、required_actions 和 required_characters，不能仅凭上一句人物或后文受召者断定先前动作归属。上下文有据才指名，未明时保留动作与结果，不新增行动者。'
}

// A collective can be the sole actor of a recorded ritual. Check
// narration in both texts, without inferring any individual relative.
function mourningGroup(body){
  return /(?:^|[。，,！；;\n])\s*(亲戚|亲属|亲友)(?:们)?(?:为(?:之|他|她|其)?)?举哀(?=[。，,！；;\n]|$)/u.exec(placeNarration(body))?.[1]
}
export function mourningGroupErrors(source,body,cast){
  const group=mourningGroup(source)
  if(!group || group!==mourningGroup(body) || !Array.isArray(cast) || !cast.length ||
    cast.some(c=>/亲戚|亲属|亲友|亲眷|家人|家属|家眷|众亲/u.test(c?.name)))return []
  return ['character_bios 原稿及正文均明示'+group+'举哀，现有人物表未见对应群体。核实是否已有登记合称，独立行动者按原称谓补群体小传，保留原行动与引文，不拆个人或补造姓名。']
}

// Prompt the writer and reader about possible group roles. Only carry
// labels from narration, never promote them to cast entries here.
export function groupCastGuide(body){
  if(typeof body!=='string' || /["‘’《》]/u.test(body))return ''
  const {turns,errors}=parseQuotes(body,true)
  if(errors.length)return ''
  const labels=new Set(playGroups(body))
  const mourners=mourningGroup(body)
  if(mourners)labels.add(mourners)
  let anonymous=false,start=0,visiting=false
  for(const turn of [...turns,{index:body.length,text:''}]){
    const line=body.slice(start,turn.index)
    for(const clause of line.split(/[。！；，、,\n]/u)){
      if(/^\s*(?:或(?:有)?|有人)(?:言|云|曰|说|告|报|称|问(?!疾)|谓(?!之[「『“]?$))/u.test(clause) && !/[？?]/u.test(clause))anonymous=true
      const subject=/^\s*(高足弟子|诸弟子|众弟子|诸生|诸客|群臣|众人|众宾|左右)(?:皆|亦|咸|俱|齐|尽|复|又|莫能|无不)?(?:传授|答|解|推服|问|迎|见|曰|云|惊|笑|大骇|奉|歌|逐|散|来(?!回)|进食|不忍视)/u.exec(clause)
      if(subject && !/[？?]/u.test(clause))labels.add(subject[1])
      // A shared journey can place people in a scene even without speech.
      // Require both a companion marker and movement. 同年 alone is also a date.
      const group=/^(?:\s*\p{Script=Han}{0,8}?)(?:率集|率领|带领|携|与|偕)(同年|同僚|诸生|同窗|门人|同学们?|同事们?|诸客|群臣|众人|诸友|宾客)(?:一同|同|共|皆|俱)?(?:诣|前往|赴|拜访|去(?!向|年))(?=\p{Script=Han})/u.exec(clause)
      if(group && !/[？?]|未|无|没有|不曾|若|想|拟|欲|将要|打算|计划|准备|提议|建议|假如|不与|莫与|勿与|希望|听说|听闻|据说/u.test(clause)){
        visiting=true
        labels.add(group[1])
      }
    }
    if(turn.opening && turn.opening!=='〈' && /(?:告|谓|问|语)左右(?:曰|云|言)\s*[:：]?\s*$/u.test(line))labels.add('左右')
    start=turn.index+turn.text.length+2
  }
  const source=anonymous?'匿名转述须核实是否有独立传话或提问行为。传闻、异说不强行建角，不新增发声、姓名或出场。确有参与时从首稿起统一称谓并核对小传。':''
  if(!labels.size)return source
  const visit=visiting?'核实结伴来访或同行者，区分发起人、实际同行者和仅被谈及的人。“同年”结合上下文判断是时间还是同榜者。':''
  return source+visit+'群体称谓核对：'+[...labels].join('、')+'。逐处确认独立行动、发声或直接听话者的身份。确有独立作用的群体按原称谓登记小传，引用本人参与依据。已有角色的合称不重复建角，范围不明不拆成个人。仅提及不证明在场，听者没有明示回应时不补反应。'
}

// A final crowd reaction can be the only visual event in the last beat.
// Only highlight a complete narrative clause. A quotation, wish or question
// is not evidence of a group on screen.
export function audienceReactionGuide(body,{event=false}={}){
  const match=typeof body==='string' && /(?:^|[。！？；」』”\n])\s*((?:在场)?(?:闻者|听者|众人|众宾|众客|满座|众)(?:皆|齐|都|无不|尽|一齐|纷纷)?(?:欢笑|大笑|哄笑|发笑|笑))[。！]?\s*$/u.exec(body)
  if(!match || storyUtterances(body).errors.length)return ''
  return '集体反应核对：“'+match[1]+'”是结尾的可见反应。按原文核实行动者和人物小传。仅有群称时保留原称谓及范围，不指定某个具名角色代演，不另造具体成员。'+
    (event?'核对该事件的 required_characters，不能用整场名单替代。确有独立反应但已审名单无依据时退回 character_bios 核实。':
      '独立参与者以同一称谓登记并摘录本人反应，若是已有角色的合称，不重复建角。')
}

// Only classify a unique outer literary citation with a written/composition
// cue. A recitation, a repeated quote or ambiguous attribution stays in review.
export function writtenVerseCues(source){
  if(typeof source!=='string'||!/[诗詩][曰云]/u.test(source))return []
  const {turns,errors}=storyUtterances(source)
  if(errors.length)return []
  let priorPair=false
  return turns.flatMap(({index,text},i)=>{
    const followsPair=priorPair
    priorPair=false
    if(text.length<4 || /[「」『』“”〈〉]/u.test(text) || source.indexOf(text)!==source.lastIndexOf(text))return []
    const prefix=source.slice(Math.max(0,index-80),index)
    if(!/[诗詩][曰云]\s*[:：]?\s*$/u.test(prefix))return []
    const clause=prefix.split(/[。；！？」』”\n]/u).at(-1)
    const tail=source.slice(index+text.length+2,index+text.length+42)
    const after=tail.split(/[。；！？「『“\n]/u)[0]
    const nextQuote=/[曰云]\s*[:：]?\s*$/u.test(after) && /[「『“]/u.test(tail[after.length]||'')
    const context=clause.replace(/[诗詩][曰云]\s*[:：]?\s*$/u,'')
    const lead=context.split(/[，、]/u).at(-1)
    // A standalone wedding poem heading identifies a text, not its voice.
    // Keep explicit or adjacent recitations open for independent review.
    const heading=/^\s*(?:催[妆妝]|故?[时時]俗(?:[四五七]言)?)$/u.test(context) &&
      !/[吟诵誦咏詠读讀唱歌讽諷念声聲口朗]/u.test(prefix.split(/[。；！？」』”\n]/u).at(-2)||'')
    const writing=heading || /(?:[赠贈][\p{Script=Han}]{0,5}|[题題得]|《[^《》]{1,20}》)$/u.test(lead) ||
      /[笺箋笔筆砚硯]/u.test(context) && /[为為賦赋作写寫書]$/u.test(lead)
    const pair=/[赋賦][^，]{1,8}[诗詩]，[^，]{1,8}$/u.test(context)
    const companion=followsPair && /^又[^，]{1,12}$/u.test(context) &&
      source.slice(turns[i-1].index+turns[i-1].text.length+2,index)===clause
    if(!(writing || pair || companion) || /[吟诵誦咏詠读讀唱歌讽諷念声聲口朗]/u.test(clause+(nextQuote?'':after)))return []
    priorPair=pair
    return [{turn:i+1,text}]
  })
}

export function writtenVerseGuide(cues){
  if(!cues.length)return ''
  return '原稿外层引语按序计，'+cues.slice(0,12).map(c=>'第'+c.turn+'处').join('、')+
    '有诗文引录依据。只写赠诗、作诗或题诗，诗曰本身不证明有人出声。引用全文逐字保留在〈〉内，不添加纸张、交接、朗读或旁白。另有明确吟诵依据时保留真实发言，证据冲突须指出，不可凭引号指定声源。'
}

// An explicit surface distinguishes an inscription from a spoken answer.
// Retain the original outer index. Do not classify readings or shared text.
export function inscriptionCues(source){
  if(typeof source!=='string'||!/[题題]其上[曰云]|榜|告示/u.test(source))return []
  const {turns,errors}=parseQuotes(source,true)
  if(errors.length)return []
  return turns.flatMap(({index,text},i)=>{
    if(text.length<4 || /[「」『』“”〈〉]/u.test(text) || source.indexOf(text)!==source.lastIndexOf(text))return []
    const lead=source.slice(0,index).split(/[。；！？」』”\n]/u).at(-1)
    const after=source.slice(index+text.length+2).split(/[。；！？「『“\n]/u)[0]
    const notice=/(?:^|[，,])\s*(?:榜(?:文|上)?|告示(?:上)?)(?:[书書]?[曰云]|[写寫](?:着|著|道))\s*[:：]?\s*$/u.test(lead)
    if(!(notice || /[题題]其上[曰云]\s*[:：]?\s*$/u.test(lead)) ||
       /[吟诵誦咏詠读讀唱念声聲朗]|宣[示讲講]|口述|[未不勿莫欲拟擬][题題]/u.test(lead+after))return []
    return [{turn:i+1,text}]
  })
}

// A reply in writing is not itself a reading. Avoid bare 书 or 信,
// personal names, quoted speech within speech, and explicit recitations.
export function letterCues(source){
  if(typeof source!=='string' || !/[书書]/u.test(source))return []
  const {turns,errors}=parseQuotes(source,true)
  if(errors.length)return []
  return turns.flatMap(({index,text,opening},i)=>{
    if(opening==='〈' || text.length<4 || /[「」『』“”〈〉]/u.test(text) || source.indexOf(text)!==source.lastIndexOf(text))return []
    const clause=source.slice(Math.max(0,index-80),index).split(/[。；！？」』”\n]/u).at(-1)
    if(!/(?:致[书書](?!生)[\p{Script=Han}]{0,5}|[复復覆答][书書]|答[\p{Script=Han}]{1,5}(?<![尚中秘掌])[书書](?=云)|[与與]人[书書])[曰云]\s*[:：]?\s*$/u.test(clause))return []
    const tail=source.slice(index+text.length+2,index+text.length+42).split(/[。；！？「『“\n]/u)[0]
    if(/[吟诵誦咏詠读讀唱念声聲朗]|宣[示讲講]|口述/u.test(clause+tail) || /[谓謂说說问問]/u.test(clause))return []
    return [{turn:i+1,text}]
  })
}
export function letterGuide(cues){
  if(!cues.length)return ''
  return '原稿外层引语按序计，'+cues.slice(0,12).map(c=>'第'+c.turn+'处').join('、')+
    '有书信引录依据。致书、复书不等于当面发言。按原序保留去信与回信事件，信文逐字保留在〈〉内，核对阅读时间，不添加朗读或旁白。另有明确出声依据仍保留发言，冲突须指出。'
}

export function writtenVerseErrors(cues,body,kind='诗文'){
  if(!cues.length)return []
  const {turns,errors}=parseQuotes(body,true)
  if(errors.length)return []
  return cues.flatMap(({turn,text})=>{
    const found=turns.filter(t=>t.text===text)
    if(found.length===1 && found[0].opening==='〈' && body.indexOf(text)===body.lastIndexOf(text))return []
    return ['原稿第'+turn+'处'+kind+'未按原词单独保留在〈〉内。不得遗漏、重复或擅改成发言，核对原文并同步摘录。若确有出声依据请说明冲突。']
  })
}

// Only compare role labels present in both narrations. A commission alone
// proves neither arrival nor that the person giving it travelled as well.
function dispatchScope(source,visible,events,pairs){
  if(!Array.isArray(events))return ''
  const roles=text=>{
    const found=new Set()
    for(const clause of text.split(/[。；，！？,;\n]/u)){
      if(/[未无非勿莫不欲若拟想将]|打算|准备|计划|没有|是否|假如|倘/u.test(clause))continue
      const role=/(?:令|命|派|遣|差)(宾佐|賓佐|使者|侍者|书童|仆人|婢女|僮仆|随从|侍从|小吏|吏员|衙役|家仆|门人|弟子|侍女)(?:至|往|赴|去|入|前往|赶往)\p{Script=Han}{1,12}$/u.exec(clause)
      if(role)found.add(role[1])
    }
    return found
  }
  const sent=roles(source)
  if(!sent.size)return ''
  const positions=[],adjacent=[],commands=[]
  // Recompute the match after each edit. A comma split can leave the
  // acting subject implicit. It must not erase the location check.
  const task=/^(?:把[^。，,；;]{1,8})?(?:告知|转告|详告|禀告|具白|传话|送交|递交|交给|询问|请示)/u
  for(const [i,text] of events.entries()){
    if(typeof text!=='string' || !visible.includes(text) || ![...roles(text)].some(name=>sent.has(name)))continue
    const pos='events['+i+']'
    if(/[，,][^。；，,]{0,10}(?:告知|转告|详告|禀告|具白|传话|送交|递交|交给|询问|请示)/u.test(text))
      positions.push(pos)
    const next=events[i+1]
    // In a command the destination can be a complement, not a visit.
    // Flag only an exact repeat outside dialogue in adjacent excerpts.
    if(typeof next==='string' && visible.includes(text+next) &&
       visible.indexOf(next)===visible.lastIndexOf(next) && /。$/u.test(text)){
      const route=next.split(/[，,]/u)[0]
      if(route.length>=4 && route.length<=18 && next.lastIndexOf(route)===0 && task.test(next.slice(route.length+1)) &&
         [...sent].some(name=>route.startsWith(name) && roles(text).has(name)) &&
         ['令','命','派','遣','差'].some(verb=>text.endsWith(verb+route+'。')))
        commands.push(pos+' 与 events['+(i+1)+']')
    }
    if(/[，,]$/u.test(text) && typeof next==='string' && task.test(next) && visible.includes(text+next)){
      adjacent.push(pos+' 与 events['+(i+1)+']')
      if(visible.indexOf(text+next)===visible.lastIndexOf(text+next))pairs?.add(text+next)
    }
  }
  const commandGuide=commands.length?'\n'+commands.slice(0,4).join('、')+' 中同一去向先出现在命令内容，后出现在行动叙述。逐项核对原稿能否支持下令和执行。命令中的目的地本身不代表已经到场，词语重复也不能单独证明两次抵达。原文只写命令时不补执行。若确有重复行动、无据增写或归属错误仍须指出。':''
  if(!positions.length && !adjacent.length)return commandGuide
  return commandGuide+(positions.length?'\n'+positions.slice(0,4).join('、')+' 同时提到受遣者和异地事务。':'')+
    (adjacent.length?'\n'+adjacent.slice(0,4).join('、')+' 为相邻摘录。后条省略主语，不能仅凭同句要求合并，先核实行动者和现场。':'')+
    '核对受遣者有无独立行动和对应小传。差遣者下令与异地执行须分别核实现场，原文明示两处行动时拆开摘录，不凭命令补演抵达、同行或任务完成，不把下令者安排在目的地。若各自动作和主语有据而断句不清，可在忠实转述范围内一次同步修正文、摘录和小传引文，使每条可独立辨认。原文仅有命令或有歧义时保持原意，不得补造执行。'+
    (/为婿|為婿/u.test(source) && /内子|內子/u.test(source) && /内子|內子/u.test(visible)?
      '同时核实婚后称谓和前文关系是否为同人别名。证据不足不擅自合并，也不增造另一人的经历。':'')
}

// Track boundaries introduced by a reviewer, not array indexes. Return a
// single lossless rejoin for clarification. Never choose a reading here.
export function dispatchRejoin(original,initial,current,next){
  if(typeof original!=='string' || !original || typeof current?.body!=='string' ||
    current.body!==next?.body || Math.max(original.length,current.body.length)>8192 ||
    ![initial,current,next].every(v=>Array.isArray(v?.events)) ||
    next.events.length!==current.events.length-1)return false
  const pairs=new Set()
  dispatchScope(outsideQuotes(original),outsideQuotes(current.body),current.events,pairs)
  if(!pairs.size)return false
  return current.events.some((first,i)=>{
    const second=current.events[i+1],joined=first+second
    if(!pairs.has(joined) || next.events[i]!==joined ||
      initial.events.some((t,j)=>t===first && initial.events[j+1]===second))return false
    return next.events.every((t,j)=>j===i || t===current.events[j+(j>i?1:0)])
  })
}

// A new subject after a sentence split can resolve an ambiguous clause
// incorrectly. Send only coordinates to review, never a proposed actor.
export function proseActionReview(original,draft){
  const body=draft?.body
  if(typeof original!=='string' || typeof body!=='string' || !original || !body ||
    Math.max(original.length,body.length)>8192)return ''
  const outside=text=>{
    const {turns,errors}=parseQuotes(text,true)
    if(errors.length)return ''
    let end=0,result=''
    for(const {index,text:value} of turns){
      result+=text.slice(end,index)+'#'.repeat(value.length+2)
      end=index+value.length+2
    }
    return result+text.slice(end)
  }
  const source=outside(original),visible=outside(body)
  if(!source || !visible)return ''
  const actors=new Map()
  if(Array.isArray(draft.character_bios))draft.character_bios.forEach((row,i)=>{
    const name=row?.name
    if(typeof name==='string' && /^\p{Script=Han}{2,6}$/u.test(name))actors.set(name,actors.has(name)?-1:i)
  })
  const subjects=[]
  for(const match of visible.matchAll(/(\p{Script=Han}{2})[。；！？]\s*(\p{Script=Han}{6,26})(?=[，。；！？])/gu)){
    const [,end,phrase]=match
    if(source.includes(phrase))continue
    const candidates=[]
    for(let n=2;n<=6 && n<=phrase.length-4;n++){
      const name=phrase.slice(0,n),action=phrase.slice(n)
      const actor=actors.get(name)
      if(!(actor>=0) || action.includes(name) || action.length>20)continue
      const cue=end+'，'+action+'，'
      if(source.includes(cue) && source.indexOf(cue)===source.lastIndexOf(cue))candidates.push(actor)
    }
    if(candidates.length!==1)continue
    const paragraph=body.slice(0,match.index+match[0].length).split(/\r?\n/u).filter(x=>x.trim()).length
    subjects.push('第'+paragraph+'段 character_bios['+candidates[0]+']')
    if(subjects.length>=3)break
  }
  const gaps=[]
  let cursor=0
  if(Array.isArray(draft.events))for(const [i,quote] of draft.events.entries()){
    const at=typeof quote==='string' && quote.trim()?body.indexOf(quote,cursor):-1
    if(at<0){gaps.length=0;break}
    if(i && /^\p{Script=Han}{0,6}(?:会意|闻言|见状|应声|听罢|闻之)[，。；]/u.test(visible.slice(at,at+quote.length)) &&
      /(?:^|[。！？；\n])\s*\p{Script=Han}[^。！？；\n]{5,}[。！？；]/u.test(visible.slice(cursor,at)))gaps.push('events['+i+']')
    cursor=at+quote.length
  }
  return dispatchScope(source,visible,draft.events)+(subjects.length?'\n'+subjects.join('、')+' 可能在断句后补入原稿省略主语。逐处结合前后动作核对行动者和受事者，不可仅凭邻近人物推定。这只是位置提示，不能据此判错，未能确认时保留歧义。':'')+
    (gaps.length?'\n'+gaps.slice(0,4).join('、')+' 的反应前有正文整句未进摘录。核实引起反应的动作是否漏录，一次核对同类变化，静态说明不用拆成事件。':'')
}

// A cast entry can stand for several actors. Only cue a scope check when
// narration contains both collective and individual forms. Never interpolate
// a cast label into a system instruction.
export function mixedCastGuide(body,cast){
  if(!Array.isArray(cast) || typeof body!=='string' || /["‘’《》]/u.test(body))return ''
  const {turns,errors}=parseQuotes(body,true)
  if(errors.length)return ''
  let text=body
  for(const {index,text:words} of turns.reverse())text=text.slice(0,index)+'。'+text.slice(index+words.length+2)
  for(const {name} of cast){
    const hit=/^(?:([\p{Script=Han}]{1,6})(?:群|们)|[群众诸]([\p{Script=Han}]{1,6}))$/u.exec(name)
    if(!hit)continue
    const noun=hit[1]||hit[2]
    if(!text.includes(name) && !['众','诸','群'].some(x=>text.includes(x+noun)))continue
    if(new RegExp('(?:前|那|这|一(?:只|头|名|位|个|匹|条)?[幼老小大]?)'+noun,'u').test(text))
      return '群体与个体可能共用称谓。required_characters 依照登记和原文标明参与者，不新增虚构角色。单个成员的动作写进 required_actions，不能用群体编号串接不同个体的状态。群体状态只记集体有据的变化，具体成员可追踪的变化须单独成对记录。未明是否同一成员就保留歧义，不能擅认同一或不同。'
  }
  return ''
}

// A description may quote source prose to explain an ambiguity. These
// offsets cue the writer, never authorize a voice, caption or new action.
export function silentCitationGuide(turns,events){
  if(!Array.isArray(turns) || turns.length)return ''
  const hits=[]
  for(const [i,row] of events.entries()){
    if(typeof row?.source_quote!=='string' || typeof row.description!=='string')continue
    const {turns:quotes,errors}=storyUtterances(row.description)
    if(!errors.length && quotes.some(q=>row.source_quote.includes(q.text)))hits.push(i)
  }
  if(!hits.length)return ''
  return '本片已审发言表为空。事件下标 '+hits.join('、')+'（从0起）的 description 含原文引文。核对 source_quote，只写原文有据的可见动作和结果，保留歧义，不照抄引号或分析旁批。确有画内题字才用〈〉。不得新增说话人、旁白或字幕。'
}

export function actionQuoteError(turns,link,matched){
  const bad=matched.filter(e=>!e.dialogueIds.length && /[“”「」『』]/u.test(e.text))
  if(!bad.length)return
  if(!Array.isArray(turns))return link.event_id+' 动作夹有台词，请独立标记说话人'
  const paths=bad.map(e=>'lines['+(e.line-link.from)+']').join('、')
  return link.event_id+' '+paths+' 动作中有引号。'+(turns.length?
    '核对已审发言，只有 locked 中的原话可按原声源独立成行，不得重复、增删或换人。':
    '本片已审无发言，不添加说话人、对白、旁白或字幕。')+
    '核对本事件原文。若是解释性引文，只保留有据的可见动作和结果，不把分析或引号写入动作，不擅断所指。确有画内题字才用〈〉。无法表达则退回，不得虚构。'
}

// A call and response can be narrated without a separately attributed
// utterance. Identify only explicit anonymous calls in outer narration.
const responseClause=/^[，,；;。]\s*[\p{Script=Han}]{0,10}(?:应声|應聲|闻声|聞聲)(?:而|便|即|就|赶|趕|回|走|跑|飞|飛|来|來|至|到|[，。；])/u
export function anonymousCall(body,turn){
  if(!turn || !/^[\p{Script=Han}]{2,6}$/u.test(turn.text))return false
  const before=body.slice(0,turn.index)
  return /(?:^|[。！？；，\n]|[。！？][」』”])\s*有人(?:呼唤|呼喚|呼|喊|叫)\s*[:：]?\s*$/u.test(before) &&
    responseClause.test(body.slice(turn.index+turn.text.length+2))
}

export function addedCallErrors(original,body){
  if(!/(?:但|每|只要|一旦)(?:呼|喊|叫)/u.test(original) || !body.includes('有人'))return []
  const a=parseQuotes(original,true),b=storyUtterances(body)
  if(a.errors.length || b.errors.length)return []
  const prior=a.turns.filter(t=>t.opening!=='〈')
  if(b.turns.length!==prior.length+1)return []
  let narration=original
  for(const t of a.turns.slice().reverse())narration=narration.slice(0,t.index)+'。'+narration.slice(t.index+t.text.length+2)
  for(const [i,t] of b.turns.entries()){
    if(!anonymousCall(body,t) || prior.some((p,j)=>p.text!==b.turns[j+(j>=i?1:0)].text))continue
    for(const m of narration.matchAll(/(?:但|每|只要|一旦)(?:呼唤|呼喚|呼|喊|叫)(\p{Script=Han}{2,6})(?=[，,；;。])/gu)){
      if(m[1]===t.text && responseClause.test(narration.slice(m.index+m[0].length)))
        return ['本版第'+(i+1)+'条引语把原文呼名改成了单独发言。按原文叙述保留呼名与应答，不增设说话人，不把被呼姓名当作发言人。同步核对事件和小传，不动其他原话。']
    }
  }
  return []
}

// Check only explicit narration. Do not infer a result from permission,
// a quoted demand, a plan or an unanswered request.
function outsideQuotes(value){
  if(typeof value!=='string' || /["‘’《》]/u.test(value))return ''
  const {turns,errors}=parseQuotes(value,true)
  if(errors.length)return ''
  const parts=[]
  let start=0
  for(const t of turns){
    parts.push(value.slice(start,t.index))
    start=t.index+t.text.length+2
  }
  return [...parts,value.slice(start)].join('。')
}

// Compare line layout only. Preserve internal spaces, literal speech
// and captions. Do not demand paraphrases of dialogue-only material.
export function sameNarration(seed,body){
  const joinLines=s=>s.split(/[\r\n\u2028\u2029]/u).map(line=>line.trim()).join('')
  if(joinLines(seed)!==joinLines(body))return false
  // Compare the complete titles above, but do not count their words
  // as editable narration. Unbalanced or nested titles stay out of scope.
  const prose=seed.replace(/《[^《》\r\n]+》/gu,'')
  return outsideQuotes(prose).replace(/[^\p{L}\p{N}]/gu,'').length>=12
}

const refusal=/(?:一不犯|一无所取|(?:分文|一文|一钱|一物|一件|一分|丝毫|一点|一毫)(?:也|都)?(?:未|不|没有|没)(?:曾|肯)?(?:拿|动|碰|取)|(?:未|不|没有|没)(?:拿|动|碰|取)(?:走)?(?:分文|一文|一钱|一物|一件)|秋毫无犯|没有拿走(?:任何|一件)|(?:未|不|没有|没)(?:曾|肯)?(?:拿取|搬取|搬走|拿走|取走|取用|动用|触碰|碰|动|取|拿)(?:任何|这些|岸上|其|了|那些|一点|的){0,3}(?:钱财|金帛|财物|财宝|银两|东西))/u
const taken=/(?:搬取|运取|搬走|拿走|取走|收下|取)(?:了|岸上|所列|全部|这些|的){0,3}(?:钱财|金帛|财物|财宝|银两)/u
const hypothetical=/不|未|没有|别|拒|可否|能否|要不要|是否|若|假如|恣|任|允许|让|准备|打算|欲|想|要求|企图|尝试|可以|可供|拟|请|劝|试图|不得|并非|[?？]/u
function takingClaim(value){
  return outsideQuotes(value).split(/[。！；，,\n]/u).some(s=>{
    const m=taken.exec(s)
    return m && !hypothetical.test(s.slice(0,m.index)) && !/[?？]/u.test(s)
  })
}
function declinedOffer(source){
  if(typeof source!=='string'||!refusal.test(source))return false
  const text=outsideQuotes(source)
  const offer=/(?:恣|允许|任凭|任由|任)[^，。；！？\n]{0,12}(?:运取|取走|搬取|搬走|拿走|取用)[^，。；！？\n]{0,8}[。；，]\s*[^，。；！？\n]{0,6}/u.exec(text)
  if(!offer || !/(?:钱财|金帛|财物|财宝|银两)/u.test(text.slice(Math.max(0,offer.index-30),offer.index+offer[0].length)))return false
  const after=text.slice(offer.index+offer[0].search(/[。；，]/u)+1)
  return refusal.test(after.split(/[。；，！？\n]/u)[0]) && !takingClaim(text)
}

// A coordinated passenger list was shortened to one numbered group.
// Compare the same verb, counted group and destination, never a lone name.
function journeys(value){
  const found=[]
  for(const clause of outsideQuotes(value).split(/[，。！？；,\n]/u)){
    if(hypothetical.test(clause))continue
    const part=/(载|送|带|领|携)(?:着|了)?(?:(\p{Script=Han}{1,6})[和与及、])?([一二两三四五六七八九十\d]{1,3}[名个位]?[\p{Script=Han}]{1,5}?)(?:一起|一同|而)?(离去|离开|回家|回去|出门|上船|上车|进城|离城|下山|上山)$/u.exec(clause)
    if(part)found.push({key:part[1]+part[3]+part[4],joint:!!part[2]})
  }
  return found
}
export function addedCompanion(quote,value,previous){
  if(typeof quote!=='string' || !/[载送带领携]/u.test(quote))return false
  const groups=journeys(quote)
  if(!groups.length)return false
  return journeys(value).some(v=>v.joint && groups.some(g=>g.key===v.key && !g.joint) &&
    !groups.some(g=>g.key===v.key && g.joint) &&
    (previous===undefined || journeys(previous).some(g=>g.joint && g.key===v.key)))
}

// A single transfer to a human recipient became a location. Do not
// adjudicate paraphrases, repeated transactions or a place with that prefix.
const recipient=/(进膳|奉茶|献茶|送药|送饭|送信|送礼|献礼|奉酒|敬酒|赠书|赠衣|献花|送花|呈书|奉书|献书|送水|送餐)(?:于|於|给|給)(?:其|他|她|我)?(?:父亲?|母亲?|祖父|祖母|兄长?|弟弟?|姊姊?|妹妹?|妻子?|丈夫|儿子|女儿|叔父?|姑母?|舅父?|姨母?|主人|客人?|宾客|老师|师父|友人|朋友|邻居|众人)$/u
function singleActions(value){
  return outsideQuotes(value).split(/[。，；！,;!\n]/u).map(s=>s.trim())
}
export function recipientActions(source){
  if(typeof source!=='string' || !/[于於给給]/u.test(source))return []
  const clauses=singleActions(source),result=new Set(),text=clauses.join('。')
  for(const clause of clauses){
    const verb=recipient.exec(clause)?.[1]
    if(verb && !hypothetical.test(clause) && !/莫|没|计划|将要|打算|不曾|可曾/u.test(clause) && text.indexOf(verb)===text.lastIndexOf(verb))result.add(verb)
  }
  return [...result]
}
export function recipientDrift(actions,body){
  if(!actions.length || typeof body!=='string')return
  const clauses=singleActions(body)
  for(const verb of actions){
    const rows=clauses.filter(s=>s.includes(verb))
    if(rows.length!==1 || hypothetical.test(rows[0]) || /没|计划|将要|可曾/u.test(rows[0]) || !rows[0].endsWith(verb))continue
    const prefix=rows[0].slice(0,-verb.length)
    if(!prefix.includes(verb) && /(?:在|到|于|於)[\p{Script=Han}]{1,6}(?:处|那儿|那里|家中|身边)$/u.test(prefix) &&
      !/[给为向替对]/u.test(prefix))
      return '核对“'+verb+'”的接受者与地点。原文指向人物，本稿只写在某处行动。按原文保留动作关系或原句，不推定物品去向。'
  }
}

// A person can report a vision on waking without dating the vision itself.
// Keep the hard check local to a single unambiguous reporting construction.
const reportedSense=/(?:而苏|乃苏|复苏|遂苏|始苏|方苏|遂醒|苏醒|醒来|而寤|乃寤)[，,]?(?:自云|自言|自称|云|言|说|称)[。；：，,:]?\s*(?:曾|尝|自己|其)?(?:见|闻|看见|听见)/gu
function hasReport(text){
  return [...text.matchAll(reportedSense)].length===1
}
export function reportedSpeechGuide(seed){
  const text=outsideQuotes(seed),sense=hasReport(text)
  if(!sense && !/(?:^|[。；，\n])(?:或云|或曰|相传|据传|据说|传言)|自言|自云/u.test(text))return ''
  return '保留转述、传闻及其归属，不把所述内容写成已证实的事实。'+
    (sense?'区分叙说时点和见闻时点。醒后叙说不等于醒后才看见或听见，原文未定时不替它定时。正文、事件和小传同步核对。':'')
}
function perceptionErrors(seed,body){
  const original=outsideQuotes(seed)
  if(!hasReport(original))return []
  const text=outsideQuotes(body)
  const wake=/(?:而苏|乃苏|复苏|遂苏|始苏|方苏|遂醒|苏醒|清醒|醒(?:过来|来)?|而寤|乃寤)/u.exec(text)
  if(!wake)return []
  const local=text.slice(Math.max(0,wake.index-12),wake.index+60)
  const dated=/(?:苏醒|清醒|醒来|醒过来|复苏|醒|苏|寤)(?:之|以)?后[，,]?(?:他|她|自己|便|才|就|又|随即|亲眼|亲耳){0,3}(?:见|听|闻|看)/u
  if(dated.test(local) && !dated.test(original))
    return ['body 原文只交代转述，未确定见闻发生在醒后。保留所述见闻与来源，不补先后。同步核对事件和小传。']
  // Stop at the first perception. A later speaker and a separate
  // observation cannot establish the provenance of this one.
  const after=text.slice(wake.index+wake[0].length,wake.index+60)
  const at=after.search(/见|看|听|闻/u)
  const lead=text.slice(Math.max(0,wake.index-22),wake.index).split(/[。！？]/u).at(-1)
  const prefix=after.slice(0,at<0?0:at)
  if(!/(?:据说|据传|据载|相传|传言|据.{1,6}所述|有记载称)/u.test(lead+prefix) &&
    !/(?:云|言|说|称|道|述|讲|提到|回忆|告诉|记载)[^！？]{0,20}$/u.test(prefix))
    return ['body 苏醒处缺少原文转述关系。保留原句或等义间接引述，不新编对白或指定见闻时间。同步核对事件和小传。']
  return []
}

// The quoted instruction and subsequent narration must agree on a
// transitive treatment. Never infer the operator from a bare cure alone.
function reversedTreatment(source,body){
  const {turns,errors}=storyUtterances(source)
  if(errors.length)return false
  const narration=outsideQuotes(source),draft=outsideQuotes(body)
  for(const {text} of turns){
    const op=/(?:病者|病人|患者)[，,](?:汝|你|君)以此[\p{Script=Han}]{1,5}?(刺|拄|灸|敷|熏|涂|摩|按)之/u.exec(text)?.[1]
    if(!op || !narration.includes(op+'之') || /(?:病者|病人|患者)(?:自|亲手|自行|自己)/u.test(narration))continue
    if(new RegExp('(?:^|[，。！？；、,;])(?:病人|患者|病者)'+op+'之(?:立差|即愈|立愈|即好)','u').test(draft))return true
    if(new RegExp('(?:病人|患者|病者)(?:一|拿[着了]?[\\p{Script=Han}]{1,4}|自己|自行|亲手)'+op+'(?:了|便|就|即|后|一下)','u').test(draft))return true
  }
  return false
}

// A failed prerequisite calls for a source check, not an automatic rewrite.
// A general cue is advisory. Only hard-stop a concrete claim of riding away
// where the same attempted saddling ended with no access to the horse.
export function interruptedActionGuide(source){
  const text=outsideQuotes(source)
  if(!/(?:试图|正要|准备|打算|想要?|欲|将(?:逃|走|去|出|进|登|往|行|乘|骑))[^！？「」]{1,56}?(?:受阻|拦住|不得近|未能|无法|未遂|不成|不能|没能|不果|乃止)/u.test(text))return ''
  return '对照原文区分意图、准备、受阻与实际结果。若后文表明前提未满足，逐项检查是否把尝试提前写成成功。保留另有依据的既往行动，不能增写中间步骤来补矛盾。正文、事件与小传一起核对。'
}

function completedRide(value){
  return outsideQuotes(value).split(/[，,。！？；;\n]/u).some(part=>{
    if(/想|要|将|拟|欲|准备|试图|打算|本可|以为|如果|假如|若|未|无|不|没|能否|能骑|或许|平日|平时|曾|常|一向|惯|往日|从前|以往|先前|昔日|此前|说|梦|假装|试着|企图|计划/u.test(part))return false
    return /(?:骑|乘)(?:着|了|上|上了)?(?:这匹|那匹|此|其)?(?:赭白|白|黑|红)?马(?:便|就|向外|往外)?(?:奔出|奔走|逃走|逃出|逃离|奔逃|逃跑|离开)|(?:已经|已然|已)骑上了?(?:这匹|那匹|此)?马/u.test(part)
  })
}
export function interruptedRideErrors(source,draft){
  const text=outsideQuotes(source)
  if(!/(?:将逃|欲逃|准备逃走|打算逃跑)[^！？]{0,24}?(?:鞴|装鞍|套鞍|备鞍|上鞍)[^。！？]{0,16}马见鞍[^。！？]{0,14}(?:不得近|不能靠近|无法靠近)[，,]?(?:乃止|只得停下|只好作罢)/u.test(text) ||
    /另(?:换|骑)|换马|下马|再上马|复乘|改乘|次日|他日|翌日|另一匹/u.test(text) || completedRide(text))return []
  const errors=[]
  const check=(key,value)=>{
    if(completedRide(value))errors.push(key+' 把受阻的骑马逃离写成已经骑上或奔出。原文见鞍后不得近，不能补写先骑出再下马。保留此前常骑的事实，区分此次准备、受阻和停止，同步核对正文、事件及小传引文。')
  }
  check('body',draft.body)
  if(Array.isArray(draft.character_bios))draft.character_bios.forEach((bio,i)=>{
    for(const [key,value] of Object.entries(bio||{}))if(typeof value==='string' && !['name','tier'].includes(key))check('character_bios['+i+'].'+key,value)
  })
  return errors
}

// A terminal speech turn followed by a newly written summary is not a
// second outcome. Restrict this to one declarative report, with the full
// proposition intact and no further source action or other quoted content.
function closingReport(source,body){
  if(typeof source!=='string'||typeof body!=='string')return false
  const parts=body.split(/[\r\n]+/u).map(s=>s.trim()).filter(Boolean)
  if(parts.length!==5 || !/[」』”]$/u.test(parts[3]))return false
  const last=parts[4]
  if(source.includes(last) || last.length>80)return false
  const report=/^(?:(?:[^，。！？；：、」“「”]{1,16}的答复，)?到了\p{Script=Han}{1,6}口中，)?(?:成了|这就是|[他她]转达了)(\p{Script=Han}{3,32})的(?:消息|说法|判断)。?$/u.exec(last)
  const before=storyUtterances(source),after=storyUtterances(body)
  if(before.errors.length || after.errors.length || !before.turns.length ||
    before.turns.length!==after.turns.length || before.turns.some((t,i)=>t.text!==after.turns[i].text))return false
  const turn=before.turns.at(-1)
  if(!/^[。.!！\s]*$/u.test(source.slice(turn.index+turn.text.length+2)))return false
  if(!report){
    // A final quoted inventory repeated as a second report. Require
    // three distinct quantities in order and no such list in narration.
    if(!/^\p{Script=Han}{1,8}(?:说|提到|讲述)[，,]/u.test(last))return false
    const list=[...new Set(turn.text.match(/[一二三四五六七八九十两\d]+[尺斗只两斤匹枚卷件张袋石斛贯][\p{Script=Han}]/gu)||[])]
    const narration=placeNarration(source)
    if(list.length<3 || list.some(s=>narration.includes(s)))return false
    let start=0
    for(const item of list){
      const at=last.indexOf(item,start)
      if(at<0)return false
      start=at+item.length
    }
    return true
  }
  const words=/^(\p{Script=Han}{3,32})[。！!]?$/u.exec(turn.text)?.[1]
  if(!words || /[吗么乎耶哉]$/u.test(words) || /未|没有|是否|可能|听说|据说|莫非|难道|或许/u.test(words))return false
  const normalize=s=>s.replace(/矣$/u,'').replace(/已(?:经)?/u,'')
  const core=normalize(words)
  return core.length>=3 && core===normalize(report[1]) && !normalize(outsideQuotes(source)).includes(core)
}

// Classical kinship terms may describe different branches of a family.
// Check the narrative and each biography independently. A quotation is
// never rewritten, and an explicit family relation overrides this guard.
function kinshipIssues(source,draft){
  const prose=placeNarration(source)
  if(!/嫁(?:入|给)?\p{Script=Han}{1,6}(?:氏|家)|出嫁|嫁后/u.test(prose) ||
    !/其夫(?!人)|丈夫|夫婿|夫家/u.test(prose))return []
  const issues=[]
  for(const [term,relation] of [
    ['舅',/舅舅|舅父|母舅|母(?:亲)?(?:的|之)?(?:兄长?|弟弟?|哥哥?)|公公|(?:丈夫|夫婿|夫)(?:的|之)?父亲?/u],
    ['姑',/姑姑|姑母|父(?:亲)?(?:的|之)?(?:姐妹|姐姐?|妹妹?)|婆婆|(?:丈夫|夫婿|夫)(?:的|之)?母亲?/u]
  ]){
    if(relation.test(source) || !(term==='舅'?/(?<![元堂小国妻])舅(?!氏|子|兄|弟|母|家)/u: /姑(?!且|娘|苏|父|息|嫂|姥)/u).test(prose))continue
    const check=(value,path)=>{
      if(relation.test(placeNarration(value)))
        issues.push(path+' 把婚后叙事中的“'+term+'”扩写为特定亲属关系，原文未明确家系。保留原称，不擅定母家或夫家。按原有次序核实求助人与被询问者，勿把一件事增写成两次行动。同步核对原话、events 和小传依据。')
    }
    check(draft.body,'body')
    if(Array.isArray(draft.character_bios))draft.character_bios.forEach((bio,i)=>{
      for(const key of ['name','background','portrait','inner','relationships','choice','behavior'])
        check(bio?.[key],'character_bios['+i+'].'+key)
    })
  }
  return issues
}

// One new direct turn must align with an unquoted report in the
// original. Do not infer words, ownership or delivery for other turns.
function abilityReportErrors(source,body){
  if(typeof source!=='string' || typeof body!=='string' || !/自(?:言|称|云)/u.test(source))return []
  const reports=Array.from(placeNarration(source).matchAll(/自(?:言|称|云)((?:能|知|善|擅|会|工|晓)\p{Script=Han}{1,16})(?=[。；，,;]|$)/gu),m=>m[1])
  if(!reports.length)return []
  const original=storyUtterances(source),draft=storyUtterances(body)
  if(original.errors.length || draft.errors.length || draft.turns.length!==original.turns.length+1)return []
  for(const [i,t] of draft.turns.entries()){
    const words=t.text.replace(/。$/u,'')
    if(!reports.includes(words) || !/自(?:言|称|云)\s*[:：]?\s*$/u.test(body.slice(Math.max(0,t.index-8),t.index)) ||
       original.turns.some((q,j)=>q.text.replace(/。$/u,'')===words || q.text!==draft.turns[j+(j>=i?1:0)].text))continue
    return ['body 第'+(i+1)+'处自述本领在原文中仅为间接叙述。保留归属与内容，不加对白引号，不补逐字台词。同步核对摘录和小传，其他真实发言原样保留。']
  }
  return []
}
// An event becomes a compulsory shot. Require a matching source ending
// and a complete, separate sentence, outside all speech and inscriptions.
function closingOpinion(source){
  if(typeof source!=='string'||storyUtterances(source).errors.length)return
  const raw=placeNarration(source).trimEnd()
  if(/(?:^|[。！？；\n])(?:此|是|遂|此事)(?:遂|乃)?成(?:为)?笑(?:谈|柄)?耳[。！]?$/u.test(raw))
    return /^(?:此|这|是|此事|这件事|这事)(?:遂|于是|便|就|也)?成(?:了|为)?笑(?:谈|柄|话)?(?:耳|罢了|而已)?[。！]?$/u
  if(/之言当矣[，,；]但[^。；！？\n]{1,18}[，,]岂不[\p{Script=Han}]{1,5}欤[。？！]?$/u.test(raw))
    return /^\p{Script=Han}{1,8}(?:这番话|这句话|的话)(?:是对的|说得对|有道理)[；，,]但若[^。！？；「」『』\n]{1,16}[，,]岂不是更?好(?:吗|么)[。？！]?$/u
  const belief=/(?:^|[。！？；\n])(?:众人?|人|乡人|时人)?(?:咸|皆|俱)以(?:为)?(至孝|孝心|孝行|孝诚|诚心|至诚)所感[。！]?$/u.exec(raw)
  if(belief)return new RegExp('^(?:人们|众人|大家|乡人|时人)(?:都|皆|一致)?(?:以为|认为|觉得)[，,]?(?:这|此)(?:是|乃)(?:他|她|其)?的?'+belief[1]+'所感[。！]?$','u')
  if(/(?:^|[。！？；\n])(?:鞠爱|爱护|疼爱|宠爱)(?:过于|逾于|胜于)所生[。！]?$/u.test(raw))
    return /^(?:(?:他|她)对[\p{Script=Han}]{1,6}的(?:爱护|疼爱|宠爱|关爱)[，,]?(?:超过|胜过)了?对(?:自己)?亲生(?:孩子|子女|儿女|儿子|女儿)(?:的(?:爱|疼爱|爱护|关爱))?|[\p{Script=Han}]{1,6}(?:疼爱|宠爱|爱护)[\p{Script=Han}]{1,6}[，,](?:胜过|超过)了?(?:自己)?亲生(?:孩子|子女|儿女|儿子|女儿))[。！]?$/u
}

export function closingOpinionIssue(source,{body,events,ending}){
  const tail=Array.isArray(events)&&events.at(-1)
  if(typeof tail!=='string'||!tail||tail!==ending||typeof body!=='string'||
     !body.endsWith(tail)||!body.slice(0,-tail.length).endsWith('\n')||
     storyUtterances(body).errors.length||!placeNarration(body).endsWith(tail)||
     !closingOpinion(source)?.test(tail))return ''
  return 'events['+(events.length-1)+'] 只摘录了结尾评语。正文和 ending 原样保留评语及归属，事件表以实际行动、发言或结果收束。不另造人物、现场或旁白。'
}

function proseBoundaryErrors(source,{body,events}){
  const original=placeNarration(source),current=placeNarration(body)
  const errors=[]
  if(/^[^。！？；，,]{0,14}赴市[，,。；]/u.test(original) && !/[城鎮镇郭縣县]/u.test(original) &&
     /^[^。！？；，,未无没不欲想拟若疑]{0,12}进(?:了)?城(?:后|去|里|[，,。；])/u.test(current))
    errors.push('body 开篇原文仅说赴市，不能据此断定进城。按原文保留赶集及后续行动，不确定城内外。同步核实摘录与小传。')
  const offence=/^(\p{Script=Han}{1,14}?)尝于外犯事[，,]\p{Script=Han}{1,10}欲申宪/u.exec(original)
  if(offence && !/[宫宮府宅院门門城]外/u.test(original) &&
     /^\p{Script=Han}{1,15}?(?:曾经?|一度)?在[宫宮府宅院门門城]外犯事[，,]/u.test(current))
    errors.push('body 原文只写于外犯事。不可确定具体建筑或现场，也不能由处置意图推出裁决者同场。保留事实与意图，未载的行为不要补演，事件核实从有据的行动开始。')
  const last=Array.isArray(events)?events.at(-1):null
  if(typeof last==='string' && current.trimEnd().endsWith(last) &&
      /(?:^|[。！？；\n])(?:俱|悉|皆)如\p{Script=Han}{1,10}之言也[。！]?$/u.test(original.trimEnd()) &&
      /^[\p{Script=Han}]{1,10}(?:当日|先前|当初)?所(?:断|言|说|预言)(?:的)?[，,]?(?:终究|果然|最终|后来)?(?:都|全|一一)?应验了?[。！]?$/u.test(last))
    errors.push('events['+(events.length-1)+'] 是对前文结果的收束判断，没有独立动作或现场。正文和 ending 保留判断，事件表保留各人的真实结果，不把评论另列成场，不为履历补造地点或动作。')
  return errors
}
function closingComparisonErrors(source,{body,events}){
  const last=Array.isArray(events)?events.at(-1):null
  if(typeof last!=='string' || !placeNarration(body).trimEnd().endsWith(last))return []
  const comparison=placeNarration(source).trimEnd().match(/(?:^|[。？！!?；\n])\s*([\p{Script=Han}]{2,16})[，,]何异\p{Script=Han}{1,12}乎[！？!?。]$/u)
  const question=last.replace(/^(?:唉|哎呀|噫|嗟乎|呜呼)[，,！!]\s*/u,'')
  if(!comparison || !question.startsWith(comparison[1]) ||
    !/^[，,](?:何异\p{Script=Han}{1,12}乎|[和与跟]\p{Script=Han}{1,16}有(?:什么|何)(?:不同|分别|区别|两样)[呢吗]?)[！？!?。]$/u.test(question.slice(comparison[1].length)))return []
  return ['events['+(events.length-1)+'] 原作收束反问只作类比。正文和 ending 保留评语，事件表以原文最后一个实际动作或结果收束，移除单列的反问，不补造人物动作、场景或旁白。']
}
// Ordinal kinship identifies distinct participants in parallel marriages.
// A parent's name or a child's descendant cannot stand in for the bride.
function marriageCast(source,{body,character_bios:cast}){
  if(!Array.isArray(cast) || !cast.length)return []
  const raw=placeNarration(source),prose=placeNarration(body)
  if(!/(?:大女|长女)适[^。；，\n]{1,18}[，。；]次女适/u.test(raw) ||
     !/(?:大女儿|长女)嫁给[^。；，\n]{1,24}[，。；](?:次女|二女儿)嫁给/u.test(prose))return []
  const missing=[]
  for(const [label,pattern] of [['大女儿',/(?:大女儿?|长女)(?:[（(][^）)]{1,16}[）)])?$/u],['次女',/(?:次女|二女儿?)(?:[（(][^）)]{1,16}[）)])?$/u]]){
    if(!cast.some(c=>pattern.test(c?.name)))missing.push(label)
  }
  return missing.length?['character_bios 婚嫁双方按原文分别核实，'+missing.join('、')+'未见对应称谓。先核实别名，确属漏项时按原称补人物与逐字引文，不能用父辈、配偶或其他女儿代替，不假定家人都在场。']:[]
}

const courtMarriage=/降[\p{Script=Han}]{1,3}，[^。]{1,26}妻以[^。]{1,16}室家甚笃/u
const career=/以劳累官至[^。；\n]{1,12}，兼/u
const edict=/(?:赍|携|持|奉)册文[^。；\n]{0,22}授(?:予|给)?([\p{Script=Han}]{1,3}(?:宗|帝|王|后))(?=[。，；\n]|$)/u

// Intersect explicit motion in the two narratives. Names in dialogue,
// trophies and comparisons are not sufficient to establish an actor.
function movingAnimals(raw){
  const names=new Set()
  if(/(?:看见|见到|看到|见)(?:一只)?(?:老鼠|鼠)(?:正|正在)?(?:掘地|挖土|挖地)/u.test(raw) &&
     !/(?:未|没|没有|不曾|若|假如|听说)(?:看见|见到|看到|见)(?:一只)?(?:老鼠|鼠)/u.test(raw))names.add('鼠')
  if(/(?:见|看到)(?:了)?一只?黑虎(?:入观|进了?道观|进入道观)[^！？\n]{0,20}衔出/u.test(raw) &&
     !/化(?:为|成|作)[^。；\n]{0,5}虎|变回人形|画中|图上|未见|不曾见|没有看见/u.test(raw))names.add('黑虎')
  for(const m of raw.matchAll(/(?:^|[，。；\n])(?:忽|歘|又|有|忽有|忽然有|歘有)?(?:一只|一头|一匹|一)?(野雉|狐狸?|野兔|白鹿|野鹿|野猪|白马|猎犬|白鹤)(?:恰好|正好|突然|随即)?(?:从[^，。；\n未没不]{1,10})?(?:受惊)?(?:惊起|飞起|飞入|跃入|跳入|奔入|奔进|逃入|窜入|冲出|跑进)/gu))
    names.add(m[1]==='狐狸'?'狐':m[1])
  return names
}
export function sourceRoleGuide(seed){
  const raw=placeNarration(seed),notes=[]
  if(/(?:^|。)初[，、]?[\p{Script=Han}]{1,6}(?:尝|嘗|常|曾)/u.test(raw))
    notes.push('结尾追述旧因时，往事和返回当下的结果分条摘录，分别保留原有顺序与时间提示，不把后来遭遇写进往事。')
  if(/常曰[：:][^「」『』“”\n]{80,}/u.test(seed) && !storyUtterances(seed).turns.length)
    notes.push('长篇发言未加引号，先辨明说话与叙述的分界。身份、发言场合或频次、完整原话和他人反应可按原有事实分别分段，不为凑段把原话再转述一遍。主张中的设想不拍成已发生的行动。')
  if(inquiryNames(raw).size)notes.push('前文问话后见单姓接“历问”，先核实是否为逐一询问。不可无据拆出另一姓名，归属未明保留原称。')
  if(edict.test(raw))notes.push('分别核实携带者与册文受领者。保留授受事实，核实名册和证据，不推定亲手接取。')
  if(courtMarriage.test(raw))notes.push('分开摘录归降和婚配，各自核对行动者。关系说明留正文，不虚构共同现场或婚礼。')
  if(career.test(raw))notes.push('官职履历留在正文和小传，事件从有现场行动依据处开始，不补演任命。')
  if(movingAnimals(raw).size)notes.push('核对独立行动的动物，在小传中按原称登记行为与连续引文，不虚构心理，不重列为道具。')
  return notes.join('')
}

function narrativeNotes(source,{body,events,character_bios:cast}){
  if(typeof source!=='string' || typeof body!=='string')return []
  const raw=placeNarration(source),prose=placeNarration(body),errors=[]
  const name=edict.exec(raw)?.[1]
  if(name && Array.isArray(events) && Array.isArray(cast) && cast.length &&
     !cast.some(c=>c?.name?.includes?.(name)) && events.some(e=>{
       const line=placeNarration(e)
       return prose.includes(e) && !/未|拟|欲|不|没有|若|将要|打算|准备|计划/u.test(line) &&
         /(?:携赍?|赍|持|带着|奉)册文[^。；\n]{0,22}授(?:予|给)?[\p{Script=Han}]{1,4}。?$/u.test(line) &&
         ['授','授予','授给'].some(v=>line.replace(/。$/u,'').endsWith(v+name))
     }))
    errors.push('character_bios 册文授予对象“'+name+'”未见对应称谓。核实受领身份和已有别称，保留授受事实。确需单独登记时补有据小传和引文，不由授予推定亲手接过、保管或全程同行。')
  if(courtMarriage.test(raw) && Array.isArray(events)){
    const opening=placeNarration(events[0])
    if(/(?:降|归)[\p{Script=Han}]{1,3}[，；。][^。\n]{1,30}(?:妻以|妻之|嫁给)/u.test(opening) &&
       !/不肯|未曾|没有|未嫁|拟将|打算|拒绝/u.test(opening)){
      if(/室家甚笃|夫妻情深|夫妻和睦/u.test(opening))
        errors.push('events[0] 把归降、婚配和夫妻关系合成同一现场。按原文分别核实行动和结果，按序重交完整摘录。关系背景保留在正文和小传，不假设三人同场，不补婚礼、对白或旁白。')
      else errors.push('events[0] 合并归降、婚配两件事，未见同场依据。按原序分别摘录，必要时同步核实正文和小传，不补造共同现场、仪式或对白。')
    }
  }
  if(career.test(raw) && Array.isArray(events) && prose.includes(events[0]) &&
     /^[\p{Script=Han}]{1,28}闻名，(?:因|以)劳累官至[\p{Script=Han}]{1,10}，兼[\p{Script=Han}]{1,8}。?$/u.test(placeNarration(events[0])))
    errors.push('events[0] 只有声名与官职履历。保留正文与小传，事件从有行动依据处开始，不虚构任命过程。按序重交完整摘录。')
  if(Array.isArray(cast) && cast.length){
    const animals=movingAnimals(raw)
    if(animals.size){
      const seen=movingAnimals(prose)
      const missing=[...animals].filter(n=>seen.has(n) && !cast.some(c=>c?.name?.includes?.(n) ||
        (n==='黑虎' && /^(?:一只)?(?:老虎|虎)$/u.test(c?.name))))
      if(missing.length)errors.push('character_bios 原文与正文均写出独立行动的动物 '+missing.join('、')+'。核实对应别名，确属漏项时按原称补行为及逐字引文，不虚构心理、不重复登记为道具。')
    }
  }
  if(/(?:尚余|还剩|剩下)[一二三四五六七八九十\d]+[\p{Script=Han}]{1,5}[，；]原文未(?:述|载|交代|说明)其去向/u.test(prose) &&
     !/尚余|还剩|剩下|其去向/u.test(raw))
    errors.push('body 含推算的余量和去向批注。按原文保留明示数量、动作及结果，不推断物件身份或去向，核对相关摘录和小传。')
  if(/例[^。；\n]{1,20}名曰/u.test(raw) && Array.isArray(events))events.forEach((line,i)=>{
    if(typeof line==='string' && body.includes(line) && /^(?:凡|按例|公卿|大臣|新官|官员)[^。「」\n；]{0,20}(?:照例|按例|依例)[^，。；\n]{1,14}，(?:称为|名为|叫作|名曰)[\p{Script=Han}]{1,8}。?$/u.test(line) && !/当日|这天|此次|本次|当天|这次|已经|了/u.test(line))
      errors.push('events['+i+'] 仅解释惯例与名称，未见当次行动。将礼俗说明保留在正文，不另设现场、表演或旁白。核对有据的当前事件，重交完整摘录。')
  })
  const parts=body.split(/[\r\n]+/u).map(x=>x.trim()).filter(Boolean)
  if(parts.length===5 && /[」』”]$/u.test(parts[3]) && /[」』”]$/u.test(source.trim()) &&
     /(?:为由，说明|最终使|由此可见|这番话说明)/u.test(parts[4]) && !/[「『“]/u.test(parts[4]) && !source.includes(parts[4])){
    const before=storyUtterances(source),after=storyUtterances(body)
    if(!before.errors.length && !after.errors.length && before.turns.length && before.turns.length===after.turns.length &&
       before.turns.every((t,i)=>t.text===after.turns[i].text) && parts[3].endsWith(after.turns.at(-1).text+parts[3].at(-1)))
      errors.push('body 当前实测五段。原稿以发言结束，第五段疑似复述前文。按原有动作重新分段，以原话收束，同轮核实 ending、events 和小传引文。不要另写总结或新增结果。')
  }
  return errors
}

function groupActionGaps(source,{body,events}){
  if(!Array.isArray(events) || !events.length || !events.every(e=>typeof e==='string'))return []
  const original=placeNarration(source)
  if(!/谐谑|談笑|谈笑|闻之者|聞之者/u.test(original))return []
  const prose=placeNarration(body), excerpts=events.map(e=>placeNarration(e)).join('\n')
  const missing=[]
  if(/互有谐谑|相与谈笑|众人谈笑/u.test(original) &&
     /(?:彼此|互相|众人|大家)(?:一同|相互)?(?:说笑|谈笑|开玩笑)/u.test(prose) &&
     !/说笑|谈笑|开玩笑|谐谑|嬉笑|打趣/u.test(excerpts))missing.push('群体说笑')
  if(/(?:闻之者|聞之者)(?:莫不|皆|无不)(?:心寒|股慓|惊惧|大惊)/u.test(original) &&
     /(?:听见|听到|听了)[^。；\n]{0,14}(?:心惊胆战|胆战心惊|惊惧|发抖|心寒)/u.test(prose) &&
     !/心惊|胆战|惊惧|害怕|恐惧|发抖|战栗|心寒|打颤/u.test(excerpts))missing.push('听者反应')
  return missing.length?['events 未覆盖原作与正文均明示的'+missing.join('、')+'。按发生顺序核实并重交完整摘录，保留原有动作和原话。只引用正文连续原句，群体反应不指派给个人，不补造动作。']:[]
}

// Compare the unquoted clauses on both sides. Never infer a speaker,
// add an actor or turn a reported arrival into a witnessed encounter.
const repeatedBeforeNext=/(?:^|[。，,；\n])三言亦不应[。；，,\n]\s*乃言/u
function interruptedDeparture(source){
  return typeof source==='string' && /[」』”]语未毕遂去/u.test(source) && /。语未毕遂去/u.test(placeNarration(source))
}
export function turnOrderGuide(source){
  const original=placeNarration(source)
  return (interruptedDeparture(source)?
    '语未毕遂去。发言只写一次，不在前文转述凑段。保留发言归属、频次及原话，话未完即离去写在同段，连续摘为同一事件，不截字或补中断点。地点不推定为住所。':'')+
    (repeatedBeforeNext.test(original)?
    '三言亦不应在乃言之前。先保留三次发言及未应答，再写其后的转述。勿把后一句算作第三次，勿把间接叙述补成对白，不补仆倒者身份。':'')
}

function narrativeConditions(source,{body,events,character_bios:cast}){
  const original=placeNarration(source),now=placeNarration(body),issues=[]
  if(!original || !now)return issues
  if(/至旦[，,]则具姓名申报[，,]以为常/u.test(original) &&
     /(?:次日|翌日|第二天)[^。；\n]{0,24}姓名申报/u.test(now) &&
     Array.isArray(events) && events.length && !events.some(e=>placeNarration(e).includes('姓名申报')))
    issues.push('events 原文和正文均提到翌日具名申报，摘录未覆盖。核实例行申报与当次禀报的区别，按原序保留有据动作，不推定申报者姓名或具体载体。')
  if(/见(?:老)?鼠掘地[，,]得黄金/u.test(original) &&
     /(?:看见|见到|看到|见)(?:一只)?(?:老鼠|鼠)(?:正在)?(?:掘地|挖土|挖地)[，,](?:便|就|随即|于是)?挖出(?:了)?[^，。；\n]{0,8}黄金/u.test(now))
    issues.push('body 原稿分别记述目睹动物掘地和得到黄金，未说明由人挖出。核实行动主体和取得方式，不增写发掘、搬运或交接，同步核对末句、摘录及小传。')
  if(/(?:^|[，,。；\n])自往数[\p{Script=Han}]{1,7}[，,]肆言极骂/u.test(original) &&
     !/屡|数次|多次|再三|反复/u.test(original) && now.split(/[。；！？\n]/u).some(sentence=>
       !/不曾|没有|并非|并未|未曾|是否|若是|假如|不是|不会|并不|未亲自/u.test(sentence) &&
       /(?:亲自|自己)(?:前去|前往|去)了?[，,]?(?:多次|屡次|反复|几次)(?:责骂|斥责|指责|数落|责备)/u.test(sentence)))
    issues.push('body 原文自往数人、肆言极骂。核对“数”作指责、数落的用法，不能据此推定责骂次数。保留亲自前往与怒骂，核实摘录和小传。')
  if(/持兵器潜觇之/u.test(original) && !/潜入|勇士入|二人入/u.test(original) &&
    now.split(/[。；！？\n]/u).some(t=>!/不曾|没有|并非|并未|未曾|是否|若是|假如|不是|未潜入/u.test(t) &&
      /潜入(?:观中|观内|道观)?(?:窥看|观察|察看|窥探)/u.test(t)))
    issues.push('body 原文潜觇是暗中察看，未说明观察者已进入。核实所在位置，区分观察者和被观察者的移动，同步核对摘录与小传。')
  if(/误(?:造|入)[^。；\n]{1,25}[，,]自(?:云|称)/u.test(original) &&
     !/冒(?:名|充|称)|假借|诈称|借[^。；\n]{1,10}身份/u.test(original) &&
     now.split(/[，,。；、\n]/u).some(c=>!/没有|未曾|并非|并不|不是|不曾|并无|是否|岂|莫非|或许|似乎|假如|并未|不借|未借|没借/u.test(c) &&
        /借(?:着|用)?[\p{Script=Han}]{1,10}身份(?:入宴|赴宴|入席|混入)/u.test(c)))
    issues.push('body 误入后自称某种关系，不证明主动借用身份。核对本人说法和邀请者的行动，原文未说明的动机保留歧义，同步核对事件及小传。')
  if(/馔毕[，,]徐出[。；]及细察之/u.test(original) &&
     /(?:吃完饭|用完餐|吃罢)[，,](?:慢慢|缓缓)?离开[。；]待[^。；\n]{1,12}细察[，,]才认出眼前人/u.test(now))
    issues.push('body 离场后辨明身份，原文未写再次到场。核实“眼前人”有无现场依据，保持离开与辨认的顺序，不补回场动作。')
  if(repeatedBeforeNext.test(original)){
    const prior=storyUtterances(source).turns.map(t=>t.text)
    const turns=storyUtterances(body).turns
    if(turns.some(t=>!prior.includes(t.text) && t.text.length>=3 &&
       (original.includes('言'+t.text) || original.includes('言'+t.text.replace(/[。！？]$/u,'')))))
      issues.push('body 核对新增直引。原稿只转述的内容保持转述，逐字保留已有发言。三言未应在乃言之前，不得挪用后文凑数。同步核实摘录与小传。')
  }
  if(/(?:^|[。，,；\n])三言亦不应[。；，,\n]/u.test(original) &&
     !/(?:三言|(?:说|讲|喊|问|告知|重复|言)(?:了|过|足|到)?(?:三|3)(?:次|遍|回|声)|[三3](?:次|遍|回|声)(?:如此|都|对他|向他|这样)?(?:说|讲|喊|问|言|告知))[^。；\n]{0,22}[。，,；\s]{0,3}[^。；\n]{0,14}(?:不|没(?:有)?|未(?:曾)?|无)(?:作出|作|加以|再)?(?:应|答|回|理|吭|出声|做声|作声)/u.test(now))
    issues.push('body 原文“三言亦不应”同时要求发言次数与未应答。核实反复说了三次仍无回应，允许等义转述。保留原有直接引语，不把转述改为新对白，不重复造句。同步核对事件。')
  if(Array.isArray(events)){
    const gloss=/(?:^|[。；，\n])[\p{Script=Han}]{1,5}，[\p{Script=Han}]{1,5}小名也[。，；]/u.test(original)
    const leaving=interruptedDeparture(source)
    events.forEach((line,i)=>{
      if(typeof line!=='string' || !body.includes(line))return
      if(gloss && /^[\p{Script=Han}]{1,5}是[\p{Script=Han}]{1,5}的小名。?$/u.test(line) && now.includes(line))
        issues.push('events['+i+'] 仅解释小名。保留正文释义，不单列为动作事件，不补造喊名、旁白或反应。按原序重交完整事件摘录。')
      const prior=events[i-1]
      if(leaving && typeof prior==='string' && /[」』”]$/u.test(prior) &&
         /^(?:(?:[她他]的?)?话(?:尚|还)?(?:没(?:有)?|未)说(?:完|尽)|语未毕)[，,]?(?:她|他)?(?:便|就|遂)(?:离去|离开|去)/u.test(line) &&
         body.split(prior).slice(1).some(t=>t.trimStart().startsWith(line)))
        issues.push('events['+i+'] 原作语未毕遂去。核实离去与发言同时发生，在锁定时序前把连续的引语与动作作为同一事件摘录，逐字保留已载引语。不补后话，不截字，不假定说完后才离开。')
    })
  }
  if(/若才流及父[，,]当收/u.test(original) &&
     /(?:才华|才干|才具|才学|才能)(?:流传自|来自|源自|继承自|传自|得自)父亲/u.test(now))
    issues.push('body 原文“若才流及父”是比较才干的条件，不能改成才华来源。核对比较对象和条件成立后的处置，保留条件语气，同步核实事件和小传。')
  if(/(?:^|[。；，\n])儿以咨母[。；，]/u.test(original) && /儿从之/u.test(original) &&
     /(?:^|[。；，\n])儿子们(?:把(?:这件事|此事))?(?:问|询问|请教)母亲[。；，]/u.test(now) &&
     Array.isArray(cast) && cast.length && !cast.some(c=>/儿子|诸儿|诸子|孩子|兄弟|子女|众子|子嗣|子弟|[两二三四五六]子|^儿$|^子$/u.test(c?.name)))
    issues.push('character_bios 原稿与正文均写儿子们向母亲询问，未见对应群体。核对询问与听从的行动者和已登记别称，确有遗漏时以原称补群体小传及逐字引文，不拆人、不补姓名。')
  const opening=Array.isArray(events) && events[0]
  if(typeof opening==='string' && now.startsWith(opening) &&
    /^[\p{Script=Han}]{1,8}既恨[^。，\n]{1,22}，又憾[^。，\n]{1,15}昔/u.test(original) &&
    /^[\p{Script=Han}]{1,8}既恨[^。，\n]{1,24}，又憾[^。，\n]{1,16}昔(?:日)?[^。，\n]{1,20}以礼相待。$/u.test(opening))
    issues.push('events[0] 仅概述旧怨，保留正文和小传。核实事件从原文有据的当下行动开始，勿补造当场争执或回忆镜头。')
  if(/儿以咨母[。，]/u.test(original) &&
     /(?:^|[。；，\n])儿子们(?:把(?:这件事|此事))?(?:告诉|告知)母亲[。；]/u.test(now) &&
     !/请教|问母亲|问她|求教|商量/u.test(now))
    issues.push('body 原文“咨母”指向母亲询问或请教。核实谁向谁求教，不能只写成告知消息。同步核对事件与小传，不增写对白。')
  if(/儿从之。会反以状对/u.test(original) && /儿子们照她的话做了。钟会来时，/u.test(now) &&
     /(?:坦率|率直)地交谈[^。]{1,62}询问朝(?:廷之)?事/u.test(now) &&
     !/钟会来时|坦率地交谈/u.test(original))
    issues.push('body 原文“儿从之”概述遵从。核对执行过程有无独立记载，不把建议中可做之事一律写成已发生的细节。保留建议原话、遵从事实和结果，同步核对事件与小传。')
  const visits=new Set(Array.from(now.matchAll(/(?:^|[。；，,\n])\s*每(?:逢|当|次)([\p{Script=Han}]{1,6}?)(?:来到|到来|来访|来)(?:了|时)?[，,]/gu),m=>m[1]))
  for(const [,subject] of original.matchAll(/(?:^|[。；，\n])每闻([\p{Script=Han}]{1,6})来[，,][^。；\n]{0,8}辄/gu)){
    if(visits.has(subject)){
      issues.push('body 原稿“每闻…来”有听闻条件。核对消息与实际到场的区别，保留反复发生的语气，同步核实事件。不得由听闻推定来人已出场或补造传话者。')
      break
    }
  }
  return issues
}

// Keep directions relative to a gate distinct from named gates.
// A second explicit location, quoted instruction or street name is ambiguous.
function gateSide(raw){
  const matches=[...raw.matchAll(/(?:至|及|到|抵|行至|走到|来到|抵达)((?:都|京|府|县|郡|州|省|王|皇)?城)门([东西南北])(?=[，,；。！？\n]|$)/gu)]
  if(matches.length!==1)return
  const [,city,side]=matches[0]
  const gate=city+side+'门'
  if(!raw.includes(gate))return gate
}

const gateHint='门后的方位指相对位置，不能直接换成某一座门的名称。按原句保留方位，核实正文与事件。'
const questionHint='问而未答，原稿没有给出问话内容。保留发问及未答，不虚构询问姓名或身份。'
const dreamerHint='叙述在主人之后引入仆人，随后省略主语。核对家资、梦者及后续行动的归属，证据不足时保留原句，不把后续事件全部指定给主人或仆人。'
function narrativeContext(source,draft){
  const raw=placeNarration(source)
  if(!raw)return []
  const body=draft===undefined?undefined:placeNarration(draft)
  const hints=[],gate=gateSide(raw)
  if(gate && (body===undefined || body.includes(gate)))hints.push(gateHint)
  if(/问之[，,](?:不|未|弗)答/u.test(raw) && !/姓名|姓甚|何人|名谁|是谁|何名/u.test(raw) &&
     (body===undefined || /问(?:那人|对方|他|她)(?:究竟|到底)?(?:是谁|叫什么(?:名字)?|姓什么)[，,](?:他|她|那人|对方)?(?:却|也)?(?:不答|没有回答|未答)/u.test(body)))
    hints.push(questionHint)
  const owner=/^(\p{Script=Han}{2,10})[，,]有\p{Script=Han}{1,6}仆[，,]家称\p{Script=Han}{1,4}。忽梦/u.exec(raw)?.[1]
  if(owner){
    const named=[...(body||'').matchAll(/(?:^|[。；，,])(\p{Script=Han}{2,10}?)(?:忽然|忽)?梦(?:见|到|有|一)/gu)]
    if(body===undefined || named.some(m=>owner.endsWith(m[1])))hints.push(dreamerHint)
  }
  return hints
}

const failedRecall=/[，。；」』”]由是(?:终|竟)?不果召[。.]?$/u
const recallHint='未实施的召请是叙事结果。保留在正文和结尾，事件表止于有据的阻止行动或原话，不为未发生的行动单列现场、补演拒绝或安排被召者出镜。'
export function proseActionErrors(source,draft,prior){

  const errors=perceptionErrors(source,draft.body),refused=declinedOffer(source)
  errors.push(...proseBoundaryErrors(source,draft),...groupActionGaps(source,draft),...marriageCast(source,draft),...narrativeNotes(source,draft),...closingComparisonErrors(source,draft),...abilityReportErrors(source,draft.body),...interruptedRideErrors(source,draft),...encounterIssues(source,draft,placeNarration))
  errors.push(...narrativeConditions(source,draft))
  errors.push(...narrativeContext(source,draft.body).map(hint=>'body '+hint))
  const book=unnamedReader(source)
  if(book && typeof draft.body==='string' && draft.body.split(book).slice(0,-1).some(part=>
    /(?:安排|吩咐|让|命令)(?:他|她|其|[\p{Script=Han}]{2,5})(?:在|于)\p{Script=Han}{1,14}(?:诵|朗)?读$/u.test(part)))
    errors.push('body '+readerHint)
  const last=Array.isArray(draft.events) && draft.events.at(-1)
  if(typeof last==='string' && draft.events.length>1 && failedRecall.test(source) &&
    /^(?:由是|因此|于是|结果)?[，,]?(?:\p{Script=Han}{1,6}的)?召请(?:终究|最终|到底)?(?:没有成行|未能成行|未果|未成)[。.]?$/u.test(last) &&
    draft.body.endsWith(last))
    errors.push('events['+(draft.events.length-1)+'] '+recallHint)
  const closing=closingOpinionIssue(source,draft)
  if(closing)errors.push(closing)
  const contextIssue=openingContextIssue(source,draft)
  if(contextIssue)errors.push(contextIssue)
  errors.push(...kinshipIssues(source,draft),...classicalRelationshipIssues(source,draft,placeNarration),...classicalCoverageIssues(source,draft,placeNarration),...registerIssues(source,draft,placeNarration),...omittedAgentIssues(source,draft,placeNarration),...sensorySourceIssues(source,draft,placeNarration))
  if(closingReport(source,draft.body))
    errors.push('body 原文以发言结束，当前末段把上一段原话再概述为消息。核对收束，按已有动作重新分成五段，把原话及说话人留到最后一段，保留判断归属，不补后果。同步修订 ending、events 和相关小传引文。')
  if(reversedTreatment(source,draft.body))
    errors.push('body 原文明示向他人施治，当前把受治者写成操作者。保留原文发言与动作归属，不确定时不补主语。同步核对事件和小传。')
  const opening=Array.isArray(draft.events)?draft.events[0]:undefined
  // A standalone alias followed by an omitted occupation is biographical.
  // Keep the story text. Ask the editor to check the first two excerpts.
  if(typeof source==='string' && typeof draft.body==='string' && typeof opening==='string' && typeof draft.events[1]==='string' &&
    /(?:里人|乡人|邻里|乡里|人皆)(?:谓之|称之为|称其为|称[他她]为)/u.test(placeNarration(source)) &&
    /^(?:[\p{Script=Han}]{1,8}有一?户人家[，,])?(?:妇人|男子|女子|其人|女孩|男孩)姓[\p{Script=Han}]{1,3}[，,](?:乡里|邻里|乡人|里人)称(?:[他她其]|之)为[\p{Script=Han}]{1,8}[。.]?$/u.test(opening) &&
    draft.body.startsWith(opening) && draft.events[1].length){
    const tail=draft.body.slice(opening.length)
    const next=tail.indexOf(draft.events[1])
    if(next>0 && /^(?:[他她]的)?(?:父母|父亲|母亲|双亲)以[\p{Script=Han}]{1,8}为业[。.]$/u.test(tail.slice(0,next)))
      errors.push('events[0] 只交代人物姓氏和称谓，下一条前还有未覆盖的职业背景。保留正文，核实开篇与紧接的有据动作能否用连续原句合为一条，避免把职业背景编成现场动作。若合并需重交完整 events，不能重复、跨场或删掉情节。')
  }
  if(typeof opening==='string' && /以[^，。；\n]{1,16}(?:擅其名|闻名|著称)/u.test(placeNarration(source)) &&
    /^(?:[\p{Script=Han}]{1,12}(?:人|人也)[，,])?(?:[\p{Script=Han}]{1,5})?(?:在[\p{Script=Han}]{1,6}(?:朝|时|年间))?以[\p{Script=Han}、]{1,16}(?:擅其名|闻名|著称)[。.]?$/u.test(opening) &&
    !/拿起|举起|放下|正在|走向|递出|制成|画出|画下|说|问|听闻|因而|终于|从此|一举/u.test(opening))
    errors.push('events[0] 只有人物身份或声名概述，缺少现场动作。正文保留原有背景，摘录改用同段首个有据的动作或结果，核实其余事件顺序，必要时重交完整 events。不要把籍贯当现场或虚构作画、制作过程。')
  const note=/(?:人物关系|人物身份|指代|所指|归属)(?:仍|均|暂|应|须)?保留原文歧义(?=[。；，\n]|$)/u
  if(typeof source==='string' && !source.includes('保留原文歧义') && note.test(outsideQuotes(draft.body)))
    errors.push('body 出现“保留原文歧义”的编校说明。保留原句或未定的事实关系，勿把写作要求写进叙事。同步核实引文和摘录。')
  const inversion=locationInversion(negativeLocations(source),draft.body)
  if(inversion)errors.push('body '+inversion+' 同步核对事件摘录与小传。')
  const changed=typeof prior==='string' && prior!==draft.body && journeys(prior).some(j=>j.joint)
  const drift=recipientDrift(recipientActions(source),draft.body)
  if(drift)errors.push('body '+drift+' 同步核对事件和小传。')
  if(!refused && !changed)return errors
  if(refused && (!refusal.test(outsideQuotes(draft.body)) || takingClaim(draft.body)))
    errors.push('body 核对原文允许取用后明示未取的结果。保留许可与未取两步及原话，不把许可写成已取。同步核对事件和小传。')
  if(Array.isArray(draft.character_bios))draft.character_bios.forEach((bio,i)=>{
    for(const k of ['background','portrait','inner','relationships','choice','behavior']){
      const value=bio?.[k]
      if(typeof value!=='string')continue
      const path='character_bios['+i+'].'+k
      if(refused && takingClaim(value))errors.push(path+' 将许可写成了实际取财。按原文未取的结果核对，保留有据的其余行为。')
      if(changed && addedCompanion(draft.body,value,prior))errors.push(path+' 仍按旧稿列出同行人。与修订后的正文逐次核对乘载或同行人员，分清前后两次行程，未说明者不推定。')
    }
  })
  return errors
}

// The preview's cast table can only review people it already contains.
// Cross-check a one-person roster against two distinct occupational labels
// independently present in the same outer turns in the original and draft.
function attributedRoles(text){
  if(typeof text!=='string' || /["‘’《》]/u.test(text))return []
  const {turns,errors}=storyUtterances(text)
  if(errors.length)return []
  const repeated=new Set(),seen=new Set()
  for(const t of turns){
    if(seen.has(t.text))repeated.add(t.text)
    seen.add(t.text)
  }
  return turns.map(({index,text:words})=>{
    if(repeated.has(words))return null
    const lead=text.slice(Math.max(0,index-20),index)
    const m=/(?:^|[。！？；」』”\n])\s*(近臣|侍卫|侍者|使者|差役|县令|将军|店主|掌柜|郎中|船夫|渔夫|车夫|伙计|医者|医生|护士|司机|警察|老师|学生|\p{Script=Han}{0,3}[卖販售贩]\p{Script=Han}{1,3}者)(?:曰|云|说|道)[：:]?\s*$/u.exec(lead)
    return m?{role:m[1],words}:null
  })
}

export function speakerRosterErrors(source,body,cast){
  if(!Array.isArray(cast) || cast.length!==1 || typeof cast[0]?.name!=='string' || !cast[0].name.trim())return []
  const original=attributedRoles(source)
  if(original.filter(Boolean).length<2)return []
  const current=attributedRoles(body)
  if(current.length!==original.length)return []
  const gaps=[]
  for(const [i,t] of current.entries()){
    if(!t || t.role!==original[i]?.role || t.words!==original[i].words)continue
    if([cast[0].name,...gaps.map(x=>x.role)].some(n=>n.includes(t.role)||t.role.includes(n)))continue
    gaps.push({role:t.role,index:i+1})
    if(gaps.length===2)return ['character_bios 仅一人。原稿与本稿'+gaps.map(g=>'第'+g.index+'条发言的“'+g.role+'”').join('、')+'均未对应小传。核对独立身份，按原文补齐有据的整表。同人别名不重复，不能确认时退回说明。同步核对无言但有独立行动的重要人物。不要改动原话或按称谓虚构姓名。']
  }
  return []
}

// A delegation may be the only action of an unnamed participant.
// Supply a fixed review cue, never a role, an identity or a new event.
export function dispatchedActorGuide(source){
  if(typeof source!=='string')return ''
  const narration=outsideQuotes(source.replace(/《[^《》\n]{1,64}》/gu,'。'))
  for(const clause of narration.split(/[。！；，,;!\n]/u)){
    if(/[？?]|(?:若|倘|欲|拟|将要|打算|准备|计划|应当|不曾|未曾|没有|莫|未|勿|不|无|别)(?:再|曾|能|敢|想|肯|去|要)?(?:使|遣|命|派|差|令)人/u.test(clause))continue
    if(/(?:使|遣|命|派|差|令)人(?:再三|即|又)?(?:问(?!心)|语云|船往迎|召|送|传话|迎|探|寻|查|请|取|报|持|追|买|呼|(?:至|往|赴|去|入)\p{Script=Han})/u.test(clause))
      return '先辨“使人”指已有使者还是差遣动作。核对差遣者和受遣者各自的行动。受遣者即使无名无对白，确有独立行动也要在首稿和复核时核对小传，以原文有据的稳定称谓登记，核实是否为已有角色或别名。只提出要求不等于已经执行，不补姓名、台词、人数或到场细节。差遣与异地办理若均有可见行动依据，按现场分列连续原文摘录。仅指明目的地时不补演到达或让差遣者同行。'
  }
  return ''
}

const plain=s=>typeof s==='string'?outsideQuotes(s.replace(/《[^《》\n]{1,64}》/gu,'。')):''
export const dreamGap=(body,gap)=>!!gap && /梦/u.test(plain(body)) &&
  /寤而|及寤|寤后|及觉|既觉|觉后|梦醒|醒来/u.test(plain(gap))

// A single event has one location. An explicit awakening within an
// excerpt merits a scene check, not an automatic split or a new action.
export function dreamEventGuide(source,draft){
  if(!Array.isArray(draft?.events) || typeof draft.body!=='string')return ''
  const dream=/(?:夜|入|托)梦|梦(?:见|中|到|为|游|被)/u
  const waking=/(?:及觉|既觉|觉后|及寤|寤后|寤而|梦醒|醒来)(?:后|时)?[，,]?\p{Script=Han}/u
  const original=plain(source)
  if(!original.includes('梦') || !dream.test(plain(draft.body)))return ''
  const turnNote=betweenDreams(original,draft)
  if(!waking.test(original))return turnNote
  const indices=[]
  for(const [i,e] of draft.events.entries()){
    if(typeof e!=='string' || !draft.body.includes(e))continue
    const text=plain(e),m=waking.exec(text)
    if(m && /\p{Script=Han}{2}/u.test(text.slice(0,m.index)) &&
       dream.test(plain(draft.body.slice(0,draft.body.indexOf(e))+text.slice(0,m.index))))indices.push(i)
  }
  return turnNote+(indices.length?'梦醒边界核对：events 下标 '+indices.join('、')+'。梦中和醒后若各有独立行动，按现场分列连续摘录，整表提交。核实两边的行动人与知情时点。不能把梦境当作现实，不为分场虚构动作。':'')
}

// Only prompt when a whole exchange sits outside the ordered excerpts.
// Use the opening offset of the actual turn, not a search for its words.
function betweenDreams(original,{body,events}){
  const sleep=/(?:熟寐|复寐|再度入睡|又睡下|再次入睡|再入梦)/u
  if(!sleep.test(original) || !sleep.test(body))return ''
  const {turns,errors}=storyUtterances(body)
  if(errors.length || !turns.length)return ''
  let cursor=0
  for(const event of events){
    if(typeof event!=='string' || !event)return ''
    const at=body.indexOf(event,cursor)
    if(at<0)return ''
    const gap=plain(body.slice(cursor,at))
    if(cursor && /(?:奏于|奏报|禀告|告诉|回禀|报告)/u.test(gap) &&
       /梦/u.test(plain(body.slice(0,cursor))) && sleep.test(plain(body.slice(cursor,at+event.length)))){
      const index=turns.findIndex(t=>t.index>=cursor && t.index+t.text.length+2<=at)
      if(index>=0)return '第'+(index+1)+'条发言及报告动作可能漏摘。按原文核实两次入睡之间的场景，不能把现实答话挂到梦中。确有独立现场时补齐该段连续摘录，保留发言人和原话，不虚构地点。'
    }
    cursor=at+event.length
  }
  return ''
}

// A dream can precede a later discovery without specifying the physical
// history of the observed object. Never certify a transfer on this basis.
const dreamStart=/(?:入梦|夜梦|梦见|梦到|梦中|托梦|熟寐|复寐)/u
const wakeStart=/(?:醒来|梦醒|及觉|既觉|觉后|寤而|及寤|寤后)/u
export function dreamObservation(body,change){
  const {asset,between,previous,current}=change
  if(!asset || !dreamGap(body,between) || !previous.quote || !current.quote)return false
  // A missing position cannot erase a stated holder, transaction or movement.
  const before=current.before
  if(typeof before!=='string' ||
     !/^(?:(?:本次)?(?:发现|寻得|找到|看见)(?:之)?前)[^；。！？\n]{0,60}(?:原文)?未(?:说明|交代|记载|详)[。]?$/u.test(before) ||
     /持有(?!人)|交给|转交|已在|仍在|手中|搬|运往|送到|已到|移至|取走|归还|带到|借给|交还|转移到/u.test(before+between))return false
  const at=body.indexOf(previous.quote),end=body.indexOf(current.quote)
  if(at<0 || end<at+previous.quote.length || at!==body.lastIndexOf(previous.quote) ||
     end!==body.lastIndexOf(current.quote) || body.slice(at+previous.quote.length,end).trim()!==between)return false
  const lead=plain(body.slice(0,at+previous.quote.length))
  const start=[...lead.matchAll(new RegExp(dreamStart,'gu'))].at(-1)
  if(!start || wakeStart.test(lead.slice(start.index)) || !/梦/u.test(lead))return false
  const since=Math.max(lead.lastIndexOf('。',start.index),lead.lastIndexOf('；',start.index),
    lead.lastIndexOf('！',start.index),lead.lastIndexOf('\n',start.index))+1
  return {lead:lead.slice(since),offset:start.index-since,gap:plain(between)}
}
export function observedBoundary(scope,row){
  if(!scope)return false
  const anchor=row.dreamQuote.trim(),at=scope.lead.indexOf(anchor)
  return at>=0 && dreamStart.test(anchor) && at+anchor.search(dreamStart)===scope.offset &&
    wakeStart.test(row.wakeQuote) && scope.gap.includes(row.wakeQuote.trim())
}

// Require both narratives to state joint play. Do not promote a group
// mentioned in a quotation, a plan, or a negative statement to actors.
function playGroups(text){
  const names=new Set()
  for(const clause of outsideQuotes(text).split(/[。；，,;！!\n]/u)){
    if(/[不未无没莫欲拟若想将须曾否如或梦说闻？?]|打算|准备|希望|回忆|记得|听说/u.test(clause))continue
    const hit=/(?:与|和|同|偕)((?:邻巷|邻里|乡里|村中|同乡)?(?:诸儿|群儿|诸童|群童|孩子们|小伙伴们|孩童们))(?:一同|一起|共同)?(?:会戏|嬉戏|玩耍|游戏|游玩)$/u.exec(clause.trim())
    if(hit)names.add(hit[1])
  }
  return names
}

// Require both the original and the specific excerpt to support a
// challenge. The extractor must resolve it, never delete a cast row here.
export function reportedDeathErrors(original,bible){
  const source=placeNarration(original),cast=bible?.world_and_assets?.characters
  if(!source.includes('闻') || !Array.isArray(cast) || !Array.isArray(bible?.visual_events))return []
  return bible.visual_events.flatMap((event,i)=>{
    const text=placeNarration(event?.source_quote)
    if(!Array.isArray(event?.required_characters) || /回忆|追忆|想起|梦|闪回|遗体|遗像|谣言|误传|传言|尚未|不曾|未曾/u.test(text))return []
    const match=/^(?:[\p{Script=Han}]{1,16})(?:听闻|得知|听说)([\p{Script=Han}]{2,8}?)(?:已|已经)?(?:去世|离世|病逝)[，。]/u.exec(text)
    if(!match || text.split(match[1]).length!==2)return []
    const name=match[1]
    const abbreviated=name.length===2 && name.endsWith('公') && source.includes(name) &&
      source.includes('闻'+name[0]+'丧') && cast.filter(c=>typeof c?.name==='string' && c.name.startsWith(name[0])).length===1
    if(!abbreviated && !source.includes('闻'+name+'丧'))return []
    const actor=cast.find(c=>c?.name===match[1] && c.character_id && event.required_characters.includes(c.character_id))
    if(!actor)return []
    return [{code:'LOCK',field:'visual_events['+i+'].required_characters',message:'原文与本次摘录只在死讯中提到'+actor.name+'。核实 '+actor.character_id+' 是否确有出场依据。保留闻讯者、消息、原话和其他在场者，不能因提及而要求本人入镜，不新增回忆或遗像。'}]
  })
}
export function lateArrivalErrors(original,bible){
  const source=placeNarration(original),cast=bible?.world_and_assets?.characters,rows=bible?.visual_events
  if(!Array.isArray(cast) || !Array.isArray(rows) || !/先送[^。]{1,30}。[\p{Script=Han}]{1,5}后至/u.test(source))return []
  return rows.flatMap((event,i)=>{
    const next=rows[i+1],first=placeNarration(event?.source_quote),second=placeNarration(next?.source_quote)
    if(!/先被送往/u.test(first) || !Array.isArray(event?.required_characters) || !Array.isArray(next?.required_characters))return []
    const actor=cast.find(c=>c?.name && c.character_id && event.required_characters.includes(c.character_id) &&
      next.required_characters.includes(c.character_id) && !first.includes(c.name) &&
      second.startsWith(c.name+'随后到达') && source.includes(c.name[0]+'后至') &&
      Array.isArray(event.required_actions) && !event.required_actions.some(a=>String(a).includes(c.name)))
    if(!actor)return []
    return [{code:'LOCK',field:'visual_events['+i+'].required_characters',message:'下一事件才写明'+actor.name+'到达。核对本事件 '+actor.character_id+' 的现场依据，知情状态不等于已在现场。保留必要状态、先后次序与下一事件的演员，不补造提前出场。'}]
  })
}

export function playGroupErrors(original,bios,bible){
  const groups=playGroups(original)
  if(!groups.size || !Array.isArray(bios) || !Array.isArray(bible?.visual_events))return []
  const cast=bible.world_and_assets?.characters
  if(!Array.isArray(cast))return []
  const errors=[]
  for(const [i,e] of bible.visual_events.entries()){
    for(const name of playGroups(e?.source_quote)){
      if(!groups.has(name))continue
      const advice='原稿与本事件均写明与“'+name+'”共同玩耍。核对在场群体与已有称谓，以同一群称登记，不能另造个人、人数或附加动作。'
      if(!bios.some(c=>c?.name===name)){
        errors.push({code:'CHARACTER_BIOS',field:'character_bios',message:advice+'核实该群体的小传与参与引文。'})
        continue
      }
      const actor=cast.find(c=>c?.name===name)
      if(!actor)errors.push({code:'LOCK',field:'world_and_assets.characters',message:advice+'按已有小传核实人物登记。'})
      else if(!Array.isArray(e.required_characters)||!e.required_characters.includes(actor.character_id||actor.id))
        errors.push({code:'LOCK',field:'visual_events['+i+'].required_characters',message:advice+'核实此处已登记的群体编号，保留其他在场者。'})
    }
  }
  return errors
}

// A unique place and a physical subject must recur together. A single
// negative is not evidence for universal presence. Leave the reading open.
export function sensoryBrief(seed){
  return sensoryContext(seed,placeNarration)?.guide
}
function placeNarration(text){
  return typeof text==='string'?outsideQuotes(text.replace(/《[^《》\n]{1,64}》/gu,'。')):''
}
// A repeated literal prop name is a cue to check perspective, never proof
// of identity or of a missing transfer. Avoid quoted and hypothetical acts.
export function opensObservedProp(asset,previous,current){
  const first=placeNarration(previous),next=placeNarration(current)
  if(!asset || !/(?:查看|看见|发现|细看|察看)/u.test(first) ||
    /取出|拿走|取走|带走|交给|递给|交到|移到|搬到|送到|接过|取下|拿出|带回/u.test(first+next))return false
  const hit=/^[^，。；！？未无不没若想拟欲假疑恐或问听说要能将]{0,12}(?<!准备|打算|试图)打开(?:了)?(?:那|这)?([\p{Script=Han}]{2,10}?)(?:验看|查看|细看|检查)?(?=[。，,；;！!\n]|$)/u.exec(next)
  return !!hit && asset.endsWith(hit[1]) && first.includes(hit[1])
}
export function seesProp(asset,previous,current){
  const first=placeNarration(previous),next=placeNarration(current)
  if(!asset || !first || !next || /拿走|取走|带走|交给|递给|交到|移到|转交|搬到|送到|带到|拿到|移走|接过/u.test(next))return false
  for(const clause of next.split(/[。，,；;！!\n]/u)){
    const seen=/^(.*?)(?:看见|看到|望见|瞧见|见到|发现)(?:了)?(?:那|这)?([\p{Script=Han}]{2,12})(?:了)?$/u.exec(clause.trim())
    if(!seen || /[未无不没若如想拟欲假疑恐或问听说要能]/u.test(seen[1]))continue
    const name=seen[2].replace(/了$/u,'')
    if(name.length>=2 && asset.endsWith(name) && first.includes(name))return true
  }
  return false
}
export function negativeLocations(text){
  if(typeof text!=='string' || !/无[\p{Script=Han}]{1,3}处/u.test(text))return []
  const story=placeNarration(text)
  const result=[]
  for(const clause of story.split(/[。，,;；！!\n]/u)){
    const m=/^([\p{Script=Han}]{2,10})无(画|灯|碑|树|桥|水|花|草|舟|船|石|寺|塔|道路|屋舍|人烟)处$/u.exec(clause.trim())
    if(!m || /[无不未若恐或闻说疑]/u.test(m[1]) || story.indexOf(m[1])!==story.lastIndexOf(m[1]))continue
    result.push({place:m[1],subject:m[2]})
  }
  return result
}
export function locationInversion(locations,body){
  if(!locations.length)return
  const story=placeNarration(body)
  for(const {place,subject} of locations){
    if(story.indexOf(place)!==story.lastIndexOf(place))continue
    for(const clause of story.split(/[。，,;；！!\n]/u)){
      const line=clause.trim().replace(/^(?:呈现|展示)/u,'')
      if(!line.startsWith(place))continue
      const rest=line.slice(place.length).replace(/^(?:中|内)(?=处处)/u,'').replace(/的情况$/u,'').replace(/^处处可见/u,'处处见')
      const claim=/^(?:(?:也?没有(?:一处)?不|无处不)(?:能|可)?(?:看见|见|有)|(?:皆|均|处处|全都)(?:见|有))(?:其|他的|她的|这幅)?([\p{Script=Han}]{1,3})(?:的地方)?$/u.exec(rest)
      if(claim && (claim[1]===subject || subject==='碑' && claim[1]==='石碑' || subject==='画' && claim[1]==='图画'))
        return '原稿“'+place+'无'+subject+'处”仅有一重否定。核对本稿表示处处可见的全称判断或双重否定，不能补出相反的全称结论。原义未明时保留原句与歧义。'
    }
  }
}

export function locationFieldErrors(original,bible){
  const places=negativeLocations(original),errors=[]
  if(!places.length || !Array.isArray(bible?.visual_events))return errors
  for(const [i,event] of bible.visual_events.entries()){
    const local=places.filter(p=>event?.source_quote?.includes(p.place))
    if(!local.length)continue
    for(const field of ['description','required_visual_evidence','required_actions']){
      const values=Array.isArray(event[field])?event[field]:[event[field]]
      const message=values.map(v=>locationInversion(local,v)).find(Boolean)
      if(message)errors.push({code:'LOCK',field:'visual_events['+i+'].'+field,message})
    }
    for(const field of ['preconditions','end_state']){
      for(const [key,value] of Object.entries(event[field]||{})){
        if(!/^[A-Za-z][A-Za-z0-9_-]{0,39}$/u.test(key))continue
        const message=locationInversion(local,value)
        if(message)errors.push({code:'LOCK',field:'visual_events['+i+'].'+field+'.'+key,message})
      }
    }
  }
  return errors
}

// An indirect beneficiary is not the listener who receives the report.
// Require a named subject and the same final quote in source and draft.
// Do not resolve the exact kinship or treat a claim as an appointment.
export function recipientFactErrors(source,body,bible){
  if(typeof source!=='string' || typeof body!=='string')return []
  const a=storyUtterances(source),b=storyUtterances(body)
  const claim=a.turns.at(-1)?.text
  if(!claim || a.errors.length || b.errors.length || claim!==b.turns.at(-1)?.text ||
     !/^(?:舅|姑)得\p{Script=Han}{1,8}矣[。！]?$/u.test(claim))return []
  const role=claim[0],result=claim.slice(1).replace(/矣[。！]?$/u,'')
  const actor='(?:丈夫|其夫|夫婿|夫君)'
  const assignment=new RegExp(actor+'(?:本人|自己)?(?:正在|欲|想|要|亦|也|曾|将|已|将要)?(?:求官|'+result+')|(?:为|替|帮)'+actor+'(?:询问|打听|请托)?求官|求官的'+actor,'u')
  const original=placeNarration(source),draft=placeNarration(body)
  if(!original.includes(role+'求官') || !draft.includes(role+'求官') ||
     !/(?:告|谓)其夫(?:曰|云)/u.test(original) || !/(?:告知|告诉|告|对|向)(?:她的|自己的)?(?:丈夫|其夫|夫婿|夫君)/u.test(draft) ||
     assignment.test(original)||assignment.test(draft)||/(?:其夫|丈夫)[^。；，]{0,8}求官/u.test(original))return []
  const rows=[]
  const inspect=(field,value,listener=false)=>{
    const values=Array.isArray(value)?value:[value]
    if(values.some(s=>{
      const v=placeNarration(s)
      return assignment.test(v) || (listener && /^(?:想要|希望|欲|想)?求官(?:[。；，]|$)/u.test(v))
    }))rows.push({field,code:'RECIPIENT_FACT',message:'正文称“'+role+'求官”，末句是告诉丈夫的原话。保留“'+role+'”原称，不把求官或得官归给听者，不新增在场人或断定任命结果。核实本字段，保留其他信息。'})
  }
  inspect('project_setup.logline',bible?.project_setup?.logline)
  const characters=bible?.world_and_assets?.characters
  if(Array.isArray(characters))characters.forEach((c,i)=>inspect('world_and_assets.characters.'+i+'.motivation',c?.motivation,/(?:丈夫|其夫|夫婿|夫君)$/u.test(c?.name)))
  if(Array.isArray(bible?.visual_events))bible.visual_events.forEach((event,i)=>{
    for(const key of ['description','required_visual_evidence','required_actions'])inspect('visual_events.'+i+'.'+key,event?.[key])
  })
  return rows
}

// Offer evidence boundaries before a full faithful draft. These are
// questions for the author and reviewer, never automatic replacements.
export function sourceChecks(seed){
  const raw=placeNarration(seed)
  if(!raw)return ''
  const checks=[]
  if(failedRecall.test(seed))checks.push(recallHint)
  if(/(?:命|使|令)匠人(?:铸|造|制|做)[^「」]{1,65}(?:使|令|让)[一二三四五六七八九十]+人扛/u.test(raw))
    checks.push('核对奉命制作和扛运的两组行动者。原文明示参与的匠人和扛运者按原称登记小传，保留人数，不拆成具名人物。委派人不能代替他们完成动作。')
  checks.push(...narrativeContext(seed))
  if(unnamedReader(seed))checks.push(readerHint)
  if(waterBackground(seed))checks.push('常年水况属于环境背景，保留正文与后文的变化，首条事件从有据的动作或结果起，不为静态水况安排人物或动作。')
  if(/(?:焚烧?|烧毁|砸碎|拆毁)[^。]{0,24}(?:再|复|又|重)[^。]{0,12}(?:置|布|铸|建|设)/u.test(raw))
    checks.push('损毁和重设按原文分清先后，动作前状态以本条第一个动作尚未发生为准，重设不证明沿用原物或另有交接。')
  if(/(?:不记其名|不知其名|姓名不详)[^。]{0,50}(?:。[^。]{0,30})?以烧炼为业/u.test(raw) && !/方士|道士|术士/u.test(raw))
    checks.push('职业行为不能确定身份。以烧炼为业不等于有方士或道士身份，正文、事件和人物小传沿用原称。')
  if(/再次[，,]退(?:解头|解首|名次)为第/u.test(raw) && !/复试|再试|再次考试|重考/u.test(raw))
    checks.push('原文名次调整与另一次考试分开核实。“再次”含义未明时保留原文，不能因此增加重考。')
  if(/(?:员外郎|侍郎)[，,。][^。]{0,12}旦夕有[^。]{1,12}之势/u.test(raw))
    checks.push('开场只有官职与升迁趋势时，保留正文和人物背景，首个事件从实际发生的行动开始。不得补演授官。')
  if(/思去之[^。]{1,30}改(?:名|为)/u.test(raw))checks.push('改名经过有指代或字形歧义时保留原句，勿自行拆字解释。正文、摘录和小传的选择与内心同时核实。')
  if(/(?:擒|捕|捉)[^。]{0,8}[，,；](?:斩|杀|诛)于/u.test(raw))checks.push('核对擒获与处置地点。两处分别摘录，勿把追捕者所到处当成被捕者确切位置，不补转移过程。')
  if(closingOpinion(seed))checks.push('末句核对评语与行动。正文和 ending 保留原有评价和归属，events 摘到最后一个可拍动作、发言或结果为止。纯评语不另列为现场。修订时也不要为覆盖末句而把评语重新加进 events。')
  if(definitions(seed).size)checks.push('“者，谓之”后有解释时先核实是称谓还是发言。叙述中的称谓不用对白引号，后文真正的发言仍逐字保留。')
  if(/(?:续娶|继娶)[^。！？]{1,8}[，。](?:二子|两子|两个儿子)(?:恐|怕|惧)/u.test(raw))
    checks.push('父亲续娶不足以推断母子或血缘关系，核对正文和人物小传，只保留有据亲属称谓。')
  if(/(?:此|此事)可与「[^「」]{1,12}」并传一笑/u.test(seed))
    checks.push('篇末并传一笑的称谓在叙述中直接写原词，不标为另一次发言。前文真正说出该称谓的原话及内部引语不得改动。')
  if(/又名「[^「」]{1,12}」云/u.test(seed))
    checks.push('篇末又名引出的景物别称在叙述中直接写原词，不加书名号、对白引号或题字标记。保留转述语气。')
  if(/父之执友/u.test(raw) && /与[\p{Script=Han}]{1,3}善/u.test(raw))
    checks.push('分别核对与谁交好、谁是父辈的执友，不能把父辈交情移给后辈。')
  if(/(?:吊客|宾客|来客)(?:至|来)[，,]多说先公/u.test(raw))
    checks.push('“多说”是谈话，谈到的人不等于来客本人，先公归属未明保留原称。')
  if(/税驾/u.test(raw))checks.push('税驾只支持停歇，不凭此添加搬卸行装。')
  if(/虽驱夺得之/u.test(raw))checks.push('查明施救动作有无主语，未载时不补主语或人物。')
  if(/(?:闻|传)[^。！？；\n]{0,12}往往而有/u.test(raw))
    checks.push('保留传闻范围与频度，不能由此推出听者相信或预言应验。')
  if(/(?:监军使|节度使|观察使|太守|刺史)[\p{Script=Han}]{2,4}特进/u.test(raw))
    checks.push('核对特进是否散官，姓名与官衔分列，保留生僻字。')
  if(/求为妾/u.test(raw) && storyUtterances(seed).turns.some(r=>/我所以[^。！？]{0,16}作妾/u.test(r.text)))
    checks.push('核对求为妾的请求与后文当事人自述作妾的证据范围，保留后文原话，不凭请求推定结果或增写婚礼。')
  if(/发使[^。]{0,12}案问/u.test(raw) && /召诸[\p{Script=Han}]{1,4}/u.test(raw))
    checks.push('核对奉命查案、受召及被擒者。独立行动或承受关键结果的群体按原称登记功能小传，保留证据，不另造个人或无据出镜。')
  return checks.join('')
}

export function inscriptionGuide(events){
  if(!Array.isArray(events))return ''
  const ids=events.filter(e=>typeof e?.source_quote==='string' && /^V\d+$/u.test(e.event_id) &&
    /〈[^〈〉\n]+〉/u.test(e.source_quote)).map(e=>e.event_id)
  return ids.length?'画内文字核对 '+ids.join('、')+'。保留 source_quote 中〈〉及其原字，写在动作行，不换成对白引号，不给题字配音。另有已审发言仍须逐句独立保留。':''
}

export function indirectSpeechGuide(events){
  if(!Array.isArray(events))return ''
  const ids=events.filter(e=>/^V\d+$/u.test(e?.event_id) && Array.isArray(e.speech) && !e.speech.length &&
    Array.isArray(e.required_actions) && e.required_actions.some(a=>typeof a==='string' &&
      /示意|请求|请(?:求|他|她|人|二人|对方|众人)|提议|建议|告知|告诉|转告|叮嘱|应允|答应|吩咐|交谈|传话|询问|问明/u.test(a))).map(e=>e.event_id)
  return ids.length?'事件 '+ids.join('、')+' 的 speech 为空。保留请求、应答或交谈等有据动作。用间接叙述保留原有提议、请求或转告的具体内容、条件与理由，不要只写发生了交谈。不补台词、引号、字幕或旁白，不用冒号续写转述内容，不自创措辞或肢体细节。其他事件已审原话仍须各自原样保留。':''
}
