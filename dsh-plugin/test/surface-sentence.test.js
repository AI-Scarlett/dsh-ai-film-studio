import assert from 'node:assert/strict'
import test from 'node:test'
import {stateErrors} from '../src/story-evidence.mjs'
function check(name,phrase,other,extra=[]){
 const props=[{prop_id:'P1',name:'纸条'},{prop_id:'P2',name},...extra]
 const bible={world_and_assets:{core_props:props},visual_events:[{event_id:'V1',required_actions:['看纸条'],required_props:['P1','P2'],preconditions:{P1:'未载',P2:phrase},end_state:{P1:other,P2:phrase}}]}
 return stateErrors(bible,{production:true})
}
test('承载物自身重复出现在位置描述中，两端均须复核',()=>{
 for(const [name,phrase] of [['案','本事件案上有案；材质未载。'],['案','处理公务时，原文明确案上有案；材质未载。'],['书桌','书桌上放着书桌。'],['箱子','箱子里有箱子。']]){
  const issues=check(name,phrase,'位置未载。')
  assert.deepEqual(issues.map(e=>e.field),['visual_events.0.preconditions','visual_events.0.end_state'])
  assert.ok(issues.every(e=>e.message.includes('P2')&&e.message.includes('另一件')))
 }
})
test('位置指向不同对象、问句、否定、题字和同名登记不拦截',()=>{
 for(const phrase of ['案上有案件。','案上有案卷；未交代。','案上有案牍。','桌案上有案件。','案上有帖子。','案上有案？','未说明案上有案。','原文未明确案上有案。','无证据表明案上有案。','「案上有案。」','案上有另一张案。','案上有案。另有一案。'])
  assert.deepEqual(check('案',phrase,'位置未载。'),[])
 assert.deepEqual(check('案','案上有案。','位置未载。',[{prop_id:'P3',name:'案'}]),[])
})
