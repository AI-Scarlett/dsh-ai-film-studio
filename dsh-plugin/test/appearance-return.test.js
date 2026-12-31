import test from 'node:test'
import assert from 'node:assert/strict'
import {runCrewRole} from '../src/crew/runner.mjs'
import {crewSnapshot} from '../src/production/run-store.mjs'
import {sourceKey} from '../src/crew/workflow.mjs'
import {ROLES} from '../src/crew/roles.mjs'
const message='C001 的只读字段 visual_dna_locked.body_proportion 将其写为“成人比例”。原文未载年龄，须退回造型岗。'
const ticket={owner:'07',code:'asset',message,shot_ids:[]}
const route={decision:'route',issues:[message],patches:[],tickets:[ticket]}
function run({repeat=false,allow=true,wrong=false,prior,lead}={}){
 const state={history:[],outputs:prior?{'07':prior}:{},trace:[],checkpoints:{},partial:{}}
 const project={project_id:'courtyard',auto_draft:true,storyboard_settings:{},shots:[],characters:[{character_id:'C001',name:'客人'}],screenplays:[{version:1,body:'客人经过。'}]}
 for(const role of ROLES.slice(0,3)){
   const data=role.id==='01'?{screenplay_text:'客人经过。'}:role.id==='02'?{overall_score:90}:{characters:project.characters}
   state.outputs[role.id]={data,version:1,generation_status:'completed',source_key:sourceKey(project,role),dependencies:Object.fromEntries(role.upstream.map(id=>[id,1]))}
 }
 const calls=[],store=crewSnapshot(state,()=>{})
 let count=0
 const bridge={stageReview:true,async complete(req){
   calls.push('生成')
   count++
   if(count>1)assert.match(req.prompt,/本批重新设计.*成人比例/u)
   return JSON.stringify({character_visual_assets:[{character_id:'C001',visual_dna_locked:{body_proportion:wrong?'体型未明':count===1||repeat?'成人比例':'年龄未明'},base_reference_sheet_spec:{prompt_zh:'角色',prompt_en:'Character'}}]})
 },async completeJson(req){
   calls.push('复核')
   if(calls.length===2){
     assert.match(req.system,/设计提案的发型、发色.*禁止猜测年龄或族裔/u)
     assert.match(req.system,/owner="07".*shot_ids=\[\].*message 逐字/u)
   }
   if(count>1 && !repeat)return {decision:'pass',issues:[],patches:[]}
   const reply=structuredClone(route)
   if(lead)reply.tickets[0].message=reply.issues[0]=lead+'visual_dna_locked.body_proportion 将未有依据的“成人比例”写入锁定造型事实，须退回造型岗重做。'
   return reply
 }}
 const result=runCrewRole({bridge,store,project,roleId:'07',model:{provider:'mock',model:'review'},autoDraft:true,allowBatchRedesign:allow,skip_upstream_reason:'test'})
 return {calls,result,state}
}
test('本岗新生成的只读造型事实有误，保留否决，重做一次并独审',async()=>{
 const {calls,result}=run()
 const {output}=await result
 assert.deepEqual(calls,['生成','复核','生成','复核'])
 assert.equal(output.data.character_visual_assets[0].visual_dna_locked.body_proportion,'年龄未明')
 assert.equal(output.raw_batches[0].stage_review.status,'blocked')
 assert.equal(output.raw_batches[1].stage_review.status,'passed')
})
test('重做仍被否决、预算不足、依据不符，均不放行',async()=>{
 for(const [params,count] of [[{repeat:true},2],[{allow:false},1],[{wrong:true},1]]){
  const {calls,result}=run(params)
  await assert.rejects(result,{code:'STAGE_REVIEW_BLOCKED'})
  assert.equal(calls.filter(x=>x==='生成').length,count)
 }
})
test('人工批准或锁定的既有交付不进入自动重做',async()=>{
 for(const status of ['APPROVED','LOCKED']){
  const prior={version:1,mode:'formal',status,human_decision:{action:'approve'},data:{character_visual_assets:[]}}
  const {result,calls,state}=run({prior})
  await assert.rejects(result,{code:'ROLE_LOCKED'})
  assert.deepEqual(calls,[])
  assert.deepEqual(state.outputs['07'],prior)
 }
})

test('按 characters/角色编号/字段退单仍须核实本岗草稿和原值，并独立复审',async()=>{
 const lead='characters/C001/'
 const {result,calls}=run({lead})
 const {output}=await result
 assert.deepEqual(calls,['生成','复核','生成','复核'])
 assert.equal(output.raw_batches[0].stage_review.status,'blocked')
 assert.equal(output.raw_batches[1].stage_review.status,'passed')
 for(const params of [{lead:'characters/C002/'},{lead:'props/C001/'},{lead:'characters/C001/other/'},{lead,wrong:true},{lead,allow:false}]){
   const failed=run(params)
   await assert.rejects(failed.result,{code:'STAGE_REVIEW_BLOCKED'})
   assert.equal(failed.calls.filter(c=>c==='生成').length,1)
 }
})
