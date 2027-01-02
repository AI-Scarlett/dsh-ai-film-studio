// One evidence model for the run store, the offline reader and sealing.
// Literal alternatives are data. Never compile a model-supplied regexp.
import {editSegments,projectSource} from './edit-map.mjs'
import {actionWindows} from './clip-evidence.mjs'

const phrase=x=>typeof x==='string' && x.trim().length>0 && x.length<=120 && !/[\r\n]/u.test(x)
const alternatives=v=>Array.isArray(v)&&v.length>0&&v.length<=24&&v.every(phrase)
const range=v=>Array.isArray(v)&&v.length===2&&v.every(Number.isFinite)&&v[0]>=0&&v[1]>v[0]
const keys=['id','kind','anchors','actor','object','exclude','after','units','window','route','reaction','scene']
export function validateEvents(events){
  const ids=new Set()
  if(!Array.isArray(events)||!events.length||events.length>200)throw Error('剧情事件须为 1–200 项有序清单')
  for(const e of events){
    if(!e||!phrase(e.id)||ids.has(e.id)||!['action','sound'].includes(e.kind)||
      Object.keys(e).some(k=>!keys.includes(k))||!Array.isArray(e.anchors)||!e.anchors.length||
      e.anchors.length>12||!e.anchors.every(alternatives)||
      ['actor','object','exclude','after','units','reaction','scene'].some(k=>k in e&&!alternatives(e[k]))||
      e.after?.some(id=>!ids.has(id))||'window' in e&&!range(e.window)||
      'route' in e&&(e.kind!=='sound'||!['post','native'].includes(e.route)))
      throw Error('剧情事件编号、锚点、声路、时窗或前置依赖无效 '+String(e?.id).slice(0,80))
    ids.add(e.id)
  }
  return events
}
const clean=s=>String(s||'').replace(/《[^》]*》/gu,'').replace(/[「“"][^」”"\n]*[」”"]/gu,'').replace(/(?:字幕|片名|禁项|负面提示词|审片|引文|说明|标题|对白|台词|旁白|贴字)[：:].*/gu,'')
  .replace(/(?:@?(?:CHAR|SCENE|SC|PROP)_\d+_?|\[Image \d+\])/gu,'').replace(/\s+/gu,'')
const parts=s=>clean(s).split(/[。；！？，,]/u).filter(Boolean)
const positive=(s,word)=>{
  if(!word)return false
  for(let i=s.indexOf(word);i!==-1;i=s.indexOf(word,i+word.length)){
    const prefix=s.slice(0,i).split(/[。，,；！？]/u).at(-1)
    if(!/(?:未发生|只提及|提到|假设|不许|不准|不能|禁止|没有|并未|尚未|未曾|不出现|不响|避免|不得|不再|无|未|不|勿|别|取消|去掉|删掉|等待|如果|假如|准备|即将|回忆|听到|听见|闻声)[^，,；。]{0,12}$/u.test(prefix)
      && !/^(?:未响|尚未|没有响|并未发生|被取消)/u.test(s.slice(i+word.length)))return true
  }
  return false
}
const contains=(s,words)=>words.some(w=>positive(s,clean(w)))
function actorBefore(prefix,actor){
  const pos=prefix.lastIndexOf(actor)
  if(pos<0||!actor||/让|请|叫|把|交给|递给|向|对|替|被/u.test(prefix.slice(Math.max(0,pos-2),pos)))return false
  return !/[他她由让请交递向对]/u.test(prefix.slice(pos+actor.length))
}
export function matchEvent(text,e){
  const s=clean(text)
  if(!s||e.exclude?.some(w=>positive(s,clean(w))))return false
  if(!e.anchors.every(words=>contains(s,words)))return false
  if(e.kind==='sound'&&!/(?:响|声|音|鸣|啼|哭|笑|喊|叫|敲|雷|铃|嘀|咔|砰|SFX|sound|ring|cry|bang|click)/iu.test(s))return false
  // Tie the agent to the verb. A cast list and two unrelated actions
  // in one shot cannot witness a transfer.
  const verbs=e.anchors[0]
  return parts(s).some(p=>verbs.some(w=>{
    const v=clean(w),i=p.indexOf(v)
    return i>=0&&positive(p,v)&&(!e.actor||e.actor.some(a=>actorBefore(p.slice(0,i),clean(a))))&&
      (!e.object||contains(p,e.object))
  }))
}
// Infer only conspicuous cues with support upstream. Unstructured prose
// cannot prove that no other event matters.
const cues=[['啼哭','啼叫声','婴儿哭声','婴儿的哭声','新生儿哭声','哇地哭','哇的一声'],['枪响','枪声'],['门铃','门铃声'],['电话铃','手机铃','来电铃'],['汽笛','鸣笛'],['敲门声','叩门声'],['爆炸声','爆响'],['刹车声','制动声'],['快门声','快门响'],['警报声','警报响']]
export function inferEvents(text){
  const rows=String(text||'').split(/\n/u).filter(s=>!/^#|^片名|^《[^》]+》\s*$/u.test(s))
  const events=[]
  for(const words of cues){
    if(rows.some(r=>parts(r).some(s=>contains(s,words)&&/音效|SFX|一声|第一声|响|突[然发]|忽然|划破|传来|打破|穿透|紧接|伴随|响起|落下/iu.test(s))))
      events.push({id:'声响·'+words[0],kind:'sound',anchors:[words]})
  }
  for(const r of rows.filter(s=>/^\s*\[(?:SFX|音效[^主\]]*)\]/iu.test(s))){
    for(const p of parts(r.replace(/^\s*\[[^\]]+\]/u,''))){
      const word=p.match(/(?:一声|突然|忽然|第一声)([\p{Script=Han}]{2,10}声)(?:响起|传来|$)/u)?.[1]
      if(word&&!events.some(e=>e.anchors[0].some(w=>word.includes(w))))
        events.push({id:'声响·'+word,kind:'sound',anchors:[[word]]})
    }
  }
  return events
}
// Derive a transfer only when the source itself marks an object as unique.
// Require its action, not merely a mention of the object in the binding list.
const take=['抽出','掏出','取出','拿出','拽出','取下','拿起','抽走']
export function inferTransfers(source,script,events){
  const found=new Map()
  for(const text of [source,script]){
    const s=clean(text.replace(/\n/gu,'。'))
    for(const m of s.matchAll(/唯一(?:的)?(?:一[件张把只条本封个枚袋])?([^，。；！、（）()]{2,24}?)(?=[，。；！、（）()]|裹住|交给|递给|塞给|盖在|放进|$)/gu)){
      const prefix=s.slice(Math.max(0,m.index-80),m.index)
      const noun=m[1].slice(-2)
      if(!take.some(v=>positive(prefix.split(/[。；，]/u).at(-1),v)))continue
      const after=events.filter(e=>e.kind==='sound'&&e.anchors[0].some(w=>prefix.includes(w))&&/后|随后|接着|才|然后|再|响起/u.test(prefix)).map(e=>e.id)
      if(found.get(noun)?.after)continue
      found.set(noun,{id:'取用·'+noun,kind:'action',anchors:[take],object:noun==='毛巾'?['毛巾','棉巾']:[noun],...(after.length?{after}:{})})
    }
  }
  return [...found.values()]
}
function seconds(v){return Number(v[1])*60+Number(v[2])}
function postCues(text,e){
  return text.split('\n').filter(r=>!/字幕|叠加|片名|遮罩|负面/u.test(r)).flatMap(row=>row.split(/[，。；]/u).flatMap(p=>{
    const m=p.match(/(\d+):([0-5]\d(?:\.\d+)?)(?:\s*[-–至]\s*(\d+):([0-5]\d(?:\.\d+)?))?/u)
    if(!m||!matchEvent(p,e)||!/后配|后期配|补录|响|起入|铺入|音效|SFX/iu.test(p))return []
    const at=seconds(m)
    return [{at,end:m[3]?60*Number(m[3])+Number(m[4]):at,post:/后配|后期配|补录/u.test(p),quote:p}]
  }))
}
function slices(c){
  const prompt=c.copy_prompt||c.prompt||''
  const phases=c.phases?.length&&prompt===c.prompt?c.phases:actionWindows(prompt)
  const split=prompt.search(/(?:声音设计|音效设计|声音轨|音效)[：:]/u)
  const rows=phases.filter(p=>split<0||p.offset==null||p.offset<split).map(p=>({text:p.body.split(/(?:声音设计|音效设计|声音轨|音效)[：:]/u)[0],span:[p.start,p.end]}))
  const head=prompt.slice(0,Math.min(phases.length?phases[0].offset??0:Infinity,split<0?Infinity:split))
  const body=head.split('\n').filter(s=>!/^(?:绑定|参考图|挂图|画幅|标题|#|审片|字幕|禁止|说明)/u.test(s)).join('\n')
  if(body)rows.push({text:body,span:null,opening:phases.length>0})
  if(split>=0)rows.push(...prompt.slice(split).split(/[。\n；]/u).map(text=>({text,audio:true})))
  return rows
}
function project(c,row){
  const timed=row.audio&&row.text.match(/(\d+(?:\.\d+)?)\s*(?:秒|s)?\s*[-–—至]\s*(\d+(?:\.\d+)?)\s*(?:秒|s)/iu)
  const at=row.text.match(/第\s*(\d+(?:\.\d+)?)\s*秒(?:起|时|响|进入)/u)
  const exact=at?Number(at[1]):null
  const segments=editSegments(c,()=>{})
  if(exact!==null)return segments.filter(s=>s.source[0]<=exact&&exact<s.source[1])
    .map(s=>({at:s.program[0]+exact-s.source[0],end:s.program[0]+exact-s.source[0],exact:true}))
  if(!segments.length)return null
  const span=timed?[+timed[1],+timed[2]]:row.span||[0,c.durationSec]
  if(!range(span))return []
  return projectSource(segments,span).map(([at,end])=>({at,end,exact:false}))
}
const overlap=(a,b)=>a.at<b[1]&&a.end>=b[0]&&a.at>=b[0]&&a.end<=b[1]
export function auditEvents({events,clips,script='',story='',beats='',board='',post='',source='',links=[],discover=true}){
  const explicit=events===undefined?[]:validateEvents(events)
  const inferred=discover?inferEvents([source,script,beats].join('\n')).filter(e=>!explicit.some(x=>x.id===e.id||x.kind==='sound'&&x.anchors.flat().some(w=>e.anchors[0].includes(w)))):[]
  const planned=[...explicit,...inferred]
  if(discover)for(const e of inferTransfers(source,script,planned))
    if(!explicit.some(v=>v.id===e.id||v.kind==='action'&&v.anchors[0].some(w=>take.includes(w))&&v.object?.some(o=>e.object.includes(o))))planned.push(e)
  const rows=[],issues=[],all=clips.filter(c=>!c.postOnly).map(c=>({c,slices:slices(c)}))
  for(const e of planned){
    const required=explicit.includes(e),hits=[],lost=[],reactions=[]
    const row={id:e.id,origin:required?'task':'inferred',hits,stages:{},locations:{}}
    rows.push(row)
    const issue=(code,message,unit,severity='blocker')=>issues.push({code,unit,role:code==='event_script'?'01':['event_stage','event_board','event_order','event_stage_order'].includes(code)?'04':code==='event_reaction'?'06':'11',event:e.id,severity,message:e.id+' '+message})
    for(const [k,text] of Object.entries({story,beats,script,board})){
      if(!text)continue
      const lines=k==='story'||k==='script'?text.split(/[\n。；]/u):text.split('\n')
      const found=lines.flatMap((line,i)=>!/^#|^【人物|^【道具|^\s*[^：:]{1,14}[：:]\s*\[(?:对白|OS|VO)\]/iu.test(line)&&line.split(/[。；]/u).some(s=>matchEvent(s,e))?[i]:[])
      row.locations[k]=found.map(i=>i+1)
      row.stages[k]=found.length>0
      const prev=rows.filter(r=>e.after?.includes(r.id)&&r.locations[k]?.length)
      for(const p of prev)if(found.length&&found[0]+1<p.locations[k][0]){
        issue('event_stage_order',({story:'故事',beats:'节拍',board:'导演表',script:'剧本'})[k]+'中早于前置事件 '+p.id,null,k==='story'?'review':'blocker')
      }
      if(required&&!row.stages[k]&&k==='script')issue('event_script','场次剧本缺少动作或声响依据')
      else if(required&&!row.stages[k])issue('event_stage',({story:'故事',beats:'节拍',board:'导演表'})[k]+'未能定位对应事件',null,'review')
    }
    const cues=e.kind==='sound'?postCues(post,e):[]
    const linked=links.find(x=>x.event_id===e.id)
    const inScope=c=>(!e.units||e.units.includes(c.id)||e.units.includes(c.serial))&&(!linked||c.eventIds?.some(id=>linked.source_ids?.includes(id)))
    for(const {c,slices} of all){
      for(const r of slices){
        const reaction=e.reaction?contains(clean(r.text),e.reaction):e.kind==='sound'&&/听到|听见/u.test(r.text)&&e.anchors[0].some(w=>r.text.includes(w))
        if(reaction&&r.span)for(const t of project(c,r)||[])reactions.push({...t,id:c.id})
        if(r.audio&&e.kind!=='sound'||r.opening&&e.kind==='action'||!matchEvent(r.text,e))continue
        if(!inScope(c)||e.scene&&!e.scene.some(s=>[c.editRecord?.light,c.scene_id,...c.slotIds||[]].includes(s))){
          lost.push(c.id+' 场景或镜号不符');continue
        }
        const times=project(c,r)
        if(!times?.length){lost.push(c.id+(times?' 事件窗未完整剪入':' 缺取用映射'));continue}
        for(const t of times)hits.push({...t,id:c.id,quote:r.text.slice(0,160),route:'native',audio:!!r.audio})
      }
    }
    const audio=new Set(hits.filter(h=>h.audio).map(h=>h.id))
    for(let i=hits.length-1;i>=0;i--)if(audio.has(hits[i].id)&&!hits[i].audio)hits.splice(i,1)
    if(e.exclude)for(const {c,slices} of all)if(inScope(c)&&slices.some(r=>contains(clean(r.text),e.exclude)&&project(c,r)?.length))
      issue('event_counterexample','取用片段出现任务指定的反证',c.id)
    if(e.route==='post'&&hits.length)issue('event_route','指定后配，正文仍生成同一声响',hits[0].id)
    if(e.route==='native'&&cues.some(q=>q.post))issue('event_route','指定现场声，后期又安排同一声响')
    if(e.kind==='sound'&&e.route!=='native')for(const q of cues.filter(x=>x.post&&x.end>x.at)){
      const c=clips.find(c=>c.startSec<=q.at&&q.at<c.endSec&&inScope(c))
      if(c&&(!e.scene||e.scene.includes(c.editRecord?.light)||e.scene.includes(c.scene_id))&&q.end<=clips.at(-1).endSec)hits.push({...q,id:c.id,route:'post',exact:true})
    }
    if(e.route==='post')row.hits=hits.filter(h=>h.route==='post')
    row.hits.sort((a,b)=>a.at-b.at)
    const hit=row.hits[0]
    if(!hit){
      issue('event_missing','未找到可剪入的正向'+(e.route==='post'?'后配时窗':e.kind==='sound'?'声音':'动作')+'证据 '+lost.slice(0,4).join('、'),e.units?.[0])
      continue
    }
    if(e.kind==='sound'&&hits.some(h=>h.route==='post')&&hits.some(h=>h.route==='native')&&!e.route)
      issue('event_route','同一声响同时有现场和后配指令，需明确唯一声路',hit.id)
    if(required&&board&&row.locations.board?.length){
      const units=row.locations.board.flatMap(n=>board.split('\n')[n-1].match(/^\|\s*(U\d+)\s*\|/u)?.slice(1)||[])
      if(units.length&&!units.includes(hit.id))issue('event_board','导演表定位 '+units.join('、')+' 与实际首个落点不符',hit.id)
    }
    if(e.window&&!overlap(hit,e.window))issue('event_window','发生窗偏离任务要求 '+e.window.join('–')+' 秒',hit.id)
    if(cues.length&&hit.route==='native'&&!cues.some(q=>hit.exact?Math.abs(hit.at-q.at)<.001:hit.at<=q.at&&q.at<hit.end))
      issue('event_sound_cut','首个声响与后期时码不符，正文 '+hit.at+' 秒，后期 '+cues[0].at+' 秒',hit.id)
    for(const id of e.after||[]){
      const before=rows.find(r=>r.id===id).hits[0]
      if(!before)continue
      if((before.at>=hit.at&&before.exact)||before.at>=hit.end)issue('event_order','前置事件 '+id+' 缺失或倒序',hit.id)
      else if(before.end>hit.at)issue('event_order_pending','与 '+id+' 同窗，无法证明先后',hit.id,'review')
    }
    const reaction=reactions.sort((a,b)=>a.at-b.at)[0]
    if(e.reaction&&!reaction)issue('event_reaction','应有的反应未剪入',hit.id)
    if(reaction&&reaction.end<=hit.at)issue('event_response_time','反应早于触发，反应 '+reaction.at+'–'+reaction.end+' 秒，声画触发 '+hit.at+' 秒',reaction.id)
    else if(reaction&&reaction.at<hit.at&&hit.exact)issue('event_response_pending','反应窗跨过触发点，请核实反应起点',reaction.id,'review')
    row.reaction=reaction
  }
  return {scope:explicit.length?'task':planned.length?'internal':'unverified',rows,issues}
}
