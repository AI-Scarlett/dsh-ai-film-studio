import {captionMs} from './planner.mjs'
import {referenceLabel} from '../reference-manifest.mjs'
import {renderPromptPackMarkdown} from '../exporters/prompt-pack-markdown.mjs'
import {maskSchedule} from './mask-schedule.mjs'
import {prepareCopies} from '../exporters/copy-prompt.mjs'
import {videoSlots} from './attachment-plan.mjs'
import {productionTables} from './production-tables.mjs'
import {speechWindow} from './speech-clock.mjs'

const list = value => Array.isArray(value) ? value : []
const inline = value => String(value ?? '').replace(/[\r\n]+/gu,' ').replaceAll('`','′').replaceAll('<','‹').replaceAll('>','›')
const clock = sec => {
  const ms=Math.round(sec*1000)
  return `${String(Math.floor(ms/60000)).padStart(2,'0')}:${String(Math.floor(ms/1000)%60).padStart(2,'0')}${ms%1000?'.'+String(ms%1000).padStart(3,'0'):''}`
}
const ratio = ({covered,total}={})=>`${covered ?? '待核'}/${total ?? '待核'}`
const join = values=>values.filter(Boolean).map(inline).join(' ｜ ')
const route = key=>({native:'原生',post:'后期',none:'无'})[key] || '待核'
const sections = new Map([['character','characters'],['scene','scenes'],['prop','props']])
const kindName = {character:'人物',scene:'场景',prop:'道具',detail:'局部',variant:'状态变体',layout:'站位合成图',keyframe:'关键帧'}

// The manifest follows the actual rendered reference slots, not the full asset
// inventory. Do not create upload references for optional or t2v assets.
function manifest(c) {
  if (c.modality==='t2v') return []
  const frames=['i2v','start_end'].includes(c.modality)
  const rows=videoSlots(c)
  return rows.map((ref,i)=>{
    const label=frames ? (c.dialect?.lang==='en' ? (i===0?'@（start frame still）':'@（end frame still）') : (i===0?'@（首帧静帧）':'@（尾帧静帧）')) :
      [ref.subject && c.dialect?.multiline ? `<Subject ${ref.subject}>` : '',ref.slot].filter(Boolean).join(' / ')
    return {id:ref.id,label:referenceLabel({...ref,slot:label})}
  })
}

function visualAssets(result,used,aspect) {
  const assets={characters:[],scenes:[],props:[]}, images=[], ledger=[]
  let missingEn=0, masters=0, optional=0
  for (const a of result.assets) {
    const ids=used.get(a.id) || []
    const main=a.usage==='master' || (!a.usage && sections.has(a.kind))
    const required=ids.length || a.required || a.usage==='required'
    if(main) masters++
    if(!required && !main) optional++
    const purpose=[main?'主资产':kindName[a.kind] || '衍生',ids.length?'实际挂图':required?'制作依赖':main?'未直接挂图':'可选',a.evidence==='plan'?'计划变体':''].filter(Boolean).join(' · ')
    const name=`${inline(a.name)}（${purpose}）`
    const prompt_zh=a.prompt_zh || a.prompt || a.text || '', prompt_en=a.prompt_en || ''
    if(!prompt_en.trim()) missingEn++
    const sourceIds=[...new Set([a.parentId,...list(a.componentIds)].filter(Boolean))]
    const section=sections.get(a.kind)
    const info={id:inline(a.id),name,prompt_zh,prompt_en,anchors:list(a.anchors).map(inline)}
    if(main && section) assets[section].push(info)
    // Do not repeat all master prompts in the appendix. Reserve it for image
    // variants and composite tasks, noting the exact sources even if optional.
    if(!main || !section) images.push({...info,name:`${info.id} · ${name}`,kind:'keyframe',mode:'asset',
      target_model:inline(result.options.image_model || '通用'),aspect_ratio:aspect,
      source_asset_ids:sourceIds.map(id=>'@'+inline(id)),shot_ids:ids.length ? ids : list(a.clipIds),
      negative_prompt:inline(a.negative_prompt),negative_prompt_en:inline(a.negative_prompt_en)})
    ledger.push(`- ${info.id} · ${name} → ${ids.join(' / ') || '未直接挂入视频'}${sourceIds.length?' ｜ 来源：'+sourceIds.map(inline).join('、'):''}${!prompt_en?' ｜ 英文待补全':''}${main && a.negative_prompt?' ｜ 负面词：'+inline(a.negative_prompt):''}`)
  }
  return {assets,images,ledger,missingEn,masters,optional}
}

