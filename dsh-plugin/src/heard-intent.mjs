// A silent reaction may suggest an attitude. It does not, by itself,
// convey a proposition to a viewer who has never read the story.
function clauses(s){
  if(typeof s!=='string' || /[「『“〈《"：:]/u.test(s) || s.length>100)return
  const parts=s.trim().replace(/[。.]$/u,'').split(/[，,；;]/u)
  if(parts.length<2 || !/^(?!.*(?:脚步|声音|声响|铃声|哭声|风声|气味|香味|听见|闻到|未闻|不闻))([\p{Script=Han}]{1,8}?)(?:听闻|听说|得知|获悉|闻)(?:其|他|她|此人|消息|此事|[\p{Script=Han}]{2,})/u.test(parts[0]))return
  if(!/^(?:欲|意欲|起意|想要|打算|决定|准备)/u.test(parts.at(-1)))return
  return parts
}
const rule='人物知情不等于观众知情。原文仅写听闻与意图时，保留事实和知情顺序。反应只能表现态度，不能单靠表情向观众说明消息内容。依据已有动作或原话核对后续何时显出意图，不提前演后续动作，不补造传话人、字幕或画外音。'
export function heardGuide(events,script=false){
  return Array.isArray(events) && events.some(s=>clauses(s))?rule+(script?'动作行只写有据的可表演反应，不把听闻内容当作镜头可见的动作。未解决的叙事缺口仍须说明。':'在 description 留下人物所知；required_visual_evidence 和动作行只写本事件有据的可表演反应，不能把内心原句照抄成画面。确无依据时指出缺口。'):''
}
export function directorHeardGuide(shots){
  return Array.isArray(shots) && shots.some(s=>s?.dialogue_mode==='none' && !s.dialogue && !s.dialogue_ids?.length && clauses(s.action))?
    rule+'本镜 goal、info_change 限于观众从声画实际可知的变化。仅本岗声称过度时修本岗字段，必要信息全片缺少承载时仍须退回。':''
}
export function invisibleClaim(quote,event){
  const fields=event?.required_visual_evidence
  if(!Array.isArray(fields)||!fields.length||event?.speech?.length)return ''
  const parts=clauses(quote)
  if(parts?.length!==2)return ''
  const [news,intent]=parts,subject=news.split(/听闻|听说|得知|获悉|闻/u)[0]
  const only=new Set([news,intent,subject+intent])
  if(!fields.every(v=>typeof v==='string' && only.has(v.trim().replace(/[。.]$/u,''))))return ''
  return '所列均为听闻或内心原句，缺少可见依据。'+rule+'只修本项，不能证实时指出缺口。'
}
