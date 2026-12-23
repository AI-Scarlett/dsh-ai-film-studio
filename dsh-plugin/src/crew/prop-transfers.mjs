// A transfer is always derived from action evidence. Never trust a model-supplied
// transfer list, a dialogue line or an inferred new reference image.
const list=x=>Array.isArray(x)?x:[]
const terms=p=>[p.name,...list(p.aliases)].filter(v=>typeof v==='string' && v.length>1)
const uncertain=/未|没|不|禁止|拒绝|假如|如果|仿佛|可能|打算|准备|想要|试图|似乎|是否|尚待|待定|待核|[?？]|[画照]片?[里中]|画面中描绘|说[道着：:]|台词/u
const stored=/收妥|收好|收起|收进|收入|收回|装好|装入|放进|放入|塞进|塞回|藏好|藏起|收纳(?!处|袋|盒|箱|包|柜)/u
const pickup=/取出|拿出|掏出|抽出|取回|拿起|取起|拾起|取下/u
const placed=/放稳在|放在|放回|放到|搁在|搁回|置于|放下(?!的?位置)/u
const transfer=/交给|交还|递给|递还/u
const hand=/手持|手中|握|捏|拿着|拎着|抓着|持有|握住/u

export function propTerms(props){
  const rows=list(props)
  return new Map(rows.map(p=>{
    const aliases=new Set(terms(p))
    for(const name of terms(p))if(/^\d+\s*元/u.test(name))aliases.add(name.replace(/\s/gu,''))
    // Short forms such as "旧照片" are only usable when no other object
    // could share that name. Never infer identity from a single character.
    if(typeof p.name==='string')for(let i=2;i<=4;i++){
      const n=p.name.slice(-i)
      if(/^\p{Script=Han}{2,4}$/u.test(n))aliases.add(n)
    }
    return [p.id,[...aliases].filter(n=>rows.every(q=>q===p || !terms(q).some(t=>t.includes(n)))).sort((a,b)=>b.length-a.length)]
  }))
}
const actionClauses=b=>list(b?.action_and_dialogue).flatMap((a,index)=>{
  if(a?.type!=='action' || typeof a.content!=='string')return []
  return a.content.replace(/“[^”]*”|「[^」]*」|"[^"]*"/gu,'').split(/[。！？；;\n]/u)
    .filter(t=>!uncertain.test(t.split(/[，,]/u)[0])&&!/[?？]/u.test(a.content))
    .flatMap(t=>t.split(/[，,]/u).map((text,i,parts)=>({text,index,previous:parts[i-1]}))
      .filter(({text})=>text&&!uncertain.test(text)))
})

// Retain subject and hand evidence even when the pickup follows a comma.
function pickupEvidence(block,index,text,source){
  const action=block.action_and_dialogue[index].content.replace(/“[^”]*”|「[^」]*」|"[^"]*"/gu,'')
  const sentences=action.split(/[。！？；;\n]/u).filter(s=>s.includes(text))
  const context=sentences.length===1?sentences[0].split(text)[0]+text:text
  const actors=list(source.characters).filter(c=>terms(c).some(n=>context.includes(n)))
  const holders=actors.length===1?terms(actors[0]).filter(n=>!source.characters.some(c=>c!==actors[0] && terms(c).includes(n))):[]
  const side=text.match(/([左右双])手[^左右双手，,]{0,12}(?:取出|拿出|掏出|抽出|取回|拿起|取起|拾起|取下)/u)?.[1]
  return {holders,side}
}

function pickupMatches(move,from){
  const match=from.trim().match(/^([^（）()]*)[（(]([^（）()]*)[）)]$/u)
  if(match){
    const note=match[2]
    const prefix='承接'+move.scene_block_id
    if(!note.startsWith(prefix))return false
    let description=note.slice(prefix.length).trim()
    const holder=move.holders?.find(name=>description.startsWith(name))
    if(holder)description=description.slice(holder.length).replace(/^的/u,'')
    const action=description.replace(/(?:并握稳|并握住)?的?(?:动作)?(?:提案)?$/u,'')
    if(action!==move.evidence && !/^(?:[左右双]手)?(?:取出|拿出|掏出|抽出|取回|拿起|取起|拾起|取下)?$/u.test(action))return false
    if(/^[左右双]手/u.test(description) && description[0]!==move.side)return false
  }
  const state=(match?.[1]??from).trim()
  if(/^(?:手中|手持|已取起)$/u.test(state))return true
  const parts=state.match(/^(.*?)(?:的)?([左右双]?)手(?:中|持|握|持有|握住)$/u)
  if(!parts || parts[1] && !move.holders?.includes(parts[1]))return false
  return !parts[2] || parts[2]===move.side
}

