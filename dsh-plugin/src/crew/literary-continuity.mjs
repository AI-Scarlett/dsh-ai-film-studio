import {literaryGuide} from '../production/literary-review.mjs'
import {resolveCitations} from './doctor-citations.mjs'

const rows=v=>Array.isArray(v)?v:[]
const text=v=>typeof v==='string'?v.trim():''
const value=(v,n=88)=>Array.from(text(v)).slice(0,n).join('')
const unique=xs=>[...new Set(xs.filter(Boolean))]
const idOf=v=>text(v?.character_id||v?.id||v)
const sceneId=b=>text(b?.scene_block_id)
const entries=b=>rows(b?.action_and_dialogue)
const quietPurpose=/过渡|呼吸|日常|留白|余韵|铺垫|空镜|停顿/u
const structure='行动场看目标、受阻后的选择和后果。日常、过渡、留白可只承载一处关系、情绪或认知变化，以原有动作和前后反应为据，不为凑冲突加戏。'
const diagnosis=literaryGuide+'问题与解决方案分开。先根据引文和前因后果核实 problem，再看 suggestion 是否可行。方案触及锁定事实时保留问题、另提不改锁定内容的办法。'
const history='按场序核对本人上次在场的动作与信息来源。只列候选，不凭同场、称谓、画外音或观众所知推断角色知情。缺席只提示核对，不补戏。关系变化在 change_trigger 标明场号和触发动作，knowledge_boundary 区分谁何时得知、谁仍未知。'

// A silent moment can also be an action beat. Never classify it as
// dispensable, infer a mood from genre or change the event order.
export function structureBrief(beats){
  const checks=rows(beats).flatMap(b=>{
    if(!b?.id||b.post_only)return []
    if(quietPurpose.test(b.purpose))return [[b.id,'留白或过渡']]
    if(b.after_quote)return [[b.id,'发言后反应']]
    if(!rows(b.turns).length)return [[b.id,'无声动作']]
    return []
  })
  return structure+(checks.length?' 核对以下节拍的可见变化，类别只作提示。'+JSON.stringify(checks.slice(0,24)):'')
}

function castIndex(cast){
  const names=new Map(),known=new Set()
  for(const c of rows(cast)){
    const id=idOf(c)
    if(!id)continue
    known.add(id)
    for(const n of [c?.name,...rows(c?.aliases)]){
      const name=text(n)
      if(!name)continue
      names.set(name,names.has(name)&&names.get(name)!==id?null:id)
    }
  }
  const labels=[...names.keys()].sort((a,b)=>b.length-a.length)
  const identify=x=>known.has(idOf(x))?idOf(x):names.get(idOf(x))
  const leading=str=>labels.find(n=>str.startsWith(n))
  return {names,identify,leading}
}

