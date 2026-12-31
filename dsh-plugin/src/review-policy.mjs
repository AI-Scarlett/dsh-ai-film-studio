// The model identifies the problem. The caller checks dependency direction and
// actual shot membership before scheduling anything. No free-form tool arguments.
const advisory=new Set(['speech_window','timing_estimate','batch_note','style_note'])
const actionable=new Set(['continuity','dialogue','timing','source_conflict','missing_asset','missing_field','camera','performance','blocking','prompt','coverage','format','handoff','asset','audio'])
const role=/^(?:0[1-9]|1[0-2])$/
const hard=/删减对白|遗漏对白|对白(?:被)?截断|台词(?:缺失|被截|丢失)|时长硬上限|硬性超限|漏镜|缺镜|物件凭空|违反锁定|审批缺失|事实冲突|missing shot|lost dialogue|hard limit exceeded/iu
const themes={speech_window:/对白|语速|试读|口型|气口|发声|台词|speech|dialogue/i,timing_estimate:/预估|预计|试拍|估时|试读|预演|试演|试排|估计|估算|时长预判|(?:动作|表演|执行)(?:时间|时长|窗口)(?:偏紧|紧张|待核|需核)|estimate/i,batch_note:/批次|本批|全局阐述|整场|batch/i,style_note:/风格|审美|润色|偏好|style/i}
export const ticketRules=`非必需的全局阐述不要求每批重复。试读估时偏紧但未实测截词、非必需批注或审美建议：仅在无硬错误时可答 {"decision":"warn","issues":["具体依据"],"patches":[],"tickets":[{"owner":"04","code":"speech_window","message":"具体依据","shot_ids":["CLIP_001"]}]}。仅限 ${[...advisory].join(',')}。本岗能修则repair，不能通过改变锁定事实修复上游；确定上游缺陷用decision=route，code限${[...actionable].join(',')}。owner是责任岗01编剧02编辑03关系04导演05摄影06表演07造型08场景09道服10图片11视频12监制。每个问题对应一张工单，message与issues对应项一致，shot_ids只用真实编号，非镜头问题为[]。工单不是审批。`
// Only the host's source -> clip projection is authoritative. A bare "07"
// is a source number, never an instruction to manufacture CLIP_007.
const refs=(message,letter)=>new Set(message.match(new RegExp('(?<![A-Za-z0-9_])'+letter+'[0-9]+(?![A-Za-z0-9_])','g'))||[])
const asSource=id=>/^\d{1,6}$/.test(id)?'S'+id.padStart(3,'0'):id
function negatedEstimate(prefix){
  // “这” may refer to the immediately preceding estimate or zero margin.
  // Never skip an intervening clause or accept a bare denial without a subject.
  if(/(?:估算|预估|估时)(?:差额|结果)?(?:提示|显示)?(?:语速|时间)?(?:余量|窗口)(?:偏紧|不足|为零)[，,](?:但)?并非\s*$/u.test(prefix) ||
    /(?:(?:草稿|预排|估算)(?:中)?|现有(?:证据|依据))未(?:显示|记录)\s*$/u.test(prefix))return true
  const denial=prefix.match(/(?:不是|并非|尚非|并不是|不等于|不代表|不能视为)\s*$/u)
  if(!denial)return false
  const subject=prefix.slice(0,denial.index).trimEnd().replace(/[、，。；,;]\s*(?:这|此)?$/u,'').trimEnd()
  return /(?:(?:估算|预估|估时|推算|零余量|无余量)(?:值|结果|余量问题)?|余量\s*(?:为|是|[=:：])\s*(?:零|0(?:\.0+)?)\s*(?:毫秒|秒|ms|s)?)$/u.test(subject)
}
function measuredFailure(message){
  const measured=/(?:(?:实测|复测|确已)(?:核听)?|核听|试录|听审)(?:结果)?(?:显示|发现|确认)?\s*[：:]?\s*(?:对白|台词|尾字|尾音|落音)?(?:已经|已|确实)?(?:出现|发生|被)?(?:截词|截断|丢字|漏词|漏对白|被截掉|缺失)/gu
  return [...message.matchAll(measured)].some(m=>
    // Negate only the bare noun phrase in “此估算不是实测截词”.
    // Independent measurements in the same ticket remain hard failures.
    !(/^实测\s*截词$/u.test(m[0]) &&
      negatedEstimate(message.slice(0,m.index)) &&
      /^\s*(?:的?(?:证据|依据|结论)|或必然冲突)?(?:[，。；、,;.]|$)/u.test(message.slice(m.index+m[0].length))) &&
    !(/(?:未|没有|尚未|并未)(?:有|提供|看到|给出|发现|提交|附上)\s*$/u.test(message.slice(0,m.index)) &&
      /^\s*(?:的)?(?:证据|依据|记录|报告|样本|数据|录音|证明)(?:[，。；、,;]|$)/u.test(message.slice(m.index+m[0].length))) &&
    !/(?:无|未|没有|未见|还没|待|需要|需)(?:(?:同期)?(?:试演|试读|试录|录音)(?:或|及|和|、))?\s*$/u.test(message.slice(0,m.index)))
}
// A combined estimate may reference both a line reading and a separate
// silent action. Require a one-to-one event list and explicit cues for each
// clause. A silent cut of a speaking event is not another speech target.
function mixedEstimate(ticket,scope){
  if(!scope?.clips?.length || !['speech_window','timing_estimate'].includes(ticket.code))return
  const raw=ticket.shot_ids
  if(!Array.isArray(raw)||raw.length<2||raw.length>32||!raw.every(id=>typeof id==='string'&&/^E\d+$/u.test(id)))return
  if(refs(ticket.message,'D').size || refs(ticket.message,'S').size ||
    /E\d+\s*(?:到|至|[-—~～])/u.test(ticket.message))return
  const seen=new Set(),ids=new Set(),kinds=new Set()
  for(const clause of ticket.message.split(/[；;。\n]/u)){
    const events=refs(clause,'E')
    if(!events.size)continue
    const voice=/试读|发言|发声|对白|台词/u.test(clause)
    const visual=/动作|分镜|表演|展示|可读性/u.test(clause) && /预演|试拍|试排|估时/u.test(clause)
    if(voice===visual)return
    for(const id of events){
      if(seen.has(id)||!raw.includes(id))return
      seen.add(id)
      const rows=scope.clips.filter(c=>c.event_ids?.includes(id))
      if(!rows.length||rows.some(c=>!Array.isArray(c.dialogue_ids)))return
      const spoken=rows.filter(c=>c.dialogue_ids.length)
      const matches=voice?spoken:rows
      if(matches.length!==1 || (!voice && spoken.length) || !scope.ids.includes(matches[0].shot_id))return
      ids.add(matches[0].shot_id)
      kinds.add(voice)
    }
  }
  if(kinds.size===2 && seen.size===raw.length && ids.size===raw.length)return [...ids]
}
// Only a timing advisory can project a range. Verify every intermediate
// reference against this run, including distinct utterances of the same shot.
function speechRange(message,raw,scope,sources,events,lines){
  const groups={S:sources,E:events,D:lines}
  const ranges=[...message.matchAll(/(?<![A-Za-z0-9_])([SED])(\d+)\s*(?:至|到|[-—~～])\s*\1(\d+)(?![A-Za-z0-9_])/gu)]
  // An explicit group of source shots denotes the complete set of spoken
  // clips, even if one shot has several utterances. Single ambiguous shots
  // still require the model to identify the intended line.
  const group=sources.size>1 && !events.size && !lines.size &&
    raw.length===sources.size && [...sources].every(id=>raw.includes(id))
  if(!ranges.length && !group)return
  for(const [,kind,a,b] of ranges){
    if(a.length>6||b.length>6||+b<+a||+b-+a>=32)return null
    for(let n=+a;n<=+b;n++)groups[kind].add(kind+String(n).padStart(a.length,'0'))
  }
  const {clips,ids}=scope
  // A range followed by "其中 S… 的 D…" gives examples of the tightest
  // readings. Check each example against its own shot, not as a global
  // filter that would drop every other utterance in the range.
  const parts=message.split(/(?:其中|尤其(?:是)?|例如|比如)\s*[：:]?\s*(?=S\d+\s*(?:的|[／/])\s*D\d+)/u)
  const examples=parts.length===2 && lines.size && !events.size && !refs(parts[0],'D').size &&
    ranges.every(([span,kind])=>kind==='S' && parts[0].includes(span))
  if(examples){
    const listed=refs(parts[0],'S')
    for(const [,kind,a,b] of ranges)for(let n=+a;n<=+b;n++)listed.add(kind+String(n).padStart(a.length,'0'))
    if([...sources].some(id=>!listed.has(id)))return null
    const pairs=[...parts[1].matchAll(/(?<![A-Za-z0-9_])(S\d+)\s*(?:的|[／/])\s*(D\d+)(?![A-Za-z0-9_])/gu)]
    if(pairs.length!==lines.size || [...lines].some(id=>!pairs.some(p=>p[2]===id)) ||
      pairs.some(([,shot,line])=>!clips.some(c=>c.source_shot_id===shot && c.dialogue_ids?.includes(line))))return null
  }
  const selected=clips.filter(c=>c.dialogue_ids?.length && (!sources.size||sources.has(c.source_shot_id)) &&
    (!events.size||c.event_ids?.some(id=>events.has(id))) && (examples||!lines.size||c.dialogue_ids.some(id=>lines.has(id))))
  if(!selected.length||selected.length>32||!raw.length||selected.some(c=>!ids.includes(c.shot_id)))return null
  const refers=(c,id)=>[c.shot_id,c.source_shot_id,...c.dialogue_ids,...(c.event_ids||[])].includes(asSource(id))
  if([...sources,...events,...lines,...raw].some(id=>!selected.some(c=>refers(c,id))))return null
  if(selected.some(c=>!raw.some(id=>refers(c,id))))return null
  if([...lines].some(id=>clips.filter(c=>c.dialogue_ids?.includes(id)).length!==1))return null
  return {ids:selected.map(c=>c.shot_id),candidates:[]}
}
export function ticketTargets(ticket,scope){
  const raw=ticket?.shot_ids
  if(!Array.isArray(raw)||raw.length>32||!raw.every(id=>typeof id==='string'&&/^[\p{L}\d][\p{L}\d_.:-]{0,79}$/u.test(id)))return null
  if(!scope)return {ids:[...new Set(raw)],candidates:[]}
  const clips=scope.clips||[],message=String(ticket.message||'').slice(0,600)
  const sources=refs(message,'S'),events=refs(message,'E'),lines=refs(message,'D')
  const matches=(row,set,field)=>row[field]?.some(id=>set.has(id))
  // Plain-language source lists belong to the warning, not to nearby
  // duration numbers. Never use this projection to retarget a hard error.
  const speech=ticket.code==='speech_window' || ticket.code==='timing_estimate' && /发声|对白|台词|试读/u.test(message)
  // A read-through recommendation can cover silent action. The host must
  // be able to account for the complete event set, without inferred clips.
  if(speech && ticket.code==='timing_estimate' && /试读/u.test(message) &&
     /(?:动作|表演|执行|事件)(?:时间|时长|窗口|承载)/u.test(message) &&
     !/发声|对白|台词|语速|口型|说话|话音|念完|读完|朗读/u.test(message) &&
     raw.length && raw.every(id=>/^E\d+$/u.test(id)) && !sources.size && !lines.size && !refs(message,'CLIP_').size &&
     events.size && [...events].every(id=>raw.includes(id))){
    const mentions=new Set(events)
    for(const [,a,b] of message.matchAll(/E(\d+)\s*[-~–—至到]\s*E(\d+)/gu)){
      if(+b<+a || +b-+a>=32 || !Number.isSafeInteger(+b) || !Number.isSafeInteger(+a))return null
      for(let i=+a;i<=+b;i++)mentions.add('E'+String(i).padStart(a.length,'0'))
    }
    const mapped=raw.map(id=>clips.filter(c=>c.event_ids?.includes(id)))
    if(mentions.size===raw.length && [...mentions].every(id=>raw.includes(id)) &&
       mapped.every(rows=>rows.length===1 && scope.ids.includes(rows[0].shot_id) &&
         Array.isArray(rows[0].dialogue_ids) && !rows[0].dialogue_ids.length &&
         (!rows[0].dialogue_mode || rows[0].dialogue_mode==='none')))
      return {ids:[...new Set(mapped.map(([c])=>c.shot_id))],candidates:[]}
  }
  const spoken=c=>!Array.isArray(c.dialogue_ids) || c.dialogue_ids.length>0
  const cited=new Set()
  // Numbered excerpts do not necessarily begin at 1. Only map original
  // headings through the host's registry. IDs such as S001 remain internal.
  const printed=new Map()
  for(const [number,id] of scope.sourceNumbers||[]){
    if(!/^\d{1,6}$/u.test(number) || !id)continue
    const key=Number(number)
    printed.set(key,printed.has(key)?null:id)
  }
  const fromNumber=n=>printed.size?printed.get(n):asSource(String(n))
  if(speech){
    if(clips.length){
      const range=speechRange(message,raw,scope,sources,events,lines)
      if(range!==undefined)return range
    }
    for(const m of message.matchAll(/(?:原镜头?|镜头)\s*(\d{1,6}(?:\s*[至到\-—~～]\s*\d{1,6})?(?:\s*[、和及]\s*\d{1,6}(?:\s*[至到\-—~～]\s*\d{1,6})?)*)(?!\d|\s*[至到\-—~～])/gu)){
      for(const group of m[1].split(/[、和及]/u)){
        const [from,to=from]=group.split(/[至到\-—~～]/u).map(Number)
        if(!from || to<from || to-from>=32)return null
        for(let n=from;n<=to;n++){
          const source=fromNumber(n)
          if(!source)return null
          cited.add(source)
        }
        if(cited.size>32)return null
      }
    }
  }
  if(cited.size && clips.some(c=>c.source_shot_id)){
    // A warning on a named child clip does not apply to the other
    // speaker in the same source shot. Check every supplied anchor.
    const named=refs(message,'CLIP_')
    if(named.size){
      if(!raw.length || named.size!==new Set(raw).size || raw.some(id=>!named.has(id)))return null
      const rows=clips.filter(c=>named.has(c.shot_id))
      if(rows.length!==named.size || rows.some(c=>!scope.ids.includes(c.shot_id) || !spoken(c) || !cited.has(c.source_shot_id)) ||
        [...cited,...sources].some(k=>!rows.some(c=>c.source_shot_id===k)) ||
        [...events].some(k=>!rows.some(c=>c.event_ids?.includes(k))) ||
        [...lines].some(k=>!rows.some(c=>c.dialogue_ids?.includes(k))))return null
      return {ids:rows.map(c=>c.shot_id),candidates:[]}
    }
    const selected=new Set()
    for(const id of raw){
      const key=/^\d+$/u.test(id)?fromNumber(Number(id)):asSource(id)
      const rows=clips.filter(c=>c.shot_id===id || c.source_shot_id===key || c.event_ids?.includes(key) || c.dialogue_ids?.includes(key))
      if(!rows.length || rows.some(c=>!cited.has(c.source_shot_id) && spoken(c)))return null
      for(const c of rows)if(cited.has(c.source_shot_id))selected.add(c.source_shot_id)
    }
    if(selected.size!==cited.size)return null
    const voiced=clips.filter(c=>cited.has(c.source_shot_id) && spoken(c))
    if(voiced.some(c=>!scope.ids.includes(c.shot_id)))return null
    if([...cited].some(k=>!voiced.some(c=>c.source_shot_id===k)) ||
       [...sources].some(k=>!cited.has(k)) || [...lines].some(k=>!voiced.some(c=>c.dialogue_ids?.includes(k))) ||
       [...events].some(k=>!voiced.some(c=>c.event_ids?.includes(k))))return null
    const ids=voiced.filter(c=>(!lines.size || matches(c,lines,'dialogue_ids')) &&
      (!events.size || matches(c,events,'event_ids'))).map(c=>c.shot_id)
    return ids.length && ids.length<=32?{ids,candidates:[]}:null
  }
  // The structured pair identifies the shots. A reviewer can describe the
  // second as the next silent window. Only the voice-over owns the warning.
  if(ticket.code==='speech_window' && raw.length===2 && lines.size<=1 && !sources.size && !cited.size){
    const named=[...new Set(message.match(/\bCLIP_\d+\b/gu)||[])]
    const index=clips.findIndex(c=>c.shot_id===raw[0])
    const anchor=clips[index],neighbor=clips[index+1]
    const adjacent=named.length===1 && named[0]===raw[0] &&
      /(?:相邻|后续|下一|下个|后一)(?:镜头|镜|片段|片)?(?:的)?(?:无对白|静默|空窗|无声|空白)/u.test(message) &&
      /承接|延续|预留|延声|衔接|延至|延到|跨镜/u.test(message)
    if(index>=0 && (named.length===2 || adjacent) && named.every(id=>raw.includes(id)) && raw.every(id=>scope.ids.includes(id)) &&
      anchor.dialogue_mode==='voice_over' && anchor.dialogue_ids?.length && neighbor?.shot_id===raw[1] &&
      (!lines.size || matches(anchor,lines,'dialogue_ids') && clips.filter(c=>matches(c,lines,'dialogue_ids')).length===1) &&
      [...events].every(id=>anchor.event_ids?.includes(id)) &&
      neighbor.dialogue_mode==='none' && !spoken(neighbor))return {ids:[anchor.shot_id],candidates:[]}
  }
  // A speech estimate can cite the following silent reaction to protect
  // it from overlap. It isn't a second target. Require the actual utterance
  // and its source, plus a distinct, contiguous silent shot in scope.
  if(speech && raw.length===2 && lines.size===1 && /反应|无对白|无声|静默/u.test(message)){
    const anchors=clips.filter(c=>matches(c,lines,'dialogue_ids'))
    const anchor=anchors[0],index=clips.indexOf(anchor),next=clips[index+1]
    const refers=(id,c)=>id===c.shot_id || asSource(id)===c.source_shot_id
    if(anchors.length===1 && next && anchor.source_shot_id && next.source_shot_id && next.source_shot_id!==anchor.source_shot_id &&
       refers(raw[0],anchor) && refers(raw[1],next) && sources.has(anchor.source_shot_id) &&
       [...sources].every(id=>[anchor.source_shot_id,next.source_shot_id].includes(id)) &&
       [...events].every(id=>anchor.event_ids?.includes(id)) &&
       [anchor,next].every(c=>scope.ids.includes(c.shot_id)) &&
       clips.filter(c=>c.source_shot_id===next.source_shot_id).every(c=>!spoken(c))){
      return {ids:[anchor.shot_id],candidates:[]}
    }
  }
  const ids=[],candidates=[]
  if(speech && lines.size && clips.length && [...lines].some(id=>!clips.some(c=>c.dialogue_ids?.includes(id))))return null
  for(const id of raw){
    const exact=clips.find(c=>c.shot_id===id)
    if(exact){
      if(speech && !spoken(exact))return null
      // Reject same-number substitutions inconsistent with the cited line.
      const citedLine=raw.length===1 && sources.size===1 && lines.size===1 && !message.includes(id)
      if((speech || citedLine) && (sources.size && exact.source_shot_id && !sources.has(exact.source_shot_id) ||
        raw.length===1 && (lines.size && !matches(exact,lines,'dialogue_ids') || events.size && !matches(exact,events,'event_ids')))){
        const choices=clips.filter(c=>(!sources.size || sources.has(c.source_shot_id)) &&
          (!lines.size || matches(c,lines,'dialogue_ids')) && (!events.size || matches(c,events,'event_ids')))
        if(!choices.length)return null
        candidates.push(choices.map(c=>c.shot_id))
        continue
      }
      ids.push(id)
      continue
    }
    const key=asSource(id)
    let rows=clips.filter(c=>c.source_shot_id===key || c.event_ids?.includes(key) || c.dialogue_ids?.includes(key))
    if(!rows.length){
      if(!scope.ids.includes(id))return null
      ids.push(id)
      continue
    }
    if(speech)rows=rows.filter(spoken)
    for(const [set,field] of [[events,'event_ids'],[lines,'dialogue_ids']]){
      if(!set.size)continue
      const narrowed=rows.filter(c=>matches(c,set,field))
      if(narrowed.length || raw.length===1)rows=narrowed
    }
    if(!rows.length)return null
    // One spoken warning can cite two distinct utterances in the same
    // source shot. Resolve the whole set only when every cited dialogue is
    // uniquely anchored, with no uncited or out-of-scope alternative.
    if(speech && raw.length===1 && lines.size>1 && rows.every(c=>c.source_shot_id===key) &&
       (!sources.size || sources.size===1 && sources.has(key)) &&
       [...lines].every(line=>rows.filter(c=>c.dialogue_ids?.includes(line)).length===1) &&
       [...events].every(event=>rows.some(c=>c.event_ids?.includes(event))) &&
       rows.every(c=>matches(c,lines,'dialogue_ids'))){
      ids.push(...rows.map(c=>c.shot_id))
    }else if(rows.length===1)ids.push(rows[0].shot_id)
    else candidates.push(rows.map(c=>c.shot_id))
  }
  if(!ids.every(id=>scope.ids.includes(id)))return null
  return {ids:[...new Set(ids)],candidates}
}