function soundtrack(result) {
  const voices=list(result.voices).map(v=>({voice_id:inline(v.id),speaker:inline(v.name),
    prompt:join([v.timbre || '音色待锁定',v.accent,v.rate,v.direction])}))
  const foley=[],ambience=[],music=[]
  const times=list(result.musicTimeline)
  for(const t of list(result.tracks)) {
    const shot_id=t.clipId
    // Native cues are already in the reviewed payload. Post dialogue is a
    // machine-readable per-shot job; never send a second dub task for it.
    if(t.sfx && t.sfxRoute==='post') foley.push({shot_id,direction:'后期音效',prompt:t.sfx})
    if(t.music && t.musicRoute==='post' && !times.length) music.push({shot_id,direction:'后期配乐',prompt:t.music})
  }
  if(result.source.sfxBrief) ambience.push({direction:'原稿声音要求，具体分轨见逐片记录',prompt:result.source.sfxBrief})
  for(const m of times) music.push({direction:`${clock(m.startSec)}–${clock(m.endSec)}${m.estimated?'（估计）':''} · ${route(m.route)}`,prompt:m.music})
  return {voices,dialogues:[],foley,ambience,music}
}

// A searchable production index, not another copy of the camera, performance
// or prose supplied to the vendor. The source plan retains the full shot IR.
function archiveRow(c) {
  const d=c.shotIR?.director || {}, spatial=c.spatial || {}
  const metadata=[['触发',d.trigger],['目标',d.goal],['作用',d.narrative_purpose],['信息变化',d.info_change]]
  const intent=metadata.filter(([,v])=>typeof v==='string' && v.trim() && !c.prompt?.includes(v.trim())).map(([key,v])=>`${key}：${v}`)
  const evidence=Object.values(c.evidence || {}).flatMap(rows=>list(rows).map(v=>v.version)).filter(Boolean)
  const stamp=c.review?.prompt_fingerprint || c.fingerprint
  const comparison=list(c.review?.context_compared).map(x=>x?.shot_id || x?.id || x).join('/')
  const tickets=list(c.review?.rework_tasks).map(t=>t?.rework_id).filter(Boolean).join('/')
  const review=c.reviewState?`12号 ${c.reviewState}；对照 ${comparison || '无'}`:spatial.review
  return `- ${join([c.id,c.draftState,c.sourceKind==='plan_fallback'?'计划备稿':c.sourceKind==='crew'?'岗位编译':'',c.finalApplied && '成文已采用',...intent,[...new Set(evidence)].join('/'),review,tickets,stamp && `正文核对码 ${stamp}`])}`
}

// Record a narrower synced effect without dropping the director's
// proposal from the independent reader's evidence.
export function foleyChoice(c){
  const d=c.shotIR?.director,a=c.audio
  if(d?.shot_id!==c.id || !d?.shot_id || a?.sfxRoute!=='native' || typeof d.sfx!=='string' ||
    typeof d.sound_design!=='string' || /禁止|不保留|无需|必须|不得|仅限|取消|假如|“|”/u.test(d.sound_design))return ''
  const effect=d.sfx.match(/^(?:轻微|细微)?([\p{Script=Han}]{2,6})摩擦声(?=[，。]|$)/u)?.[1]
  if(!effect || !a.sfx?.includes(effect+'摩擦声') || !c.prompt?.includes(effect+'摩擦声'))return ''
  const other=d.sound_design.match(new RegExp(effect+'(?:与|和)([\\p{Script=Han}]{2,6})摩擦声','u'))?.[1]
  if(!other || a.sfx.includes(other) || c.prompt.includes(other))return ''
  return '- 拟音取舍｜'+inline(c.id)+' 按导演逐镜 sfx 和实际投喂正文采用'+effect+'摩擦声。声音设计中另提的'+other+'摩擦声不纳入本镜，不据此增设物件。'
}

