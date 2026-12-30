import test from 'node:test'
import assert from 'node:assert/strict'
import {physicalBeats,stagingDefects,actionDemand} from '../src/storyboard/staging.mjs'

const stage={windowSec:4,limit:2,timeline:[{kind:'gesture',cue:'杖责向某'},{kind:'travel',cue:'遣走他'}]}
test('遣走后接向姓人物，不从宾语中切出第二次移动',()=>{
 const action='他杖责向某，随后遣走向某，向某沿原路走出画面。'
 const {beats,minimumSec}=actionDemand(stage,action)
 assert.deepEqual(beats.map(x=>x.verb),['杖责向某','走出'])
 assert.equal(minimumSec,4)
 assert.deepEqual(stagingDefects(stage,{action}),[])
 assert.deepEqual(physicalBeats('遣走向导，向导跑出大门。').map(b=>b.verb),['跑出'])
})
test('分开的走向和走出仍分别计时，真实超时仍然退回',()=>{
 for(const action of ['他走向门边，然后走出院子。','他遣走向导，随后走向门边，再走出画面。']){
  assert.deepEqual(physicalBeats(action).map(b=>b.verb),['走向','走出'])
  assert.match(stagingDefects(stage,{action})[0],/至少需 5 秒/u)
 }
})
