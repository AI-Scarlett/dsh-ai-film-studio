import test from 'node:test'
import assert from 'node:assert/strict'
import {resolveProductionOptions,sourceVendorIssues} from '../src/production/defaults.mjs'
import {planProduction} from '../src/production/plan.mjs'
import {checkPromptLimit,promptLimitIssues} from '../src/storyboard/prompt-dialect.mjs'
import {capabilityFor} from '../src/storyboard/vendor-capabilities.mjs'
import {lintPromptPackSegment} from '../src/exporters/final-prompt.mjs'

test('source mentions are evidence, never model selection or generic brand guesses',()=>{
  const selected='seedance25@vercel-gateway'
  const text='适合 Seedance 2.5。\r\n建议 MiniMax H3。\r\nminimax-h3@api'
  const [issue]=sourceVendorIssues(text,selected)
  assert.deepEqual(issue.hints,[{name:'MiniMax H3',vendor:'minimax-h3@api',line:2}])
  assert.equal(issue.selected,selected)
  assert.deepEqual(sourceVendorIssues('seedance、wan、MiniMax-H30、minimax-h3@other、minimax-h3.1',selected),[])
  assert.deepEqual(sourceVendorIssues('minimax-h3','minimax-h3@api'),[])
})

test('a model hint does not override explicit selection and unknown limits are grouped per modality',async()=>{
  const text='《钟铺》\n第一场 内 钟表店 日\n小夏抬起头。\n小夏：“慢慢来。”\n后续建议：minimax-h3 参考图生视频'
  const options={vendor:'seedance-2.5',modality:'ref_video'}
  const p=await planProduction({text,options})
  assert.equal(p.options.vendor,'seedance25@vercel-gateway')
  assert.ok(p.issues.some(i=>i.code==='source_vendor_hint'))
  const warnings=p.issues.filter(i=>i.code==='prompt_limit_unverified')
  assert.equal(warnings.length,1);assert.equal(warnings[0].count,p.clips.length)
  assert.equal(warnings[0].maxValue,Math.max(...p.clips.map(c=>[...c.prompt].length)))
  assert.ok(p.clips.every(c=>c.promptMeasure.status==='unverified' && c.promptMeasure.ok===null))
  const h3=await planProduction({text,options:{vendor:'minimax-h3'}})
  assert.ok(h3.clips.every(c=>c.promptMeasure.limit===7000 && c.promptMeasure.status==='within_limit'))
  assert.ok(!h3.issues.some(i=>['source_vendor_hint','prompt_limit_unverified'].includes(i.code)))
})

test('verified limit counts Unicode code points, preserves over-limit errors and never substitutes unofficial token estimates',()=>{
  const h3=capabilityFor('minimax-h3@api'),body='🌱'.repeat(7000)
  assert.equal(checkPromptLimit(body,h3,'ref_video').ok,true)
  const oversize=checkPromptLimit(body+'字',h3,'ref_video')
  assert.equal(oversize.status,'over_limit');assert.equal(oversize.ok,false)
  assert.ok(lintPromptPackSegment({compiled_prompt:body+'字',prompt_measure:oversize}).errors.some(m=>m.includes('7001/7000')))
  const clips=[{id:'a',modality:'t2v',prompt:'图'},{id:'b',modality:'ref_video',prompt:'图2'}]
  const notes=promptLimitIssues(clips,{id:'fixture',prompt_counting:'tokens',prompt_limits:{t2v:10,ref_video:null},limits:{ref_video:20}})
  assert.equal(notes.length,2);assert.equal(notes[0].maxValue,null);assert.equal(notes[1].limit,null)
  assert.equal(clips[0].promptMeasure.value,null);assert.equal(clips[0].promptMeasure.ok,null)
})

test('targetSec accepts millisecond precision but generation maxSec remains a positive integer',()=>{
  for(const value of [124.791,'124.791',0.001,1.001,86400])assert.equal(resolveProductionOptions({target_sec:value}).targetSec,Number(value))
  for(const options of [{targetSec:0},{targetSec:86400.001},{targetSec:1.0001},{maxSec:5.5},{targetSec:true}])assert.throws(()=>resolveProductionOptions(options),{code:'PRODUCTION_INPUT'})
})
