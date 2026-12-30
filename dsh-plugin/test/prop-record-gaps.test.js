import test from 'node:test'
import assert from 'node:assert/strict'
import {resolveTransitions} from '../src/story-transitions.mjs'

async function run(state,prop=true){
 const quotes=['阿莲把箱子放在马车上。','次日，路人在城外看到箱子。']
 const key=prop?'P1':'知情'
 const bible={world_and_assets:{core_props:[{prop_id:'P1',name:'箱子'}]},visual_events:quotes.map((quote,i)=>({
  event_id:'V'+(i+1),source_quote:quote,description:quote,preconditions:{[key]:i?state:'出发前'},end_state:{[key]:i?'城外':'放至车上'}}))}
 const errors=[{field:'visual_events.1.preconditions',message:'核对',transition:{key,from:0,to:1}}]
 const calls=[]
 const accepted=await resolveTransitions({request:{},prose:{body:quotes.join('')},bible,errors,report(){},repairLimit:1,round:1,
  bridge:{async completeJson(r){
   calls.push(JSON.parse(r.prompt))
   return {rows:[{id:'T1',quote:quotes[1],reason:'未说明如何运送',...(calls.length===1?{kind:'elapsed'}:{status:'FAIL'})}]}
  }}})
 assert.equal(calls.length,2)
 assert.deepEqual(accepted,[])
 assert.equal(errors.length,1)
 return calls.map(c=>c.partialIds)
}
test('未载、未述等明确缺口同时送场记和责编，反对仍然阻断',async()=>{
 for(const state of ['具体位置未载','原文未述该时刻箱子的位置或持有人','原文未载此时箱子的持有者或位置','此前由谁持有，原文未写明','位置没有交代','原稿未提及来源','文中未明示关系']){
  assert.deepEqual(await run(state),[['T1'],['T1']],state)
 }
})
test('动作与位置未变均不视作信息缺口，人物知情不触发实物规则',async()=>{
 for(const s of ['马车未载人','马车未载箱子','车上未载货物','位置未变化','原文记叙马车未载货','在原处','箱子已被装载']){
  assert.deepEqual(await run(s),[undefined,undefined],s)
 }
 assert.deepEqual(await run('原文未述该时刻他是否知情',false),[undefined,undefined])
})
