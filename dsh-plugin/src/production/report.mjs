import {renderPromptPackMarkdown} from '../exporters/prompt-pack-markdown.mjs'

const list = value => Array.isArray(value) ? value : []
const inline = value => String(value ?? '').replace(/[\r\n]+/gu,' ').replaceAll('`','′').replaceAll('<','‹').replaceAll('>','›')
const clock = sec => `${String(Math.floor(sec/60)).padStart(2,'0')}:${String(sec%60).padStart(2,'0')}`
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
  const rows=frames ? list(c.bindings) : list(c.referenceList)
  return rows.map((ref,i)=>{
    const label=frames ? (i===0?'@（首帧静帧）':'@（尾帧静帧）') :
      [ref.subject && c.dialect?.multiline ? `<Subject ${ref.subject}>` : '',ref.slot].filter(Boolean).join(' / ')
    return {id:ref.id,label:`\`${inline(ref.id)}\` ${inline(ref.name)} → ${label}`}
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
    const purpose=[main?'主资产':kindName[a.kind] || '衍生',ids.length?'实际挂图':required?'制作依赖':main?'未直接挂图':'可选'].join(' · ')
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
  const dialogues=[],foley=[],ambience=[],music=[]
  const times=list(result.musicTimeline)
  for(const t of list(result.tracks)) {
    const shot_id=t.clipId
    if(t.dialogue) dialogues.push({shot_id,voice_id:inline(t.voiceId),speaker:inline(t.speaker),prompt:t.dialogue,
      direction:join([`人声：${route(t.speechRoute)}`,t.mode,t.sourceMode!==t.mode && t.sourceMode,t.timbre || '音色待锁定',t.accent,t.tone,t.rate && `语速 ${t.rate}`])})
    if(t.sfx) foley.push({shot_id,direction:`${route(t.sfxRoute)}音效`,prompt:t.sfx})
    if(t.music && !times.length) music.push({shot_id,direction:`${route(t.musicRoute)}配乐`,prompt:t.music})
  }
  if(result.source.sfxBrief) ambience.push({direction:'原稿声音要求，具体分轨见逐片记录',prompt:result.source.sfxBrief})
  for(const m of times) music.push({direction:`${clock(m.startSec)}–${clock(m.endSec)}${m.estimated?'（估计）':''} · ${route(m.route)}`,prompt:m.music})
  return {voices,dialogues,foley,ambience,music}
}

function evidence(result,visual,errors) {
  const {source,master,coverage,issues,clips,originalAudit}=result
  const polished=clips.filter(c=>c.polished && c.reviewHash).length
  return [
    '## 审计与修复',
    `- 生产统筹：${inline(result.status)} ｜ 阻断 ${errors.length} ｜ 提醒 ${issues.length-errors.length} ｜ 修订指纹 ${inline(result.revision)}`,
    `- 已记录单片 AI 成文及复审 ${polished}/${clips.length} ｜ 手工修改 ${clips.filter(c=>c.edited).length} 片。未记录的步骤不计为通过。`,
    ...issues.map(i=>`- ${i.severity==='error'?'阻断':'提醒'} ${join([i.code,i.clipId,i.dialogueId,i.line && `L${i.line}`])}：${inline(i.message)}`),
    ...list(result.changes).map(d=>`- 已确认修订 ${d.id} · 第 ${d.line} 行：${inline(d.before)} → ${inline(d.after)}`),
    ...(originalAudit ? ['','### 旧包复核（与当前稿分开）',`- 原句匹配 ${ratio(originalAudit.coverage?.dialogues)} ｜ ${originalAudit.totalSec} 秒`,
      ...list(originalAudit.issues).map(i=>`- ${join([i.severity,i.code,i.clipId,i.dialogueId,i.message])}`)] : []),
    '', '### 执行实绩',
    ...list(result.spatialCalls).map(row=>`- 空间会审：${join([row.id,row.role,row.model,row.status])}（非正式岗位审批）`),
    ...list(result.handoffs).map(row=>`- 已保存项目（非本次调用）：${join([row.id,row.name,row.status,row.detail])}`),
    ...(result.execution?.length ? result.execution.map(row=>`- ${join([row.id,row.name,row.status,row.detail])}`) : ['- 无岗位执行记录，不能据此认定剧组已逐岗执行或审批。']),
    '', '### 原始资料证据',
    ...list(source.sections).map(s=>`- L${s.startLine}–${s.endLine} · ${inline(s.title)}（${inline(s.type)}）`),
    ...Object.entries(source.evidence || {}).map(([key,e])=>`- ${inline(key)} · L${e.line}：${inline(e.text)}`),
    ...list(source.shots).map(s=>`- ${inline(s.id)} · L${s.line} · ${inline(s.title)}`),
    '', '### 对白台账',...list(source.dialogues).map(d=>`- ${d.id} · 第 ${d.line} 行 · ${inline(d.speaker)}：${inline(d.text)} → ${clips.filter(c=>list(c.dialogueIds).includes(d.id)).map(c=>c.id).join(' / ') || '未分配'}`),
    '', `### 事件台账 · 分配 ${ratio(coverage.events)}`,...list(source.events).map(e=>`- ${e.id} · L${e.line} · ${inline(e.text)} → ${clips.filter(c=>list(c.eventIds).includes(e.id)).map(c=>c.id).join(' / ') || '未分配'}`),
    '', '### 导演母版',...master.map(m=>`- ${m.id} · ${list(m.eventIds).join('/')} · ${inline(m.action)}`),
    '', '### 参考素材与变体',...visual.ledger,
    '', '### 逐片声音路由',...list(result.tracks).map(t=>`- ${t.clipId} · ${inline(t.mode)} ｜ 人声 ${route(t.speechRoute)} ｜ 环境音 ${route(t.sfxRoute)} ｜ 配乐 ${route(t.musicRoute)} ${inline(t.music)}`),
  ].join('\n')
}

export function planMarkdown(result) {
  const {source,options,clips,coverage,totalSec,issues,master}=result
  const errors=issues.filter(i=>i.severity==='error')
  const globalBlock=errors.some(i=>!i.clipId) || (result.status==='blocked' && !errors.length)
  const used=new Map(), constraints=new Map(), editing=[]
  const sceneNames=new Map(result.assets.filter(a=>a.kind==='scene').map(a=>[a.id,a.name]))
  const aspect=inline(options.aspect_ratio || '16:9')
  const groups=clips.map((c,i)=>{
    const bindings=manifest(c), spatial=c.spatial || {}, audio=c.audio || {}
    for(const ref of bindings) {
      if(!used.has(ref.id)) used.set(ref.id,[])
      used.get(ref.id).push(c.id)
    }
    const failed=globalBlock || errors.some(e=>e.clipId===c.id) || !c.prompt || c.prompt.includes('```')
    const scene=sceneNames.get(spatial.sceneId) || list(c.bindings).find(b=>b.kind==='scene')?.name || c.environment || '按本镜画面'
    const states=list(c.visualState || result.timeline?.[i]?.states).filter(x=>x.visible!==false).map(x=>[x.name,x.state,x.holder,x.quantity!=null?`${x.quantity}${x.unit || ''}`:''].filter(Boolean).join(' · ')).join('；')
    const start=({i2v:'单张首帧起幅',start_end:'首尾帧插值',t2v:'纯文本独立起幅'})[c.modality] || '按本镜清单挂图，不叠加首尾帧'
    const post=audio.speechRoute==='post' && audio.dialogue
    // parsePack reads a post job only from its own line before the body fence.
    const note=[start,`母镜：${join([c.masterId,c.sourceShotId])} ｜ 事件：${list(c.eventIds).join('/')} ｜ 原文：${list(c.dialogueIds).join('/') || '无对白'}`,
      ...(post?[`后期对白任务：${JSON.stringify([audio.speaker,audio.dialogue]).replaceAll('`','\\u0060').replaceAll('<','\\u003c')}`]:[]),
      ...[['空间布局',spatial.layout],['摄影',spatial.camera],['摄影说明',spatial.lock && spatial.slate?.split('\n').slice(0,5).join(' ｜ ')],['动作',spatial.action],['转接',spatial.transition],['连续性',spatial.continuity],['复核',spatial.review],['可见状态',states],['正文核对码',c.fingerprint]].filter(([,v])=>v).map(([k,v])=>`${k}：${inline(v)}`)]
    editing.push({shot_id:c.id,start_sec:c.startSec,end_sec:c.endSec,prompt:join([spatial.camera,spatial.action || c.action,spatial.transition,spatial.continuity,spatial.review])})
    const vendor=c.vendor || options.vendor
    constraints.set(`${vendor}:${c.modality}`,{vendor_id:vendor,modality:c.modality,summary:inline(c.dialect?.summary || '按模型档案复核'),negative_field:c.dialect?.negative_field})
    return {group_index:i+1,segments:[{shot_id:c.id,title:inline(c.title || c.id),duration_sec:c.durationSec,scene:inline(scene),vendor_id:vendor,mode:c.modality,
      time_range:`${clock(c.startSec)}-${clock(c.endSec)}`,dialogue_display:audio.dialogue ? `${inline(audio.speaker)}：${inline(audio.dialogue)}${post?'（仅后期配音）':''}` : '无对白',
      dialogue_mode:audio.sourceMode || c.mode,prompt_dialect:c.dialect,compiled_prompt:c.prompt,
      production_note:{reference_list:bindings.map(r=>r.label),start_mode:note.join('\n- ')},
      format_check:{ok:!failed,warnings:issues.filter(v=>v.clipId===c.id).map(v=>inline(v.message))}}]}
  })
  const visual=visualAssets(result,used,aspect)
  const tone=inline(source.toneStyle || clips[0]?.toneStyle || '未指定').replace(/[。.]$/u,'')
  const pack={schema_version:'dsh-prompt-pack/1.2',title:`《${inline(source.title)}》分镜提示词包`,draft:true,scope:'preproduction',
    header:{generator:'film-studio · 生产统筹',genre:inline(options.genre || '未指定'),world_defaults:source.world_defaults,visual_tone:tone,tone_style:tone,vendor_profile:options.vendor,aspect_ratio:aspect},
    vendor_constraints:[...constraints.values()],assets:visual.assets,video_prompt_groups:groups,
    reading_notes:[`${master.length} 个导演镜头 → ${clips.length} 个片段 ｜ ${clock(totalSec)}（${totalSec} 秒） ｜ ${list(result.changes).length?'已确认修订稿':'原句'}拼接匹配 ${ratio(coverage.dialogues)} ｜ 事件分配 ${ratio(coverage.events)}。`,
      `主资产 ${visual.masters} 项；镜头清单直接挂图 ${used.size} 项（跨片去重）；可选衍生 ${visual.optional} 项。主资产也可能直接挂图。仅为文字规划，未核验图片、配音、实拍或审批。`,
      options.referenceStyle==='manual'?'手动挂图：按 @ 标记与本镜清单逐项选图，不能把描述式标签当作网关参数。':'按本镜挂图清单和对应厂商语法绑定素材，参考序号逐镜重新计算。'],
    video_reading_note:'只复制本镜投喂正文；制作备注、后期任务不送入视频模型。被阻断的正文仅供修复。',
    universal_negative_prompt:options.universal_negative_prompt || '低清, 变形, 畸形手, 水印, 台标, 多余手指, 肢体穿模, 悬浮失真',
    usage_notes:['先制作并审核主资产，再按挂图清单生成所需变体；未直接引用的可选素材无须全部生产。','核对片段时长、空间衔接与口型。原生对白不重复配音，后期任务以声音附录为准。','事件分配不代表画面已经实现；复核问题项与逐片证据。\n\n'+evidence(result,visual,errors)],
    preproduction:{images:visual.images,audio:soundtrack(result),editing},
    compile_summary:{passed:groups.filter(g=>g.segments[0].format_check.ok).length,total:groups.length},
    format_check:{ok:!errors.length,errors:errors.length?[`${errors.length} 项阻断，见审计与修复。`]:[]}}
  // The standard renderer describes the *requested* bilingual contract. Never
  // imply an English translation exists when intake only supplied Chinese.
  const text=renderPromptPackMarkdown(pack)
  return visual.missingEn ? text.replace('> 资产：中英双语。',`> 资产：中英双语要求，${visual.missingEn} 项英文待补全。`) : text
}