// Explicit source quotes live on the edit timeline, never in a voice
// track or an image prompt. Use integer milliseconds to avoid overlaps.
// A director may follow a crowd cue with a separate sentence about
// on-stage continuity. Only a single uncontradicted audience cue counts.
function crowdDirection(action){
  const [lead,...rest]=String(action??'').trim().split(/[。；;]/u)
  if(rest.some(part=>/起立|鼓掌|掌声|站起|坐下|拍手|喝彩/u.test(part) ||
      /观众|听众/u.test(part) && !/^(?:观众|听众)(?:始终|仍)?(?:在|位于)?画外$/u.test(part)))return ''
  return lead
}
// A single closing card quoting the penultimate action belongs to
// its timed beat when the final shot only carries that sound forward.
function closingBeat(clips,text,length,cursor){
  const a=clips.at(-2),b=clips.at(-1)
  const raw=c=>crowdDirection(c?.shotIR?.director?.action??c?.action)
  const actual=raw(a),match=/^台下(?:约?[\d一二三四五六七八九十百千万两]+[名位]?)?(观众|听众)起立鼓掌$/u.exec(actual)
  if(!match || text.replace(/。$/u,'')!==actual || !/^画外(?:观众|听众)的?掌声(?:传上舞台|传来|延续|持续)$/u.test(raw(b)) ||
    !raw(b).includes(match[1]) || b.staging?.timeline?.length || a.endSec!==b.startSec || !a.staging || a.staging.timeline?.length!==1)return
  const [beat]=a.staging.timeline
  if(beat?.kind!=='posture' || beat.cue!=='起立' || !(beat.startSec>=0 && beat.endSec>beat.startSec))return
  const t=Math.round((a.startSec+beat.startSec)*1000)
  if(t>=cursor && t+length<=Math.round(a.endSec*1000))return t
}

function captionWindows(cards,clips){
  if(!cards?.length)return []
  const end=Math.round(clips.at(-1)?.endSec*1000)
  const lengths=cards.map(captionMs)
  const sum=xs=>xs.reduce((a,b)=>a+b,0)
  if(!Number.isSafeInteger(end) || end<sum(lengths) || clips[0]?.startSec!==0)return null
  let cursor=0,closing=false
  return cards.map(({at,text},i)=>{
    if(at==='closing' && !closing){
      closing=true
      const timed=i===cards.length-1?closingBeat(clips,text,lengths[i],cursor):undefined
      cursor=timed??end-sum(lengths.slice(i))
    }
    const from=cursor
    cursor+=lengths[i]
    const ids=clips.filter(c=>Math.round(c.endSec*1000)>from && Math.round(c.startSec*1000)<cursor).map(c=>c.id)
    return {ids,from:from/1000,to:cursor/1000,text}
  })
}

const captionLine=({ids,from,to,text})=>'- 原文字幕｜'+ids.join('/')+' ｜ '+from+'–'+to+' 秒 ｜ 仅后期叠字，禁止朗读，避让动作与人物 ｜ '+text
export function contextTrack(cards,clips){
  return captionWindows(cards,clips)?.map(captionLine)??null
}

// A planned post track is visible to the crew but is never evidence of
// export. The final review still requires exact lines in the candidate.
export function plannedCaptions(cards,clips,role){
  if(!Array.isArray(cards) || !cards.length || !Array.isArray(clips) || !clips.length ||
    cards.some(c=>typeof c?.text!=='string' || !c.text.trim() || !['opening','closing'].includes(c.at)))return ''
  const plan=captionWindows(cards,clips)
  if(!plan || plan.some(c=>!c.ids.length || !c.ids.every(Boolean)))return ''
  // Schedule the complete track first. A background card occupies time,
  // but it is not an instruction to stage a past event or re-show a prop.
  const visual=role==='10' || role==='11'
  const visible=visual?plan.filter((_,i)=>cards[i].background!==true):plan
  const guide=visual?'【后期轨与画面分开】人物履历等背景字卡不参与镜内动作设计。保留其排时，字幕不写入画面，不作对白。物件以逐镜动作与道具状态为准，不从字幕有无推断取出、复现或持有。':''
  if(!visible.length)return guide
  return guide+'【后期字幕预排，尚未导出】[覆盖镜号,全片起秒,止秒,原文] '+
    JSON.stringify(visible.map(c=>[c.ids,c.from,c.to,c.text]))+
    '。逐条核对画外事实与传达时点，事件可先发生、后由片尾字幕交代。人数及画外动作不能仅靠声音确认。原文计划有据时不必为此新增观众入镜、口播或片内文字。字幕不替代应拍动作，若预排确有缺漏仍须退回。终审只认实际导出。'
}