// Diagnostics use program-owned labels only. Model values never become paths,
// routing instructions, or log fields.
// A proposed silent reading window is not a speech cue. Only recognize
// an isolated estimate: a combined omission and timing finding needs review.
const unmeasuredReading=/(?:时长|阅读时间|可读性)(?:可行性)?(?:尚未|还未|未)(?:经|做过)?实测/u
function supportsAdvisory(code,message){
  if(unmeasuredReading.test(message) && /阅读|读完|读清/u.test(message)){
    if(/未呈现|漏掉|缺失|遗漏|未保留|未交代|删减|违反|擅自|凭空|已超|截断|实测(?:发现|显示|无法|不够)|无法读完/u.test(message))return false
    const m=message.match(/^(?:建议|拟)?(?:在(?:诗稿|信纸|纸条|题字|画内文字|屏幕文字|书信)上(?:展示|呈现|显示)(?:原文|全文)|将(?:原文|全文)置于(?:诗稿|信纸|纸条|书信))(?:，|,|并)?(?:要求|需|须)?\s*(\d+(?:\.\d+)?)\s*秒内(?:有效|完整|清晰)?(?:阅读|读完|读清)[，,](?:时长|阅读时间|可读性)(?:可行性)?(?:尚未|还未|未)(?:经|做过)?实测[。.]?$/u)
    if(m && Number.isFinite(Number(m[1])) && Number(m[1])>0)return code==='timing_estimate'
  }
  if(themes[code].test(message))return true
  // A request to check the end of an utterance after recording needs both
  // a quantified window and a speech cue. A camera timing note is unrelated.
  if(code==='speech_window' && /窗口(?:为|仅|约|剩余)?\s*\d+(?:\.\d+)?\s*秒/u.test(message) &&
    /核听|试录|听审/u.test(message) && /尾字|落音|换气|答话|分句/u.test(message))return true
  // Some reviewers give a concrete remaining window and a reading risk
  // without the words 语速 or 估算. Neither seconds nor "risk" alone suffice.
  if(code!=='speech_window' && code!=='timing_estimate')return false
  return /(?:剩余|余下|仅余|只剩|仅留|可用)\s*\d+(?:\.\d+)?\s*秒/u.test(message) &&
    /开口|读音|念完|说完|念出|收音|咬字/u.test(message) &&
    /超窗风险|可能超窗|恐超窗|时间偏紧|余量偏紧/u.test(message)
}
export const hardFinding=message=>typeof message==='string' && (hard.test(message)||measuredFailure(message))
export function checkTickets({decision,tickets,issues,patches},{role_id,scope,localIds}={}){
  const warn=decision==='warn'
  const fail=(field,code,hint)=>({error:{field,code,hint}})
  if(!Array.isArray(patches)||patches.length)return fail('patches','mixed','工单的 patches 必须为 []')
  if(!Array.isArray(issues)||!issues.length||!issues.every(s=>typeof s==='string'&&s.trim()&&s.length<=600))return fail('issues','issue_text','每项是非空依据，至多 600 字')
  if(!Array.isArray(tickets)||!tickets.length||tickets.length>16||issues.length!==tickets.length)return fail('tickets','count','按 issues 顺序一项一票，最多 16 张')
  const out=[]
  // A mixed request needs both host-provided scopes. Keep the complete
  // ordered list until every issue, owner and target has been checked.
  const allLocal=tickets.every(t=>t?.owner===role_id)
  const allowLocal=decision==='route' && Array.isArray(localIds) && localIds.length &&
    (allLocal || Array.isArray(scope?.owners) && Array.isArray(scope.ids))
  for(const [i,t] of tickets.entries()){
    const bad=(key,code,hint)=>fail('tickets['+i+'].'+key,code,hint)
    if(typeof t?.owner!=='string'||!role.test(t.owner))return bad('owner','owner','责任岗须用 01 到 12 的两位字符串')
    const local=allowLocal && t.owner===role_id
    if(!warn && !local && (role_id===t.owner || scope && !scope.owners.includes(t.owner)))return bad('owner','upstream','仅可派给真实上游，本岗问题申请 repair')
    if(typeof t.message!=='string'||t.message.length>600||t.message.trim()!==issues[i].trim())return bad('message','mismatch','逐字复制 issues['+i+']')
    const mixed=warn && mixedEstimate(t,scope)
    const target=mixed?{ids:mixed,candidates:[]}:warn && scope && !scope.ids.length?ticketTargets(t):ticketTargets(t,scope)
    if(!target || target.candidates.length || local && (!target.ids.length || target.ids.some(id=>!localIds.includes(id))))return bad('shot_ids','unknown_shot','使用与原镜、事件和对白一致的真实片号，歧义时按候选逐项确认，不得按同号替换')
    if(!(warn?advisory:actionable).has(t.code))return bad('code','category','按决定使用允许的 code')
    if(warn && hardFinding(t.message))return bad('code','hard','硬错误不得降级，用 route 或申请本岗 repair')
    if(warn && !supportsAdvisory(t.code,t.message)){
      if(unmeasuredReading.test(t.message) && /未呈现|漏掉|缺失|遗漏|未保留/u.test(t.message))
        return bad('code','theme','原文缺漏与未实测阅读时长混在同一项，不能整体标作提醒。保留原问题，确有上游遗漏需 route，依据不足用 clarify，不得删掉原文问题')
      const options=[...advisory].filter(code=>supportsAdvisory(code,t.message))
      return bad('code','theme',options.length?'按建议原意选择 '+options.join(' 或 '):'建议缺少估时、试读、批次或风格依据，不能标为上述提醒')
    }
    if(t.severity!=null && t.severity!==(warn?'warning':'error'))return bad('severity','severity','删除 severity，由程序确定')
    out.push({owner:t.owner,code:mixed?'timing_estimate':t.code,message:t.message.trim(),shot_ids:warn && scope && !scope.ids.length?[]:target.ids,severity:warn?'warning':'error'})
  }
  if(allowLocal && allLocal)return {redesign:[...new Set(out.flatMap(t=>t.shot_ids))]}
  if(allowLocal && out.some(t=>t.owner===role_id))return {mixedRoute:out}
  return {tickets:out}
}
export const reviewTickets=(answer,opts)=>checkTickets(answer,opts).tickets??null

