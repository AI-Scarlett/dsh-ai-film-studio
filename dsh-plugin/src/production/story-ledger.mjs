import {sourceSegments} from '../story-utterances.mjs'
import {sourceWindows} from './repair-scope.mjs'
import {contentHash} from '../production-spec.mjs'

const list=v=>Array.isArray(v)?v:[]
const str=v=>typeof v==='string'?v.trim():''
const unique=rows=>rows.length===1?rows[0]:undefined
const missing=/未载|未明|不详|未(?:曾)?(?:交代|说明|记载|提及)|未知|不确定|下落不明/u
const heard=/明白|意识到|知晓|发现|知悉|听到|看见|得知|知道|察觉|获悉|确认/u
const order=/要求|吩咐|请求|命令|提议|嘱咐|指示|嘱托|责令/u
const hidden=/未|没有|拒绝|不要|别|打算|想要|试图|不能|仿佛|如果|假如|似乎/u
const actionOnly=t=>str(t).replace(/「[^」]*」|“[^”]*”|『[^』]*』|〈[^〉]*〉/gu,' ')
function timeChange(t){
  const s=actionOnly(t)
  if(/并未|没(?:有)?(?:回忆|梦见|想起)|仿佛|假如|似乎/u.test(s))return ''
  if(/梦醒|醒来|醒转|回到(?:现实|眼前|当下)|回过神来|回忆结束/u.test(s))return 'return'
  if(/梦见|梦到|进入梦境|入梦/u.test(s))return 'dream'
  if(/回忆起|想起(?:当年|往事|从前)|闪回|回想起/u.test(s))return 'past'
  if(/次日|翌日|多年后|数日后|经时|几天后|过了些时日/u.test(s))return 'elapsed'
  return ''
}
// Split extraction at a verifiable boundary, including an elapsed interval.
// Ambiguous excerpts cannot borrow a state, nor seed a later batch.
export function timeLayers(body,events,partitionOnly){
  const windows=new Map((partitionOnly??sourceWindows(body,events)).map(w=>[w.index,w]))
  const segments=sourceSegments(body).filter(s=>s.kind==='narrative')
  const stack=[{id:'main',count:0,epoch:0}]
  const narration=(start,end)=>segments.filter(s=>s.start<end && s.end>start)
    .map(s=>body.slice(Math.max(s.start,start),Math.min(s.end,end))).join(' ')
  let cursor=0
  return events.map((e,index)=>{
    const source=windows.get(index)
    if(!source || cursor!=null && source.start<cursor){
      // An unlocated excerpt may hide a jump. No later event may borrow
      // the state from before this hole, even after leaving a nested layer.
      for(const item of stack)item.epoch++
      cursor=null
      return {layer:'unlocated@'+index,order:null,edge:'',cache:'unlocated@'+index}
    }
    const gap=cursor!=null && cursor<source.start?timeChange(narration(cursor,source.start)):''
    const boundary=gap?{gap:{start:cursor,end:source.start,edge:gap}}:{}
    cursor=source.end
    const inside=timeChange(narration(source.start,source.end))
    const edge=inside||gap
    let orphan=false
    // A cut between excerpts precedes the action. Apply both in order.
    for(const [marker,suffix] of [[gap,inside?':gap':''],[inside,'']]){
      if(marker==='return'){
        if(stack.length>1)stack.pop()
        else {orphan=true;stack[0].epoch++}
      }else if(marker==='dream'||marker==='past')stack.push({id:marker+'@'+index+suffix,count:0,epoch:0})
      else if(marker==='elapsed')stack.at(-1).epoch++
    }
    const top=stack.at(-1)
    return {layer:top.id,order:++top.count,edge,source,orphan,cache:top.id+'/'+top.epoch,...boundary}
  })
}
export function stateFacts(value){
  const result={observed:[],instruction:[],unknown:[],asserted:[]}
  for(const clause of str(value).split(/[。；;\n]|[，,](?=[^，,；。]{0,24}(?:发现|得知|知悉|听到|命令|要求|吩咐|请求|未载|不详|未知|下落不明|仍在|已经|实际))/u).map(s=>s.trim()).filter(Boolean)){
    const kind=missing.test(clause)?'unknown':order.test(clause)?'instruction':heard.test(clause)?'observed':'asserted'
    result[kind].push(clause)
  }
  return result
}

