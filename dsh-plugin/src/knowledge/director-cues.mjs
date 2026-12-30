// Select from current shot facts, never the crew's instructions or example
// fields. This projection stays on the host; the provider sees only the advice.
const join=xs=>xs.filter(s=>typeof s==='string' && s.trim()).join('。')
const silent=new Set(['mute','silent','post','silent_for_dubbing'])
export function crewMethodFacts(project,shots){
  const source=project.shots||[]
  const index=new Map(source.map((s,i)=>[s.shot_id,i]))
  const tracks=new Map((project.audio_tracks||[]).map(t=>[t.shot_id,t]))
  return shots.map(shot=>{
    const id=shot.shot_id,i=index.get(id),previous=source[i-1],audio=tracks.get(id)
    const cast=shot.character_ids
    // A post-produced effect cannot release a native speaker's lip sync.
    // Missing routes (early planning) differ from an explicit 'none'.
    const speech=!!shot.dialogue?.trim?.()
    const enabled=![project.storyboard_meta?.audio_mode,audio?.mode].some(m=>silent.has(m))
    const nativeSpeech=enabled && audio?.mode!=='ambience' && !silent.has(audio?.speechRoute) && audio?.speechRoute!=='none'
    const nativeSfx=enabled && !silent.has(audio?.sfxRoute) && audio?.sfxRoute!=='none'
    // Speaker attribution is still relevant with no native effect. Only
    // the question of which source dominates requires both sound routes.
    const native=speech?nativeSpeech:nativeSfx
    const sync=speech && shot.dialogue_mode!=='voice_over' && nativeSpeech
    const cross=!!(previous?.scene_id && shot.scene_id && previous.scene_id!==shot.scene_id)
    // Only the previous shot's fixed cut constrains this choice. Its camera
    // notes and the source sequence are not actions in the new shot.
    const fixedCut=cross && pureCut.test(join([previous.camera,previous.edit_cue]))
    const cue=join([shot.action,shot.camera,shot.shot_size_intent,shot.edit_cue,shot.info_change,shot.sound_design,audio?.sfx,
      shot.dialogue_mode==='voice_over' && speech?'画外音':''])
    // The director may register the listener's beat separately from action.
    // Never let those notes supply a camera choice or boost unrelated cards.
    const reaction=join([shot.reaction])
    const reactionBeat=visibleBeat(reaction)
    const protectCut=pending.test(join([reaction,shot.prop_handoff])) || fixedSize.test(reaction)
    return {id,cue,action:join([shot.action]),reactionBeat,protectCut,cast:Array.isArray(cast)?new Set(cast.filter(Boolean)).size:undefined,
      native,nativeSfx,speech,sync,cross,fixedCut,prior:cross?previous.action:undefined}
  })
}

