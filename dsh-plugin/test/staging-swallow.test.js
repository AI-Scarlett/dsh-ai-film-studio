import test from 'node:test'
import assert from 'node:assert/strict'
import {physicalBeats,stagingDefects} from '../src/storyboard/staging.mjs'

const stage={windowSec:2.118,limit:1,timeline:[]}
test('表演稿明确不另作吞咽时，不分配口部动作的 1.6 秒',()=>{
  for(const text of ['不另作吞咽','不另做吞咽动作','不要另行作吞咽','不另行做吞咽','避免边说边吞咽']){
    const action='检修员轻声答话，'+text+'。'
    assert.deepEqual(physicalBeats(action),[])
    assert.deepEqual(stagingDefects(stage,{action,microTimeline:[{time:'2.118—4秒',action:text}]}),[])
  }
})

test('肯定、转折和先前确已发生的吞咽仍触发短窗超时',()=>{
  for(const action of ['另作吞咽','检修员先吞咽，不另作吞咽','不另作吞咽，随后吞咽一次','不另做手势但吞咽一次']){
    assert.deepEqual(physicalBeats(action).map(b=>[b.verb,b.ms]),[['吞咽',1600]])
    assert.match(stagingDefects(stage,{action})[0],/取用 2\.118 秒，吞咽 连同起落幅至少需 2\.2 秒/u)
  }
  assert.deepEqual(physicalBeats('不另作吞咽，接着喝下一口水。').map(b=>b.verb),['喝下'])
})

test('发声限制与气息承接不耗用实物动作时间，同句实际动作仍要计时',()=>{
  for(const action of ['轻轻呼气；不把吞咽并入发声。','接住话落后的气息，不重复发声。','不要将吞咽动作加入台词中。']){
    assert.deepEqual(physicalBeats(action),[])
    assert.deepEqual(stagingDefects(stage,{action}),[])
  }
  assert.deepEqual(physicalBeats('不把吞咽并入发声，话落后吞咽一次。').map(x=>x.verb),['吞咽'])
  assert.deepEqual(physicalBeats('接住话落后的气息，随后接住水杯。').map(x=>x.verb),['接住'])
  assert.deepEqual(physicalBeats('接住呼吸面罩。').map(x=>x.verb),['接住'])
})

test('仍自然放在身侧是保持姿势，后续移动双手计入新落点',()=>{
  const verbs=text=>physicalBeats(text).map(x=>x.verb)
  assert.deepEqual(verbs('手仍自然放在身侧或腿上，不触碰头发。'),[])
  assert.deepEqual(verbs('双手仍自然放在膝上，随后把帽子放在桌上。'),['放在'])
  assert.deepEqual(verbs('她把手自然放在腿上。'),['放在'])
})