// A container whose name starts with the object (相机包) is not a
// second instance of that object. Use offsets so the destination stays intact.
function objectMention(text,aliases){
  for(const term of aliases){
    const positions=[]
    for(let i=text.indexOf(term);i>=0;i=text.indexOf(term,i+term.length)){
      if(/^\d/u.test(term) && /[\d.]/u.test(text[i-1]||''))continue
      if(!/^(?:包(?!含|括)|袋|盒|箱|套)(?!装)/u.test(text.slice(i+term.length)))positions.push(i)
    }
    if(positions.length)return positions.length===1?{start:positions[0],end:positions[0]+term.length}:null
  }
}
const interior=s=>s.replace(/([包盒箱袋柜])(?:里|内|中)$/u,'$1')
const bag=/^[^，。；、（）或和与]{0,15}包$/u
const ownerOf=(text,source)=>list(source.characters).filter(c=>terms(c).some(n=>text.includes(n)))
function storageContext(block,index,to,source){
  if(!bag.test(interior(to)))return {}
  const actors=ownerOf(block.action_and_dialogue[index].content,source)
  if(actors.length!==1)return {}
  const holders=terms(actors[0]).filter(n=>!source.characters.some(c=>c!==actors[0] && terms(c).includes(n)))
  const name=storageName({holders},to,true)
  // A shorter source reference ("包") is only safe for a uniquely
  // established container of this holder. Another person's bag is unrelated.
  let established=false,ambiguous=false
  for(const shot of list(source.shots)){
    let owners=[]
    for(const clause of (shot.action||'').split(/(?<=[。；;\n])|[，,]/u)){
      const named=ownerOf(clause,source)
      if(named.length)owners=named
      if(clause.includes('包') && owners.includes(actors[0]) &&
        (/另|两(?:个|只|款)|不同|分别|各自|[左右]侧/u.test(clause) ||
         owners.length!==1 || clause.split('包').length!==2))ambiguous=true
      if(/[。；;\n]$/u.test(clause))owners=[]
      if(!clause.includes('包') || !named.includes(actors[0]))continue
      if(/从(?:随身的?)?包[里内中]/u.test(clause))continue
      if(!clause.includes(name))ambiguous=true
      else if(name!=='包' && !uncertain.test(clause) && /背|挎|提|拎|携带|放进|放入|收进|收起/u.test(clause))established=true
    }
  }
  return {holders,unique_bag:established && !ambiguous}
}
function storageName(move,text,reflexive=false){
  let value=text.trim()
  const holder=move.holders?.find(n=>value.startsWith(n))
  if(holder)value=value.slice(holder.length).replace(/^的/u,'')
  if(move.holders?.length){
    if(reflexive)value=value.replace(/^自己的/u,'')
    value=value.replace(/^随身的?/u,'')
  }
  return interior(value)
}
function storedPickup(move,from,block,aliases){
  if(move.to.includes('自己的') && !move.holders?.length)return false
  const location=storageName(move,move.to,true)
  // Strip only the bare proposal label or a note referring to this move.
  const state=from.replace(/[（(](?:衔接提案|承接([\w-]+)(?:衔接|收纳|入包)?提案)[）)]$/u,
    (note,id)=>!id || id===move.scene_block_id?'':note)
  if(storageName(move,state)!==location)return false
  return actionClauses(block).some(({text})=>{
    const take=text.match(pickup)
    if(!take)return false
    const item=objectMention(text,aliases)
    if(!item)return false
    const before=text.slice(0,take.index)
    const at=before.lastIndexOf('从')
    if(at<0)return false
    if(item.start>=at && item.start<take.index)return false
    const subject=before.slice(0,at).replace(/^【衔接提案】/u,'')
    const named=move.holders?.find(n=>subject.startsWith(n))
    const modifier=subject.slice(named?.length||0)
    if(move.holders?.length && !/^(?:他|她)?(?:用?[左右双]手|迅速|立刻|随即|再|赶紧|马上|小心地?|缓缓|轻轻|弯腰|俯身|伸手|顺势|接着|重新|一把|又)*$/u.test(modifier))return false
    const place=storageName(move,before.slice(at+1),!!named)
    return place===location || (place==='包' && named && move.unique_bag===true)
  })
}

