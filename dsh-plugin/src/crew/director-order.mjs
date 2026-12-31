// Only compare unambiguous, unique cues from the unchanged production plan.
// Do not create an extra physical action or infer the intent of a speaker.
function once(text,cue){
  if(!cue || typeof text!=='string' || !text.includes(cue))return -1
  return text.indexOf(cue)===text.lastIndexOf(cue)?text.indexOf(cue):-1
}
function reactionOrder(shot,reaction,timeline){
  const start=shot.staging.speech?.startSec
  const speaker=shot.dialogue_speaker
  if(!Number.isFinite(start) || shot.dialogue_ids?.length!==1 || !speaker || !reaction)return
  for(const {cue,endSec} of timeline){
    if(!Number.isFinite(endSec) || endSec>start || typeof cue!=='string' || cue.length<2 ||
       once(shot.action,cue)<0 || once(reaction,cue)<0)continue
    const lead=reaction.slice(0,reaction.indexOf(cue)).split(/[；。;！!？?]/u).at(-1)
    if(/未|不|无|没有|切后|前镜|上句|上镜|避免|禁止|并非|假如|如果|等待|准备|打算|不要/u.test(lead))continue
    const match=lead.match(/(?:在|^)([^，,、在]{0,10}?)(?:开口|说完(?:这句)?|听完(?:这句)?)(?:之|以)?后[，,]?(?:才|再|便|就|随即)?$/u)
    if(!match)continue
    const who=match[1].replace(/的?画外音$/u,'')
    if(who && who!==speaker && !(who.length>=2 && speaker.endsWith(who)))continue
    return '预排“'+cue+'”在'+endSec+'秒已完成，本镜发声自'+start+'秒才开始。reaction 不得写成发声之后才做该动作。保留发声后的其他反应、原动作与预排时码。'
  }
}

const normalized=text=>String(text||'').replace(/[了的]/gu,'')
function expressionOrder(shot,action,timeline){
  if(timeline.length!==2 || shot.dialogue_ids?.length || shot.character_ids?.length!==1)return
  const [first,last]=timeline
  if(!(first.endSec<=last.startSec) || !first.cue || !last.cue)return
  const a=normalized(first.cue),b=normalized(last.cue),src=normalized(shot.action),dst=normalized(action)
  const i=once(src,a),j=once(src,b),p=once(dst,a),q=once(dst,b)
  if(i<0 || j<=i || p<0 || q<=p || a.length<2 || b.length<2)return
  const middle=src.slice(i+a.length,j)
  if(!/[，；。][^；。]{0,18}笑[。；]/u.test(middle) || /不|未|没|同时|边|之前|之后|一面/u.test(middle))return
  const smile=once(dst,'笑')
  if(smile<=q || !/[；。]/u.test(dst.slice(q,smile)) ||
      /已经|早已|此前|先前|仍|继续|延续|保持|依旧|之前|同时|未|不|没有/u.test(dst.slice(q,smile)))return
  return '原文在“'+first.cue+'”与“'+last.cue+'”之间已有表情变化。action 须按原句写清视线与笑意在后一动作前已出现，可持续到镜尾。将表情放在既定动作段内，不新增独立动作或改动时码。'
}
// A location-only insert may establish a place. The plan's synopsis alone
// cannot tell the audience that a transaction failed. Require agreement on
// the missing transaction and an explicit absence of picture/sound cues.
function emptySceneClaims(shot,row,timeline){
  if(timeline.length || shot.dialogue_mode!=='none' || shot.dialogue ||
      ![shot.character_ids,shot.prop_ids,shot.dialogue_ids].every(a=>Array.isArray(a)&&!a.length))return []
  if(!/空场|空镜/u.test(row.action) || !/(?:只|仅)(?:交代|呈现|展示|建立)[^，。；]{0,12}(?:空间|地点|环境)/u.test(row.camera) ||
     !/环境声/u.test(row.sound_design) || !/(?:无|没有)对白/u.test(row.sound_design) ||
     /字幕|题字|特写|旁白|字卡|文字|告示|可读|广播|人声|画外音|电话|播报|喊声|口述/u.test([row.action,row.camera,row.sound_design,row.sfx].join(' ')))return []
  const missing=String(shot.action||'').match(/(?:未|没有)(?:能|曾)?(?:送达|送到|送|交付|交货|上交|交还|还款|偿还|付款|支付|归还|发货|签收|收到)(?=[，。；、\s]|$)/u)
  if(!missing)return []
  const issues=[]
  for(const field of ['info_change','goal','narrative_purpose']){
    const claim=String(row[field]||'').split(/[。；]/u)[0]
    if(!claim.includes(missing[0]) || !/^(?:揭示|呈现|说明|交代|明确|让观众|观众|以.{1,32}的事实)/u.test(claim) ||
        /前镜|后镜|下(?:一)?镜|后续|此前|稍后|尚不|并不|无法|不能|未能|不(?:会|在|直接|让)|待|不明|悬念|铺垫|疑问|是否|[?？]/u.test(claim))continue
    issues.push([field,'空镜仅交代空间，不能把预排中的交易结果当成观众已获知的信息。核对本镜实际可见、可听依据与后镜揭示时点。不得补造道具、字幕、旁白或新动作。必要事实全片没有承载时退回上游。'])
  }
  return issues
}