// A report, a request or an unknown detail is not a physical checkpoint.
// Still pass the literal value to the next extractor as evidence to inspect.
export function stateMemory(states,props){
  const last=[],reports=[]
  for(const [key,record] of states){
    if(Object.hasOwn(props,key)){
      const facts=stateFacts(record.value)
      if(facts.observed.length || facts.instruction.length || facts.unknown.length){
        reports.push([key,{...record,facts}])
        continue
      }
    }
    last.push([key,record])
  }
  return {last:Object.fromEntries(last),...(reports.length?{last_reports:Object.fromEntries(reports)}:{})}
}

// Keep narrative sequence and local chronology independent. Only explicit
// boundary cues open a candidate layer. Nothing here approves a transition.
export function storyLedger(prose={},bible={},links=[]){
  const body=str(prose?.body)?prose.body:'',world=bible?.world_and_assets||{}
  const cast=list(world.characters).filter(r=>r?.character_id && str(r.name))
  const events=list(bible?.visual_events),times=timeLayers(body,events)
  const segments=sourceSegments(body)
  const layers=new Map(),rows=[],problems=[],used=new Set()
  const candidates=name=>str(name)?cast.filter(r=>[r.name,...list(r.aliases)].includes(name)).map(c=>c.character_id):[]
  const find=name=>unique(candidates(name))
  for(const [index,event] of events.entries()){
    if(!event || typeof event!=='object')continue
    const id=event.event_id,{source,cache,layer,order,edge,orphan}=times[index],quote=str(event.source_quote)
    const issue=(key,reason)=>problems.push({field:'visual_events.'+index+'.'+key,reason})
    if(!id || used.has(id))issue('event_id','事件编号缺失或重复')
    used.add(id)
    if(!source)issue('source_quote','原句无唯一定位')
    if(orphan)issue('source_quote','返回时点没有唯一入口')
    if(!layers.has(cache))layers.set(cache,new Map())
    const prior=layers.get(cache)
    const link=unique(list(links).filter(l=>l?.event_id===id))
    const speakers=list(event.speech).map(d=>({id:find(d?.speaker),candidates:candidates(d?.speaker),name:d?.speaker,text:d?.text,mode:d?.mode}))
    const segmentsHere=source?segments.filter(s=>s.start<source.end && s.end>source.start)
      .map(s=>({kind:s.kind,start:Math.max(source.start,s.start),end:Math.min(source.end,s.end)})):[]
    const narrative=segmentsHere.filter(s=>s.kind==='narrative').map(s=>body.slice(s.start,s.end))
    const roles=[],actions=narrative.flatMap(t=>t.split(/[。；，,]/u))
    for(const sentence of actions){
      const actor=unique(cast.filter(r=>sentence.startsWith(r.name)))
      if(!actor || hidden.test(sentence))continue
      const tail=sentence.slice(actor.name.length)
      const receiver=unique(cast.filter(r=>r!==actor && ['向','对','给','交给','递给','送给','转交给'].some(k=>tail.startsWith(k+r.name))))
      if(receiver)roles.push([actor.character_id,receiver.character_id])
    }
    const states=[]
    for(const key of new Set([...Object.keys(event.preconditions||{}),...Object.keys(event.end_state||{})])){
      const before=event.preconditions?.[key],after=event.end_state?.[key]
      const previous=prior.get(key)
      states.push({key,from:previous?.id,before:stateFacts(before),after:stateFacts(after),
        changed:!!previous && previous.value!==before,acrossScene:!!previous && previous.scene!==event.scene_id})
      if(source && str(after))prior.set(key,{id,scene:event.scene_id,value:after})
    }
    rows.push({id,index,source,order,layer,edge,cache,...(times[index].gap?{gap:times[index].gap}:{}),scene:event.scene_id,
      segments:segmentsHere,sourceIds:list(link?.source_ids),roles,speakers,cast:list(event.required_characters),props:list(event.required_props),states,
      version:contentHash([event,link??null,source??null])})
  }
  const bios=list(prose?.character_bios??bible?.character_bios)
  const characters=cast.map(c=>{
    const b=find(c.name)===c.character_id?unique(bios.filter(b=>b?.name===c.name)):undefined
    const evidence=str(b?.evidence),at=evidence?body.indexOf(evidence):-1
    const cites=at>=0 && body.lastIndexOf(evidence)===at?[at,at+evidence.length]:null
    const unknown=['background','portrait','inner','choice','behavior','relationships'].filter(k=>!str(b?.[k])||missing.test(b[k]))
    const history=str(b?.background)
    const peers=bios.filter(p=>p!==b && p?.name && ['choice','inner','behavior'].every(k=>str(p[k]) && p[k]===b?.[k])).map(p=>p.name)
    const supports=rows.filter(r=>cites && r.source && r.source.start<=cites[0] && r.source.end>=cites[1] &&
      (r.cast.includes(c.character_id)||r.speakers.some(s=>s.id===c.character_id))).map(r=>r.id)
    const causal=history && str(b?.choice) && !missing.test(history) && !missing.test(b.choice)
    const link=causal?{events:supports,fields:['background','choice'],status:'needs_review',
      context:[/幼年|成长|自幼|童年|家庭/u.test(history)?'成长':null,/任职|职业|工作|从业|值班/u.test(history)?'职业':null].filter(Boolean)}:null
    return {id:c.character_id,name:c.name,tier:c.tier,source:cites,unknown,peers,link,
      background:history,choice:str(b?.choice),behavior:str(b?.behavior),
      scenes:[...new Set(rows.filter(r=>r.cast.includes(c.character_id)||r.speakers.some(s=>s.id===c.character_id)).map(r=>r.scene))],
      events:rows.filter(r=>r.cast.includes(c.character_id)||r.speakers.some(s=>s.id===c.character_id)).map(r=>r.id)}
  })
  return {rows,characters,problems}
}

