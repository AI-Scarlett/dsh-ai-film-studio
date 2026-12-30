import {dispatchBackground,dispatchIssue} from './dispatch-background.mjs'
import {interruptedRideErrors,negativeLocations,locationInversion,recipientActions,recipientDrift,writtenVerseCues,letterCues} from '../story-utterances.mjs'

// Only a leading human subject performing a new physical action is eligible.
// A location, a mention inside speech, or a passive onlooker is insufficient.
const enters=/^([吴晋秦楚齐赵宋魏越鲁燕唐汉胡蜀周清金辽元明隋夏商殷南北村邑乡镇县城山异邦国敌]人|村民|乡民|百姓|路人|行人|围观者|旁观者|众人|人群|侍卫|士兵|官兵|差役|仆人|侍从|邻居|陌生人|过路人|一群人)(?=(?:忽然|突然|纷纷|一齐|快步|缓缓|急忙)?(?:上前(?!街|路|巷|村)|走上前|走近|走进|冲进|冲上|围住|围上|跑来|闯入|拦住|拉住|抓住|推开|扶起|递给|接过|抢走|按住|拖走))/u

export function scriptCastGuard({story,original,world,events}){
  const names=new Map(world.characters.map(c=>[c.character_id||c.id,c.name]))
  const eventCast=events.map(e=>[e.event_id,(e.required_characters||[]).map(id=>names.get(id)).filter(Boolean)])
  const background=dispatchBackground(original,world,events)
  const pendingTransfers=pendingRequests(world,events)
  const locations=negativeLocations(original)
  const negatives=new Map()
  if(locations.length)for(const event of events){
    const local=locations.filter(v=>event.source_quote?.includes(v.place))
    if(local.length)negatives.set(event.event_id,local)
  }
  const actions=recipientActions(original)
  const recipients=new Map()
  if(actions.length)for(const event of events){
    const verbs=actions.filter(v=>event.source_quote?.includes(v))
    if(verbs.length)recipients.set(event.event_id,verbs)
  }
  const actors=new Map(eventCast)
  const known=world.characters.flatMap(c=>[c.name,...(Array.isArray(c.aliases)?c.aliases:[])]).filter(Boolean)
  const evidence=[original,story,...events.flatMap(e=>[e.description,e.source_quote,...(e.required_actions||[]),...(e.required_visual_evidence||[])])]
  function rideIssue(id,row){
    if(row.dialogueIds.length || row.post || !/骑|乘/u.test(row.text))return
    const [ride]=interruptedRideErrors(original,{body:row.text})
    if(ride)return id+' 第'+row.line+'行 '+ride.slice(5).split('，同步核对')[0]+'。如问题来自已审事件，请退回上游，不改原文。'
  }
  const last=events.at(-1)?.event_id
  const opinion=typeof original==='string' && /(?:^|[。！？；\n」』”])(?:此|是|此事)(?:遂|乃)?成(?:为)?笑(?:谈|柄)?耳[。！]?\s*$/u.test(original)
  const scenes=Array.isArray(world.core_scenes)?world.core_scenes:[]
  const places=scenes.map(s=>s?.name).filter(n=>typeof n==='string' && /^\p{Script=Han}{2,12}(?:厅|殿|堂|院|馆|楼|亭|寺|府)$/u.test(n))
  const unplaced=new Map()
  for(const e of events){
    const scene=scenes.find(s=>(s.scene_id||s.id)===e.scene_id)
    if(!/地点未载|地点不详/u.test(scene?.name)||typeof e.source_quote!=='string'||!e.source_quote)continue
    const candidates=places.filter(n=>!e.source_quote.includes(n)&&!scene.name.includes(n)&&
      ![e.description,...(e.required_actions||[]),...(e.required_visual_evidence||[])].some(v=>typeof v==='string' && v.includes(n)))
    if(candidates.length)unplaced.set(e.event_id,candidates)
  }
  function contextIssue(id,row){
    if(row.post||row.dialogueIds.length)return
    const line=row.text.trim()
    if(id===last && opinion && /^(?:\p{Script=Han}{1,8}(?:答毕|说完|言毕)[，,])?(?:此事|此|这件事)(?:遂|于是|便|就)?成(?:为|了)?笑(?:话|谈|柄)?(?:耳|而已)?[。！]?$/u.test(line))
      return id+' 第'+row.line+'行只复述结尾评语。保留正文、实际动作和逐字发言，不给评语安排独立镜头。'
    for(const place of unplaced.get(id)||[]){
      if(/未|没|不|无|提及|听说|欲|打算|想|准备|计划|建议|要求|派往|询问|路线|[「『“〈：:]/u.test(line))continue
      if(['至','到','入','来到','走进','进入'].some(v=>line.includes(v+place)))
        return id+' 第'+row.line+'行的地点未载，不能从别场挪用“'+place+'”。只保留本事件有据行动。'
    }
  }
  function checkRestored(id,row){
    if(background.has(id) || recipients.has(id) || negatives.has(id) || pendingTransfers.some(e=>e.event_id===id))
      return check(id,row)
    return contextIssue(id,row)||rideIssue(id,row)
  }
  function check(id,row){
    if(row.dialogueIds.length || row.post)return
    const ride=contextIssue(id,row)||rideIssue(id,row)
    if(ride)return ride
    const drift=dispatchIssue(background.get(id),row.text)||locationInversion(negatives.get(id)||[],row.text)||recipientDrift(recipients.get(id)||[],row.text)
    if(drift)return id+' 第'+row.line+'行 '+drift
    const issue=transferError(pendingTransfers,actors.get(id),id,row)
    if(issue)return issue
    const text=row.text.trim(),subject=enters.exec(text)?.[1]
    if(!subject || /^[^，,。；;]{1,24}的(?:画面|影像|照片|画像|录像|剪影|图案|身影出现在照片)/u.test(text) ||
       known.some(name=>name.length>=subject.length && text.startsWith(name)) ||
       evidence.some(s=>typeof s==='string' && s.includes(subject)))return
    return id+' 第'+row.line+'行出现未登记动作主体“'+subject+'”。仅按正文和该事件已核实的行动者重交，不给新角色编编号，不将动作转嫁给既有人物。'
  }
  const contextGuide=(opinion?'末尾评语留在故事，不另写成动作行。保留原有发言和结果，不补笑声。':'')+
    (unplaced.size?'以下事件地点未载，不借用其他场次地名。'+[...unplaced.keys()].join('、')+'。':'')
  // Only compare unambiguous action lines. Clause-ending phrases
  // tolerate a change of subject label but must occur just once.
  function orderIssue(id,rows){
    const event=events.find(e=>e.event_id===id),quote=event?.source_quote
    if(typeof quote!=='string' || event.speech?.length || !Array.isArray(event.required_actions) ||
       event.required_actions.length<2 || !/[，,；;](?:并将|并把|然后|随后|接着|再将|再把|继而|紧接着)/u.test(quote) ||
       /同时|一边|一面|之前|此前|其间|[「『“〈]/u.test(quote))return
    const actions=rows.filter(r=>!r.dialogueIds?.length && !r.post)
    if(actions.length!==2)return
    const spans=actions.map(r=>{
      const phrase=r.text?.trim().replace(/[。.]$/u,'')
      if(!phrase || /[，。；、：不未没]/u.test(phrase))return
      for(let size=Math.min(24,phrase.length);size>=5;size--){
        const tail=phrase.slice(-size),at=quote.indexOf(tail)
        if(at<0)continue
        if(at!==quote.lastIndexOf(tail))return
        return {at,end:at+size}
      }
    })
    if(spans[0] && spans[1] && spans[1].end<=spans[0].at)
      return id+' 两行动作次序与对应正文相反。核实先后，逐项保留有据行动和人物，不擅自增加动作或指定省略的主语。'
  }
  return {orderIssue,eventCast,background,pendingTransfers,recipients,negatives,check,checkRestored,contextGuide,writing:writtenInserts(original,story,events)}
}

