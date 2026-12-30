import test from 'node:test'
import assert from 'node:assert/strict'
import {resolveTransitions} from '../src/story-transitions.mjs'
import {extractionRules,stateErrors} from '../src/story-evidence.mjs'

test('区分文书的内容与载体，不把谈论视为持有，未记载细节不能补造',()=>{
 assert.match(extractionRules,/内容.*实物载体.*谈论.*交接/u)
 assert.doesNotMatch(extractionRules,/必须以其编号作状态键记录前后持有者或位置/u)
 const errors=stateErrors({visual_events:[{required_props:['P1'],preconditions:{},end_state:{},required_actions:['展开']}]},{production:true})
 assert.equal(errors.length,2)
 for(const e of errors)assert.match(e.message,/P1.*未交代/u)
})
test('交接证据独立核对仅列出有信息缺口的道具，不能自动认可缺失的持有人',async()=>{
 const quotes=['小梅递上信件和礼盒。','邻居争论信件内容，老张拿起礼盒。']
 const bible={world_and_assets:{core_props:[{prop_id:'P1',name:'信件'},{prop_id:'P2',name:'礼盒'}]},visual_events:quotes.map((source_quote,i)=>({
  source_quote,event_id:'V'+(i+1),required_actions:[source_quote],required_props:['P1','P2'],
  preconditions:i?{P1:'信件位置不明',P2:'老张手中'}:{P1:'小梅手中',P2:'小梅手中'},
  end_state:i?{P1:'持有人未说明',P2:'老张手中'}:{P1:'信件位置未说明',P2:'邻居手中'}}))}
 const errors=stateErrors(bible,{production:true}),calls=[]
 const result=await resolveTransitions({request:{},bible,errors,report:()=>{},repairLimit:1,round:1,prose:{body:quotes.join('')},
  bridge:{async completeJson(req){
    calls.push(req)
    return {rows:['T1','T2'].map(id=>({id,quote:quotes[0],reason:'依据不足',...(calls.length===1?{kind:'elapsed'}:{status:'FAIL'})}))}
  }}})
 assert.equal(calls.length,2)
 for(const req of calls){
  assert.deepEqual(JSON.parse(req.prompt).partialIds,['T1'])
  assert.match(req.system,/partialIds.*必要.*交接/u)
 }
 assert.deepEqual(result,[])
 assert.deepEqual(errors.map(e=>e.transition.key),['P1','P2'])
})
