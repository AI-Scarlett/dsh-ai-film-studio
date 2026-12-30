// Only split at source boundaries. Offsets must remain UTF-16 offsets into
// the original text, including when quoted speech contains cut instructions.
const clean=s=>String(s||'').replace(/^[，,。；;：:\s]+|[，,。；;：:\s]+$/gu,'')
const protectedText=/“[^”]{0,1024}”|「[^」]{0,1024}」|‘[^’]{0,1024}’|"[^"]{0,1024}"|（[^）]{0,1024}）|\([^)]{0,1024}\)/gu
const mask=s=>s.replace(protectedText,t=>'_'.repeat(t.length))
const sequence=value=>{
  const src=clean(value),items=[]
  let start=0
  for(const m of mask(src).matchAll(/\s*(?:→|->|⇒)\s*(?:再?切(?:入|到|至)?)?/gu)){
    items.push(clean(src.slice(start,m.index)))
    start=m.index+m[0].length
  }
  return [...items,clean(src.slice(start))]
}
export const hold=/一镜到底|一镜直落|长镜头|一镜完成|不间断|全程跟拍|不(?:要|能|可|得)?切(?:镜|换|走|入|到|至|画面)?|无切换|无剪辑|禁止切|连续运镜/u
const move=/推近|推进|前推|缓推|拉远|后拉|变焦|摇向|移至|跟随|跟拍|推镜|摇镜|长移|zoom|push[ -]?in/iu
const cut=/(?:^|[。；;，,！？\s]|(?<=景|特写))(?:随后|接着|再|然后|紧接着|快速|随即|最后)?(?:画面|镜头|机位|视角)?(?:反切|硬切|跳切|切)(?:换至|换到|至|入|到|回|向|换)?(?!菜|肉|片|开|断|除|碎|丝|割|成|块|掉|口|面包|水果|西瓜|蛋糕|配|磋)/gu
const speaking=/开口|说话|说道|问道|喊道|喊话|喊出|质问|笑问|追问|反问|回答|回应|答道|夸奖|叮嘱|泣诉|哭诉|道歉|祝福|道谢|喊着|叫道|出声道|念道|喊$|问$|说$/u
const soundCue=/倒数|倒计时|画外音|旁白|传来.{0,8}(?:声音|喊声|说话声)/u
const quoted=/“([^”]{1,1024})”|「([^」]{1,1024})」|‘([^’]{1,1024})’|"([^"]{1,1024})"/gu
const compact=s=>s.replace(/[\p{P}\s]/gu,'')
const namesOf=a=>[a?.name,...a?.aliases||[]].filter(n=>n?.length>=2 && !/^角色[A-Z]$/u.test(n))
const namesFor=a=>[...new Set(namesOf(a).flatMap(n=>[n,n.match(/女孩|男孩|大叔|名媛|阿姨|爷爷|奶奶|妈妈|爸爸|母亲|父亲|摄影师|记者/u)?.[0]]).filter(Boolean))]

function boundaries(src,frames,reverse){
  const visible=mask(src)
  const pivots=new Map()
  const add=(m,skip=0)=>{
    const start=m.index
    if(start && start+skip<src.length)pivots.set(start,start+skip)
  }
  for(const m of visible.matchAll(cut)){
    if(!m.index)continue
    // Bare 切 is also an ordinary verb. Require editorial evidence.
    if(/切$/u.test(m[0]) && !/镜头|画面|反切|硬切|跳切/u.test(m[0]) &&
      frames<2 && !reverse && !/^(?:回到|近景|中景|全景|特写|[^，,；;。]{1,12}特写)/u.test(visible.slice(m.index+m[0].length)))continue
    add(m,m[0].length)
  }
  if(pivots.size>11)return
  const explicit=pivots.size
  const expand=(pattern,trim=false)=>{
    const hits=[...visible.matchAll(pattern)].filter(m=>!pivots.has(m.index) && m.index>0)
    if(hits.length && (frames<=1 || hits.length+pivots.size<frames))for(const m of hits)add(m,trim?m[0].length:0)
  }
  if(reverse && !explicit || frames>pivots.size+1)expand(/[；;。](?=\s*[^；;。\s])/gu)
  if(frames>pivots.size+1)expand(/[，,](?=(?:随后|接着|然后|紧接着|随即|最后|此时|在.{0,18}(?:倒数|倒计时)))/gu)
  if(frames>pivots.size+1)expand(/[与和及、](?=[^，,；;。]{1,14}特写(?:[，,；;。]|$))/gu,true)
  if(!pivots.size || pivots.size>11)return
  const entries=[...pivots].sort(([a],[b])=>a-b)
  const parts=[0,...entries.map(([,end])=>end)].map((start,i)=>clean(src.slice(start,entries[i]?.[0])))
  if(parts.some(s=>!s) || parts.length>12 || (frames>1 && frames!==parts.length))return
  if(parts.length>1)return {parts,explicit}
}

