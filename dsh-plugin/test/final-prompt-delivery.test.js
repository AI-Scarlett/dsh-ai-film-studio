import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtemp, readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {removeTempDir} from './helpers/temp-cleanup.mjs'
import {validShotIR} from './fixtures/shot-ir.mjs'
import {buildBoardPack, buildStructuredPromptPack, finalizePromptText, lintPromptPackSegment, renderPromptPackMarkdown} from '../src/exporters/prompt-pack-markdown.mjs'
import {writeProductionPack} from '../src/exporters/production-pack.mjs'
import {capabilityFor} from '../src/storyboard/vendor-capabilities.mjs'
import {evaluateDeliveryGate} from '../src/delivery-gate.mjs'

const vendor = 'pixverse-v7@wavespeed'
const assets = {characters:[{id:'C1',name:'Lin',prompt:'蓝外套，干净背景',prompt_en:'Blue coat, clean background',anchors:['蓝外套']}], scenes:[{id:'SCENE_01',name:'Study',prompt:'书桌，空房间',prompt_en:'Desk in an empty room'}], props:[]}
const input = () => ({title:'《一个片段》',meta:{aspect_ratio:'16:9'},shots:[validShotIR()],assets:structuredClone(assets),vendor,modality:'t2v'})

test('board pack needs no project approvals, stays read-only and marks invalid input as draft',()=>{
  const source=input(), original=structuredClone(source)
  const {structured,markdown}=buildBoardPack(source)
  assert.deepEqual(source,original)
  assert.equal(structured.title,'《一个片段》分镜提示词包')
  assert.equal(structured.scope,'preproduction')
  assert.equal(structured.format_check.ok,true,JSON.stringify(structured.format_check))
  assert.equal(structured.draft,false)
  assert.equal(renderPromptPackMarkdown(structured),markdown)
  const segment=structured.video_prompt_groups[0].segments[0]
  assert.equal(segment.mode,'t2v')
  assert.deepEqual(segment.reference_list,[])
  assert.match(segment.compiled_prompt,/\[0s-4s\]/u)
  assert.ok(markdown.includes(segment.compiled_prompt))
  assert.ok(markdown.includes(vendor) && markdown.includes('模态：t2v'))
  assert.doesNotMatch(markdown,/已按厂商约束以内联方式并入/)
  assert.ok(structured.preproduction.images.length >= 2)
  assert.equal(structured.preproduction.editing.length,1)
  assert.deepEqual(markdown.match(/^## .+$/gm),['## 阅读说明（重要）','## 目录','## 一、素材资产提示词','## 二、视频生成提示词','## 三、通用负面提示词','## 四、使用说明'])
  for(const heading of ['### 图片生产提示词','### 声音生产提示词','### 剪辑说明']) assert.ok(markdown.includes(heading))
  assert.match(markdown,/本次文字验收.*blocked.*ready=false/u)
  assert.match(markdown,/编译状态\*\*：1\/1 .*status=draft。$/)
  assert.equal(buildBoardPack({...source,shots:[]}).structured.draft,true)
  assert.equal(buildBoardPack({...source,vendor:'not-a-profile'}).structured.draft,true)
  assert.equal(buildBoardPack({...source,meta:{partial:true}}).structured.draft,true)
})

test('manual delivery validates exact ranges, section order, reference binding and instruction language',()=>{
  const check=(body, dialect={})=>lintPromptPackSegment({compiled_prompt:body, duration_sec:4, prompt_dialect:dialect}).ok
  for(const range of ['35-50mm','1-4s','0-1s','0-1s 走。2-4s','0-3s 走。2-4s','0-3s 走。3-3s','0-2s 走。2-5s']) {
    assert.equal(check(`${range} 站立。影调风格：自然。`,{timeline_required:true}),false,range)
  }
  assert.ok(check('0-2s 走。2-4s 停。影调风格：自然。',{timeline_required:true}))
  assert.ok(check('She says “你好”。 Tone & Style: soft light.',{lang:'en'}))
  assert.equal(check('小明转身。 Tone & Style: soft light.',{lang:'en'}),false)
  assert.equal(check('summary: 测试。影调风格：自然。',{multiline:true}),false)
  const final=finalizePromptText({capability:capabilityFor(vendor),shot:{duration_sec:4,reference_images:[{asset_id:'C1',name:'Lin',role:'identity_face'}]},assets,modality:'multi_ref',compiledPrompt:'0-4s Lin 说：“动作幅度克制。”',toneStyle:'自然'})
  assert.match(final.compiled_prompt,/@image1 /iu)
  assert.match(final.compiled_prompt,/“动作幅度克制。”/u)
  assert.ok(final.format_check.ok,JSON.stringify(final))
  assert.equal(lintPromptPackSegment({...final,compiled_prompt:final.compiled_prompt.replace(/@image1 /iu,'@image10 ')}).ok,false)
})

test('production and preproduction share the reviewed body across Markdown/JSON/TXT; stale text is blocked',async()=>{
  const root=await mkdtemp(join(tmpdir(),'film-copy-'))
  try {
    const board=input(),project={...board,project_id:'demo',name:'一个片段',brief:'测试'}
    let observed
    const bridge={current:()=>({provider:'offline',model:'test'}),completeJson:async request=>{observed=JSON.parse(request.prompt).prompt;return {}}}
    const options={deliveryKind:'prompt_text',modality:'t2v',bridge}
    const {pack,files}=await writeProductionPack(project,root,vendor,options)
    assert.equal(pack.draft,true,'no approval bypass for production')
    const body=pack.prompts[0].compiled_prompt
    assert.ok(body)
    assert.equal(observed,body)
    assert.equal(buildBoardPack(board).structured.video_prompt_groups[0].segments[0].compiled_prompt,body)
    const fingerprint=createHash('sha256').update(body).digest('hex')
    const segment=pack.prompt_pack.video_prompt_groups[0].segments[0]
    assert.equal(segment.prompt_fingerprint,fingerprint)
    assert.equal(pack.prompts[0].executability_audit.prompt_fingerprint,fingerprint)
    assert.equal(segment.prompt_measure.value,[...body].length)
    assert.equal(await readFile(join(files.prompts,'S1.DRAFT.prompt.txt'),'utf8'),body)
    assert.equal(JSON.parse(await readFile(join(files.prompts,'S1.DRAFT.json'),'utf8')).compiled_prompt,body)
    assert.equal(JSON.parse(await readFile(files.prompt_pack_json,'utf8')).video_prompt_groups[0].segments[0].compiled_prompt,body)
    assert.ok((await readFile(files.prompt_pack_markdown,'utf8')).includes('```text\n'+body+'\n```'))
    const mismatch=buildStructuredPromptPack({...pack,prompts:[{...pack.prompts[0],shot_id:'wrong'}]})
    assert.equal(mismatch.format_check.ok,false)
    segment.compiled_prompt='changed'
    const gate=evaluateDeliveryGate(project,pack.prompts,{...options,vendorProfile:capabilityFor(vendor),promptPack:pack.prompt_pack})
    assert.ok(gate.hard_failures.some(row=>row.includes('最终正文与审核版本不一致')))
  } finally {await removeTempDir(root,{recursive:true,force:true})}
})

test('full-length range and inline motion cues retain strict bounds and ordering',()=>{
 const check=body=>lintPromptPackSegment({compiled_prompt:'0-4s 镜头跟移，'+body+'。影调风格：自然。',duration_sec:4,prompt_dialect:{timeline_required:true}}).ok
 assert.ok(check('0至1.2秒起身，1.2至4秒走出'))
 for(const bad of ['0至5秒起身','0至3秒走，2至4秒停','2至1秒低头','0-4s 重新计时'])assert.equal(check(bad),false,bad)
})

test('framing hold durations are not asset numbers and do not mask nearby slots',()=>{
  const check=s=>lintPromptPackSegment({compiled_prompt:'0-4s 保持原构图0.35秒'+s+'。影调风格：自然。',duration_sec:4,prompt_dialect:{timeline_required:true}}).ok
  assert.equal(check(''),true)
  for(const v of ['，参照图1','，图0.2秒','，构图3','，@Image1','，<Picture 1>','，@（自造槽位）'])assert.equal(check(v),false,v)
})
