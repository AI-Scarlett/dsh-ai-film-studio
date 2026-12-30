import test from 'node:test'
import assert from 'node:assert/strict'
import * as contracts from '../src/story-development.mjs'
const fixture=()=>({
 world_and_assets:{characters:[{character_id:'C1',name:'猎犬'}],core_props:[{name:'猎犬',prop_id:'P1'},{name:'项圈',prop_id:'P2'}]},
 visual_events:[1,2].map(i=>({event_id:'V'+i,required_props:['P1','P2'],required_characters:['C1'],
  preconditions:{P1:'跟随',P2:'在手'},end_state:{P1:'蹲下',P2:'仍在手中'}}))
})
const review={checks:[{rule_id:'CAST_PROP_OVERLAP',status:'FAIL'}]}
const proposal={patches:[{field:'world_and_assets.core_props',op:'remove_duplicate',value:'P1'}]}
test('角色已涵盖所有同名动物引用时，限定删除只移除重复道具与成对状态，保留其他原值和输入',()=>{
 const bible=fixture(),plan=contracts.animalRepairPlan(bible,review)
 assert.ok(plan.prompt.includes('P1')&&plan.prompt.includes('猎犬'))
 const result=plan.expand(proposal)
 assert.equal(result.patches.length,7)
 assert.deepEqual(result.patches[0].value,[bible.world_and_assets.core_props[1]])
 for(const patch of result.patches.slice(1)){
  const key=patch.field.split('.').at(-1)
  assert.deepEqual(patch.value,key==='required_props'?['P2']:{P2:bible.visual_events[0][key].P2})
 }
 assert.deepEqual(bible,fixture())
})
test('缺角色、同名歧义、缺成对状态或其他错误时不开单，混入额外改写不得展开',()=>{
 for(const mutate of [x=>x.visual_events[1].required_characters=[],x=>x.world_and_assets.characters.push({character_id:'C2',name:'猎犬'}),x=>delete x.visual_events[1].preconditions.P1]){
  const bible=fixture();mutate(bible)
  assert.equal(contracts.animalRepairPlan(bible,review),undefined)
 }
 assert.equal(contracts.animalRepairPlan(fixture(),{checks:[...review.checks,{status:'FAIL',rule_id:'OTHER'}]}),undefined)
 const plan=contracts.animalRepairPlan(fixture(),review)
 for(const patches of [[{...proposal.patches[0],value:'P2'}],[...proposal.patches,{field:'x',value:1}],[{...proposal.patches[0],op:'remove'}],[]])
  assert.equal(plan.expand({patches}),undefined)
})