export function characterReview(ledger){
  return ledger.characters.flatMap(c=>{
    const flags=[]
    if(!c.source || c.link && !c.link.events.length)flags.push('引文位置待核')
    if(c.peers.length)flags.push('选择、内心及表现与其他人物完全相同')
    if(!c.unknown.includes('background') && c.background && c.choice)flags.push('核实成长或职业经历与选择之间是否有原文因果')
    if(!c.events.length)flags.push('未找到出场或发声事件，核实是否仅被提及')
    return flags.length?[{id:c.id,flags,link:c.link,peers:c.peers,events:c.events}]:[]
  })
}

// A node is a fact reference, not a new assertion that the physical state
// persisted. Include only disputed keys, never all character descriptions.
export function disputedFacts(ledger,items){
  return items.flatMap(({change,error})=>{
    const t=error.transition,from=ledger.rows.find(r=>r.index===t.from),to=ledger.rows.find(r=>r.index===t.to)
    const exit=from?.states.find(s=>s.key===t.key),entry=to?.states.find(s=>s.key===t.key)
    if(!from?.source||!to?.source||!exit||!entry)return []
    const layers=from.cache!==to.cache||to.edge
    const special=[exit.after,entry.before].some(s=>s.observed.length||s.instruction.length||s.unknown.length)
    if(!layers && !special)return []
    const same=entry.from && entry.from!==from.id?unique(ledger.rows.filter(r=>
      r.id===entry.from && r.cache===to.cache && r.index<to.index && r.source)):undefined
    const last=same?.states.find(s=>s.key===t.key)?.after
    return [{id:change.id,key:t.key,from:[from.layer,from.order,from.id],to:[to.layer,to.order,to.id],
      previous:exit.after,current:entry.before,lastInLayer:entry.from??null,edge:to.edge,
      ...(last?{lastInLayerEvidence:{event:same.id,start:same.source.start,end:same.source.end,after:last}}:{}),
      sameTimeContext:from.cache===to.cache,...(to.gap?{gap:to.gap}:{})}]
  })
}