// Narrow local check for a bare request. A known location alone says
// nothing about possession. Leave ambiguous subjects to the editor.
const unresolved=/(?:未(?:交代|说明|载|明确)|不详|未知)[^，。；]{0,10}(?:持有人|持有者|是否(?:交到|到手|接到|收到|交付))|(?:持有人|持有者|是否(?:交到|到手|接到|收到|交付))[^，。；]{0,10}(?:未(?:交代|说明|载|明确)|不详|未知)/u
function pendingRequests(world,events){
  const props=new Map((world.core_props||[]).map(p=>[p.prop_id||p.id,p.name]))
  const result=[]
  for(const e of events){
    const quote=e.source_quote
    if(typeof quote!=='string' || e.required_characters?.length!==1)continue
    // Only accept a single clause, optionally followed by direct speech.
    const clause=quote.replace(/(?:曰|说|道)[：:]?(?:「[^「」]*」|“[^“”]*”|『[^『』]*』)[。！]?$/u,'').replace(/[。！]$/u,'')
    if(!/^\p{Script=Han}{2,36}$/u.test(clause))continue
    for(const prop_id of e.required_props||[]){
      const name=props.get(prop_id),after=e.end_state?.[prop_id]
      if(typeof name!=='string'||!/^\p{Script=Han}{1,12}$/u.test(name)||typeof after!=='string'||!unresolved.test(after))continue
      if(!/(?:搜索|检索|线索|探索|绳索|摸索|思索)/u.test(clause) && ['索','索要','讨要','请求借用'].some(verb=>clause.endsWith(verb+name)))
        result.push({event_id:e.event_id,prop_id,name,quote,after})
    }
  }
  return result
}