const empty=/空镜(?:头)?|无人入画|无人物|没有人物|画面无人/u
const blockedGaze=/隐藏|保密|不(?:能|可|要)?(?:暴露|透露|揭示|交代)|故意回避|避开视线|装作没看见|身份未揭|(?:方位|位置)已(?:经)?(?:交代|明确)|故意不看|假装没看见|画外音/u
const pending=/交接(?:还|尚)?未(?:完|结束|稳)|未接稳|没接稳|正在(?:交接|递交)|尚未松手|递到一半|未松手/u
const fixedSize=/口型镜|(?:不|禁止|不要|不可|不能|不得|无需|不宜)(?:再|缓缓|切|做|加|用)?(?:特写|推近|切近)|一镜到底/u
function visibleBeat(value){
  // A heading, negative direction or another shot is not a visible reaction.
  return value.split(/[。！？；;\n]/u).some(sentence=>{
    if(/(?:上|前|下)(?:一)?镜|假如|如果|若|假设|示例|模板|画外反应/u.test(sentence))return false
    return sentence.split(/[，,]/u).some(part=>
      !/(?:不(?!由|禁)|无|未|没(?!想到)|禁止|避免|切勿|别|尚待|准备|打算).{0,8}(?:停笔|停住|听完|收住|愣住|反应)/u.test(part) &&
      /停笔|停住|听完|收住|愣住|作出反应|做出反应/u.test(part))
  })
}
const pureCut=/黑场|黑屏|纯(?:技术|时间)|仅(?:作|为|交代)?(?:时间|跳时)|直接跳到次日|指定硬切/u
const physical=/说话人|发言人|对白归属|台词归属|是否(?:交接|转手|收下|接过)|物件归属|持有者|持有人|时序矛盾|事件先后|物件去向|交接不明/u
const sound=/雨声|雷声|风声|脚步声|环境声|底噪|现场声|铃声|音效|门锁响|敲门声|前景声/u
const compete=/遮蔽|盖住|盖过|听不清|听觉主次|声音主次|压过|声响抢|声音抢|抢对白/u
const clearSpeech=/(?:没(?:有)?|并未|不会|没有再|未)(?:盖住|盖过|遮蔽|压过)|对白清晰|台词清晰/u
const switches=/句后|话音刚落|话音落下|说完后|对白结束|停句/u
const criteria={
  'shot-group-orientation':(s,f)=>{
    const group=f.cast==null?/三人|四人|多人|群戏|第三人/u.test(s):f.cast>=3
    return group && /插话|插嘴|突然开口|接过话|新发言者|新说话人/u.test(s) && !blockedGaze.test(s) && !empty.test(s) &&
      !/(?:没(?:有)?人?|无人|没有谁|谁也没|未|并未|无须|禁止|不能|不得)(?:再|突然)?(?:插话|插嘴|开口)/u.test(s)
  },
  'shot-closeup-timing':(s,f)=>!f.sync && !f.protectCut && f.cast!==0 && !empty.test(s) && !pending.test(s) && !fixedSize.test(s) &&
    /特写|切近|推近/u.test(s) && (f.reactionBeat || visibleBeat(f.action??s) ||
      (f.action==null && /时机不明|切近损失|变化不清/u.test(s))),
  'shot-audio-priority':(s,f)=>f.native!==false && f.nativeSfx!==false && !/静默|静音|无声段|后配|无对白|没有对白/u.test(s) &&
    (f.speech??/对白|台词|关键一句|说话|话音/u.test(s)) && sound.test(s) && !clearSpeech.test(s) && (compete.test(s)||switches.test(s)),
  'shot-scene-focus':(s,f)=>!f.fixedCut && (f.cross??/换场|下一场|转场|跨场/u.test(s)) &&
    !!s.trim() && !pureCut.test(s+' '+(f.prior||'')) && (/视点|悬念|未解|尚未揭示|关注对象|承接谁/u.test(s) ||
      (/留下|未拆|未开|等候|等着|迟疑/u.test(f.prior||'') && /接过|拆开|封口|望向|等候|迟疑/u.test(s))),
  'story-interpretation':s=>!physical.test(s) && !/动机明确|不留白|并非留白|原文明示动机/u.test(s) &&
    (/(?:动机|心意|心理|用意|心思|情意|为何|缘由)[^。！？]{0,14}(?:不明|留白|不详|未知|不确定|未交代|多种|两种|难辨|未明)|不知(?:其|他|她)?(?:为何|用意|心意)/u.test(s) ||
      /(?:或是|究竟是)[^。！？]{1,24}(?:或是|还是)/u.test(s) && /留恋|自尊|心疼|生气|愧疚|害怕|担心|不舍|动机|用意|好意|心意/u.test(s))
}
const clean=text=>String(text||'').replace(/(?:模板字段|示例字段|通用字段)[：:][^。\n]*/gu,'')
  .replace(/(?:无|无需|没有|不涉及)(?:人物)?(?:视线|轴线|跨轴|反打)(?:变化|要求)?(?=[，、。\s]|$)/gu,'')
