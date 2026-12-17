import assert from 'node:assert/strict'
import test from 'node:test'
import {planMarkdown} from '../src/production/report.mjs'
import {parsePack,auditDelivery} from '../src/production/audit.mjs'
import {planProduction} from '../src/production/plan.mjs'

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
