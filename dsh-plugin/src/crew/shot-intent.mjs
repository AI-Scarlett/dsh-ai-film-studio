// The original plan owns the beats. A batch can be a sparse repair and
// history can contain an older take of a shot currently being redesigned.
const list=v=>Array.isArray(v)?v:[]
const id=s=>s?.shot_id||s?.id
const text=s=>typeof s==='string'?s.trim():''
const size=/^(?:大远景|远景|大全景|全景|中全景|中远景|中景|中近景|近景|大近景|特写|大特写|极特写)$/u
const jump=/数日后|多年后|次日|翌日|几天后|第二天|过了些时日|闪回|转场|换景/u
const elsewhere=/(?:上|前|后|下)(?:一)?(?:镜|片|场)|邻镜|稍后才|随后将|示例|模板|假如|如果|或许|也许|可能|打算|计划|准备|想象|假设|等待|等到|[？?]/u
const rules=[
  ['暂隐',/尚未揭示|暂不(?:展示|揭示|露出|显示|入画)|暂时不(?:展示|揭示|露出|显示|入画)|仍被遮住|尚未露出|背面朝上|正面朝下|仍在画外/u],
  ['显现',/(?:这才|才|终于|逐渐|缓缓|首次|慢慢)?(?:露出|显出|显现|映入眼帘|浮现|进入画面|看清|揭开|翻到正面)/u],
  ['视线',/目光(?:移向|转向|落在|停在|投向)|视线(?:转向|落在|移向|停在)|看向|望向|望着|盯着|凝视|回望|对视/u],
  ['听觉',/听(?:见|到|完)|话音(?:刚落|落下)|闻声/u],
  ['反应',/一怔|怔住|愣住|停笔|手一顿|停下手中的动作|抬眼|回头|笑意(?:消失|收住|凝住)/u],
  ['交接',/递给|递向|接稳|接过|递出|交到|放入|接住|松开手/u],
  ['声响',/敲门声|脚步声|响起|门铃响|电话响|铃声/u]
]

// A dialogue line or a multi-part script_anchor may name an object that
// cannot yet be seen. Never project it into the local camera evidence.
function evidence(shot){
  const empty=Array.isArray(shot.character_ids) && !shot.character_ids.length
  const cues=[],seen=new Set()
  const action=text(shot.action).replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"|‘[^’]*’/gu,'。')
  const dialogue=text(shot.dialogue).replace(/[。！？!?]$/u,'')
  for(const sentence of action.split(/[。！；;\n]/u)){
    if(elsewhere.test(sentence) || /[「」“”『』"‘’]/u.test(sentence))continue
    for(const part of sentence.split(/[，,]/u)){
      const phrase=part.trim()
      if(!phrase || phrase.length>32 || dialogue.includes(phrase) || dialogue && phrase.includes(dialogue))continue
      const matches=[]
      for(const [kind,pattern] of rules){
        if(seen.has(kind) || empty && ['视线','反应','交接','听觉'].includes(kind))continue
        const hit=pattern.exec(phrase)
        if(!hit || /不|未|没|无须|无声|禁止|避免|勿|并非|别再|尚待|拒绝|之前|以前|假装|装作|差点/u.test(phrase.slice(0,hit.index)))continue
        if(kind==='显现' && /露出(?:了)?(?:笑|微笑|苦笑|神情|表情|惊|疑|喜|怒)/u.test(phrase))continue
        matches.push([hit.index,kind])
        seen.add(kind)
      }
      if(matches.length)cues.push([matches.sort((a,b)=>a[0]-b[0]).map(m=>m[1]).join('、'),phrase])
      if(cues.length===4)return cues
    }
  }
  return cues
}

function uniqueRows(rows){
  const byId=new Map()
  for(const s of list(rows))if(id(s))byId.set(id(s),byId.has(id(s))?null:s)
  return byId
}

export function shotIntentFacts(batch,order=batch,history=[]){
  const selected=uniqueRows(batch),source=uniqueRows(order),prior=uniqueRows(history)
  const facts=[]
  for(const [i,s] of list(order).entries()){
    if(!s || !selected.get(id(s)) || !source.get(id(s)))continue
    const cues=evidence(s)
    if(!cues.length)continue
    const row={shot:id(s)}
    if(s.source_shot_id)row.source=s.source_shot_id
    if(Number.isSafeInteger(s.source_camera_note?.part))row.part=s.source_camera_note.part
    if(text(s.camera))row.camera='按本镜原文'
    row.cues=cues
    const rhythm=[]
    for(let j=i-1;j>=0 && j>=i-2;j--){
      const prev=order[j]
      if(!s.scene_id || prev?.scene_id!==s.scene_id || !source.get(id(prev)) ||
        jump.test(text(order[j+1].action)) || order[j+1].discontinuity_reason)break
      if(j===i-1)row.prev=id(prev)
      // Do not reuse a superseded take, bridge a gap or project a
      // neighbouring camera description containing a later reveal.
      const old=prior.get(id(prev))
      if(selected.has(id(prev)) || !old || old.scene_id && old.scene_id!==s.scene_id ||
        !size.test(text(old.shot_size_intent)))break
      rhythm.unshift([id(prev),text(old.shot_size_intent)])
    }
    if(rhythm.length)row.rhythm=rhythm
    facts.push(row)
  }
  return facts
}

export function shotIntentBrief(batch,order,history){
  const rows=shotIntentFacts(batch,order,history)
  if(!rows.length)return ''
  const signals=new Set(rows.flatMap(r=>r.cues.flatMap(([tags])=>tags.split('、'))))
  const has=(...tags)=>tags.some(t=>signals.has(t))
  return '\n【导演参考，非验收条件】shot 为本镜，source 为原镜，cues 为检索标签和本镜 action 原句片段。原稿明确指定的画面、声画顺序和预排优先。'+
    JSON.stringify(rows)+
    ' 在 narrative_purpose 说明此刻观众要看清什么。'+
    (rows.some(r=>r.prev)?' 对照同场 prev，已有镜界为何转移或延续注意？用新增可见信息或动作落点解释换镜动机。':'')+
    (has('视线')?' 在 audience_focus 区分人物朝哪看和观众能看到什么。视线不等于主观镜头。':'')+
    (has('反应','声响','听觉')?' 核对反应镜内已有的声画触发和反应先后。仅听到声音不代表声源入画。':'')+
    (has('暂隐','显现')?' 在 info_change 核对何时可见。原稿延迟揭示时，起幅和背景也不泄底。原稿先展示则不倒置。':'')+
    (has('交接')?' 交接保留接触点与落手，不因取景裁掉结果。':'')+
    (rows.some(r=>r.rhythm)?' rhythm 为同场已交景别。':'')+
    (rows.some(r=>r.prev)?' 比较维持或改变景别能读到什么，无须机械交替。':'')+
    ' 不增补反应、象征、特写或切镜，不因未采纳建议退回。'
}
