import test from 'node:test'
import assert from 'node:assert/strict'
import {resolveTransitions} from '../src/story-transitions.mjs'
const pair=['他用木杖探了探路。','次日，他又用木杖探路。']
async function review(after,before,failFirst=false){
 const bible={world_and_assets:{core_props:[{prop_id:'P1',name:'木杖'}]},visual_events:pair.map((quote,i)=>({
   event_id:'V'+(i+1),source_quote:quote,description:quote,preconditions:{P1:i?before:'他握着'},end_state:{P1:i?'他握着':after}}))}
 const saved=structuredClone(bible),errors=[{message:'核对',transition:{key:'P1',from:0,to:1}}]
 const calls=[]
 const accepted=await resolveTransitions({request:{},prose:{body:pair.join('')},bible,errors,report(){},round:1,repairLimit:1,
   bridge:{async completeJson(r){
     calls.push(r)
     return {rows:[{id:'T1',quote:pair[1],reason:'需核实必要交接',...(calls.length===1?{kind:failFirst?'conflict':'elapsed'}:{status:'FAIL'})}]}
   }}})
 assert.deepEqual(bible,saved)
 assert.deepEqual(accepted,[])
 assert.equal(errors.length,1)
 assert.equal(calls.length,failFirst?1:2)
 return calls
}
test('前后位置及持有人均未载时分别核实有据事实，独立退回仍有效',async()=>{
 for(const r of await review('具体位置及持有人均未载','位置与持有人皆未载')){
   assert.deepEqual(JSON.parse(r.prompt).partialIds,['T1'])
   assert.match(r.system,/两端都缺.*在场.*交接.*conflict/u)
 }
})
test('对交接有实质异议时禁止续审求通过，不能混同载物及缺载',async()=>{
 const [r]=await review('动作后具体位置与持有人未载','使用前的位置与持有人未载',true)
 assert.match(r.system,/两端都缺/u)
 for(const [a,b] of [['位置未载','甲持有'],['两车均未载货','他未载人'],['甲持有','乙持有']])
   for(const c of await review(a,b))assert.doesNotMatch(c.system,/两端都缺/u)
})
test('位置未载及在场存疑要逐端核对，不能把缺失当断言，也不能忽略同句已知事实',async()=>{
 const a='立碑于河畔；此后具体位置未交代。'
 const b='出发前石碑是否在场及具体位置，原文未交代；只说众人祭碑。'
 for(const r of await review(a,b)){
  assert.deepEqual(JSON.parse(r.prompt).locationGapIds,['T1'])
  assert.match(r.system,/current.before.*肯定.*必要交接/u)
 }
 for(const r of await review(a,'石碑已经移到城内，材料未交代。'))
  assert.equal(JSON.parse(r.prompt).locationGapIds,undefined)
})
