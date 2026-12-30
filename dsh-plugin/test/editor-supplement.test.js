import assert from 'node:assert/strict'
import test from 'node:test'
import {developStory} from '../src/story-development.mjs'
import {GATE0_RULES} from '../src/production/story-acts.mjs'
import {events,body,prose,plan} from './fixtures/gate-evidence.mjs'

const missing='AI_ERA_ANACHRONISM'
const pass={rule_id:missing,status:'PASS',evidence:'1999年夏'}
const objection={rule_id:'AI_MATERIAL_LOGIC_ERR',status:'FAIL',field:'visual_events[0].end_state.P1',
 evidence:'小秋库房',fix_instruction:'核查货箱位置。'}

async function run(extra,first=[]){
 const calls=[]
 const bible=plan()
 bible.visual_events[2].preconditions.P1='小秋库房'
 const out=await developStory({completeJson:async req=>{
  if(req.label.includes('圣经1'))return bible
  if(!req.label.includes('Gate0'))return {}
  calls.push(req)
  if(req.repair)return {checks:extra}
  const checks=GATE0_RULES.filter(k=>k!==missing).map(rule_id=>({
   rule_id,status:'PASS',evidence:rule_id==='DRAMA_FLAT_ENDING'?events[2]:events[0]
  }))
  return {checks:[...checks,...first]}
 }},{logline_idea:body},{prose,targetSec:25,repairLimit:0,faithfulProse:true,sparseStateReview:true})
 assert.equal(calls.length,2)
 return {out,calls}
}
test('未分组补证只要求缺项，首审即指明首尾幕字段与单值引证',async()=>{
 const {calls:[first,retry]}=await run([])
 assert.ok(retry.system.includes('本次仅审查以下规则：'+missing+'。'))
 assert.ok(!retry.system.includes('DRAMA_SLOW_OPENING'))
 assert.match(first.system,/act_1_setup.*act_5_resolution/u)
 assert.match(first.system,/不复制 JSON 键名/u)
})
test('补证带回其他项的明确反对时撤销先前通过，不能进入节拍',async()=>{
 const {out}=await run([pass,objection])
 assert.equal(out.reason,'GATE0')
 assert.deepEqual(out.failed_items,[objection])
 assert.equal(out.handoff,null)
})
test('同一字段不同意见一并保留，完全相同意见只保留一次',async()=>{
 const second={...objection,fix_instruction:'核查交接人。'}
 const {out}=await run([pass],[objection,second,second])
 assert.deepEqual(out.failed_items,[{...objection,related:[{field:second.field,evidence:second.evidence,fix_instruction:second.fix_instruction}]}])
})
test('多余通过不能抹去异议，未知规则与缺证通过不计为补证',async()=>{
 const {out}=await run([{...objection,status:'PASS'},{...objection,rule_id:'OTHER'},{...pass,evidence:'原稿未记载的地点'}],[objection])
 assert.deepEqual(out.failed_items.map(x=>x.rule_id),[objection.rule_id,missing])
 assert.ok(out.failed_items.at(-1).review_gap)
 assert.equal(out.handoff,null)
})
