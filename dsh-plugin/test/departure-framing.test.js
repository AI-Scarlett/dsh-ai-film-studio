import assert from 'node:assert/strict'
import test from 'node:test'
import {departureReview} from '../src/crew/reframe-review.mjs'
const source={shot_id:'CLIP_001',scene_id:'L1',action:'他遣走同伴'}
const exit=()=>({...source,action:'同伴走出画面。',spatial_lock:{positions:[{character_id:'C1',exit_evidence:'走出画面'}],
 layout:{points:{起点:[0,0],留场:[2,0],离场:[-3,0]}},view:{eye:[1,-4],target:[0,0],hfov:70}}})
test('唯一离场点和起点配对时筛选同时满足起幅与留场的投影，拒绝猜测或越权补丁',()=>{
 const row=exit(),lock=row.spatial_lock
 lock.layout.points={'小宁起始点':[0,0],'老王起始点':[2,0],'小宁离场方向点':[-3,0]}
 lock.positions[0].world_mark='小宁离场方向点'
 lock.positions.push({character_id:'C2',world_mark:'老王起始点'})
 const saved=structuredClone(row)
 const guide=()=>departureReview([source],[row])
 const options=()=>JSON.parse(guide().split('】')[1].split('。遣走')[0])[0].framing
 assert.ok(options().angles.includes(60))
 assert.ok(!options().angles.includes(50)&&!options().angles.includes(70))
 assert.match(guide(),/spatial_lock\.positions.*不得整块替换/u)
 assert.deepEqual(row,saved)
 lock.positions[1].world_mark='未登记'
 assert.equal(options(),undefined)
 lock.positions[1].world_mark='老王起始点'
 lock.layout.points['小宁起点']=[1,1]
 assert.equal(options(),undefined)
})
