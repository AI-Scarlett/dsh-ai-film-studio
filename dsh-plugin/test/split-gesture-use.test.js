import test from 'node:test'
import assert from 'node:assert/strict'
import {physicalBeats,planGroups} from '../src/storyboard/staging.mjs'
import {planProduction} from '../src/production/plan.mjs'

test('keep the object with a pickup even if the following mouth cue needs its own cut',()=>{
  for(const [pickup,cue] of [['拿起筷子','吃面'],['端起茶杯','喝茶'],['拿出一个馒头','吃馒头']]){
    const action=pickup+cue,evidence=[{kind:'mouth',cue}]
    const beats=physicalBeats(action,'',evidence)
    assert.equal(beats[1].start,pickup.length)
    assert.deepEqual(planGroups(action,{maxSec:4,maxActions:1,evidence}),[pickup,cue])
    assert.deepEqual(planGroups(action,{maxSec:5,maxActions:2,evidence}),[action])
  }
})

const replay=async({extra='',lead='林夏收回右手',separator='；',pose='她落座',checked=true}={})=>{
  const text='角色1：林夏\n'+extra+'第1场 房间 内 夜\n'+lead+'，左手把手机翻扣在桌上'+separator+pose+'，拿起筷子吃面。'
  const options={vendor:'seedance25@vercel-gateway',modality:'ref_video',targetSec:12}
  const motion={tasks:new Map(),records:{},comprehensive:true}
  const run=()=>planProduction({text,options},{adaptive:true,motion})
  await run()
  for(const [key,{clause}] of motion.tasks){
    const kind=clause===lead?'gesture':clause===pose?'posture':clause.endsWith('吃面')?'mouth':'prop'
    motion.records[key]={checked:kind!=='posture'||checked,kind,cue:kind==='mouth'?'吃面':clause}
  }
  return run()
}

test('one named performer keeps the reference through a checked posture and utensil use',async()=>{
  const plan=await replay()
  assert.deepEqual(plan.clips.map(c=>c.action),['林夏收回右手，左手把手机翻扣在桌上','她落座','拿起筷子吃面'])
  assert.deepEqual(plan.clips.map(c=>c.staging.timeline.map(t=>t.kind)),[['gesture','prop'],['posture'],['prop','mouth']])
  for(const clip of plan.clips){
    assert.deepEqual(clip.spatial.people,['C001'])
    assert.deepEqual(clip.bindings.map(b=>b.id),['C001'])
  }
  assert.ok(!plan.issues.some(i=>i.severity==='error'))
})

test('do not resolve a pronoun across an additional actor, recipient, offscreen cue or sentence boundary',async()=>{
  for(const options of [{extra:'角色2：林秋\n'},{lead:'林夏扶着母亲'},{lead:'林夏和林秋收回右手'},
    {lead:'画外林夏收回右手'},{pose:'她们落座'},{separator:'。'},{checked:false}]){
    const plan=await replay(options)
    assert.ok(plan.clips.length>1)
    assert.ok(!plan.clips.some(c=>c.continuingActor),JSON.stringify(options))
  }
})
