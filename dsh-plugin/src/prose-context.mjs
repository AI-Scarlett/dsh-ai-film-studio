// An extract becomes a mandatory visual action downstream. Match only a
// complete opening introduction in BOTH texts, ahead of a separate episode.
// Return an editorial finding, never remove or rewrite an approved passage.
function introduction(text){
  if(typeof text!=='string')return
  const m=/^([\p{Script=Han}，,]{3,48})[。.]\s*(?=\S)/u.exec(text)
  if(!m)return
  const line=m[1]
  if(/^(?:当日|当时|次日|翌日|后来|于是|一日|是日|当年)|离世|病故|亡故|去世|死后|出门|归来|回家|到达|接到|听闻|决定|答应|同意|反对|打算|请求|许诺|命令|拒绝|强迫|逼迫|改嫁|今日|那天|当天/u.test(line))return
  const marriage=/^\p{Script=Han}{1,12}[，,](?:其|他的|她的)(?:女儿?|长女|次女|幼女)嫁(?:入|给)?(\p{Script=Han}{1,3}(?:氏|家))$/u.exec(line)
  if(marriage){
    if(!/^(?:\p{Script=Han}{0,6}尝|一日|有一?天|一次|曾有一次|某日)/u.test(text.slice(m[0].length)) ||
       /婚礼|迎亲|成亲|出嫁当|花轿|拜堂|彩礼|嫁妆|婚宴|婚事|婚约|悔婚|拒婚|逼婚|新婚|婚期|洞房|成婚/u.test(text))return
    return {line,key:'kin:'+marriage[1]}
  }
  const alias=/^\p{Script=Han}{1,8}(?:是|[，,])(\p{Script=Han}{1,6})人也?[，,](?:本名|旧名|原名)(\p{Script=Han}{1,5})$/u.exec(line)
  if(alias)return {line,key:'alias:'+alias[1]+':'+alias[2]}
  const parent=/^\p{Script=Han}{1,8}字(\p{Script=Han}{1,4})[，,](\p{Script=Han}{1,12})之([子女孙])$/u.exec(line)
  if(parent)return {line,key:'family:'+parent.slice(1).join(':')}
}
// Check the complete leading excerpt against the source, not a word
// that might be part of an action, a change of temper, or a conversation.
export function waterBackground(text){
  if(typeof text!=='string')return
  return /^(?:\p{Script=Han}{1,18}时[，,])?(\p{Script=Han}{1,9}(?:外|内|旁|边|下|中))有(?:一[口座处]?)?((?:大|深)?[渊潭池湖井])[，,]天?不(?:下)?雨(?:亦|也|仍)?不(?:干)?涸(?=[。.]|$)/u.exec(text)
}

function disposition(source,line){
  if(typeof source!=='string' || typeof line!=='string')return
  const water=waterBackground(source),opening=waterBackground(line)
  if(water && opening && opening[1]===water[1] && opening[2]===water[2] &&
     [opening[0],opening[0]+'。',opening[0]+'.'].includes(line))return '水域常态'
  // A bare offense followed by the penalty supplies no visible offense.
  if(/^[\p{Script=Han}]{1,10}(?:作|任)[\p{Script=Han}]{1,6}令[，,]有一?老翁犯法[，,][^。\n]{0,12}罚之/u.test(source) &&
     /^[\p{Script=Han}]{1,10}(?:作|任|担任)[\p{Script=Han}]{1,6}令时?[，,]有(?:一[个位]?)?老翁犯(?:了)?法。?$/u.test(line))
    return '犯法缘由，未说明具体行为'
  const trait=/^(\p{Script=Han}{1,14}?)性(?:情|格)?(麤彊|粗强|粗犷强悍|妒忌|嫉妒|多疑|吝啬|急躁|温和|恭谨|孤僻|仁厚|耿直)(?:[，,。；]|$)/u
  const a=trait.exec(source),b=trait.exec(line)
  const identity=s=>s.replace(/的(?=妻子$)/u,'').replace(/妻(?:氏|子)$/u,'妻')
  const equivalent=s=>/^(麤彊|粗强|粗犷强悍)$/u.test(s)?'粗强':s
  if(a && b && b[0]===line && identity(a[1])===identity(b[1]) && equivalent(a[2])===equivalent(b[2]))return '人物性情'
  if(source.startsWith(line) && /^\p{Script=Han}{1,12}年少时[，,]旧有\p{Script=Han}{1,6}名[，,]语音亦?\p{Script=Han}{1,3}[。.]?$/u.test(line))return '早年声名与口音'
}

export function onlyDisposition(rows){
  const actions=rows.filter(r=>!r.dialogueIds.length && !r.post)
  return actions.length===1 && /^\p{Script=Han}{1,16}以[\p{Script=Han}、]{2,40}的(?:处事取向|处事原则|行事准则|处事态度)行事[。.]?$/u.test(actions[0].text)
}

export function openingContextIssue(source,{body,events}){
  if(!Array.isArray(events)||typeof events[1]!=='string'||!events[1].trim())return
  const kind=disposition(source,events[0])
  if(kind && typeof body==='string' && body.startsWith(events[0]) && body.slice(events[0].length).includes(events[1]))
    return 'events[0] 仅交代'+kind+'，属于背景。保留正文和小传事实，事件改从原文有据的行动或结果开始，不把背景、禁令或意图单独补演成现场。逐项核实后重交完整 events。'
  const lead=introduction(body)
  if(!lead || ![lead.line,lead.line+'。',lead.line+'.'].includes(events[0]) ||
     !body.slice(lead.line.length+1).includes(events[1]) || introduction(source)?.key!==lead.key)return
  return 'events[0] 单独摘录了人物身份或亲属背景，无法据此要求现场动作。保留正文、人物关系和小传依据。核实后从首个有据的行动或结果开始摘录，重交完整 events，勿省略后续变化。若原文确有现场行动，应连同原句连续摘录，不跨场，不补演婚礼或身世。'
}
