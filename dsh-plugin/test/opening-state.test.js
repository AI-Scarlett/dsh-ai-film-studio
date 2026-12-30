import test from 'node:test'
import assert from 'node:assert/strict'
import {resolveTransitions} from '../src/story-transitions.mjs'

async function inspect({quote='小明走到桥头，看见信封，随后对小红说：「找到了。」',initial='母亲把信封放在石桌上。',before='信封如何来到眼前未交代',asset='母亲的信封',after='石桌上，持有人不详'}={}){
 const bible={world_and_assets:{core_props:[{prop_id:'P1',name:asset}]},visual_events:[initial,quote].map((source_quote,i)=>({
   source_quote,event_id:'V'+(i+1),description:source_quote,preconditions:{P1:i?before:'母亲持有'},end_state:{P1:i?'看过信封':after}}))}
 const errors=[{field:'visual_events.1.preconditions',message:'冲突',transition:{key:'P1',from:0,to:1}}]
 const calls=[],original=structuredClone(bible)
 const accepted=await resolveTransitions({request:{},prose:{body:initial+quote},bible,errors,report:()=>{},repairLimit:1,round:1,
  bridge:{async completeJson(r){
    calls.push(r)
    return {rows:[{id:'T1',quote,reason:'需核对物件是否移动',...(calls.length===1?{kind:'elapsed'}:{status:'FAIL'})}]}
  }}})
 assert.deepEqual(accepted,[])
 assert.deepEqual(bible,original)
 assert.ok(errors[0].evidence)
 assert.equal(calls.length,2)
 return calls
}
test('查看后直接打开物品时，两岗均须区分原地操作与实际转移',async()=>{
 const data={quote:'小明打开信封验看。',initial:'小明查看信箱，信封仍完好。',before:'打开前的位置未载',after:'信封在信箱中。'}
 for(const r of await inspect(data)){
   assert.deepEqual(JSON.parse(r.prompt).openingIds,['T1'])
   assert.match(r.system,/打开.*原地.*交接/u)
 }
 for(const quote of ['他取走信封，打开信封。','他说：「打开信封。」','他没打开信封。','他打开信箱。','他准备打开信封。'])
   for(const r of await inspect({...data,quote}))assert.equal(JSON.parse(r.prompt).openingIds,undefined)
})
test('上次明确状态与期间空白同时标记给两岗，不能据此替代本次状态或自动放行',async()=>{
 for(const [before,flag] of [
  ['上次明确状态为被纸包裹并随纸包塞进树孔；其间状态未载。',true],
  ['上次明确状态为被纸包裹；本次仍在树孔；其间状态未载。',false],
  ['当时位置不明。',false]
 ]){
  const calls=await inspect({before,quote:'二三年后，他查看树孔，发现纸包依旧完好。',initial:'他将纸包塞入树孔。',asset:'纸包'})
  for(const call of calls){
    assert.deepEqual(JSON.parse(call.prompt).priorOnlyIds,flag?['T1']:undefined)
    assert.equal(call.system.includes('上次记录不代表本次状态'),flag)
  }
 }
})
