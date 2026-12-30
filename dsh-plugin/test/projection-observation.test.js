import assert from 'node:assert/strict'
import test from 'node:test'
import {spaceErrors} from '../src/production/scene-space.mjs'
test('画外人物当前入画是测量值，不要求改变既定出镜名单',()=>{
 const lock={layout:{points:{左位:[-1,0],中位:[0,0]},furniture:[],landmarks:[],slots:[]},
 view:{eye:[0,-3],target:[0,0],hfov:50},
 positions:[{character_id:'C1',screen_side:'offscreen',world_mark:'左位'},{character_id:'C2',screen_side:'auto',world_mark:'中位'}],reference_ids:['C2']}
 const check=character_ids=>spaceErrors({character_ids,spatial_lock:lock}).join()
 assert.match(check(['C2']),/当前.*left.*不要求.*入画.*全程画外/u)
 assert.doesNotMatch(check(['C2']),/投影应为/u)
 assert.match(check(['C1','C2']),/投影应为 left/u)
 lock.view.hfov=30
 assert.doesNotMatch(check(['C2']),/当前.*left/u)
})
