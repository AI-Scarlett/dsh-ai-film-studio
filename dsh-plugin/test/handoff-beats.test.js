import test from 'node:test'
import assert from 'node:assert/strict'
import {actionDemand,stagingDefects} from '../src/storyboard/staging.mjs'

const stage={windowSec:6,limit:2,camera:{primary:'static'},timeline:[
  {kind:'exchange',cue:'递出'},{kind:'exchange',cue:'学徒左手托住'}
]}
const start='师傅双手将木盘递向学徒。'
const receive='学徒左手托住盘底，师傅双手仍托住两侧。'

test('交接接触点、共同托稳和连续状态不另计，接托证据与实际完成仍占用时长',()=>{
  for(const [body,second] of [
    ['继续递出木盘，目光短暂落到交接接触点。'+receive,'学徒左手托住'],
    [receive+'交接落在双方共同托住，不另起动作。','学徒左手托住'],
    ['学徒左手进入接托位置，交接保持连续，不另停成独立动作。连续完成交接。','交接'],
    ['学徒开始承托，交接不中断。沿同一递交动作完成交接。','交接']
  ]){
    const action=start+body
    const {beats,required}=actionDemand(stage,action)
    assert.deepEqual(beats.map(b=>b.verb),['递向',second])
    assert.equal(required,5550)
    assert.deepEqual(stagingDefects(stage,{action}),[])
  }
})

test('另一次交接、新物或独立动作仍须计时，不能靠连续措辞绕过预算',()=>{
  for(const extra of ['随后再次交接。','第二次交接保持连续。','另一个木盘的交接不中断。','又将杯子递给学徒。','转身。']){
    const action=start+receive+'交接保持连续。'+extra
    assert.equal(actionDemand(stage,action).beats.length,3,extra)
    assert.match(stagingDefects(stage,{action})[0],/超出 2 个落点/u)
  }
  assert.equal(actionDemand(stage,'交接保持连续。').beats.length,1)
  assert.equal(actionDemand(stage,'二人拥抱，交接不中断。').beats.length,2)
})
test('交接尚未落稳是收幅状态，接方同手伸出托住和持续接触只算一次',()=>{
 const ending='双方继续接触木盘，学徒左手托住、师傅双手递持，交接尚未完全落稳。'
 for(const process of ['学徒看向木盘，左手随递送伸出托住，右手始终持帽。','学徒左手随递送伸出并托住木盘，不另停成独立落点。','学徒左手随势托住盘底，右手始终持帽。','学徒左手随递送连续伸出并托住木盘，双方接触不中断。']){
   const action=start+process+ending
   assert.deepEqual(actionDemand(stage,action).beats.map(b=>b.verb),['递向','学徒左手托住'])
   assert.deepEqual(stagingDefects(stage,{action}),[])
 }
 for(const process of ['学徒左手伸出托住另一只碗。','学徒左手伸出托住杯子。','师傅看向木盘，左手伸出托住。','学徒右手伸出托住。','学徒左手伸出托住，随后换手。','学徒左手伸出托住，松开。']){
   assert.ok(actionDemand(stage,start+process+ending).beats.length>=3)
 }
 assert.equal(actionDemand(stage,start+receive+'第二次交接尚未落稳。').beats.length,3)
 assert.equal(actionDemand(stage,'交接尚未完成。').beats.length,1)
})