const recognizes=/^(?:这才|终于|此时|才|这时|已经|刚刚|刚|忽然|突然|方才|再次|当场)*(?:得知|获悉|听见|听到|认出|发现|看见|察觉|明白|知道|意识到|读到|收到)/u
const connection=/^(?:这才|终于|先|主动|当场|再次)*(?:(?:向|与|和|对)(.+?)(?:道歉|和解|决裂|坦白|告别|摊牌|认错|表白)|(?:原谅|拒绝|拥抱|认出|保护|安慰|背叛|信任)(.+))/u
function observed(content,people,index){
  const clause=text(content).split(/[。！？?；，,;“「『"\n]/u,1)[0]
  const name=index.leading(clause)
  const actor=index.names.get(name)
  if(!actor||!people.includes(actor))return
  const rest=clause.slice(name.length)
  if(/(?:吗|吧|呢)$|之前|以前|的假象|的样子/u.test(rest)||/^[？?]/u.test(text(content).slice(clause.length)))return
  const pair=rest.match(connection)
  const other=pair && index.names.get(index.leading(pair[1]||pair[2]))
  return {actor,perception:recognizes.test(rest),other:other!==actor && people.includes(other)?other:null}
}

// Replay only this revision. Event indices point into the current 01
// delivery. A character's earlier knowledge never flows through another
// person's turn or through an unobserved block.
export function characterHistory(script,cast){
  const blocks=rows(script?.scene_blocks),ids=blocks.map(sceneId)
  if(ids.some(id=>!id)||new Set(ids).size!==ids.length)return []
  const index=castIndex(cast),last=new Map(),links=new Map(),out=[]
  for(const [i,b] of blocks.entries()){
    const voices=new Set(rows(b.voice_only_ids).map(index.identify))
    const visible=Array.isArray(b.visible_ids)?b.visible_ids:
      rows(b.characters).filter(c=>!voices.has(index.identify(c)))
    const people=unique(visible.map(index.identify))
    const actors=new Map(people.map(actor=>[actor,{actor}]))
    for(const [j,a] of entries(b).entries()){
      if(a?.type!=='action')continue
      const fact=observed(a.content,people,index)
      if(!fact)continue
      const rec=actors.get(fact.actor)
      rec.lastAction=j
      if(fact.perception)(rec.perceptions??=[]).push(j)
      if(fact.other){
        (rec.relations??=[]).push([j,fact.other])
        const key=JSON.stringify([fact.actor,fact.other].sort())
        const before=links.get(key)
        if(before)(rec.priorRelations??=[]).push(before)
        links.set(key,[ids[i],j,fact.actor,fact.other])
      }
    }
    for(const [actor,rec] of actors){
      const prior=last.get(actor)
      const row={scene:ids[i],...rec}
      if(prior){
        row.previous=[prior.scene,prior.action??null]
        if(prior.perception)row.priorPerception=prior.perception
        if(prior.index<i-1)row.unseenBlocks=i-prior.index-1
      }
      const perception=rec.perceptions?[ids[i],rec.perceptions.at(-1)]:prior?.perception
      last.set(actor,{index:i,scene:ids[i],action:rec.lastAction,perception})
      out.push(row)
    }
  }
  return out
}

// A compact carry between writing windows. The explicit scene evidence
// owns these fields, and every replacement replays only the settled prefix.
export function previousPerformers(blocks,cast){
  if(!rows(cast).length || !rows(blocks).length)return []
  const byId=new Map(blocks.map(b=>[sceneId(b),b]))
  const last=new Map()
  for(const row of characterHistory({scene_blocks:blocks},cast))last.set(row.actor,row)
  const excerpt=(scene,i)=>value(entries(byId.get(scene))[i]?.content,60)
  const result=[]
  for(const r of last.values()){
    const action=excerpt(r.scene,r.lastAction)
    const cue=r.perceptions?[r.scene,r.perceptions.at(-1)]:r.priorPerception
    if(!action&&!cue)continue
    const clue=cue && excerpt(...cue)
    result.push({actor:r.actor,scene:r.scene,...(action?{action}:{}),
      ...(clue?{perceptionCandidate:[cue[0],clue]}:{})})
  }
  return result.slice(-12)
}

function actorGuide(script,cast){
  const all=characterHistory(script,cast)
  const salient=all.filter(r=>r.relations||r.perceptions||r.unseenBlocks||r.priorPerception)
  const table=salient.length?salient:all.filter(r=>r.previous)
  if(!table.length)return history
  return history+' 索引从0起，对应本版 action_and_dialogue。previous 为前次出场及末动作，unseenBlocks 是中间未登记场数，perceptions 和 priorPerception 仅定位本场及此前感知候选，relations 指向动作与对方，priorRelations 列出双方上一次互动候选的场次、动作下标和主客体。'+
    JSON.stringify(table.slice(-16))
}

export function literaryBrief(id,script,cast){
  if(id==='02')return '\n【文学复核】'+structure+diagnosis
  if(id==='03')return '\n【人物在场索引】'+actorGuide(script,cast)
  return ''
}

// Both review and repair must resolve against the real writer revision.
// A located quotation is evidence of a problem, never edit permission.
export function issueAddresses(issue,script,projected=false){
  if(!issue)return []
  const refs=projected && Array.isArray(issue.citations)?issue.citations:
    resolveCitations({...issue,original_content:issue.original_content_raw||issue.original_content},script)
  return rows(refs).map(ref=>{
    const matches=rows(script?.scene_blocks).filter(b=>sceneId(b)===ref.scene)
    const points=[]
    if(matches.length===1 && text(ref.quote))for(const [i,item] of entries(matches[0]).entries()){
      for(const k of ['line','content','emotion_cue']){
        const parts=ref.quote.split(/…+|\.{3}/u).filter(part=>part.trim())
        let offset=0
        if(typeof item?.[k]==='string' && parts.length && parts.every(part=>{
          const start=item[k].indexOf(part,offset)
          offset=start+part.length
          return start>=0
        }))points.push([i,k])
      }
    }
    const locked=matches.length===1 && (matches[0].locked===true ||
      points.some(([i,field])=>field==='line'||entries(matches[0])[i].locked===true))
    return {scene:ref.scene,...(points.length===1?{at:points[0]}:{}),...(locked?{locked:true}:{})}
  })
}

export function editorialCorrection(fixes,script){
  const header='逐项复核原稿位置。引文只定位，建议仅供选择。保留原句、发言人、锁定事实及事件顺序，方案冲突则改用有据的动作或报待核。'
  const lines=[]
  for(const issue of fixes){
    const locations=issueAddresses(issue,script)
    const conflict=locations.some(x=>x.locked)&&/删|替换|重写|改成|改为|改写|缩短|删减|合并|换成/u.test(text(issue.suggestion))
    const advice=conflict?'原建议可能触及锁定项，不采纳该改法，保留问题另寻处理。':value(issue.suggestion,180)
    lines.push(JSON.stringify({id:value(issue.issue_id,40),locations,quote:value(issue.original_content||issue.evidence,160),
      problem:value(issue.problem||issue.evidence,180),evidence:value(issue.evidence,120),option:advice}))
  }
  let message=header
  for(const [i,line] of lines.entries()){
    if(message.length+line.length>3270)return message+'\n另有 '+(lines.length-i)+' 条完整问题待核，须逐项回查，不得据此视为已修。'
    message+='\n'+line
  }
  return message
}

export function literaryReview(id,script,draft,cast,source){
  let note=''
  if(id==='01'){
    const quiet=rows(draft?.scene_blocks).filter(b=>b && !entries(b).some(a=>text(a?.line))).map(sceneId).filter(Boolean)
    note=structure+(quiet.length?' 无对白块请按动作前后核对。'+JSON.stringify(quiet.slice(0,20)):'')
  }
  if(id==='02'){
    const locations=rows(draft?.issues).map((issue,i)=>[i,issueAddresses(issue,script,true)])
    note=diagnosis+' 下表依次为 issues 行下标和场次，at 为 action_and_dialogue 下标与字段。locked 仅标记须保留的原文；未定位到单个字段时回查原稿。'+JSON.stringify(locations.slice(0,24))
  }
  if(id==='03')note=actorGuide(script,cast)
  if(!note)return source
  if(typeof source==='string')return source+'\n【逐项复核】'+note
  return {...source,literary_review:note}
}