const clipId=/^CLIP_\d{3,6}$/u
// A batch may contain several unrelated defects. Structured targets take
// precedence over a neighbour named in the explanation. Never guess which
// shot owns an ambiguous multi-ID note or attach it to the whole batch.
function repairByShot(problem){
  if(!problem)return
  let data=problem
  try{data=JSON.parse(problem)}catch{ /* free text from the current repair */ }
  const notes=new Map()
  let scoped=false
  function add(ids,note){
    scoped=true
    for(const id of ids)if(typeof id==='string' && clipId.test(id)){
      if(!notes.has(id))notes.set(id,[])
      notes.get(id).push(note)
    }
  }
  function visit(item,depth=0){
    if(depth>8){scoped=true;return}
    if(typeof item==='string'){
      for(const line of item.split(/[；;\n]/u)){
        const refs=new Set(line.match(/CLIP_[A-Za-z0-9_]+/gu))
        if(refs.size)add(refs.size===1?refs:[],line)
      }
    }else if(Array.isArray(item)){
      for(const child of item)visit(child,depth+1)
    }else if(item && typeof item==='object'){
      if(Object.hasOwn(item,'shot_id') || Object.hasOwn(item,'shot_ids')){
        const ids=Object.hasOwn(item,'shot_id')?[item.shot_id]:item.shot_ids
        add(Array.isArray(ids)?ids:[],JSON.stringify(item))
      }else for(const child of Object.values(item))visit(child,depth+1)
    }
  }
  visit(data)
  return scoped?new Map([...notes].map(([id,lines])=>[id,lines.join('。')])):undefined
}

export function methodSignals(query,problem,options={}){
  const facts=options.facts
  const rows=facts??[{cue:query}]
  const repairs=facts && repairByShot(problem)
  const contexts=rows.map(f=>({...f,cue:clean(f.cue).slice(0,12000),issue:repairs?repairs.get(f.id):problem}))
  const text=contexts.map(r=>r.cue).join('\n')
  const selected=new Map()
  for(const [id,applies] of Object.entries(criteria)){
    // An unnumbered comment in a multi-shot batch cannot locate a shot.
    // Narrative ambiguity may still apply to the story as a whole.
    if(problem && !repairs && rows.length>1 && id.startsWith('shot-'))continue
    // A repair must name the relevant problem. Story evidence on its own
    // must never turn a timeout or unrelated defect into writing advice.
    const matching=contexts.filter(f=>(!problem || f.issue && repairTopics[id].test(f.issue)) &&
      applies(join([f.cue,f.issue]),f))
    if(!matching.length)continue
    if(matching.length!==contexts.length && matching.some(f=>!clipId.test(f.id)))continue
    selected.set(id,matching.flatMap(f=>clipId.test(f.id)?[f.id]:[]))
  }
  const noCast=contexts.length>0 && contexts.every(f=>f.cast===0 || empty.test(f.cue))
  const noSound=contexts.length>0 && contexts.every(f=>f.native===false || /静音|后配|静默|无声段/u.test(f.cue))
  const noSpeech=contexts.length>0 && contexts.every(f=>f.speech===false)
  const allowed=card=>{
    if(card.roles && options.role && !card.roles.includes(options.role))return false
    if(Object.hasOwn(criteria,card.id))return selected.has(card.id)
    if(card.id==='shot-axis-continuity' && noCast && !/运动方向|车辆|车流|行驶|物体运动/u.test(text))return false
    if(card.id==='shot-voice-window' && noSpeech && !problem)return false
    if(['shot-audio-source-layer','prompt-diegetic-audio-map','prompt-audio-layer-separation'].includes(card.id) &&
       (['05','07','08','09','10'].includes(options.role) || noSound && !problem))return false
    return true
  }
  return {text,selected,allowed}
}
const repairTopics={
  'shot-group-orientation':/插话|插嘴|发言者|新说话人|群戏方位|说话者方位/u,
  'shot-closeup-timing':/特写|切近|推近/u,
  'shot-audio-priority':compete,
  'shot-scene-focus':/换场|转场|跨场|视点|关注对象|场间悬念/u,
  'story-interpretation':/动机|心理|心意|留白|多义|解读/u
}