// Resolve a component reference only within the same sentence and only
// when the immediately preceding handling action establishes a single item.
function mentionedObject(text,previous,names){
  const mentions=clause=>[...names].map(([id,ns])=>[id,objectMention(clause,ns)]).filter(([,m])=>m)
  const explicit=mentions(text)
  if(explicit.length)return explicit.length===1?explicit[0]:null
  const component=text.match(/^(?:将|把)(机身|琴身|镜身)(?=放稳在|放在|收进|放进|放入|装入|塞进)/u)
  if(!component || !previous || uncertain.test(previous) || !/托|捧|握|抓|拿|接|提|抱|举|拎/u.test(previous))return null
  const prior=mentions(previous)
  if(prior.length!==1 || !names.get(prior[0][0]).some(n=>n.endsWith(component[1][0]) && previous.endsWith(n)))return null
  return [prior[0][0],{start:1,end:1+component[1].length}]
}

// Reaching a hand is not proof of a transfer. Require receipt and release,
// both visible actors and a subsequent matching holder. Keep it unapproved.
function directHandoff(text,after,action,source,b){
  const target=after.match(/^(?:递到|交到)(.{2,16}?)(?:伸出的|摊开的|的)?([左右双]?)手(?:里|中|掌心|心)$/u)
  if(!target || uncertain.test(action) || /[“”「」『』"?？]|递回|接回|退回|抽回/u.test(action))return
  const parts=action.split(text)
  if(parts.length!==2)return
  const completed=parts[1].match(/^[。；，,]\s*([^。；，,]{2,16}?)(?:接稳|接住|握稳)(?:后|了)?[，,]\s*([^。；，,]{2,16}?)(?:才|再|随后)?松(?:开)?(?:了)?[左右双]?手/u)
  if(!completed)return
  const people=list(source.characters)
  const identify=name=>{
    const matches=people.filter(c=>terms(c).some(t=>t.endsWith(name)))
    return matches.length===1 && list(b.visible_ids).includes(matches[0].id)?matches[0]:null
  }
  const recipient=identify(target[1]),giver=identify(completed[2])
  if(!recipient || !giver || giver===recipient || identify(completed[1])!==recipient)return
  const names=c=>terms(c).filter(n=>identify(n)===c)
  return {kind:'handoff',to:recipient.name,side:target[2],holders:[...names(recipient),target[1]],
    givers:[...names(giver),completed[2]],proposal:true,evidence:text+completed[0]}
}
// A change of pose can move an object without a handoff. Require an
// explicit holder and hand at both ends, plus a single intermediate
// action naming this prop and the exact new position. A real transfer,
// storage or pickup must still go through matchesMove.
export function sameGrip(source,blocks,previous,current,propId,aliases){
  if(current<=previous+1 || !aliases?.length)return false
  const state=i=>list(blocks[i]?.prop_states).find(p=>p?.prop_id===propId)
  const start=state(previous)?.to,end=state(current)?.from
  if(typeof start!=='string'||typeof end!=='string'||uncertain.test(start+end))return false
  const actors=list(source.characters).filter(a=>terms(a).some(n=>start.startsWith(n)&&end.startsWith(n)))
  if(actors.length!==1)return false
  const actor=actors[0],name=terms(actor).filter(n=>start.startsWith(n)&&end.startsWith(n)).sort((a,b)=>b.length-a.length)[0]
  const hand=start.slice(name.length).match(/^[^手]{0,12}([左右])手(?:中|里|掌心)?$/u)?.[1]
  const position=end.slice(name.length).replace(/^的/u,'')
  if(!hand || !position.startsWith(hand+'手') || /[左右双手]/u.test(position.slice(2)) ||
    !/^[左右]手(?:掌心|心|指间|中|里)(?:与[^，。；]{1,12}之间)?$/u.test(position))return false
  const compact=s=>s.replace(/\s/gu,'').replace(/元人民币(?=纸币|硬币)/u,'元')
  const names=aliases.map(compact).filter(n=>!list(source.props).some(p=>p.id!==propId && terms(p).some(t=>compact(t)===n)))
  let count=0
  for(let i=previous+1;i<current;i++){
    const b=blocks[i]
    for(const clause of actionClauses(b)){
      const text=compact(clause.text)
      const alias=names.find(n=>text.includes(n) && (!/^\d/u.test(n)||!/\d$/u.test(text.slice(0,text.indexOf(n)))))
      if(!alias)continue
      if(++count>1 || !list(b.visible_ids).includes(actor.id) || list(b.voice_only_ids).includes(actor.id) ||
        source.characters.some(a=>a!==actor && terms(a).some(n=>text.includes(n))) ||
        /松开|脱手|递出|放开|掉落/u.test(text) || [stored,placed,pickup,transfer].some(re=>re.test(text)))return false
      if(!['夹在','握在','捏在','攥在'].some(v=>text.endsWith(alias+v+position)))return false
    }
  }
  return count===1
}

export function offscreenMoves(blocks,source){
  const names=propTerms(source.props), moves=[]
  for(const [i,b] of blocks.entries()){
    if(!b)continue
    for(const {text,index,previous} of actionClauses(b)){
      const found=mentionedObject(text,previous,names)
      if(!found)continue
      const [prop_id,{start,end}]=found
      if(list(b.prop_ids).includes(prop_id))continue
      const before=text.slice(0,start),after=text.slice(end)
      if(/^(?:递到|交到)/u.test(after)){
        const handoff=directHandoff(text,after,b.action_and_dialogue[index].content,source,b)
        if(handoff)moves.push({prop_id,scene_block_id:b.scene_block_id,line:source.shots?.[i]?.line,action_index:index,...handoff,approved:false})
        continue
      }
      if(/^[里中旁的]/u.test(after) && !/^的?(?:正面|背面|边缘)/u.test(after))continue
      const suffix=after.slice(0,20)
      const verb=[transfer,stored,placed,pickup].map(re=>suffix.match(re)?.[0] || before.match(re)?.[0]).find(Boolean)
      if(!verb)continue
      const dest=text.indexOf(verb)+verb.length
      const destination=text.slice(dest,dest<=start?start:undefined).split(/并|随后|然后|再/u)[0].trim()
      let kind,to
      if(transfer.test(verb)){
        const recipient=list(source.characters).filter(c=>terms(c).some(n=>destination.startsWith(n)))
        if(recipient.length!==1)continue
        kind='handoff';to=recipient[0].name
      }else if(stored.test(verb) || placed.test(verb) && /[包盒箱袋柜][里内中]$/u.test(destination)){
        kind='stored';to=destination||'已收妥，位置待核'
      }else if(placed.test(verb)){
        if(destination.length<2)continue
        kind='placed';to=destination
      }else{kind='pickup';to='手中'}
      moves.push({prop_id,scene_block_id:b.scene_block_id,line:source.shots?.[i]?.line,action_index:index,kind,to,evidence:text,approved:false,...(kind==='pickup'?pickupEvidence(b,index,text,source):kind==='stored'?storageContext(b,index,to,source):{})})
    }
  }
  return moves
}

export function matchesMove(move,from,block,aliases,original,prior){
  if(!move || uncertain.test(from.replace(/(?:具体)?位置待核/gu,'')))return false
  const {kind,to}=move
  if(kind==='handoff' && move.givers){
    if(!move.givers.some(n=>prior?.startsWith(n)) || uncertain.test(prior))return false
    return move.holders.some(n=>{
      if(!from.startsWith(n))return false
      const m=from.slice(n.length).match(/^的?([左右双]?)手(?:里|中|掌心|心|持|握住)$/u)
      return !!m && (!m[1] || m[1]===move.side)
    })
  }
  if(kind==='handoff')return from.includes(to)&&hand.test(from)
  if(kind==='pickup')return pickupMatches(move,from)
  if(hand.test(from))return false
  if(kind==='placed')return from.includes(to)
  if(kind!=='stored')return false
  if(/[包盒箱袋柜](?:里|内|中)?$/u.test(to) && !to.includes('待核')){
    if(!storedPickup(move,from,block,aliases))return false
    // A rewrite cannot substitute its own container for an explicit source pickup.
    if(original){
      const source={action_and_dialogue:[{type:'action',content:original}]}
      for(const {text} of actionClauses(source)){
        if(text.includes('从') && pickup.test(text) && objectMention(text,aliases) &&
          !storedPickup(move,from,{action_and_dialogue:[{type:'action',content:text}]},aliases))return false
      }
    }
    return true
  }
  if(!/收纳|收起|收妥|收好|存放|藏好|随身|袋[内里中]|包[内里中]|盒[内里中]/u.test(from))return false
  if(to.includes('待核') ? /口袋|衣袋|挎包|背包|箱|盒|柜|抽屉|左侧|右侧/u.test(from) : !from.includes(to))return false
  // A later visible shot cannot jump straight to holding a stored object.
  return actionClauses(block).some(({text})=>aliases.some(n=>text.includes(n)) && pickup.test(text) &&
    (to.includes('待核')?!/口袋|衣袋|挎包|背包|箱|盒|柜|抽屉/u.test(text):!text.includes('从')||text.includes(to)))
}
