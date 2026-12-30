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
test('场记与独审分别核实观察者和物件所在，保留独审否决',async()=>{
 for(const r of await inspect()){
  assert.deepEqual(JSON.parse(r.prompt).sightingIds,['T1'])
  assert.match(r.system,/观察者所在.*交接.*conflict/u)
 }
})
test('未见、引语、旁物和明确移动不能借观察提示放行',async()=>{
 for(const quote of ['小明没有看见信封。','小明说：「看见信封了。」','小明看见茶壶，又想起信封。','小明看见信封，拿走信封。','小明看见信封，把它交给姐姐。','小明要去看信封。']){
  for(const r of await inspect({quote}))assert.equal(JSON.parse(r.prompt).sightingIds,undefined,quote)
 }
})
test('两端须指向登记实物，明确持有人变化仍交原规则核实',async()=>{
 for(const args of [{initial:'母亲把茶壶放在桌上。'},{asset:'茶壶'},{before:'小明持有',after:'母亲持有'}]){
  for(const r of await inspect(args))assert.equal(JSON.parse(r.prompt).sightingIds,undefined)
 }
})