// The final reviewer sees only the captions actually exported on this
// shot. Never use a request or an unscheduled card as delivery evidence.
export function reviewedCaptions(cards,candidate){
  const windows=captionWindows(cards,candidate.clips)
  const byShot=new Map()
  if(!windows?.length || candidate.issues?.some(i=>i.code==='caption_schedule'))return byShot
  // Verify cardinality as well as text. A Set would hide duplicate exports.
  const lines=candidate.markdown?.split('\n').filter(l=>l.startsWith('- 原文字幕｜'))
  if(lines?.length!==windows.length || candidate.contextTrack?.length!==windows.length ||
    !windows.every((w,i)=>w.ids.length && new Set(w.ids).size===w.ids.length &&
      captionLine(w)===candidate.contextTrack[i] && lines[i]===candidate.contextTrack[i]))return byShot
  for(const [i,{ids,from,to,text}] of windows.entries()){
    const shared=ids.length>1?{cue_id:'SUB_'+(i+1),covers:ids}:{}
    for(const id of ids){
      if(!byShot.has(id))byShot.set(id,[])
      byShot.get(id).push({from,to,text,...shared})
    }
  }
  return byShot
}

function evidence(result,visual,errors) {
  const {source,master,coverage,issues,clips,originalAudit}=result
  const polished=clips.filter(c=>c.polished && c.reviewHash).length
  const mismatches=new Set([...list(coverage.dialogues?.missing),...list(coverage.dialogues?.changed)])
  return [
    '## 审计与修复',
    `- 生产统筹：${inline(result.status)} ｜ 阻断 ${errors.length} ｜ 提醒 ${issues.length-errors.length} ｜ 修订指纹 ${inline(result.revision)}`,
    ...(result.mode==='auto' ? [
      '- 创作边界｜原稿未指定的站姿或坐姿、衣着细节、布景、光线、环境声、机位与表演细节均为可调整的制作提案。原稿中的人物关系、身份、数量、动作先后、声源和对白须保留。已登记参考槽不表示已生成或验收媒体。',
      ...clips.map(foleyChoice).filter(Boolean),
      ...(result.contextTrack||[]),
      '- 发声时长按实际发音字数与预排字速估算，标点不另计字。呼吸、停顿和尾音须试读。条件性剪辑建议未经批准不进入当前投喂方案。',
      `- 模型成文采用 ${clips.filter(c=>c.finalApplied).length}/${clips.length}；12号提交与本次正文匹配的通过意见 ${clips.filter(c=>c.reviewState==='model_reviewed').length}/${clips.length}。仅草稿核验，不替代人工审批。`,
      `- 片段待审 ${clips.filter(c=>c.draftState==='pending').length}；片段阻断 ${clips.filter(c=>c.draftState==='blocked').length}；借用导演或计划动作备稿 ${clips.filter(c=>c.sourceKind==='plan_fallback').length}。总片长包含待修复片段。`,
    ]:[`- 已记录单片 AI 成文及复审 ${polished}/${clips.length} ｜ 手工修改 ${clips.filter(c=>c.edited).length} 片。未记录的步骤不计为通过。`]),
    ...issues.map(i=>`- ${i.severity==='error'?'阻断':'提醒'} ${join([i.code,i.clipId,i.dialogueId,i.responsible_agent && `责任岗 ${i.responsible_agent}`,i.line && `L${i.line}`])}：${inline(i.message)}`),
    ...list(source.spokenChoices).map(d=>'- 草稿读法 '+d.id+' · '+inline(d.reason)+' · 原话 '+inline(d.original)),
    ...list(result.changes).map(d=>`- 已确认修订 ${d.id} · 第 ${d.line} 行：${inline(d.before)} → ${inline(d.after)}`),
    ...(originalAudit ? ['','### 旧包复核（与当前稿分开）',`- 原句匹配 ${ratio(originalAudit.coverage?.dialogues)} ｜ ${originalAudit.totalSec} 秒`,
      ...list(originalAudit.issues).map(i=>`- ${join([i.severity,i.code,i.clipId,i.dialogueId,i.message])}`)] : []),
    '', '### 执行实绩',
    ...list(result.spatialCalls).map(row=>`- 空间会审：${join([row.id,row.role,row.model,row.status])}（非正式岗位审批）`),
    ...list(result.handoffs).map(row=>`- 已保存项目（非本次调用）：${join([row.id,row.name,row.status,row.detail])}`),
    ...(result.execution?.length ? result.execution.map(row=>`- ${join([row.id,row.name,row.status,row.detail])}`) : ['- 无岗位执行记录，不能据此认定剧组已逐岗执行或审批。']),
    ...(result.mode==='auto' ? ['', '### 岗位来源与逐片复核依据',
      ...list(result.roleEvidence).flatMap(r=>[
        `- ${join([r.stamp,r.runId,r.status,r.summary,`交付核对码 ${r.hash}`])}`,
        ...list(r.sceneBlocks).map(s=>`  - ${join([s?.scene_block_id,s?.scene_name,s?.time_weather,s?.sfx_cue])}`),
        ...(r.overallScore!=null?[`  - 02号模型建议分：${inline(r.overallScore)}（非人工批准）`]:[]),
        ...list(r.relations).map(rel=>`  - 人物：${join([rel?.source_character,rel?.target_character,rel?.actual_relation,rel?.change_trigger])}`),
        ...list(r.costumes).map(v=>`  - 服饰：${join([v?.character_id,v?.costume_id,v?.description,v?.condition])}`),
      ]),
    ]:[]),
    '', '### 分镜档案',...clips.map(archiveRow),
    ...productionTables(result),
    '', '### 原始资料证据',
    ...list(source.sections).map(s=>`- L${s.startLine}–${s.endLine} · ${inline(s.title)}（${inline(s.type)}）`),
    ...Object.entries(source.evidence || {}).map(([key,e])=>`- ${inline(key)} · L${e.line}：${inline(e.text)}`),
    ...list(source.shots).map(s=>`- ${inline(s.id)} · L${s.line} · ${inline(s.title)}`),
    '', '### 对白台账',...list(source.dialogues).map(d=>`- ${d.id} · 第 ${d.line} 行 · ${inline(d.speaker)} · ${inline(d.mode)} → ${clips.filter(c=>list(c.dialogueIds).includes(d.id)).map(c=>c.id).join(' / ') || '未分配'}${mismatches.has(d.id)?` ｜ 待恢复原句：${inline(d.text)}`:''}`),
    '', `### 事件台账 · 分配 ${ratio(coverage.events)}`,...list(source.events).map(e=>`- ${join([e.id,`L${e.line}`,list(e.dialogueIds).join('/'),list(e.dependsOn).length && `承接 ${e.dependsOn.join('/')}`])} → ${clips.filter(c=>list(c.eventIds).includes(e.id)).map(c=>c.id).join(' / ') || '未分配'}`),
    '', '### 导演母版',...master.map(m=>`- ${join([m.id,list(m.eventIds).join('/')])} → ${clips.filter(c=>c.masterId===m.id).map(c=>c.id).join(' / ') || '未分配'}`),
    '', '### 参考素材与变体',...visual.ledger,
    '', '### 逐片声音路由',...list(result.tracks).map(t=>`- ${t.clipId} · ${inline(t.mode)} ｜ 人声 ${route(t.speechRoute)} ｜ 环境音 ${route(t.sfxRoute)} ｜ 配乐 ${route(t.musicRoute)}`),
  ].join('\n')
}

