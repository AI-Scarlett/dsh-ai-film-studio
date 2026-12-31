import {prematureReceipt} from '../src/crew/semantic-review.mjs'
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

test('沿前镜交接接触点与递出后的停留状态不重复计时，新增交接仍计',()=>{
  const take={...stage,limit:1,timeline:[{kind:'exchange',cue:'接稳'}]}
  const pass={...stage,limit:1,timeline:[{kind:'exchange',cue:'递向'}]}
  assert.deepEqual(actionDemand(take,'学徒沿前镜交接接触点接稳木盘。').beats.map(b=>b.verb),['接稳'])
  assert.deepEqual(actionDemand(pass,'师傅把木盘递向学徒，停在双方手部交接位置。').beats.map(b=>b.verb),['递向'])
  assert.equal(actionDemand(pass,'师傅把木盘递向学徒，又完成交接。').beats.length,2)
  assert.equal(actionDemand(pass,'师傅把木盘递向学徒，停在第二次交接位置。').beats.length,2)
})

test('单镜递送、手部接触点和持续递出姿态只计一次，第二次交接、换手及延迟接住不合并',()=>{
 const single={...stage,windowSec:3.367,limit:1,timeline:[{kind:'exchange',cue:'递给'}]}
 const joint=actionDemand(single,'店主把花递向顾客，顾客接住。').beats
 assert.equal(joint.length,1)
 assert.equal(joint[0].verb,'接住')
 assert.ok(joint[0].ms>=2600)
 const demand=s=>actionDemand(single,'店主把花递向顾客，'+s).beats.map(b=>b.verb)
 assert.deepEqual(demand('双方手部在交接点接触，店主保持递出姿势，顾客尚未接稳。'),['递向'])
 assert.deepEqual(demand('双方手部交接接触，顾客尚未接稳。'),['递向'])
 for(const s of ['又完成交接。','双方在第二次交接点停下。','换手后在交接处停下。','顾客随后接住。','顾客递出零钱。','双方交接完成。','再次递出。'])
   assert.ok(demand(s).length>=2,s)
 assert.equal(actionDemand(stage,'师傅把木盘递向学徒，双方在交接点接触。').beats.length,2)
})

test('导演明确未接稳时，提前完成交接与单纯的接触、后镜说明分别审核',()=>{
 const shot={staging:{timeline:[{kind:'exchange',cue:'递给'}]},prop_handoff:'停在接触处，不表现对方已接稳。'}
 assert.equal(prematureReceipt(shot,{落点:'对方已经接稳花。'}),'落点')
 assert.equal(prematureReceipt(shot,{process:'双方接触，顾客接住了花。'}),'process')
 assert.equal(prematureReceipt(shot,{落点:'仍未接稳，下一镜才接住。'}),undefined)
 assert.equal(prematureReceipt({...shot,prop_handoff:'本镜接稳。'},{落点:'已经接稳花。'}),undefined)
})

test('递送时视线落在花与交接处是注视目标，不能遮掉第二次交接',()=>{
 const scene={...stage,windowSec:3.367,limit:1,timeline:[{kind:'exchange',cue:'递给'}]}
 const lead='店主将鲜花递向顾客，双方手部在交接点接触，顾客尚未接稳；'
 for(const tail of ['两人视线落在花与交接处。','目光停在交接点。','焦点对准手部和交接位置。']){
   assert.deepEqual(actionDemand(scene,lead+tail).beats.map(b=>b.verb),['递向'])
 }
 for(const tail of ['视线转向另一交接点。','店主与另一位顾客交接。','目光转向花，随后完成交接。','视线落在花与交接处，随即又交接。']){
   assert.ok(actionDemand(scene,lead+tail).beats.length>1,tail)
 }
})
