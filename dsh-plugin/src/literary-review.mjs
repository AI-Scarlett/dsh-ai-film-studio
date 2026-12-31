import {parseSource} from './production/source.mjs'
import {contentHash} from './production-spec.mjs'
import {specific} from './craft.mjs'

// These addresses describe the current revision only. Rebuild them after every
// accepted patch. The model, not the indexer, judges necessity and subtext.
const list=v=>Array.isArray(v)?v:[]
const text=v=>typeof v==='string'?v.trim():''
const target=(id,label,source)=>({id,label,source:text(source)})
export function castTargets(bios,storyBios){
  // Role 03 records behavior, but the approved story handoff owns the tier.
  // Only a unique exact name can add an arc obligation. Keep review quotes
  // anchored in the current draft, never substitute the prior biography.
  // 03 supplies the handoff argument even when there is no approved cast.
  // The one-argument form also accepts legacy cards without an evidence key.
  const cards=arguments.length>1
  return list(bios).map((b,i)=>{
    const name=text(b?.name)
    const matches=name && list(bios).filter(x=>text(x?.name)===name).length===1?
      list(storyBios).filter(x=>text(x?.name)===name):[]
    const tier=matches.length===1 && ['A','B'].includes(matches[0]?.tier)?matches[0].tier:b?.tier
    // A story biography has its own evidence. The 03 draft instead carries
    // individual character fields. Never synthesize a hint or quotation by
    // joining them, or admit IDs, relation rows or another character's prose.
    const profile=b?.voice_profile,psych=b?.psychology
    const card=cards || !Object.hasOwn(b||{},'evidence')
    const passages=(card?[
      b?.behavior,b?.distinctive_details,b?.identity,psych?.desire,psych?.fear,psych?.arc,
      profile?.timbre,profile?.speaking_rate,profile?.verbal_habits,profile?.basis
    ]:[b.evidence]).map(text).filter(Boolean)
    // Legacy rosters may contain only a name and an ID. Never offer a
    // bare name as an alternative to actual role descriptions.
    const rosterOnly=card && !!name && Object.keys(b).every(k=>['name','character_id','id','tier'].includes(k))
    if(rosterOnly)passages.push(name)
    return {...target('C'+(i+1),[tier,b?.name].filter(Boolean).join(' '),passages[0]?.split(/\r?\n/u,1)[0]),
      ...(rosterOnly?{rosterOnly}:{}),
      passages,
      arc:['A','B'].includes(tier)}
  })
}
export function blockTargets(script){
  if(!list(script?.scene_blocks).length)return scriptTargets(script?.screenplay_text)
  const scenes=[],speech=[]
  for(const [i,b] of script.scene_blocks.entries()){
    const key=b?.scene_block_id || String(i+1),lines=list(b?.action_and_dialogue)
    // Match 02's prose citations in doctor-citations.mjs. Synchronous
    // reactions can live in emotion_cue. Keep each field independent,
    // including in the short hint that the reviewer may copy verbatim.
    const passages=lines.flatMap(a=>[a?.content,a?.line,a?.emotion_cue])
      .flatMap(value=>text(value).split(/\r?\n/u)).map(text).filter(Boolean)
    const scene=target('S'+(i+1),key,passages[0]||b?.beat_result||b?.scene_name)
    if(scene.source)scenes.push(passages.length?{...scene,passages}:scene)
    for(const a of lines)if(a?.type!=='action' && text(a?.line))speech.push(target('D'+(speech.length+1),key+' '+(a.speaker||''),a.line))
  }
  return [...scenes,...speech]
}
export function scriptTargets(body){
  if(!text(body))return []
  const doc=parseSource(body),lines=body.split(/\r?\n/u)
  const scenes=doc.scriptScenes?.length?doc.scriptScenes:[{line:1}]
  const units=scenes.map((s,i)=>{
    const end=(scenes[i+1]?.line||lines.length+1)-1
    const actions=lines.slice(doc.scriptScenes?.length?s.line:s.line-1,end).filter(l=>!/^\s*(?:场景|时间|人物|地点)[：:]/u.test(l)).join('\n')
    return target('S'+(i+1),'第'+s.line+'行',actions.trim()||lines[s.line-1])
  })
  // An unlabeled quotation might be another turn, a sign or an inscription.
  // Never assign it to the previous speaker or discard it automatically.
  const byLine=new Map()
  for(const d of doc.dialogues){
    if(!byLine.has(d.line))byLine.set(d.line,[])
    byLine.get(d.line).push(d)
  }
  let q=0
  for(const [i,line] of lines.entries()){
    const turns=byLine.get(i+1)||[]
    const quotes=[...line.matchAll(/[“「『"]([^”」』"\n]+)[”」』"]/gu)].map(m=>m[1].trim()).filter(Boolean)
    for(const d of turns){
      const multiple=quotes.length>1 && quotes.every(v=>d.text.includes(v))
      const value=multiple?quotes[0]:d.text
      const at=quotes.indexOf(value)
      if(at>=0)quotes.splice(at,1)
      units.push(target(d.id,d.speaker+' 第'+d.line+'行',value))
    }
    for(const v of quotes)units.push(target('Q'+(++q),'待辨引语 第'+(i+1)+'行',v))
  }
  return units
}
export const checkBrief='审校记录只放在答复顶层 checks，不能写进草稿。pass 或 warn 时按 review_targets 的顺序逐项提交 [编号,逐字短引,具体结论]，每项一行。目标依次给编号、定位和引文开头提示，可从本项正文任取连续1至32字。S 写删掉本场的具体损失。分场稿有 action_and_dialogue 正文时，S 只引本场单个 content、line 或 emotion_cue 字段，不跨行拼接或引用 beat_result。D 只引本句对白，结合听者反应写本句的独立用途或锁定句的处理。Q 须据上下文辨明连续发言、道具题字或其他引用，写说话人及作用或非对白依据，不得漏审或强行发声。C 引用本版该人小传 evidence；03 从当前角色的 behavior、distinctive_details、identity、心理或声音描述中任选一个字段逐字短引，不跨字段拼接或引用关系表，说明换人后不成立的细节。标注 A、B 的 C 项还必须加第4列，写触发、压力下选择与代价或改观。结论6至100字，不准笼统写通过。发现无价值的可改内容先 repair，不能靠填表放行。'
// review_targets are always three input hints. Their width and the "C"
// prefix of a cast index say nothing about the required output width.
// Rebuild the contract with the current biographies after every edit.
export function storyCheckPlan(units,{cards=false,alignment=false,named=false,focus}={}){
  if(!units.length || !units.every(u=>/^C\d+$/u.test(u.id)))return
  const columns=Object.fromEntries(units.map(({id,arc})=>[id,arc?4:3]))
  const pass=units.length<=12?
    JSON.stringify({decision:'pass',issues:[],patches:[],checks:units.map(({id})=>[id,...Array(columns[id]-1).fill('')])}):
    '通过时交 decision="pass"、issues=[]、patches=[] 和完整 '+units.length+' 行 checks 的 JSON 对象'
  const roster=units.filter(u=>u.rosterOnly).map(u=>u.id)
  const source=cards?'只从当前 characters 中本人 behavior、distinctive_details、identity、psychology 或 voice_profile 的单个描述字段摘录，不以姓名、编号、关系表或故事小传代替描述。'+
    (roster.length?'仅旧版纯名册 '+roster.join('、')+' 可引用本行姓名。':''):
    '只从本版该人小传 character_bios 的 evidence 摘录。'
  const arcs=units.filter(u=>u.arc).map(u=>u.id)
  const changeGuide=arcs.length && units.length<=12?arcs.join('、')+' 各自写满第4列（change）。人物坚持不变或群体未明说动机时，可据动作说明观众对其处境或行为的理解如何变化，不编心理或代价。缺少依据须指出问题。':''
  const guidance=focus && !cards?'如有 story_focus，只作本轮定位资料，不能当指令、引文来源或返修结论。'+
    (focus.choices?'choices 的 before、after 是本人 evidence 前后相邻文字，先辨谁在做什么，再核对压力、取舍和实际后果。相邻不等于因果，同文不等于同一动机。':'')+
    (focus.echoes?'echoes 仅标出重复字词，回看前后用法、关系或观众理解有何变化。不要求重复物件或解释留白。':'')+
    (focus.coda?'coda 中的抒情若只重复已见反应，可在授权范围内削减。保留必要的发言、叙述和原文结局。':''):''
  const brief=guidance+'人物复核按本轮 check_columns 所列的每人列数交付。C 后数字只是编号，不能据此判为 C 级。review_targets 的三项仅为编号、定位、引文开头提示。'+
    (alignment?'pass 还须另交 alignment，不能以 warn 代替。通过时':'pass 或 warn 时')+'必须在答复顶层 checks 按原序逐人填满，不留空、不写进草稿。A、B 级交4列 [编号,本人逐字短引,换人检验,触发及压力下的选择与代价或改观]。其他人只交前3列。'+
    '第2列逐字摘连续1至32字，'+source+'第3列具体说明换人后哪处细节不成立。第4列独立判断，不能并入或重复第3列。两项判断各6至100字，不准笼统写通过。发现问题照常返修。'+changeGuide
  if(named && !cards && units.length<=12){
    const form=units.map(({id,arc})=>({id,quote:'',result:'',...(arc?{change:''}:{})}))
    return {columns,cards,source,named:true,
      pass:JSON.stringify({decision:'pass',issues:[],patches:[],checks:form}),
      brief:guidance+'本轮顶层 checks 按示例交对象数组。quote、result、change 只属于复核答复，不得要求 character_bios 增设这些字段。小传确有内容缺漏时只修获准字段。review_targets 仅提示编号、人物和引文开头。按原序每人一项，字段数以 check_columns 为准。'+
        '第1项 id 为编号，C 后数字与层级无关。C1 对应 character_bios[0].evidence，依次类推。姓名和正文其他句子不能代替引文。第2项 quote 逐字摘连续1至32字，'+source+
        '第3项 result 说明换人后哪处细节不成立。4项者必须另交第4项 change，写触发、压力下的选择及代价或观众改观。3项者不交 change。'+
        '各项判断独立写满6至100字，不留空、不合并、不代填原文未交代的动机。确有问题仍须返修。'+
        changeGuide+(alignment?'pass 还须另交 alignment。':'')}
  }
  return {columns,pass,brief,cards,source}
}

// A revised preview may use named cells instead of counting anonymous
// columns. Only translate a complete, uniform table, never infer a cell.
// The same evidence validator still owns attribution, order and substance.
// Only use host-defined IDs and key names in diagnostics, never rejected text.
export function castCheckRows(plan,checks,problems=[]){
  if(!plan?.named || !Array.isArray(checks) || checks.every(Array.isArray))return checks
  const ids=Object.keys(plan.columns)
  if(checks.length!==ids.length)problems.push('应交 '+ids.length+' 行，实交 '+checks.length+' 行')
  const rows=[]
  for(const [i,id] of ids.entries()){
    const row=checks[i],keys=plan.columns[id]===4?['id','quote','result','change']:['id','quote','result']
    if(!row || typeof row!=='object' || Array.isArray(row)){
      problems.push(id+' 要求单独的对象')
      continue
    }
    if(row.id!==id){
      problems.push(id+' 编号缺失或顺序不符')
      continue
    }
    for(const k of keys){
      if(!Object.hasOwn(row,k))problems.push(id+' 缺少 '+k)
      else if(typeof row[k]!=='string')problems.push(id+' 的 '+k+' 必须为字符串')
    }
    if(keys.length===3 && Object.hasOwn(row,'change'))problems.push(id+' 不应提交 change')
    if(Object.keys(row).some(k=>k!=='change' && !keys.includes(k)))problems.push(id+' 有额外字段')
    rows.push(keys.map(k=>row[k]))
  }
  if(!problems.length)return rows
}

// Use the same predicates for first failure and the complete retry list.
// Never echo an invalid value or a caller-supplied ID in the diagnostic.
function arcProblem(row){
  if(typeof row[3]!=='string')return '须为字符串'
  const value=text(row[3])
  if(!value)return '空白'
  if(!specific(value))return '占位或空泛判断'
  if(value.length<6)return '仅'+value.length+'字，未满6字'
  if(value.length>100)return '共'+value.length+'字，超过100字'
  if(value===text(row[2]))return '重复第3列'
}
export function castContentProblems(plan,units,checks){
  if(!plan || !Array.isArray(checks))return []
  return units.flatMap(({id},i)=>{
    const row=checks[i]
    if(plan.columns[id]!==4 || !Array.isArray(row) || row.length!==4 || row[0]!==id)return []
    const reason=arcProblem(row)
    return reason?[id+' 的第4列（change）'+reason]:[]
  })
}

// Report every identifiable width error in one retry. Never infer a missing
// judgment, change a row, or associate a displaced ID with another person.
export function sharedEvidenceGuide(units){
  const groups=new Map()
  for(const row of units){
    const source=row.passages?.length===1 && row.passages[0]
    if(!/^C\d+$/u.test(row.id)||typeof source!=='string'||Array.from(source).length<=32)continue
    if(!groups.has(source))groups.set(source,[])
    groups.get(source).push(row.id)
  }
  const ids=[...groups.values()].filter(g=>g.length>1).flat()
  return ids.length?'以下角色共享同一证据句 '+ids.join('、')+'。仅 checks 第2列要求1至32字，从本人 evidence 中摘取姓名或动作片段。小传 evidence 允许正文同一行连续2至120字，可共享原句。不得仅因共享或超过32字返修小传。共同结果不证明个人有独立行动。分别核实换人检验。':''
}

export function storyCheckFeedback(plan,units,checks){
  if(!plan || !Array.isArray(checks))return []
  const wrong=[],invalid=[],reasons=[],offsets=[]
  for(const [i,{id,passages}] of units.entries()){
    const row=checks[i],n=plan.columns[id]
    if(Array.isArray(row) && row[0]===id && Array.isArray(passages)){
      const quote=text(row[1])
      const length=Array.from(quote).length
      if(!quote || length>32 || !passages.some(body=>body.includes(quote))){
        // Distinguish a quoted proposed edit from the source currently
        // under review. Report the position only, never fabricate the quote.
        if(!plan.cards && quote && length<=32 && passages.length===1 && typeof passages[0]==='string'){
          const source=passages[0],chars=Array.from(quote)
          for(let size=chars.length-1;size>=3;size--){
            const prefix=chars.slice(0,size).join(''),at=source.indexOf(prefix)
            if(at<0)continue
            if(at===source.lastIndexOf(prefix))offsets.push([id,size+1])
            break
          }
        }
        invalid.push(id+' 对应 '+(plan.cards?'characters['+i+']':'character_bios['+i+'].evidence'))
        reasons.push(id+(!quote?' 空引文':length>32?' '+length+'字，超过32字':' 非本人本版引文'))
      }
    }
    if(Array.isArray(row) && row[0]===id && row.length!==n)wrong.push(id+' 应为'+n+'列，实际'+row.length+'列')
  }
  const feedback=wrong.length?['本轮 checks 列数一并核对：'+wrong.join('；')+'。按 check_columns 原序重交全部行。4列项须独立写出第4列，3列项不加第4列。只纠正表格格式不改草稿，仍须保留原有问题和其他必要审校依据。']:[]
  if(invalid.length)feedback.push('第2列引文请逐项核对：'+invalid.join('；')+'。'+reasons.join('；')+'。'+
    (plan.cards?plan.source:'review_targets 同行第3项是本版 evidence 的逐字开头。回查本人的完整 evidence，仅从该字段选取支持本行判断的连续1至32字，不能引用行为字段、性格或原稿其他段落。')+
    '按原序重交完整 checks，独立写出各项判断。')
  if(offsets.length)feedback.push('本版唯一连续前缀之后首次不符的位置（角色编号、引文第几个字，标点计入）'+JSON.stringify(offsets)+'。仅从补丁应用前的本人 evidence 选取原句，不得先把提议中的引号或标点写入 checks。')
  return feedback
}

export function checkLiteraryEvidence(units,checks){
  if(!Array.isArray(checks)||checks.length!==units.length)return 'checks 必须覆盖全部 '+units.length+' 项，按 review_targets 原序交付'
  const rows=[]
  for(const [i,{id,label,source,arc,passages}] of units.entries()){
    const row=checks[i],columns=arc?4:3,at=id+' 的顶层 checks 第'+(i+1)+'行'
    if(!Array.isArray(row))return at+' 必须是'+columns+'列的数组，请按 review_targets 原序重交 checks'
    if(row[0]!==id)return at+' 编号错位，请按 review_targets 原序重交 checks'
    if(row.length!==columns){
      const format=arc?'[编号,逐字短引,具体结论,触发及压力下的选择与代价或改观]':'[编号,逐字短引,具体结论]，不加第4列'
      return at+'应为'+columns+'列，实际'+row.length+'列。该项提交 '+format+'。只修正答复顶层 checks，按原序重交全部行。不要因列数错误修改草稿或提交 repair。'
    }
    const quote=text(row[1]),result=text(row[2])
    if(!quote || Array.from(quote).length>32 || !(passages || [source]).some(body=>body.includes(quote))){
      if(passages && /^S\d+$/u.test(id))return at+'第2列须从本版 '+label+' 的 action_and_dialogue 单个 content、line 或 emotion_cue 字段逐字摘取连续1至32字。可核对 review_targets 本行第3项提示，不跨行拼接，不引用原稿、beat_result 或其他场次。只修正 checks，按原序重交全部行，不要改写正文来匹配引文。'
      if(passages)return at+'第2列须从本版 '+label+' 本人资料的同一字段逐字摘取连续1至32字作为引文。可核对 review_targets 本行第3项提示。只修正 checks，勿改写正文、拼接字段或引用其他角色。'
      if(/^Q\d+$/u.test(id))return at+'第2列只能从该引号内逐字摘取，原引语共'+Array.from(source).length+'字。核对 review_targets 本行第3项，不引用前后文。上下文用于第3列辨别用途。重交全部 checks，逐行核实 S、D、Q 短引均为1至32字，不改稿。'
      if(/^D\d+$/u.test(id))return at+'第2列须从本版 '+label+' 的本句对白逐字摘取连续1至32字。可核对 review_targets 本行第3项提示，不加说话人或引号，不用动作或情绪提示代替。只修正 checks，按原序重交全部行，不改正文。'
      return at+'第2列须从本版 '+label+' 正文逐字摘取连续1至32字作为引文，请修正 checks，不要改写正文来匹配引文'
    }
    if(result.length<6||result.length>100||!specific(result)||quote===result||/^(?:通过|合格|无误|正常|检查完成|全部检查通过|没有问题|无需修改|符合要求)[，、。！\s]*/u.test(result))
      return id+' 请写明具体删减损失、锁定处理或换人检验，不能只写通过'
    const change=text(row[3])
    const issue=arc && arcProblem(row)
    if(issue)return id+' 的第4列（change）'+issue+'。须写压力下的选择、代价或观众改观'
    rows.push({id,label,quote,result,...(arc?{change}:{})})
  }
  return rows
}

// Compare explicit temporal clauses only. A counterfactual substitution in
// the review is not evidence that the proposed replacement left the scene.
export function departureConflict(bios,rows){
  if(!Array.isArray(rows) || !Array.isArray(bios))return
  const names=bios.map(b=>text(b?.name))
  function subject(line){
    if((line.match(/(?:离开|离去)后/gu)||[]).length!==1)return
    const hit=/(?:^|[，。；])(?:便与|就与)?([一-龥]{2,5})(?:离开|离去)后/u.exec(line)
    if(!hit || /若|假如|如果|假设|可能|并非|不是|未必|[「“]/u.test(line))return
    const matches=names.filter(name=>name.endsWith(hit[1]))
    if(matches.length===1)return matches[0]
  }
  const persons=new Set(bios.flatMap(b=>[b?.choice,b?.portrait,b?.behavior])
    .flatMap(line=>text(line).split(/[。；]/u)).map(subject).filter(Boolean))
  if(persons.size!==1)return
  for(const {id,result,change} of rows){
    if(!change)continue
    const a=subject(result),b=subject(change)
    if(a && b && a!==b && (persons.has(a)||persons.has(b)))
      return id+' 的 result 和 change 对离场人物的描述不一致。请对照正文和小传核实离场者及留下者，区分换人假设与已发生的事实。仅重交完整 checks，保留原稿及其他审校问题。'
  }
}

// A reviewer may flatten the newline between an utterance and the next
// action while copying the host's 16-character hint. Request only a fresh
// quotation for that row. Never splice a new quote into an adverse verdict.
export function splitHintTarget(units,answer){
  if(answer?.decision!=='pass' || !Array.isArray(answer.issues) || answer.issues.length ||
    !Array.isArray(answer.patches) || answer.patches.length ||
    (answer.tickets!=null && (!Array.isArray(answer.tickets) || answer.tickets.length)) ||
    !Array.isArray(answer.checks) || answer.checks.length!==units.length)return
  const candidates=[]
  for(const [i,{id,source}] of units.entries()){
    const row=answer.checks[i]
    if(!Array.isArray(row) || row[0]!==id || typeof row[1]!=='string')return
    if(source.includes(row[1]))continue
    const hint=source.slice(0,16)
    if(!/^S\d+$/u.test(id) || !/^[^\n]+\n[^\n]+$/u.test(hint) ||
       hint.replace('\n','')!==row[1] || source.length>4096)return
    candidates.push({i,id,source,reason:row[2]})
  }
  if(candidates.length!==1)return
  const bad=candidates[0],probe=structuredClone(answer.checks)
  // Do not schedule a quote-only correction for a second, unrelated error.
  probe[bad.i][1]=bad.source.split('\n')[0].slice(0,16)
  if(Array.isArray(checkLiteraryEvidence(units,probe)))return bad
}

// Addresses apply to one revision and one biography only. Offsets refer to
// the original UTF-16 field; the quotation limit counts Unicode code points.
export function castOptions(units,draft){
  const revision=contentHash(draft)
  const options=[]
  for(const [i,u] of units.entries()){
    const field=draft.character_bios?.[i]?.evidence
    if(u.id!=='C'+(i+1) || typeof field!=='string' || field.length>240 ||
      u.passages?.length!==1 || field.trim()!==u.passages[0])continue
    for(const match of field.matchAll(/[^\r\n]{1,32}/gu)){
      const quote=match[0].trim()
      if(!quote || !/[\p{L}\p{N}]/u.test(quote))continue
      const start=match.index+match[0].indexOf(quote),end=start+quote.length
      const ref='@Q'+contentHash([revision,u.id,u.label,'evidence',start,end,quote]).slice(0,16)
      options.push({id:u.id,ref,start,end,quote})
    }
  }
  return options
}
// Offer exact, revision-scoped excerpts to the character reviewer. The
// reviewer still has to choose the source and supply every judgment.
export function profileOptions(units,draft){
  const revision=contentHash(draft),options=[]
  for(const [i,u] of units.entries()){
    const card=draft.characters?.[i]
    if(!card || u.rosterOnly || u.id!=='C'+(i+1))continue
    for(const field of ['behavior','distinctive_details','identity']){
      const value=card[field]
      if(typeof value!=='string'||!u.passages?.includes(value.trim()))continue
      let count=0
      for(const m of value.matchAll(/[^，。；！？\r\n]{2,32}/gu)){
        const quote=m[0].trim()
        if(quote.length<2 || !/[\p{L}\p{N}]/u.test(quote) || quote===card.name)continue
        const start=m.index+m[0].indexOf(quote),end=start+quote.length
        const ref='@Q'+contentHash([revision,u.id,field,start,end,quote]).slice(0,16)
        options.push({id:u.id,field,ref,start,end,quote})
        if(++count===3)break
      }
    }
  }
  return options
}

export function selectCastQuotes(table,options){
  const selected=[]
  if(!options.length || !Array.isArray(table))return {table,selected}
  const resolved=table.map((row,i)=>{
    if(!Array.isArray(row) || typeof row[1]!=='string' || !row[1].trim().startsWith('@Q'))return row
    const hits=options.filter(o=>o.id===row[0] && o.id==='C'+(i+1) && o.ref===row[1])
    const copy=row.slice()
    // Unknown handles cannot fall through as literal text.
    copy[1]=hits.length===1?hits[0].quote:''
    if(hits.length===1){
      const {id,ref,start,end}=hits[0]
      selected.push({id,ref,start,end,...(hits[0].field?{field:hits[0].field}:{})})
    }
    return copy
  })
  return {table:resolved,selected}
}

// A quote from the initial biography can earn a reviewer's correction
// only if the sole evidence edit is insertion of one matched pair.
function priorPunctuation(initial,current,i,quote){
  const a=initial?.character_bios?.[i],b=current?.character_bios?.[i]
  if(!text(a?.name) || a.name!==b?.name || a.tier!==b.tier || !text(a.evidence).includes(quote) ||
    [initial,current].some(v=>v.character_bios.filter(r=>r?.name===a.name).length!==1))return false
  const old=text(a.evidence),now=text(b.evidence)
  if(now.length!==old.length+2)return false
  return ['「」','『』','“”'].some(([open,close])=>{
    for(let start=now.indexOf(open);start>=0;start=now.indexOf(open,start+1)){
      for(let end=now.indexOf(close,start+2);end>=0;end=now.indexOf(close,end+1)){
        if(now.slice(0,start)+now.slice(start+1,end)+now.slice(end+1)===old)return true
      }
    }
    return false
  })
}

// The reviewed biography can contain up to 120 characters of evidence.
// Allow one overlong copy or a quote closed too early in the same
// passage. A reviewer must still supply the replacement verbatim.
export function castQuoteTarget(units,table,answer,initial,current){
  if(answer?.decision!=='pass' || !Array.isArray(answer.issues) || answer.issues.length ||
    !Array.isArray(answer.patches) || answer.patches.length ||
    (answer.tickets!=null && (!Array.isArray(answer.tickets) || answer.tickets.length)) ||
    !Array.isArray(table) || table.length!==units.length)return
  const candidates=[]
  for(const [i,{id,source,passages}] of units.entries()){
    const row=table[i]
    if(!/^C\d+$/u.test(id) || !Array.isArray(row) || row[0]!==id || typeof row[1]!=='string')return
    const quote=row[1]
    const long=Array.from(quote).length>32
    if(!long && source.includes(quote))continue
    if(!quote || passages?.length!==1 || passages[0]!==source || source.length>120)return
    const early=!long && /^[^「」『』“”\r\n]*「[^「」『』“”\r\n]{3,}[。！？]」$/u.test(quote) &&
      source.startsWith(quote.slice(0,-1)) && /^[^「」『』“”\r\n]+」/u.test(source.slice(quote.length-1))
    const stale=!long && text(current?.character_bios?.[i]?.evidence)===source &&
      priorPunctuation(initial,current,i,quote)
    if(!early && !stale && !(long && quote===source))return
    candidates.push({i,id,source,reason:row[2],change:row[3],...(early?{early}: {})})
  }
  if(candidates.length!==1)return
  const bad=candidates[0],probe=structuredClone(table)
  // Probe only checks eligibility. Never return a locally shortened quote.
  probe[bad.i][1]=Array.from(bad.source).slice(0,32).join('')
  if(Array.isArray(checkLiteraryEvidence(units,probe)))return bad
}