// Do not assign an off-camera movement to the cast in frame. Keep the
// verbatim direction separate from the camera's framing instruction.
export function offCameraBeat(c){
  const seq=c.shotIR?.video?.action_sequence
  const action=c.shotIR?.director?.action,process=seq?.物理过程||seq?.process
  const beats=list(c.staging?.timeline)
  if(typeof process!=='string' || typeof action!=='string')return ''
  const clausesOutside=process.split(/[，。；,;！\n]/u).filter(q=>/^(?:(?:舞台下方|台下)?画外的?|画外(?:舞台下方|台下)的?)(?:观众|听众)(?:(?:在舞台下方|在台下)?起立鼓掌|继续鼓掌|的?掌声从前镜连续传来)$/u.test(q))
  if(clausesOutside.length===1 && c.copy_prompt?.includes(clausesOutside[0])){
    const q=clausesOutside[0],group=q.includes('观众')?'观众':'听众'
    const directed=crowdDirection(action)
    const starting=beats.length===1 && beats[0]?.cue==='起立' && /^台下(?:约?[\d一二三四五六七八九十百千万两]+[名位]?)?(?:观众|听众)起立鼓掌$/u.test(directed) && q.endsWith('起立鼓掌')
    const continuing=!beats.length && /^画外(?:观众|听众)的?掌声(?:传上舞台|传来|延续|持续)$/u.test(directed) &&
      /^画外(?:观众|听众)?的?掌声(?:延续|持续)[。.]?$/u.test(c.shotIR.director.sfx) && /继续鼓掌$|掌声从前镜连续传来$/u.test(q)
    if(directed.includes(group) && (starting || continuing))return q
  }
  if(!beats.length)return ''
  const cues=beats.map(b=>b.cue)
  if(cues.some(cue=>typeof cue!=='string' || !/^[\p{Script=Han}]{2,8}$/u.test(cue)))return ''
  const clauses=process.split(/[，。；,;！\n]/u).filter(q=>q.includes('在画外'+cues.join('')))
  if(clauses.length!==1)return ''
  const q=clauses[0]
  if(!/^[\p{Script=Han}\d]{1,18}在画外[\p{Script=Han}]{2,24}$/u.test(q) ||
     /未|不|没有|并非|禁止|取消|如果|假设|可能|或|不要|不能|无须/u.test(q) ||
     !q.endsWith('在画外'+cues.join('')) || !action.includes(q) || !c.copy_prompt?.includes(q))return ''
  return q
}