// Resolve each turn only once, in script order. Reserve a slot for every
// remaining speaker. A visible reaction preceding an answer need not speak.
function dialogueSlots(parts,lines,cast,sizes){
  if(lines.length>parts.length)return
  const slots=parts.map(()=>null)
  let floor=0
  for(const [i,d] of lines.entries()){
    const names=[d.speaker,...namesFor(cast.find(a=>a.id===d.characterId))].filter(Boolean)
    const voice=d.mode==='voice_over'
    const text=compact(d.text)
    const scores=parts.map((p,j)=>{
      const evidence=[...p.matchAll(quoted)].some(m=>{
        const value=compact(m.slice(1).find(Boolean))
        return value.length>=2 && text.includes(value)
      })
      const body=clean(mask(p).replace(/_+/gu,''))
      const active=names.some(n=>body.startsWith(n) || body.match(/^(?:先是|随后|地上的|画面中|此时|另一边的)/u) && body.slice(0,12).includes(n))
      return (evidence?100:0)+(voice?(soundCue.test(body)?40:0):
        (speaking.test(body)?16:0)+(active?8:0)+(/手部|牵手特写|空镜|无声|沉默|闭嘴/u.test(body+(sizes.length===parts.length?sizes[j]:''))?-6:0))
    })
    const end=parts.length-lines.length+i
    const best=Math.max(...scores.slice(floor,end+1))
    if(scores.some((v,j)=>v>=100 && v>best && (j<floor || j>end)))return
    const at=scores.indexOf(best,floor)
    slots[at]=d
    floor=at+1
  }
  return slots
}

// Some reverse cuts are specified only in the expression row. Use an
// explicit reaction subject shared by both rows. Never infer a reaction
// from the cast list, or from an editorial cue for the following shot.
function reactionPair(src,expression){
  const head=src.match(/^([^，,；;。]{1,16}特写)与([^，,；;。]{1,10})反应镜头(?:快速|缓慢)?交替[，,](.+)$/u)
  const switchTo=expression?.match(/^([^；;]+)[；;](?:再)?(?:反)?切(?:到|至)?([^；;，,]{1,10}?)时[，,]?(.+)$/u)
  if(!head || !switchTo || switchTo[2]!==head[2] || !switchTo[3])return
  return {parts:[head[3],head[2]+switchTo[3].replace(/^[她他]/u,'')],explicit:1,
    expressions:[switchTo[1],undefined],reason:'动作与表情栏反切'}
}

function cameraFields(oii,index,total,reverse,actor){
  const views=String(oii.composition||'').split(/\s+vs\.?\s+/iu)
  const matching=views.flatMap((v,i)=>namesFor(actor).some(n=>mask(v).includes(n))?[i]:[])
  const view=matching.length===1?matching[0]:-1
  const fields={}
  for(const k of ['size','angle','movement','lens']){
    const values=sequence(oii[k])
    let local=values.length===total?values[index]:values.length===1?values[0]:''
    if(reverse && /交替|正反打/u.test(local) && /与|[／/]/u.test(local)){
      const alternatives=local.split(/与|[／/]/u)
      local=alternatives.length===views.length && view>=0?alternatives[view]:''
    }
    if(k==='angle' && local.includes('主观视角') && local.includes('/')){
      const angles=local.split('/').map(clean)
      const subject=angles.find(a=>a.includes('主观视角'))?.split('主观视角')[0]
      if(subject && angles.length===2)local=angles.find(a=>a.includes(subject)===!!fields.size?.includes(subject))||''
    }
    if(k==='movement' && values.length===total-1 && /手部.{0,3}特写/u.test(oii.size))local=values[index]||''
    if(k==='lens' && values.length===2 && total>2 && values[1].includes('手部特写') && /手部.{0,3}特写/u.test(oii.size))local=values[Number(/手部/u.test(fields.size))]
    local=clean(local.replace(/交替正反打|正反打|交替/gu,''))
    if(local)fields[k]=local
  }
  return fields
}
function soundEffects(raw,n){
  const fx=Array.from({length:n},()=>[])
  const items=String(raw||'').split(/[；;]/u).filter(Boolean)
  for(const [i,effect] of items.entries()){
    const at=/最后|收尾|末尾/u.test(effect)?n-1:items.length===n?i:0
    fx[at].push(effect)
  }
  return fx.map(group=>group.join('；'))
}

