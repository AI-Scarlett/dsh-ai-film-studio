import assert from 'node:assert/strict'
import test from 'node:test'
import {developStory} from '../src/story-development.mjs'
import {GATE0_RULES} from '../src/production/story-acts.mjs'
import {events,body,prose,plan} from './fixtures/gate-evidence.mjs'
const rule='AI_BUDGET_EXCEEDED'
const wrong={rule_id:rule,status:'FAIL',evidence:events[0],field:'five_act_narrative.total_char_count',fix_instruction:'按普通发声约每秒3.8字核算，压缩正文。'}
const ok={rule_id:rule,status:'PASS',evidence:events[0]}
const valid={...wrong,fix_instruction:'存在实际走位时间不足的问题，核对动作与停顿。'}
async function run(answers,first=[wrong],requirement,repairLimit=0){
 const calls=[],bible=plan()
 bible.visual_events[2].preconditions.P1='小秋库房'
 const out=await developStory({completeJson:async r=>{
   if(r.label.includes('圣经1'))return bible
   if(!r.label.includes('Gate0'))return {}
   calls.push(r)
   if(r.repair)return {checks:answers}
   return {checks:[...GATE0_RULES.filter(k=>k!==rule).map(rule_id=>({rule_id,status:'PASS',evidence:rule_id==='DRAMA_FLAT_ENDING'?events[2]:events[0]})),...first]}
 }},{logline_idea:body,requirement},{prose,originalProse:body,faithfulProse:true,targetSec:25,repairLimit,sparseStateReview:true})
 return {calls,out}
}
test('无发言却按全文朗读退稿时仅重审预算，拒绝根据同轮通过自动放行',async()=>{
 const {calls,out}=await run([ok],[wrong,ok])
 assert.equal(calls.length,2)
 assert.match(calls[1].system,/发言为零/u)
 assert.ok(!calls[1].system.includes(wrong.fix_instruction))
 assert.equal(out.review.passed,true)
 assert.equal(out.review.timing_dispute.field,wrong.field)
})
test('重复套用朗读速度、缺项或无效引证都保留阻断，不让作者按错误计时删正文',async()=>{
 for(const rows of [[wrong],[],[{...ok,evidence:'不存在的引文'}],[ok,wrong]]){
  const {calls,out}=await run(rows)
  assert.equal(calls.length,2)
  assert.equal(out.reason,'GATE0')
  assert.equal(out.review.passed,false)
  assert.equal(out.failed_items[0].rule_id,rule)
  assert.equal(out.handoff,null)
 }
})
test('正常动作预算反对照常退回，补证时发现真实问题同样保留',async()=>{
 for(const [first,n] of [[[valid],1],[[wrong,valid],1],[[valid,wrong],1],[[wrong],2]]){
  const {calls,out}=await run([valid],first)
  assert.equal(calls.length,n)
  assert.equal(out.reason,'STORY_REVISION')
  assert.equal(out.failed_items[0].fix_instruction,valid.fix_instruction)
 }
})

test('明确要求全文朗读时仍核对口播时长，不能用空发言表忽略要求',async()=>{
 const {out,calls}=await run([],[wrong],'全文朗读')
 assert.equal(out.reason,'STORY_REVISION')
 assert.equal(calls.length,1)
 assert.equal(out.failed_items[0].field,wrong.field)
})

const implied={...wrong,fix_instruction:'按单片25秒上限重新核算可用叙述字数；当前总字数135，需压缩或明确以画面承载非口播信息，并同步更新字数。'}
test('无对白按可用叙述字数退回，未给出每秒字数也应单独复核',async()=>{
 const {out,calls}=await run([ok],[implied])
 assert.equal(calls.length,2)
 assert.ok(out.review.passed)
 assert.equal(out.review.timing_dispute.fix_instruction,implied.fix_instruction)
 const again=await run([implied],[implied])
 assert.equal(again.out.reason,'GATE0')
 assert.ok(!again.out.review.passed)
})
test('不以零对白排除画面阅读、真实走位、明确限字或全文口播',async()=>{
 for(const [more,requirement] of [['画面文字阅读超时'],['漏登旁白'],['走位超时'],['明确限制总字数'],['','全文口播'],['','正文最多100字']]){
  const {out,calls}=await run([],[{...implied,fix_instruction:implied.fix_instruction+more}],requirement)
  assert.equal(calls.length,1)
  assert.equal(out.reason,'STORY_REVISION')
 }
})