export function directorOrder(shot,row){
  const timeline=shot.staging?.timeline
  if(!Array.isArray(timeline) || timeline.some(t=>!t))return []
  return [...emptySceneClaims(shot,row,timeline),['reaction',reactionOrder(shot,row.reaction,timeline)],['action',expressionOrder(shot,row.action,timeline)]].filter(([,error])=>error)
}

// The opening image is sampled at t=0. Visibility of the lips is not
// articulation. Neither a later acting note nor a light requirement is a pose.
// Check only an immediate self-negation, not a later action, a quoted
// direction or the distinction between reaching and touching.
export function supportPolarity(prompt,negative){
  if(typeof prompt!=='string'||typeof negative!=='string')return ''
  const terms=s=>s.replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"/gu,'').split(/[，,。；;！!?？\n]/u)
  const missing=terms(prompt).some(s=>!/(?:避免|禁止|不要|后续|随后|并非|不能)/u.test(s) &&
    /(?:尚未|还未|还没有|未曾)(?:开始|建立|形成|发生)?(?:搀扶|托扶|搀扶接触|托扶接触)/u.test(s))
  const loss=terms(negative).some(s=>!/(?:随后|之后|行进中|后续|不失去|未失去)/u.test(s) &&
    /(?:失去|脱离|中断|丢失)(?:了)?(?:托扶|搀扶)接触/u.test(s))
  return missing && loss?'起幅写尚未建立扶持，负面词却禁止失去已建立的扶持。先核实起姿，若尚未接触，移除与后续状态有关的失去接触禁项，保留其他排除项；若本就已经接触则应按上游核实正面词。':''
}

export function openingPoseError(prompt){
  if(typeof prompt!=='string')return ''
  const clauses=prompt.replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"/gu,'').split(/[，,。；;！!?？\n]/u)
  for(const line of clauses){
    if(/禁止|不要|避免|不能|并非|尚未.*的|准备|将要|即将|将(?:伸|抬|举|放)|待(?:伸|抬|举|放)/u.test(line))continue
    const m=/(伸出|抬起|举起|放下)的(空手|左手|右手|双手|手臂|手|胳膊|头)(?:尚未|还没(?:有)?|并未)\1(?=$|[、：:])/u.exec(line.trim())
    if(m)return '同一肢体的起姿自相矛盾“'+m[0]+'”。按本镜已审起姿核实，去掉与实际状态冲突的定语或否定，保留原有左右、持物和支撑关系，不提前画动作结果。'
  }
  return ''
}

export function openingSpeechError(shot,prompt){
  const speech=shot?.staging?.speech
  if(shot?.dialogue_mode!=='on_screen' || shot.dialogue_ids?.length!==1 ||
    !Number.isFinite(speech?.startSec) || speech.startSec<=0 ||
    !Number.isFinite(speech.endSec) || speech.endSec<=speech.startSec || typeof prompt!=='string')return ''
  const clauses=prompt.replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"/gu,'').split(/(?<=[。；;\n])|[，,]/u)
  const early=clauses.some((raw,index)=>{
    const c=raw.trim().replace(/[。；;]$/u,"")
    if(/禁止|勿|不|无|未|避免|准备|尚待|等到|随后|之后|后续|届时|全镜|光影|阴影|对焦|可见性|清晰度|从[\d.]+秒/u.test(c))return false
    // A positive pose at frame zero is distinct from clear lip visibility,
    // a preparatory breath, or an instruction for a later speaking beat.
    if(/^(?:(?:起幅|首帧|开镜)(?:时|中)?[：:]?)?(?:[\p{Script=Han}]{1,6}的?)?(?:嘴部|嘴唇|双唇|唇部)(?:已|正|正在)?(?:呈现?|做出|保持)(?:自然|明显|清晰)?(?:的)?(?:说话|发声|发音)(?:的)?口型$/u.test(c)){
      const prior=clauses[index-1]?.trim()||''
      if(!/^(?:起幅|首帧|开镜)/u.test(c) && /(?:随后|此后|接下来|说话时|台词开始(?:时|后)|对白开始(?:时|后)|开口(?:时|后)|发声(?:时|后)|[0-9.]+秒(?:后|起|时))$/u.test(prior))return false
      return !/说话时|发声时|发音时|开口时|后来|时才|时再|再让|才让|可让|若|禁止|不能/u.test(c)
    }
    return /^(?:起幅(?:时)?|首帧(?:中)?|画面(?:中)?)?(?:已经?|正在)?(?:呈现|表现|画出|做出|显示)(?:对白|台词|发声)(?:刚)?开始时的?(?:说话|发声)?口型[。.]?$/u.test(c) ||
      /^(?:首帧|起幅)(?:时|中)?[\p{Script=Han}]{0,8}(?:已经|正在|正|已)(?:开口说话|开口发声|做出说话口型|说出第一字)$/u.test(c)
  })
  return early?'起幅关键帧为镜内0秒，画内发声从'+speech.startSec+'秒才开始。起幅只表现发声前的自然姿态，保持嘴部可见，不能提前画发音口型。保留姿势、摄影与光影原文。':''
}
