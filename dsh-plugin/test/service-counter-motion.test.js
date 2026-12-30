import test from 'node:test'
import assert from 'node:assert/strict'
import {physicalBeats} from '../src/storyboard/staging.mjs'
const beats=text=>physicalBeats(text).map(b=>[b.kind,b.verb])
test('service counter paper transfers do not relocate the clerk',()=>{
  assert.deepEqual(beats('金婶递进一张钞票，洛洛把一张游船票从小窗口推出去。'),[['exchange','递进'],['prop','推出']])
  assert.deepEqual(beats('沈芸把摊开的旧练习本推过桌面。'),[['prop','推过']])
  assert.deepEqual(beats('把一张车票从柜台推出，转身走出大门。'),[['prop','推出'],['posture','转身'],['travel','走出']])
})
test('do not infer handoffs from literary terms, camera motion or moving a cart',()=>{
  assert.deepEqual(beats('情节层层递进。镜头缓慢推过桌面。'),[])
  assert.deepEqual(beats('工作人员把小车推出候车室。'),[['travel','推出']])
  assert.deepEqual(beats('他将拿着票的人推出去。'),[['travel','推出']])
})
