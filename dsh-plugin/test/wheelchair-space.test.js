import test from 'node:test'
import assert from 'node:assert/strict'
import {spaceErrors,spatialSequence} from '../src/production/scene-space.mjs'

function courtyard(action,world_mark='孩子起点',move_evidence){
  return {scene_id:'yard',action,character_ids:['C1','C2'],spatial_lock:{
    layout:{points:{孩子起点:[0,0],孩子终点:[0,1],老人站位:[1,0]},furniture:[],slots:[],landmarks:[]},
    view:{eye:[0,-3],target:[0,0],hfov:90},
    positions:[
      {character_id:'C1',world_mark,move_evidence,screen_side:'auto'},
      {character_id:'C2',world_mark:'老人站位',screen_side:'auto'}
    ]
  }}
}
const messages=(...shots)=>spatialSequence(shots).map(f=>f.message).join()

test('a wheelchair does not require a permanent chair in the set',()=>{
  for(const action of ['孩子坐在红色轮椅上','院外有一把轮椅','孩子坐在輪椅的座椅上','两人并排坐在轮椅上','孩子坐在轮椅上，老人扶住椅背']){
    assert.deepEqual(spaceErrors(courtyard(action)),[],action)
  }
  assert.deepEqual(spaceErrors({...courtyard('孩子转动轮圈'),script_anchor:'孩子坐在电动轮椅上'}),[])
})

test('other seats and tables in a wheelchair scene still need registration',()=>{
  for(const action of ['孩子坐在木椅上','孩子坐在轮椅上，老人坐在长椅上','孩子坐在红色轮椅上，旁边是长椅',
    '孩子坐在轮椅上，老人扶住木椅背','一把轮椅和一把木椅','轮椅旁放着一张桌子','轮椅停在主位，旁边两人对坐']){
    assert.match(spaceErrors(courtyard(action)).join(),/需登记座椅/,action)
  }
})

test('a wheelchair does not bypass the floor plan or an actual movement cue',()=>{
  const first=courtyard('孩子坐在红色轮椅上')
  assert.match(spaceErrors({...first,character_ids:['C1'],spatial_lock:{}}).join(),/缺少固定平面图/)
  for(const cue of ['孩子转动轮圈','孩子扭头看','镜头移到前方']){
    assert.match(messages(first,courtyard(cue,'孩子终点',cue)),/物理站位/,cue)
  }
  const next=courtyard('孩子坐着轮椅移到前方','孩子终点','轮椅移到前方')
  assert.deepEqual(spatialSequence([first,next]),[])
  next.spatial_lock.positions.pop()
  assert.match(messages(first,next),/缺人物世界站位 C2/)
  next.spatial_lock.layout.points.老人站位=[2,0]
  assert.match(messages(first,next),/同一场景不得更换/)
})

test('distinguish actor location and framing labels from physical seating',()=>{
  for(const action of ['坐客位于门边','店主位于柜台后','店主位置不动','乘客位于过道','两人交替主位','来客位于院门外']){
    assert.deepEqual(spaceErrors(courtyard(action)),[],action)
  }
  for(const action of ['坐客位于主位','乘客位于木椅旁，坐在长椅上','来客位于门边，随后在客位落座','店主坐在主位','主位与客位分列两侧']){
    assert.match(spaceErrors(courtyard(action)).join(),/需登记座椅/,action)
  }
  assert.match(spaceErrors({...courtyard('坐客位于门边'),spatial_lock:{}}).join(),/缺少固定平面图/)
})
