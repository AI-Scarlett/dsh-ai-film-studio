import assert from 'node:assert/strict'
import test from 'node:test'
import {stateErrors} from '../src/story-evidence.mjs'
function issues(name,loc,other,production=true,extra=[]){
 const props=[{prop_id:'P1',name:'信'},{prop_id:'P2',name},...extra]
 const bible={world_and_assets:{core_props:props},visual_events:[{event_id:'V1',required_actions:['看信'],required_props:['P1','P2'],preconditions:{P1:'下落不明',P2:'在场'},end_state:{P1:other,P2:loc}}]}
 return stateErrors(bible,{production})
}
test('同一处有另一件物品时，不能把它的位置直接填给承载物',()=>{
 for(const [name,loc] of [['案','案上'],['书桌','书桌上'],['柜子','柜子里'],['木箱','木箱内']]){
  const errors=issues(name,loc+'；材质未载。',loc+'；被看见。')
  assert.equal(errors.length,1)
  assert.equal(errors[0].field,'visual_events.0.end_state')
  assert.ok(errors[0].message.includes('P2')&&errors[0].message.includes('P1'))
 }
})
test('不误伤承载说明、位置未定、上方摆放其他物件、同名物件、非生产模式',()=>{
 for(const value of ['在场','案上有一封信','案上放置信件','另一张案上','案上；有信。','位置未载。'])
  assert.deepEqual(issues('案',value,'案上'),[])
 assert.deepEqual(issues('案','案上','桌上'),[])
 assert.deepEqual(issues('案','案上','案上',false),[])
 assert.deepEqual(issues('案','案上','案上',true,[{prop_id:'P3',name:'案'}]),[])
})