// Only reduce a group cast when a source actually calls for a single
// reaction or a subjective view. Keep ambiguous backgrounds and group shots.
function localCast(parts,shot,actors,slots,reverse){
  const single=/单人反应|交替主位|主观视角/u.test([shot.oii?.cast,shot.oii?.composition,shot.oii?.angle].join(' '))
  const insert=shot.oii?.cast?.match(/(?:^|[、，,])([^、，,（）]{2,12})（(?:双手|手部|左手|右手)特写）/u)
  if(!single && !insert)return []
  const cast=actors.filter(c=>shot.refs?.includes(c.id))
  let last
  return parts.map((part,i)=>{
    const lead=clean(part).replace(/^(?:先是|随后|地上的|此时)/u,'')
    if(!single){
      if(slots[i] || !/手|指尖/u.test(lead) || !lead.includes(insert[1]))return
      const owner=cast.filter(c=>namesOf(c).includes(insert[1]))
      return owner.length===1?owner[0].id:undefined
    }
    const hits=cast.filter(c=>namesFor(c).some(n=>lead.startsWith(n)))
    if(hits.length===1)last=hits[0].id
    else if(!reverse && /主观视角/u.test(shot.oii.angle)){
      const within=cast.filter(c=>namesFor(c).some(n=>lead.includes(n)))
      if(within.length===1)last=within[0].id
      else if(within.length>1)last=undefined
    }else last=undefined
    if(!last || /两人|二人|共同|一同|拥抱|相拥/u.test(part) || (slots[i] && slots[i].mode!=='voice_over' && last!==slots[i].characterId))return
    return last
  })
}

// Expression cues are parallel evidence, never extra dialogue. Use
// explicit first/last cuts or a unique subject at the corresponding beat.
function expressionCues(oii,parts){
  const cues=clean(oii.expression).split(/[；;]/u).map(clean)
  if(cues.length===2 && /^(?:再)?(?:反)?切/u.test(cues[1])){
    const tail=cues[1].replace(/^(?:再)?(?:反)?切(?:至|到)?\s*(?:[\d:.]+\s*特写[：:])?/u,'')
    return {[0]:cues[0],[parts.length-1]:tail}
  }
  if(cues.length!==parts.length)return []
  return cues.map((v,i)=>{
    const key=v.slice(0,2)
    return key.length===2 && parts[i].includes(key) && parts.filter(p=>p.includes(key)).length===1?v:undefined
  })
}

// A response can be triggered by the first clause of a voice-over. Leave
// the countdown on its own picture, preserving exact UTF-16 source slices.
// Never infer an audio overlap from a gaze, VO status or punctuation alone.
function leadingCue(parts,slots,expression){
  const i=slots.findIndex((d,j)=>j>0 && d?.mode==='voice_over' && !slots[j-1] &&
    /倒数|倒计时/u.test(parts[j]) && /(?:听见|听到|听完|闻声|听着).{0,6}(?:口令|指令|引导|提示|招呼)/u.test(parts[j-1]+' '+expression))
  if(i<1)return
  const d=slots[i]
  const end=d.text.match(/[。！？!?，,]\s*(?=[三3][，,、.。\s]*[二2][，,、.。\s]*[一1][！!。.…\s]*$)/u)
  if(!end)return
  const at=end.index+end[0].length
  const lead=d.text.slice(0,at)
  if(!/看(?:向)?(?:镜头|这里|这边|我)/u.test(lead) ||
    !/转头|转脸|抬眼|转向|看向|望向/u.test(parts[i-1]) || !/镜头|取景框|摄影机/u.test(parts[i-1]))return
  slots[i-1]=d
  return {[i-1]:[0,at],[i]:[at,d.text.length]}
}

