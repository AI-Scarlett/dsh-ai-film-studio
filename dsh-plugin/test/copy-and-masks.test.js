import test from 'node:test'
import assert from 'node:assert/strict'
import {prepareCopies,copyPayload,readCopy,aliasErrors} from '../src/exporters/copy-prompt.mjs'
import {maskSchedule,maskTable} from '../src/production/mask-schedule.mjs'
import {parsePack,auditDelivery} from '../src/production/audit.mjs'
import {planProduction} from '../src/production/plan.mjs'
import {precheckDelivery} from '../src/production/delivery-precheck.mjs'
import {buildBoardPack,renderPromptPackMarkdown} from '../src/exporters/prompt-pack-markdown.mjs'
import {validShotIR} from './fixtures/shot-ir.mjs'
import {unitFindings} from '../src/production/unit-audit.mjs'
const refs=[
  {kind:'characters',name:'如来',id:'CHAR_01',slot:'@（人物参考图）'},
  {kind:'scenes',name:'议事厅',id:'SCENE_01',slot:'@（资产参考图）'},
  {kind:'props',name:'紫金钵盂',id:'PROP_03',slot:'@（资产参考图）'}
]
const segment=(rows=refs)=>({mode:'ref_video',shot_id:'U2',reference_list:rows,format_check:{ok:true},compiled_prompt:'议事厅内，如来轻抚紫金钵盂。悟空说：“如来，紫金钵盂还在吗？”'})
const pack=(...segments)=>({video_prompt_groups:[{segments}],format_check:{ok:true}})
test('stable asset aliases survive reordered local slots and do not touch the spoken line',()=>{
  const first=segment(),second={...segment([...refs].reverse()),shot_id:'U3'}
  const checked=prepareCopies(pack(first,second))
  assert.ok(checked.format_check.ok)
  assert.match(first.copy_prompt,/^绑定图 @CHAR_01_如来 ｜ @SCENE_01_议事厅 ｜ @PROP_03_紫金钵盂\n@SCENE_01_议事厅 内，@CHAR_01_如来 轻抚@PROP_03_紫金钵盂。悟空说：“如来，紫金钵盂还在吗？”$/u)
  assert.match(second.copy_prompt,/^绑定图 @PROP_03_紫金钵盂/u)
  assert.equal(readCopy(first.copy_receipt,first.copy_prompt).prompt,first.compiled_prompt)
  assert.ok(!first.compiled_prompt.includes('@'))
  first.copy_prompt=first.copy_prompt.replace('轻抚@','轻抚')
  assert.equal(prepareCopies(checked).format_check.ok,false)
})
test('undeclared, ambiguous, mismatched or missing references cannot be released',()=>{
  const a=segment(),b=segment()
  b.reference_list=[{...refs[0],name:'同一人新名'},...refs.slice(1)]
  assert.equal(prepareCopies(pack(a,b)).format_check.ok,false)
  const c=segment()
  c.required_reference_ids=['PROP_09']
  assert.equal(prepareCopies(pack(c)).format_check.ok,false)
  const d=copyPayload(segment())
  assert.ok(aliasErrors(d.text.split('\n')[0]+'\n人物坐下。',d.rows).length)
  assert.ok(aliasErrors(d.text+'@PROP_09_纸',d.rows).length)
  const same=[1,2].map(i=>({kind:'characters',id:'C'+i,name:'甲',slot:'@Image'+i}))
  assert.ok(copyPayload({...segment(same),compiled_prompt:'甲转头。'}).errors.length)
  const good=copyPayload({...segment(same),compiled_prompt:'@Image1 甲转头，@Image2 甲低头。'})
  assert.deepEqual(good.errors,[])
  assert.match(good.text,/@CHAR_01_甲 转头，@CHAR_02_甲 低头/u)
})
test('frames use distinct input aliases, with the same previous end and no extra uploads',()=>{
  const a=copyPayload({shot_id:'U1',mode:'start_end',compiled_prompt:'从@（首帧静帧）过渡到@（尾帧静帧）。'})
  const b=copyPayload({shot_id:'U2',mode:'i2v',frame_continuity:{input:'previous_end'},previous_id:'U1',compiled_prompt:'@（上一镜尾帧）接着抬手。'})
  assert.deepEqual([...a.errors,...b.errors],[])
  assert.equal(a.rows.length,2)
  assert.equal(a.rows[1].alias,b.rows[0].alias)
  assert.doesNotMatch(b.text,/首帧|@CHAR|@PROP/u)
  assert.equal(copyPayload({mode:'t2v',compiled_prompt:'雨落下。'}).text,'雨落下。')
})
test('Markdown and JSON delivery gates check receipts against the visible body and upload order',async()=>{
  const result=await planProduction({text:'第一幕：送伞\n小青（递给他雨伞）：“收好。”\n小林（点头）：“谢谢。”',options:{vendor:'seedance25@vercel-gateway',referenceStyle:'manual'}})
  const c=result.clips[0]
  assert.ok(c.copy_prompt.startsWith('绑定图 '))
  const unbound=c.copy_prompt.replace(/\n(.*)@/u,'\n$1')
  const bad=result.markdown.replace(c.copy_prompt,unbound)
  assert.notEqual(bad,result.markdown)
  assert.ok(precheckDelivery(result.markdown).ok)
  for(const text of [bad,result.markdown.replace(/挂图清单：/u,'挂图清单：错序')]){
    assert.equal(precheckDelivery(text).ok,false)
    assert.ok(unitFindings(text).some(i=>i.category==='copy_binding'))
    assert.ok(auditDelivery(result.source,parsePack(text)).issues.some(i=>i.code==='copy_binding'))
  }
})
test('direct unit imports cannot satisfy inline references with headers or quoted dialogue',()=>{
  const source=['#### U2 · 交接 4s 00:00–00:04','\x60\x60\x60text','绑定图 @CHAR_01_甲','[00:00-00:04] 甲开口说：“看@CHAR_01_甲。”','\x60\x60\x60'].join('\n')
  assert.ok(unitFindings(source).some(r=>r.category==='copy_inline'))
  assert.ok(!unitFindings(source.replace('] 甲','] @CHAR_01_甲 ')).some(r=>r.category==='copy_inline'))
})
test('mask schedule uses local ranges and edit offsets, never pads the timeline',()=>{
  const shots=[{id:'U2',durationSec:22,startSec:19.5,post_masks:[{target:'考核表',region:'表头',start_sec:5,end_sec:9}]},
    {id:'U5',startSec:103.96,durationSec:28,post_masks:[{target:'全息文字',start_sec:1,end_sec:7}]}]
  const {rows,issues}=maskSchedule(shots)
  assert.deepEqual(issues,[])
  const table=maskTable(rows).join('\n')
  assert.match(table,/U2 .*考核表 .*00:05–00:09 .*00:24.500–00:28.500/u)
  assert.match(table,/U5 .*全息文字 .*00:01–00:07 .*01:44.960–01:50.960/u)
  for(const pair of [[-1,2],[0,6],[2,2],[3,1],[1,null],[null,null]]){
    const res=maskSchedule([{id:'x',durationSec:10,editSec:5,post_masks:[{target:'名片',start_sec:pair[0],end_sec:pair[1]}]}])
    assert.ok(res.issues.some(i=>i.severity==='blocker'))
  }
})
test('board pack has an explicit time table and invalid post work blocks delivery',()=>{
  const input={title:'测试',meta:{aspect_ratio:'16:9'},vendor:'pixverse-v7@wavespeed',modality:'t2v',shots:[validShotIR({post_masks:[{target:'考核表',region:'表头',start_sec:1,end_sec:3}]})]}
  const {structured,markdown}=buildBoardPack(input)
  assert.match(markdown,/后期遮罩秒数表[\s\S]+考核表 .*00:01–00:03/u)
  assert.doesNotMatch(parsePack(markdown)[0].prompt,/遮罩|考核表/u)
  assert.equal(structured.mask_schedule.length,1)
  assert.ok(precheckDelivery(markdown).ok)
  assert.equal(precheckDelivery(markdown.replace('00:01–00:03','00:01–00:07')).ok,false)
  const wrong=structuredClone(structured)
  wrong.mask_schedule[0].program_out+=1
  assert.equal(precheckDelivery(wrong).ok,false)
  const seg=structured.video_prompt_groups[0].segments[0]
  seg.copy_prompt+='@PROP_03_钵盂'
  assert.match(renderPromptPackMarkdown(structured),/待修复草稿/u)
  assert.equal(precheckDelivery(structured).ok,false)
  input.shots[0].post_masks[0].end_sec=9
  assert.equal(buildBoardPack(input).structured.format_check.ok,false)
})