function transferError(requests,actors,id,row){
  for(const r of requests){
    if(r.event_id!==id || actors?.length!==1)continue
    const text=row.text.trim()
    if(!text.startsWith(actors[0]))continue
    const action=text.slice(actors[0].length)
    const tail=action.match(/^(?:(?:索要?|讨要|请求借用)(\p{Script=Han}{1,12})[，,])?(?:随后|随即|便|又)?(?:执|手持|握住|接过|接住|拿起|拿到|收到|取到)了?(\p{Script=Han}{1,12})(?=[，,。；;！!]|$)/u)
    if(tail && (!tail[1] || tail[1]===r.name) && tail[2]===r.name)
      return id+' 第'+row.line+'行 '+r.prop_id+'：原句只确认索取，事件末态未确认接手。保留有据的请求、原话和其余动作，不把请求改成实际取得或使用。若有接手依据，退回核对事件表。'
  }
}

// The source must independently identify a written quotation. Only an
// explicit visual requirement authorizes a mandatory post-production card.
function writtenInserts(original,story,events){
  const cues=[...writtenVerseCues(original),...letterCues(original)]
  if(!cues.length || typeof story!=='string')return
  const rows=[]
  for(const e of events){
    if(!Array.isArray(e.speech) || e.speech.length || !e.source_quote || !story.includes(e.source_quote))continue
    const texts=cues.filter(({text})=>e.source_quote.includes('〈'+text+'〉')).map(c=>c.text)
    if(texts.length!==1)continue
    const full=Array.isArray(e.required_visual_evidence) && e.required_visual_evidence.some(t=>/^(?:须|需|要求)?(?:完整(?:呈现|展示|显示)(?:诗文|全诗|信文|书信原文)|(?:诗文|全诗|信文|书信原文)(?:须|需)?完整(?:呈现|展示|显示))/u.test(t))
    rows.push({event_id:e.event_id,text:texts[0],full})
  }
  if(!rows.length)return
  function check(id,matched){
    const item=rows.find(r=>r.event_id===id)
    if(!item)return
    const actions=matched.filter(e=>!e.post && !e.dialogueIds.length)
    const strip=t=>t.replace(/[\s\p{P}]/gu,'')
    const value=strip(item.text)
    const actionText=strip(actions.map(e=>e.text).join(''))
    const repeated=item.full && item.text.split(/[，。；！？,;!?]/u).map(strip).some(line=>line.length>=7 && actions.some(e=>strip(e.text)===line))
    if(repeated || value && actionText.includes(value))
      return id+' 书面引文混入现场动作。只写有据的可见行为，不得把文中动作、人物或物件带入现场。'+(item.full?'另起一行交画内文字全文。':'')
    const cards=matched.filter(e=>e.post)
    if(item.full && (cards.length!==1 || !actions.some(a=>a.line<cards[0].line) ||
        cards[0].text.replace(/^画内文字[：:]\s*/u,'')!==item.text || !/^画内文字[：:]/u.test(cards[0].text)))
      return id+' 需在本事件可见动作后独立一行交画内文字：后接逐字全文，不加外层括号，不增删标点，不重复。'
  }
  return {rows,check,brief:'written_inserts 逐项对应已审的书面引文。文中所写不等于现场动作，不借此安排道具、人物或发言。full 为 true 时必须在同一事件可见动作之后另起一行，格式为画内文字：后接 text 原文，不带外层括号。该行由后期呈现，不是动作、对白或片尾字幕，核实阅读时长。其余不擅加字幕。'}
}
