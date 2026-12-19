import assert from 'node:assert/strict'
import test from 'node:test'
import {planMarkdown} from '../src/production/report.mjs'
import {parsePack,auditDelivery} from '../src/production/audit.mjs'
import {planProduction} from '../src/production/plan.mjs'
import {renderPromptPackMarkdown} from '../src/exporters/prompt-pack-markdown.mjs'

const text='第一幕：送伞\n小青（递给他雨伞）：“收好。”\n小林（点头）：“谢谢。”'
const request={text,options:{vendor:'seedance25@vercel-gateway',referenceStyle:'manual',aspect_ratio:'16:9'}}

test('standard production report: primary assets, real references, execution and continuity stay outside the prompt',async()=>{
  const r=await planProduction(request)
  const clip=r.clips[0]
  clip.spatial={camera:'低机位',action:'雨伞交接',continuity:'右手持伞',transition:'接下镜',review:'待核对雨伞位置'}
  r.execution=[{id:'00',name:'统筹',status:'local',detail:'离线解析两句'},{id:'12',name:'场记',status:'not_run',detail:'未运行'}]
  r.assets.push({id:'KF7',name:'备用构图',kind:'keyframe',usage:'optional',prompt:'可选构图提示词'})
  r.assets[0].prompt_en='Character reference, three views.'
  r.assets[1].prompt_en=''
  const snapshot=structuredClone(r)
  const md=planMarkdown(r)
  assert.deepEqual(r,snapshot)
  const headings=[...md.matchAll(/^## ([一二三四]、.*)$/gmu)].map(m=>m[1])
  assert.deepEqual(headings,['一、素材资产提示词','二、视频生成提示词','三、通用负面提示词','四、使用说明'])
  for(const expected of ['（草稿预览）','画幅 16:9','英文待补全','- **英文**：Character reference, three views.','- **英文**：（待补全）','主资产 · 实际挂图','可选构图提示词','未直接挂入视频','离线解析两句','not_run','待核对雨伞位置','导演母版','对白台账','事件台账','图片生产提示词','声音生产提示词','剪辑说明','status=draft']) assert.ok(md.includes(expected),expected)
  const parsed=parsePack(md)
  assert.deepEqual(parsed.map(c=>c.prompt),r.clips.map(c=>c.prompt))
  assert.deepEqual(parsed[0].bindings.map(b=>b.id),clip.referenceList.map(b=>b.id))
  assert.equal(parsed[0].durationSec,clip.durationSec)
  for(const ref of clip.referenceList) assert.ok(md.includes('→ '+ref.slot))
  assert.ok(!parsed[0].prompt.includes('待核对雨伞位置'))
  assert.equal(auditDelivery(r.source,parsed).coverage.covered,2)
})

test('post track survives extraction, localized blockers and corrections do not yield a successful package',async()=>{
  const r=await planProduction({text,options:{...request.options,audioMode:'post'}})
  r.issues.push({severity:'error',clipId:r.clips[1].id,code:'scene_conflict',message:'伞柄穿帮'})
  r.status='blocked'
  r.changes=[{id:'D001',line:2,before:'收下。',after:'收好。'}]
  const md=planMarkdown(r), back=parsePack(md)
  assert.equal(back[0].audio.dialogue,'收好。')
  assert.equal(back[0].draft,false)
  assert.equal(back[1].draft,true)
  assert.equal(auditDelivery(r.source,back).coverage.covered,2)
  assert.match(md,/1\/2 个片段通过本地检查；提示词包 status=draft/u)
  assert.match(md,/伞柄穿帮/u)
  assert.match(md,/收下。 → 收好。/u)
  assert.doesNotMatch(md,/status=success/u)
})

test('one native body per shot: metadata, cast notes, camera and editor appendix do not reprint it',async()=>{
  const r=await planProduction(request)
  r.mode='auto'
  const clip=r.clips[0]
  const visual='镜头焦距：55mm；光圈：f/3.2；机位在长椅东侧'
  const motion='拇指压紧蓝色伞扣'
  clip.prompt=clip.prompt.replace('0-4s ',`0-4s ${visual}。${motion}。`)
  assert.ok(clip.prompt.includes(visual))
  clip.title=motion
  clip.spatial={camera:visual,action:motion,continuity:motion,review:'核对伞扣状态',slate:visual,lock:{}}
  clip.shotIR={director:{reaction:motion,narrative_purpose:'揭示误会',edit_cue:'伞扣合拢后切反打'}}
  clip.performances=[{character_id:'C001',start_pose:motion,end_pose:motion,vocal_direction:'收好。',micro_timeline:[{time:'0–2s',action:motion}]}]
  clip.images=[{task_type:'ASSET',prompt:clip.prompt}]
  clip.review={prompt_quote:motion,context_compared:[clip.id]}
  clip.reviewState='model_reviewed'
  clip.sourceKind='crew';clip.draftState='draft'
  r.issues.push({code:'excess',message:'核实雨具数量',clipId:clip.id,severity:'warning'})
  const snapshot=structuredClone(r),md=planMarkdown(r)
  assert.deepEqual(r,snapshot)
  assert.deepEqual(parsePack(md).map(s=>s.prompt),r.clips.map(c=>c.prompt))
  const prefix=md.split('### 镜头 1｜')[1].split('```text')[0]
  for(const s of ['收好。',visual,motion,'核实雨具数量','伞扣合拢后切反打','揭示误会']) {
    assert.equal(md.split(s).length-1,1,s)
    assert.ok(!prefix.includes(s),s)
  }
  assert.match(prefix,/挂图清单：`C001` 小青 → @（人物参考图）/u)
  assert.match(prefix,/来源：M001 ｜ E001 ｜ D001/u)
  assert.match(prefix,/按镜号查看「审计与修复」/u)
  assert.match(md,/### 分镜档案/u)
  assert.doesNotMatch(prefix,/对白：|摄影：|06表演|10图像任务|动作：|正文核对码/u)
})

test('legacy note projections retain parseable post jobs and six-line vendor payload verbatim',()=>{
  const body=['subject_definitions: <Subject 1>小青','summary: 雨夜。','retention_analysis: 构图稳定','detailed_description: 手指轻扣伞柄','overall_soundscape: none','non_diegetic_music: none'].join('\n')
  const segment={title:'分别',shot_id:'S01',mode:'ref_video',duration_sec:5,dialogue_display:'小青：等我！',compiled_prompt:body,
    production_note:{reference_list:['`C1` 小青 → <Subject 1> / <Picture 1>'],start_mode:'独立起幅\n- 摄影：伞边侧拍\n- 动作：手指轻扣伞柄\n- 后期对白任务：["小青","等我！"]'},format_check:{ok:true,warnings:[]}}
  const pack={schema_version:'dsh-prompt-pack/1.2',header:{vendor_profile:'minimax-h3@api'},title:'测试',assets:{characters:[],props:[],scenes:[]},video_prompt_groups:[{group_index:1,segments:[segment]}],usage_notes:[]}
  const md=renderPromptPackMarkdown(pack),[shot]=parsePack(md)
  assert.equal(shot.prompt,body)
  assert.deepEqual(shot.audio,{speaker:'小青',dialogue:'等我！',speechRoute:'post'})
  assert.equal(shot.bindings[0].picture,1)
  assert.equal(md.split('等我！').length-1,1)
  assert.doesNotMatch(md,/伞边侧拍|- 动作：/u)
})