import {auditProductionArtifact} from '../src/production-constraints.mjs'
test('later audit batches see referenced upstream wardrobe lines, ignoring asset-like text inside fences',async()=>{
  const calls=[]
  const text=['### CHAR_03 · 唐僧（师父）','**跨镜一致性锚点：**红金格纹锦襕袈裟','\x60\x60\x60text','### CHAR_03 · 唐僧','跨镜锚点：假档案','\x60\x60\x60','风声。'.repeat(15850),'','下一段。'.repeat(330),'唐僧掀袈裟小跑。'].join('\n')
  const bridge={completeJson:async r=>{calls.push(r.prompt);return {summary:'检查完成',findings:[]}}}
  const r=await auditProductionArtifact({bridge,stage:'continuity',text,selection:{provider:'m',model:'stub'}})
  assert.equal(r.batches.length,2)
  assert.match(calls[1],/"asset_anchors":\[\{"id":"CHAR_03","name":"唐僧"[^\]]+红金格纹锦襕袈裟/u)
  assert.doesNotMatch(calls[1],/假档案/u)
})

test('decorative field names map back to one exact source quote without weakening factual checks',async()=>{
  const text='\\*\\*收幅状态：\\*\\*入场「镜片仅右侧亮起红灯」'
  const evidence='【收幅状态：】入场「镜片仅右侧亮起红灯」'
  const check=(source,quote)=>auditProductionArtifact({stage:'continuity',text:source,selection:{model:'stub'},bridge:{completeJson:async()=>({findings:[{claim:'复核侧别',evidence:quote}]})}})
  const r=await check(text,evidence)
  assert.deepEqual(r.errors,[])
  const [f]=r.findings.filter(row=>row.source==='model')
  assert.equal(f.evidence,'收幅状态：\\*\\*入场「镜片仅右侧亮起红灯」')
  assert.ok(text.includes(f.evidence))
  for(const result of [await check(text,evidence.replace('右','左')),await check(text+text,evidence),await check('收幅状态：入场「镜片仅右侧亮起红灯」',evidence)]){
    assert.ok(result.errors.length)
    assert.ok(!result.findings.some(f=>f.source==='model'))
  }
})

test('multi-batch reviews retain the pickup header with the prompt and its local clock',async()=>{
  const heading='#### 应急单镜 C · S21（13s）'
  const text=['旁白。'.repeat(15300),heading,'\x60\x60\x60text','[00:00-00:13] '+ '风声。'.repeat(1100),'\x60\x60\x60','## 8. 摄影机与切点'].join('\n')
  const bridge={completeJson:async()=>({summary:'检查完成',findings:[]})}
  const {batches}=await auditProductionArtifact({bridge,stage:'continuity',text,selection:{provider:'m',model:'stub'}})
  assert.equal(batches.length,2)
  assert.equal(batches[0].end,text.indexOf(heading))
  assert.equal(batches[1].start,batches[0].end)
  assert.equal(batches[1].end,text.length)
})