export function complexCuts(source,master,raw,lines,cutVersion=2){
  if(!raw?.action || raw.action.length>12000 || lines.some(d=>!d?.text))return
  const o=raw.oii || {}
  if(!raw.oii && master.parts?.length>1)return
  const camera=o.size || raw.camera || ''
  const sizes=sequence(camera)
  const design=[camera,o.movement,o.editing].join(' ')
  const count=sizes.length
  if(count>12 || count>1 && sizes.some(s=>!s))return
  let src=clean(raw.action)
  const visible=mask(src)
  if(hold.test(design+' '+visible) || /(?:镜头)?(?:缓慢|逐渐|慢慢)?(?:推近至|拉远至|摇至)/u.test(visible) && !/切(?:至|入|到|回)/u.test(visible))return
  if((source.scenes||[]).filter(s=>master.refs.includes(s.id)).length>1)return
  const reverse=/正反打|单人反应|交替主位|反应镜头[：:]/u.test([camera,o.composition,visible].join(' '))
  const header=visible.match(/^(?:[^，,。；;：:]{0,18}正反打(?:高潮|特写|镜头|场面)?|快速切[^，,。；;：:]{1,18}反应镜头)[。:：]/u)
  if(header)src=clean(src.slice(header[0].length))
  const result=boundaries(src,count,reverse) || (reverse && count===1 && reactionPair(src,o.expression))
  if(!result)return
  const {parts,explicit}=result
  if(!explicit && !reverse && (count<2 || move.test(design) || !/固定|反打|顺切|分切|[2-9二三四五六] *个?小?镜头/u.test(design)))return
  // A leading “中全景切蹲下特写，…” is a heading for two actions,
  // not an opening performance. Keep the existing framing parser for it.
  if(parts.some(p=>/^(?:中全景|全景|近景|远景|特写|中景|大特写|中近景|极特写)(?:（[^）]*）)?$/u.test(p)))return
  const slots=dialogueSlots(parts,lines,source.characters||[],sizes)
  if(!slots)return
  const slices=cutVersion>=2 && leadingCue(parts,slots,o.expression||'')
  const focus=localCast(parts,raw,source.characters||[],slots,reverse)
  // Do not carry an opening foreground occluder into a subsequent
  // explicit isolated insert of a different item. Keep ambiguous cuts.
  const foreground=explicit && !reverse && parts.length===2 && /特写/u.test(parts[1]) &&
    Array.isArray(o.foregroundPropIds) && o.background?.length && !/前景|手部|人物|同框/u.test(parts[1]) &&
    (source.props||[]).some(p=>master.refs.includes(p.id) && !o.foregroundPropIds.includes(p.id) &&
      p.name?.length>=2 && parts[1].includes(p.name.slice(-2)) &&
      !source.props.some(other=>other!==p && other.name?.endsWith(p.name.slice(-2)))) &&
    !source.props.some(p=>o.foregroundPropIds.includes(p.id) && parts[1].includes(p.name.slice(-2))) ? o.foregroundPropIds : []
  const effects=soundEffects(raw.sfx,parts.length)
  const expressions=result.expressions || expressionCues(o,parts)
  // Repeated handling can be specified in the expression column rather
  // than the action. Require the same object and a unique matching pickup.
  if(cutVersion>=2){
    const hand=clean(o.expression).split(/[；;]/u).filter(v=>/手|指/u.test(v) && /一([个件根枚张只颗])一?\1|逐[个件根枚张只颗]/u.test(v))
    if(hand.length===1){
      const items=parts.flatMap((v,i)=>/捡起|拾起|捡拾|拿起|取出/u.test(v) && focus[i] && /手|指/u.test(v)?[i]:[])
      if(items.length===1 && !expressions[items[0]]){
        const head=parts[items[0]]
        const objects=hand[0].match(/(?:将|把)([\p{Script=Han}]{2,12}?)(?=一|逐)/u)
        if(objects && head.includes(objects[1]))expressions[items[0]]=hand[0]
      }
    }
  }
  const reason=result.reason || (explicit?'原文切镜':reverse?'正反打与反应':'景别与动作对应')
  const rows=parts.map((p,i)=>{
    const line=slots[i]
    const fields=cameraFields(raw.oii || {size:camera},i,parts.length,reverse,(source.characters||[]).find(a=>a.id===focus[i]))
    // A size explicitly written at a later cut supersedes the opening
    // camera. A single wide establishing frame must not override an insert.
    const framing=p.match(/^((?:手部|面部|背面|贴地|俯拍|仰拍|双人|过肩)?(?:中全景|全景|远景|中近景|近景|中景|极特写|大特写|特写))[，,:：](.+)$/u)
    if(count===1 && framing)fields.size=framing[1]
    else if(count===1 && i && explicit && !reverse)delete fields.size
    const action=clean((count===1 && framing?.[2] || p).replace(quoted,(m,...args)=>{
      const content=compact(args.slice(0,4).find(Boolean))
      return lines.some(d=>compact(d.text).includes(content))?'':m
    }).replace(/在的倒数/u,'在倒数').replace(/^先是/u,''))
    const active=i && foreground.length?master.refs.filter(id=>!foreground.includes(id)):master.refs
    const refs=focus[i]?active.filter(id=>id===focus[i] || !source.characters.some(c=>c.id===id)):active
    // In a view through a device, don't mount an exterior product shot
    // of that same device over its own viewfinder.
    const subjective=/取景框|第一人称|主观视角/u.test(fields.size||'') && /主观视角/u.test(fields.angle||'')
    const visibleRefs=subjective?refs.filter(id=>!(source.props||[]).some(a=>a.id===id &&
      /相机|摄影机|摄像机/u.test(a.name) && !/镜面|镜子|倒影|机身|反射/u.test(action))):refs
    const local=Object.values(fields).join('；')
    if(expressions[i])fields.expression=expressions[i]
    return {action,camera:local,refs:visibleRefs,dialogueIds:line?[line.id]:[],sfx:effects[i],music:raw.music,
      cutPlan:{reason,fields,...(focus[i]?{focus:focus[i]}:{}),...(slices?.[i]?{voiceSlice:slices[i]}:{})}}
  })
  if(rows.every(r=>r.action && !/^(?:随后|接着|再|此时|最后|然后|先是)$/u.test(r.action)))return rows
}