// A final reviewer may repeat a *different shot's* existing trial-reading
// caution alongside a real upstream defect. Validate both types separately,
// keep the original order for scope pinning, never turn a route into a pass.
export function continuityTickets(answer,scope,reviews){
  const {decision,issues,tickets,patches}=answer
  if(decision!=='route' || !Array.isArray(patches) || patches.length ||
    !Array.isArray(issues) || !Array.isArray(tickets) || tickets.length<2 || tickets.length>16 ||
    issues.length!==tickets.length || !tickets.some(t=>t?.code==='speech_window') ||
    !Array.isArray(reviews) || !Array.isArray(scope?.clips) || !Array.isArray(scope.owners) || !Array.isArray(scope.ids))return
  const checked=[],seen=new Set()
  for(const [i,t] of tickets.entries()){
    const warning=t?.code==='speech_window'
    if(!Array.isArray(t?.shot_ids) || t.shot_ids.length!==1 || t.owner==='12' || !scope.owners.includes(t.owner))return
    const [id]=t.shot_ids,rows=reviews.filter(r=>r?.shot_id===id)
    if(rows.length!==1 || !Array.isArray(rows[0].issues) || seen.has(id) || !scope.ids.includes(id))return
    seen.add(id)
    const row=rows[0]
    const result=checkTickets({decision:warning?'warn':'route',issues:[issues[i]],tickets:[t],patches},
      {scope,role_id:'12'}).tickets?.[0]
    if(!result || result.shot_ids.length!==1 || result.shot_ids[0]!==id)return
    const cited=refs(result.message,'CLIP_')
    if(cited.size!==1 || !cited.has(id))return
    if(warning){
      const utterances=scope.clips.filter(c=>c.shot_id===id)
      const [note]=row.issues
      if(row.verdict!=='APPROVED' || row.issues.length!==1 || note?.severity!=='C' ||
         note.responsible_agent!==t.owner || !Array.isArray(row.rework_tasks) || row.rework_tasks.length ||
         utterances.length!==1 || !utterances[0].dialogue_ids?.length ||
         !/试读/u.test(result.message) || !/估时|估算|预估/u.test(result.message) ||
         !/尚无实测|未实测|无实测|不构成返工|不据此判返工/u.test(result.message))return
      const evidence=[note.problem,note.evidence,note.suggestion]
      if(!evidence.every(v=>typeof v==='string' && v.trim()) || !/试读/u.test(evidence.join('。')) ||
         !/估时|估算|预估/u.test(evidence.join('。')) || [...evidence,result.message].some(v=>
           hard.test(v) || measuredFailure(v) || /矛盾|冲突|必须返工|需要返工|实际超窗|已超窗|缺失|遗漏|错位|重复动作/u.test(v)))return
    }else if(row.verdict!=='REVISION_REQUIRED' || !row.issues.some(x=>['A','B'].includes(x?.severity)))return
    checked.push(result)
  }
  if(!checked.some(t=>t.severity==='error') || reviews.some(r=>r?.verdict==='REVISION_REQUIRED' && !seen.has(r.shot_id)))return
  return {tickets:checked}
}
