import test from 'node:test'
import assert from 'node:assert/strict'
import {resolveTransitions} from '../src/story-transitions.mjs'

const quotes=['小梅接住盒子。','隔天，小梅把盒子放在窗台。']
async function collect(before,after){
 const bible={world_and_assets:{core_props:[{prop_id:'P1',name:'盒子'}]},visual_events:quotes.map((quote,i)=>({
   event_id:'V'+(i+1),source_quote:quote,description:quote,preconditions:{P1:i?before:'甲手中'},end_state:{P1:i?'窗台':after}}))}
 const errors=[{field:'visual_events.1.preconditions',message:'冲突',transition:{key:'P1',from:0,to:1}}]
 const calls=[],original=structuredClone(bible)
 const accepted=await resolveTransitions({request:{},prose:{body:quotes.join('')},bible,errors,report:()=>{},repairLimit:1,round:1,
  bridge:{async completeJson(r){
    calls.push(r)
    return {rows:[{id:'T1',quote:quotes[1],reason:'仍需核对实际控制者',...(calls.length===1?{kind:'elapsed'}:{status:'FAIL'})}]}
  }}})
 assert.deepEqual(accepted,[])
 assert.deepEqual(bible,original)
 assert.equal(errors.length,1)
 return {calls,evidence:errors[0].evidence}
}
test('角色之外的实物缺失细节逐维核对，不能代替独立复判或补造状态',async()=>{
 const {calls,evidence}=await collect('小梅持有，地点未交代','小梅接住，地点不明')
 assert.equal(calls.length,2)
 for(const r of calls)assert.match(r.system,/逐项区分已知事实.*位置.*交接.*conflict/u)
 assert.equal(evidence.previous.quote,quotes[0])
 assert.equal(evidence.current.quote,quotes[1])
})
test('两个明确不同的持有人仍是冲突，其他请求和原始依据不受影响',async()=>{
 const {calls,evidence}=await collect('乙手中','小梅手中')
 for(const r of calls)assert.doesNotMatch(r.system,/逐项区分已知事实/u)
 assert.equal(evidence.previous.quote,undefined)
})
