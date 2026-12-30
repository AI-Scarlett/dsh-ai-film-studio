import test from 'node:test'
import assert from 'node:assert/strict'
import {developStory} from '../src/story-development.mjs'
import {GATE0_RULES} from '../src/production/story-acts.mjs'
import {body,events,prose,plan} from './fixtures/gate-evidence.mjs'
async function run(scene,answer){
 const b=plan(),sent=[]
 b.visual_events[2].preconditions.P1='小秋库房'
 b.world_and_assets.core_props=[{prop_id:'P1',name:'箱',physical_material:'原文未说明材质或加工方式'},{prop_id:'P2',name:'纸',physical_material:'未载'}]
 const result=await developStory({completeJson:async r=>{
   sent.push(r)
   if(sent.length===1)return b
   if(!r.label.includes('Gate0'))return answer
   return {checks:GATE0_RULES.map(rule_id=>{
    if(scene && rule_id==='AI_MATERIAL_LOGIC_ERR')return {rule_id,status:'FAIL',field:'visual_events[0].scene_id',evidence:events[0],fix_instruction:'原文没有交代具体现场，不能确定在此地。'}
    return {rule_id,status:'PASS',evidence:!scene && rule_id==='AI_BUDGET_EXCEEDED'?'箱':rule_id==='DRAMA_FLAT_ENDING'?events[2]:events[0]}
   })}
 }},{logline_idea:body},{prose,faithfulProse:true,sparseStateReview:true,targetSec:25,repairLimit:4})
 return {result,sent}
}
test('地名被责编退回，明确两次空补丁保留原否决，不再消耗相同返修',async()=>{
 const {result,sent}=await run(true,{patches:[]})
 assert.equal(sent.filter(r=>r.label.includes('圣经')).length,3)
 assert.equal(result.reason,'GATE0')
 assert.equal(result.failed_items[0].field,'visual_events[0].scene_id')
 assert.equal(result.handoff,null)
})
test('预算核对重复单字引文时仍拦截，排除无材质说明并指出替代核对位置',async()=>{
 const {result,sent}=await run(false)
 const retry=sent.filter(r=>r.label.includes('Gate0')).at(-1)
 assert.match(retry.system,/单字.*core_scenes\[0\]\.name/u)
 assert.doesNotMatch(retry.system,/core_props\[0\]\.physical_material/u)
 assert.equal(result.reason,'GATE0')
 assert.ok(result.failed_items[0].review_gap)
})
