import test from 'node:test'
import assert from 'node:assert/strict'
import {stateErrors} from '../src/story-evidence.mjs'
import {developStory} from '../src/story-development.mjs'
import {body,prose,plan} from './fixtures/gate-evidence.mjs'
import {definitionErrors} from '../src/story-utterances.mjs'

test('缺口和名称释义不能充当镜头动作，保留真实动作与有上下文的说明',()=>{
 const check=required_actions=>{
  const b=plan()
  b.visual_events[0].required_actions=required_actions
  return stateErrors(b,{production:true}).filter(e=>e.field.endsWith('required_actions'))
 }
 for(const s of ['原文未载具体可见动作','暂无可见证据。','未提供可见动作。','被称作“海门”','无'])
  assert.equal(check([s]).length,1,s)
 for(const s of ['他放下杯子，具体落点未载。','他被称作“海门”后笑起来。','他举手。','未提供可见动作，但她已经进屋。'])
  assert.deepEqual(check([s]),[])
 assert.deepEqual(check(['暂无可见证据。','她提起箱子。']),[])
})
test('仅补动作后仍为缺口，不送到责编，不再编造动作',async()=>{
 const b=plan(),sent=[]
 b.visual_events[2].preconditions.P1='小秋库房'
 b.visual_events[0].required_actions=[]
 const result=await developStory({completeJson:async r=>{
   sent.push(r)
   if(sent.length===1)return b
   return {patches:[{field:'visual_events.0.required_actions',value:['原文未载具体可见动作']}]}
 }},{logline_idea:body},{prose,faithfulProse:true,sparseStateReview:true,targetSec:25,repairLimit:4})
 assert.equal(sent.length,2)
 assert.match(sent[1].prompt,/不在数组内写说明/u)
 assert.equal(result.reason,'PRE_CHECK')
 assert.equal(result.handoff,null)
})
test('术语在前诗中出现，引用作解释不应变成第三句发言，保留原诗与真实对话',()=>{
 const seed='常行者，谓之行路人。言其远游。甲咏曰：「相逢有行路。」乙答曰：「归来。」'
 const begin='甲咏曰：「相逢有行路。」'
 const check=t=>definitionErrors(seed,begin+t+'乙答曰：「归来。」')
 for(const t of ['诗中的“行路”借远游作比。','诗中的「行路」指长途。'])
  assert.match(check(t)[0],/第2处.*不.*原诗/u)
 for(const t of ['诗中的行路指长途。','乙问：「行路」','诗中的“别词”借远游作比。','诗中的“行路”响起。'])
  assert.deepEqual(check(t),[])
})