// Give the repairer the nearest actual use of each disputed key, not
// unrelated states from adjacent rows. A missing side, duplicate ID or
// unanchored event is a stop, never permission to jump to an older value.
export function repairStateContext(prose,bible,paths){
  const events=list(bible?.visual_events)
  if(!events.length || events.length!==prose?.events?.length ||
    events.some((e,i)=>!e?.event_id || !str(e.source_quote) || e.source_quote!==prose.events[i]) ||
    new Set(events.map(e=>e.event_id)).size!==events.length)return
  const times=timeLayers(prose.body,events)
  const result=[]
  for(const index of new Set(paths.filter(p=>p[0]==='visual_events' && /^\d+$/u.test(p[1]) &&
    ['preconditions','end_state','required_props'].includes(p[2])).map(p=>Number(p[1])))){
    const t=times[index],e=events[index]
    if(!e)continue
    if(!t.source){
      result.push({index,source:e.source_quote,unlocated:true,uses:[]})
      continue
    }
    const relevant=paths.filter(p=>p[0]==='visual_events' && p[1]===String(index) &&
      ['preconditions','end_state','required_props'].includes(p[2]))
    const keys=new Set(relevant.some(p=>p.length===3)?
      [...list(e.required_props),...Object.keys(e.preconditions||{}),...Object.keys(e.end_state||{})]:relevant.map(p=>p[3]))
    const nearest=(key,step,side)=>{
      for(let j=index+step;events[j];j+=step){
        const other=events[j],time=times[j]
        if(!time.source)return null
        if(time.cache!==t.cache)continue
        if(![other.preconditions,other.end_state].some(m=>m && Object.hasOwn(m,key)) &&
          !list(other.required_props).includes(key))continue
        const value=other[side]?.[key]
        if(!str(value) || !Object.hasOwn(other[side],key))return null
        return {index:j,event:other.event_id,quote:other.source_quote,side,value}
      }
      return null
    }
    const uses=[...keys].filter(k=>str(k)).map(key=>({key,
      previous:nearest(key,-1,'end_state'),next:nearest(key,1,'preconditions')}))
    result.push({index,source:e.source_quote,layer:t.layer,edge:t.edge,...(t.gap?{gap:t.gap}:{}),uses})
  }
  return result.length?result:undefined
}

// The narrated reveal is an upper boundary only for the stated actor and
// proposition. Never infer that someone else did not know the same fact.
export function revealBoundaries(body,events){
  if(typeof body!=='string' || !Array.isArray(events))return []
  const spans=sourceSegments(body).filter(s=>s.kind==='narrative')
  return sourceWindows(body,events).flatMap(w=>{
    if(!spans.some(s=>s.start<=w.start&&w.end<=s.end))return []
    const text=body.slice(w.start,w.end)
    const m=/^([\p{Script=Han}]{1,6}?)(这才|此时才|这时才|终于才|方才)(明白|知道|得知|发现|意识到|知晓|看清)[，,：:]?([^。！？；\n]{2,})[。！？]?$/u.exec(text)
    if(!m || /未|没|据说|以为|仿佛|似乎|假如|如果|是否|有人说|回忆|梦中/u.test(text))return []
    return [{index:w.index,start:w.start,end:w.end,subject:m[1],result:m[4]}]
  })
}

// A precondition cannot describe a realization explicitly happening during
// the same event. Flag only self-contradictory timing, never a paraphrase.
export function prematureResults(body,bible){
  const events=list(bible?.visual_events)
  const reveals=revealBoundaries(body,events)
  const errors=[]
  for(const r of reveals){
    for(let i=0;i<=r.index;i++){
      for(const [key,value] of Object.entries(events[i]?.preconditions||{})){
        if(!/^[\p{Script=Han}A-Za-z0-9_]+$/u.test(key) || typeof value!=='string' || !value.startsWith(r.subject))continue
        const clause=value.slice(r.subject.length).split(/[。；]/u)[0]
        if(!/^(?:于|在)?(?:本事件|此事件|本次动作|本段动作)(?:中|后|结束后)?才(?:明白|知道|得知|发现|意识到|知晓|看清)/u.test(clause))continue
        if(![...r.result.matchAll(/(?=([\p{Script=Han}]{2}))/gu)].some(m=>clause.includes(m[1])))continue
        const field='visual_events.'+i+'.preconditions.'+key
        if(!errors.some(e=>e.field===field))errors.push({code:'EVENT_STATE',field,
          message:'动作前状态写入了本事件才发生的认知。对照原文「'+body.slice(r.start,r.end)+'」核实第 '+(r.index+1)+' 项揭晓时点。本项起点只记此前有据状态，未载保持未知，核实对应落点，不得提前揭晓。'})
      }
    }
  }
  return errors
}