test('复核时提供逐事件估时，目标秒数只读，退回目标字段不得触发改档',async()=>{
 const reason={...wrong,field:'targetSec',fix_instruction:'给出动作时长，调整目标秒数。'}
 const {calls,out}=await run([reason],[implied],undefined,4)
 assert.equal(calls.length,2)
 assert.match(calls[1].system,/targetSec.*只读.*逐事件.*下限/u)
 assert.ok(!calls[1].system.includes(events[0]))
 assert.equal(out.reason,'GATE0')
 assert.equal(out.review.passed,false)
 assert.equal(out.handoff,null)
 assert.equal(out.failed_items[0].field,'targetSec')
 assert.ok(!Object.hasOwn(out.bible,'targetSec'))
})

test('无发言稿预算初审缺证时补证先给动作估时，补证仍套叙述语速不许压缩正文',async()=>{
 const row={...wrong,fix_instruction:'将叙述压缩至25秒内可承载的字数；按每秒约3.8字估算，120字超出时长上限。'}
 const {calls,out}=await run([row],[{...ok,evidence:'按目标秒数判断'}])
 assert.equal(calls.length,2)
 assert.match(calls[1].system,/事件登记发言为零.*逐事件/u)
 assert.doesNotMatch(calls[1].system,/上次按全文发声/u)
 assert.equal(out.reason,'GATE0')
 assert.equal(out.handoff,null)
 assert.ok(out.failed_items[0].review_gap)
})

test('无发言按总字数折算发声秒数，未写每秒速率也要核对实际动作',async()=>{
 const note='按75秒上限重剪正文；现有319字按普通发声约需84秒，另须预留停顿。'
 const claim={...wrong,fix_instruction:note}
 for(const [answers,reason] of [[[valid],'STORY_REVISION'],[[claim],'GATE0'],[[],'GATE0']]){
  const {out,calls}=await run(answers,[claim])
  assert.equal(calls.length,2)
  assert.match(calls[1].system,/发言为零.*动作时长下限/u)
  assert.equal(out.reason,reason)
  assert.equal(out.handoff,null)
 }
 for(const [extra,requirement] of [['漏登发言'],['表演超时'],['实际动作需90秒'],['有字幕阅读'],['','全文口播'],['','正文最多100字']]){
  const {calls,out}=await run([],[{...claim,fix_instruction:note+extra}],requirement)
  assert.equal(calls.length,1)
  assert.equal(out.reason,'STORY_REVISION')
 }
})

test('只引用正文总字数和目标秒数要求压缩，补查可见动作，真实异议仍拒绝',async()=>{
 const noBasis={...wrong,evidence:String(body.replace(/\s/gu,'').length),
  fix_instruction:'压缩正文，使单片内容适配25秒时长上限；保留原文事件顺序、明示因果与引语原词。'}
 const {calls,out}=await run([valid],[noBasis])
 assert.equal(calls.length,2)
 assert.match(calls[1].system,/动作.*下限/u)
 assert.equal(out.failed_items[0].fix_instruction,valid.fix_instruction)
 const repeat=await run([noBasis],[noBasis])
 assert.equal(repeat.out.reason,'GATE0')
 assert.equal(repeat.out.review.passed,false)
 for(const [note,requirement] of [['另有字幕阅读时间不足。'],['走位超时。'],['需30秒。'],['','全文口播'],['','上限20字']]){
  const actual=await run([],[{...noBasis,fix_instruction:noBasis.fix_instruction+note}],requirement)
  assert.equal(actual.calls.length,1)
  assert.equal(actual.out.reason,'STORY_REVISION')
 }
})
