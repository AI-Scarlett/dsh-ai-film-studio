import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as u from '../src/story-utterances.mjs'
import {spatialSequence} from '../src/production/scene-space.mjs'
import * as audit from '../src/crew/semantic-review.mjs'
const original='她幼时，常与邻里诸童嬉戏。'
const event={source_quote:'她与邻里诸童嬉戏。',required_characters:['C1']}
const cast=[{name:'阿丹',character_id:'C1'}],kids={name:'邻里诸童',character_id:'C2'}
test('同玩群体缺档退回小传，已登记但漏绑只改事件字段',()=>{
  assert.match(u.groupCastGuide(original),/邻里诸童/u)
  const check=(characters=cast,ev=event,bios=characters)=>u.playGroupErrors(original,bios,{visual_events:[ev],world_and_assets:{characters}})
  assert.equal(check()[0].field,'character_bios')
  assert.equal(check(cast,event,[...cast,kids])[0].field,'world_and_assets.characters')
  assert.equal(check([...cast,kids])[0].field,'visual_events[0].required_characters')
  assert.deepEqual(check([...cast,kids],{...event,required_characters:['C1','C2']}),[])
})
test('假设、否认、转述引语、仅提及、另一个群体均无权指定共同出场',()=>{
  for(const text of ['未与邻里诸童嬉戏。','她想与邻里诸童嬉戏。','倘若与邻里诸童嬉戏。','原句为〈与邻里诸童嬉戏。〉','她说：「与邻里诸童嬉戏。」','她与邻里诸童并无往来。','与邻里诸童嬉戏？','她与村中诸儿嬉戏。'])
    assert.deepEqual(u.playGroupErrors(text,cast,{visual_events:[event],world_and_assets:{characters:cast}}),[])
})
const movement=(action,cue)=>{
 const row=(n,world_mark)=>({shot_id:'S'+n,scene_id:'L',character_ids:['C1'],action:n===1?'阿丹抬头。':action,
   spatial_lock:{positions:[{character_id:'C1',world_mark,move_evidence:n===1?undefined:cue}]}})
 return spatialSequence([row(1,'门前'),row(2,'远处')]).filter(r=>r.message.includes('物理站位'))
}
test('单人真实登楼、出城、骑行走位可逐字引用完整动作或明确的动词短语',()=>{
 for(const [action,cue] of [['阿丹暂登楼','暂登楼'],['阿丹为看花偷出郭','偷出郭'],['阿丹骑马绕城游','骑马绕城游'],['阿丹因避雨登楼','阿丹因避雨登楼']]){
   assert.deepEqual(movement(action+'。',cue),[])
   const p={character_id:'C1',move_evidence:cue}
   assert.ok(audit.travelSupported({action,character_ids:['C1']},p,cast))
   assert.ok(!audit.travelSupported({action,character_ids:['C2']},p,cast))
   assert.ok(!audit.travelSupported({action:action.replace('阿丹','小星')},p,cast))
   assert.ok(!audit.travelSupported({action:'阿丹抬头。'},p,cast))
 }
})
test('缺失或虚构引文、假想、否定、引语与镜头动作仍退回',()=>{
 for(const action of ['阿丹没有登楼','阿丹未登楼','阿丹想登楼','阿丹准备登楼','阿丹说要登楼','若阿丹登楼','阿丹望着他登楼','阿丹想到登楼','阿丹说：“阿丹登楼。”','镜头登楼','阿丹登楼前','画中阿丹登楼'])
   assert.equal(movement(action,'登楼').length,1,action)
 for(const cue of [undefined,'楼','阿丹暂登楼','阿丹登楼。'])assert.equal(movement('阿丹登楼。',cue).length,1)
})