// A reference sequence may cover several screenplay events. After a proven
// object insert, match its final reaction only to a unique later performance
// by the named actor. Do not split another take or consume another event.
export function matchReaction(clips,references,characters){
  const groups=new Map()
  for(const c of clips){
    if(!references.has(c.sourceShotId))continue
    if(!groups.has(c.sourceShotId))groups.set(c.sourceShotId,[])
    groups.get(c.sourceShotId).push(c)
  }
  for(const [id,rows] of groups){
    const anchor=rows.filter(c=>c.insertPart===2)
    if(anchor.length!==1)continue
    const final=clean(references.get(id).camera).split(/(?:随后|再)?切(?:换至|到|至)?/u).at(-1)
    const match=final.match(/^([^，。；]{2,10}?)(?:面部|脸部)?(泪崩|落泪|流泪|微笑|大笑|惊讶|震惊|错愕)(?:大|极)?特写$/u)
    if(!match)continue
    const [,name,emotion]=match
    const actors=characters.filter(c=>namesOf(c).includes(name))
    if(actors.length!==1)continue
    const cues=/泪/u.test(emotion)?/哭|流泪|泪珠|落泪|泪水|泪光/u:/笑/u.test(emotion)?/笑/u:/惊讶|震惊|错愕/u
    const matches=rows.slice(rows.indexOf(anchor[0])+1).filter(c=>!c.camera && !c.cutPlan &&
      namesOf(actors[0]).some(n=>c.action.startsWith(n)) && cues.test(c.action) &&
      !/没有|忍住|不再|未曾|止住|假装/u.test(c.action))
    if(matches.length===1)matches[0].camera=final
  }
}
