import test from 'node:test'
import assert from 'node:assert/strict'
import {checkExtraction} from '../src/story-evidence.mjs'
import {developStory} from '../src/story-development.mjs'
import {body,prose,plan} from './fixtures/gate-evidence.mjs'
const none='原文未提供可见证据；这里只有听闻，无法确认可表演的反应。'
const check=values=>{
 const b=plan()
 b.visual_events[0].required_visual_evidence=values
 return checkExtraction(b,prose).filter(x=>x.code==='MISSING_VISUAL_EVIDENCE')
}
test('缺口说明与占位字符串不能单独作为可见证据',()=>{
 for(const v of [[none],['暂无可见证据'],['无','待补'],['原文没有写明可见动作。'],['N/A']])
   assert.equal(check(v).length,1,v.join())
 for(const v of [['原文未提供可见证据，但她看向窗外。'],['无声地合上门'],['无字的墙面'],['无人进屋'],['门已关上',none],['无对白'],['此处没有说明消息来源']])
   assert.deepEqual(check(v),[])
})
test('返修后仍明确没有证据时在本岗停止，不把上轮缺口交给下游作通过依据',async()=>{
 const b=plan(),calls=[]
 b.visual_events[2].preconditions.P1='小秋库房'
 b.visual_events[0].required_visual_evidence=[]
 const result=await developStory({completeJson:async r=>{
   calls.push(r.label)
   if(calls.length===1)return b
   return {patches:[{field:'visual_events.0.required_visual_evidence',value:[none]}]}
 }},{logline_idea:body},{prose,faithfulProse:true,sparseStateReview:true,targetSec:25,repairLimit:4})
 assert.equal(calls.length,2)
 assert.equal(result.reason,'PRE_CHECK')
 assert.equal(result.failed_items[0].code,'MISSING_VISUAL_EVIDENCE')
 assert.equal(result.handoff,null)
})
test('引述背景后再声明无据，仍不属于画面证据',()=>{
 for(const value of ['原文仅载甲听闻乙的来历，未提供可确认的可见动作或反应依据；消息来源亦未交代。','正文只说他想离去，未给出可见动作。','文中没有可确认的画面证据。'])
  assert.equal(check([value]).length,1)
 for(const value of ['正文只说他想离去，未给出可见动作，但他已经转身。','未给出可见动作。她停在门边。'])
  assert.deepEqual(check([value]),[])
})
test('专门退修可见证据后只返回空表，保留缺口而不反复派单',async()=>{
 const b=plan(),calls=[]
 b.visual_events[2].preconditions.P1='小秋库房'
 b.visual_events[0].required_visual_evidence=[none]
 const result=await developStory({completeJson:async r=>{
  calls.push(r.label)
  if(calls.length===1)return b
  return {patches:[{field:'visual_events[0].required_visual_evidence',value:[]}]}
 }},{logline_idea:body},{prose,faithfulProse:true,sparseStateReview:true,targetSec:25,repairLimit:4})
 assert.equal(calls.length,2)
 assert.equal(result.reason,'PRE_CHECK')
 assert.equal(result.handoff,null)
 assert.match(result.failed_items[0].field,/required_visual_evidence/u)
})
test('明确标为缺证的单项说明不是正面证据，另有可见事实仍交给责编核对',()=>{
 for(const text of ['缺少可见依据：原文仅交代甲听闻乙有才并欲挫其言辞，未记载可表演的动作或反应。','没有画面证据:只有内心独白。','缺乏可见动作依据。'])
   assert.equal(check([text]).length,1,text)
 for(const text of ['缺少可见依据：消息未交代，但她已经转身。','缺少可见依据：无人作证。她已转身。','她写下“缺少可见依据”。'])
   assert.deepEqual(check([text]),[])
})
test('可见证据定向退修附本事件摘录并约定空数组表明无据',async()=>{
 const b=plan(),calls=[]
 b.visual_events[2].preconditions.P1='小秋库房'
 b.visual_events[0].required_visual_evidence=[none]
 const result=await developStory({completeJson:async r=>{
   calls.push(r)
   if(calls.length===1)return b
   return {patches:[{field:'visual_events.0.required_visual_evidence',value:[]}]}
 }},{logline_idea:body},{prose,faithfulProse:true,sparseStateReview:true,targetSec:25,repairLimit:4})
 assert.equal(calls.length,2)
 assert.ok(!calls[0].prompt.includes('无据时返回'))
 assert.ok(calls[1].prompt.includes('无据时返回'))
 assert.ok(calls[1].prompt.includes(JSON.stringify({field:'visual_events.0.required_visual_evidence',value:[]})))
 assert.ok(calls[1].prompt.includes(JSON.stringify({quote:prose.events[0]})))
 assert.equal(result.reason,'PRE_CHECK')
 assert.equal(result.failed_items[0].code,'SCHEMA')
})
