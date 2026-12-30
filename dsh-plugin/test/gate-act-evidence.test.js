import assert from 'node:assert/strict'
import test from 'node:test'
import {developStory} from '../src/story-development.mjs'
import {events,body,prose,plan} from './fixtures/gate-evidence.mjs'

test('首尾幕补证分别标明误引位置和允许范围，原样重交仍阻断',async()=>{
 const replies=[]
 const bible=plan()
 bible.visual_events[2].preconditions.P1='小秋库房'
 const result=await developStory({completeJson:async r=>{
   if(r.label.includes('圣经1'))return bible
   replies.push(r)
   return {checks:['DRAMA_SLOW_OPENING','DRAMA_FLAT_ENDING'].map(rule_id=>({rule_id,status:'PASS',evidence:events[1]}))}
 }},{logline_idea:body},{prose,targetSec:25,repairLimit:0})
 assert.equal(replies.length,2)
 assert.equal(result.reason,'GATE0')
 for(const [i,key] of ['act_1_setup','act_5_resolution'].entries()){
   const id=['DRAMA_SLOW_OPENING','DRAMA_FLAT_ENDING'][i]
   const item=result.failed_items.find(x=>x.rule_id===id)
   assert.ok(item.review_gap)
   assert.ok(replies[1].system.includes(id+' 仅从 five_act_narrative.'+key))
   assert.ok(item.fix_instruction.includes(key))
 }
 assert.match(replies[1].system,/上次引文匹配第3幕/u)
 assert.ok(!replies[1].system.includes(events[1]))
 assert.equal(result.handoff,null)
})

test('补证只定位被删去中间字的幕号，不能代填引文或把近似匹配当作通过',async()=>{
 for(const [evidence,retry] of [['小秋货箱',events[0]],['小秋查名册','小秋查名册'],['小秋阅名册',events[1]],['小秋名册','小秋名册'],['小秋-名册',events[1]]]){
  const replies=[],bible=plan()
  bible.visual_events[2].preconditions.P1='小秋库房'
  const rule_id='AI_SAFETY_VIOLATION'
  const result=await developStory({completeJson:async r=>{
   if(r.label.includes('圣经1'))return bible
   replies.push(r)
   return {checks:[{rule_id,status:'PASS',evidence:r.repair?retry:evidence}]}
  }},{logline_idea:body},{prose,targetSec:25,repairLimit:0})
  assert.equal(replies.length,2)
  const hint=replies[1].system
  assert.ok(!hint.includes(evidence))
  if(['小秋货箱','小秋-名册'].includes(evidence))assert.doesNotMatch(hint,/疑似跳字/u)
  else {
   assert.match(hint,/AI_SAFETY_VIOLATION.*疑似跳字.*act_3_twist/u)
   assert.match(hint,/风险行为本身/u)
  }
  const row=result.review.checks.find(x=>x.rule_id===rule_id)
  assert.equal(row.status,events.includes(retry)?'PASS':'FAIL')
  if(row.status==='FAIL')assert.ok(row.review_gap && !row.evidence)
 }
})