export function planMarkdown(result) {
  return compileReport({...result,issues:[...result.issues],clips:result.clips.map(c=>({...c}))})
}
export function compileReport(result) {
  const {source,options,clips,coverage,totalSec,issues,master}=result
  const masks=maskSchedule(clips,source)
  result.mask_schedule=masks.rows
  for(const m of masks.issues){
    if(!issues.some(i=>i.clipId===m.shot_id && i.message===m.message))issues.push({...m,clipId:m.shot_id,severity:m.severity==='blocker'?'error':'warning'})
    if(m.severity==='blocker')result.status='blocked'
  }
  const errors=issues.filter(i=>i.severity==='error')
  const globalBlock=errors.some(i=>!i.clipId) || (result.status==='blocked' && !errors.length)
  const used=new Map(), constraints=new Map(), editing=[], stageRows=new Map()
  const sceneNames=new Map(result.assets.filter(a=>a.kind==='scene').map(a=>[a.id,a.name]))
  const aspect=inline(options.aspect_ratio || '16:9')
  const sourceCuts=new Map(list(source.shots).filter(s=>s.editNotes?.length).map(s=>[s.id,s.editNotes]))
  const groups=clips.map((c,i)=>{
    const bindings=manifest(c), spatial=c.spatial || {}, audio=c.audio || {}
    for(const ref of bindings) {
      if(!used.has(ref.id)) used.set(ref.id,[])
      used.get(ref.id).push(c.id)
    }
    const failed=globalBlock || errors.some(e=>e.clipId===c.id) || !c.prompt || c.prompt.includes('```') || (result.mode==='auto' && c.draftState!=='draft')
    const scene=sceneNames.get(spatial.sceneId) || list(c.bindings).find(b=>b.kind==='scene')?.name || c.environment || '按本镜画面'
    const start=({i2v:'单张首帧起幅',start_end:'首尾帧插值',t2v:'纯文本独立起幅'})[c.modality] || '按本镜清单挂图，不叠加首尾帧'
    const post=audio.speechRoute==='post' && audio.dialogue
    const story=c.shotIR?.director || {}
    const sourceIds=join([c.masterId,c.sourceShotId,list(c.eventIds).join('/'),list(c.dialogueIds).join('/')])
    if(i<2 && c.openingCaption)editing.push({shot_id:c.id,start_sec:c.startSec,end_sec:c.endSec,prompt:inline(c.openingCaption)})
    for(const task of list(source.postTasks)){
      const anchor=clips.findLast(row=>list(row.eventIds).includes(task.eventIds[0]))
      if(anchor===c)editing.push({shot_id:c.id,start_sec:c.startSec,end_sec:c.endSec,prompt:'仅后期制作，禁止朗读。'+inline(task.label)+'：'+inline(task.text)})
    }
    if(c.cutPlan)editing.push({shot_id:c.id,start_sec:c.startSec,end_sec:c.endSec,
      prompt:inline(`${c.sourceShotId||c.masterId} 第${c.cutPlan.part}/${c.cutPlan.total}片（${c.cutPlan.reason}） ${c.camera||''} ${c.dialogueIds.join('/')||'无对白'}${c.cutPlan.voiceSlice?(c.cutPlan.voiceSlice[0]?' 续接倒数':' 引导口令'):''}`)})
    if(c.staging){
      const {timeline,camera,speech,settleSec}=c.staging
      stageRows.set(c,editing.length)
      const beats=timeline.map(b=>b.startSec+'–'+b.endSec+'秒 '+b.cue).join(' → ')
      editing.push({shot_id:c.id,start_sec:c.startSec,end_sec:c.endSec,
        prompt:inline(join(['调度预排',beats || '保持当前表演与环境动态',camera.label+' '+camera.startSec+'–'+camera.endSec+'秒',camera.reason,camera.frame,speech && '发声估时 '+speech.startSec+'–'+speech.endSec+'秒',speech && speechWindow(c) && '最晚收声 '+speechWindow(c).endSec+'秒（仍须试读）','落幅余量 '+settleSec+' 秒']))})
    }
    const cut=story.edit_cue || spatial.transition
    if(sourceCuts.has(c.sourceShotId) && clips[i-1]?.sourceShotId!==c.sourceShotId){
      editing.push({shot_id:c.id,start_sec:c.startSec,end_sec:c.endSec,prompt:'原镜剪辑参考（非镜内指令）：'+inline(sourceCuts.get(c.sourceShotId).join('；'))})
    }
    const risks=issues.filter(v=>v.clipId===c.id)
    const proposal=audio.speechReview?.proposal
    if(audio.speechReview?.strategy)editing.push({shot_id:c.id,start_sec:c.startSec,end_sec:c.endSec,prompt:`试读预估差 ${audio.speechReview.deficitSec} 秒。${audio.speechReview.strategy}${audio.speechReview.nextStep}`})
    if(audio.recut)editing.push({shot_id:c.id,start_sec:audio.recut.startSec,end_sec:audio.recut.endSec,prompt:`同场重排提案（${audio.recut.group} 组，须整组复核，未批准）：${clock(audio.recut.startSec)}–${clock(audio.recut.endSec)}；原剪辑点不变。`})
    if(proposal)editing.push({shot_id:c.id,start_sec:proposal.startSec,end_sec:proposal.endSec,prompt:`${proposal.kind} 跨镜画外音提案 ${clock(proposal.startSec)}–${clock(proposal.endSec)}，仅后配，未批准；试读并核对原环境声及揭示顺序。`})
    if(cut && !c.prompt?.includes(cut))editing.push({shot_id:c.id,start_sec:c.startSec,end_sec:c.endSec,prompt:inline(cut)})
    const vendor=c.vendor || options.vendor
    constraints.set(`${vendor}:${c.modality}`,{vendor_id:vendor,modality:c.modality,summary:inline(c.dialect?.summary || '按模型档案复核'),negative_field:c.dialect?.negative_field})
    const title=inline(c.title).trim()
    const shortTitle=title && title.length<=32 && !c.prompt?.includes(title) && !(audio.dialogue && title.includes(audio.dialogue)) ? title : c.id
    return {group_index:i+1,segments:[{shot_id:c.id,title:shortTitle,duration_sec:c.durationSec,scene:inline(scene),vendor_id:vendor,mode:c.modality,
      time_range:`${clock(c.startSec)}-${clock(c.endSec)}`,edit_sec:c.editSec,speech_window:speechWindow(c),
      required_masks:c.required_masks??masks.rows.filter(m=>m.shot_id===c.id).map(m=>[m.asset_id,m.target].filter(Boolean).join(' ')),
      states:c.states??c.shotIR?.states,
      // The native staging plan keeps the opening and trims the settling tail.
      ...(c.editSec!=null?{source_takes:c.sourceTakes??[[0,c.editSec]]}:{}),
      dialogue_mode:audio.sourceMode || c.mode,prompt_dialect:c.dialect,compiled_prompt:c.prompt,
      required_reference_ids:['ref_video','multi_ref','multi_shot'].includes(c.modality)?list(c.bindings).map(b=>b.id):[],
      reference_list:c.referenceList || [],frame_sources:['i2v','start_end'].includes(c.modality)?list(c.bindings).map(b=>({id:b.id})):[],previous_id:clips[i-1]?.id,
      production_note:{reference_list:bindings.map(r=>r.label),start_mode:start,source_ids:sourceIds,
        post_dialogue:post?[audio.speaker,audio.dialogue]:null,
        post_audio:join([audio.sfxRoute==='post' && '后期拟音',audio.musicRoute==='post' && '后期配乐']),
        fallback:c.sourceKind==='plan_fallback'},
      format_check:{ok:!failed,warnings:risks.length?[`${risks.length} 项待核，按镜号查看「审计与修复」`]:[]}}]}
  })
  const visual=visualAssets(result,used,aspect)
  const tone=inline(source.toneStyle || clips[0]?.toneStyle || '未指定').replace(/[。.]$/u,'')
  const transcript=issues.some(i=>i.code==='spoken_choice')?'草稿读法':list(result.changes).length?'已确认修订稿':'原句'
  const pack={schema_version:'dsh-prompt-pack/1.2',title:`《${inline(source.title)}》分镜提示词包`,draft:true,scope:'preproduction',
    header:{generator:'film-studio · 生产统筹',genre:inline(options.genre || '未指定'),world_defaults:source.world_defaults,visual_tone:tone,tone_style:tone,vendor_profile:options.vendor,aspect_ratio:aspect,targetSec:options.targetSec??source.targetSec},
    vendor_constraints:[...constraints.values()],assets:visual.assets,video_prompt_groups:groups,
    reading_notes:[`${master.length} 个导演镜头 → ${clips.length} 个片段 ｜ ${clock(totalSec)}（${totalSec} 秒） ｜ ${transcript}拼接匹配 ${ratio(coverage.dialogues)} ｜ 事件分配 ${ratio(coverage.events)}。分配只核对引用，语义与正式审批须另行核验。`,
      ...(clips.some(c=>c.editSec!=null)?[`成片时间轴 ${totalSec} 秒，生成素材合计 ${result.generationSec} 秒。时间范围按成片计；同镜多段按动作和发声估分，余量留作剪辑，不得直接截断对白。`]:[]),
      `主资产 ${visual.masters} 项；镜头清单直接挂图 ${used.size} 项（跨片去重）；可选衍生 ${visual.optional} 项。主资产也可能直接挂图。仅为文字规划，未核验图片、配音、实拍或审批。`,
      options.referenceStyle==='manual'?'手动挂图：按 @ 标记与本镜清单逐项选图，不能把描述式标签当作网关参数。':'按本镜挂图清单和对应厂商语法绑定素材，参考序号逐镜重新计算。'],
    video_reading_note:'只复制本镜投喂正文；制作备注、后期任务不送入视频模型。被阻断的正文仅供修复。',
    universal_negative_prompt:options.universal_negative_prompt || '低清, 变形, 畸形手, 水印, 台标, 多余手指, 肢体穿模, 悬浮失真',
    usage_notes:['先制作并审核主资产，再按挂图清单生成所需变体；未直接引用的可选素材无须全部生产。','原声见本镜正文；后期对白按本镜任务另配。剪辑点与后期声音见制作附录。','事件分配不代表画面已经实现；复核问题项与逐片证据。\n\n'+evidence(result,visual,errors)],
    mask_schedule:masks.rows,preproduction:{images:visual.images,audio:soundtrack(result),editing},
    compile_summary:{passed:groups.filter(g=>g.segments[0].format_check.ok).length,total:groups.length},
    format_check:{ok:!errors.length,errors:errors.length?[`${errors.length} 项阻断，见审计与修复。`]:[]}}
  // The standard renderer describes the *requested* bilingual contract. Never
  // imply an English translation exists when intake only supplied Chinese.
  prepareCopies(pack)
  for(const [i,g] of groups.entries()){
    const seg=g.segments[0]
    clips[i].copy_prompt=seg.format_check.ok?seg.copy_prompt:''
    clips[i].copy_bindings=seg.copy_bindings
    const outside=offCameraBeat(clips[i])
    if(outside){
      const row=editing[stageRows.get(clips[i])]
      const actor=outside.match(/(?:观众|听众)/u)?.[0]
      const roster=actor?'画外主体登记：'+actor+'（群体，仅画外调度，不挂图） ｜ ':''
      row.prompt=row.prompt.replace('调度预排 ｜ ','调度预排 ｜ '+roster+'画外动作原句：'+outside+' ｜ ')
        .replace(' ｜ 起态与落点都在画内',' ｜ 仅对画内主体：起态与落点都在画内')
    }
    for(const message of list(seg.format_check.errors)){
      if(!issues.some(e=>e.clipId===seg.shot_id && e.message===message))issues.push({clipId:seg.shot_id,message,severity:'error',code:'copy_binding'})
      result.status='blocked'
    }
  }
  const text=renderPromptPackMarkdown(pack)
  return visual.missingEn ? text.replace('> 资产：中英双语。',`> 资产：中英双语要求，${visual.missingEn} 项英文待补全。`) : text
}
