import {test} from 'node:test'
import assert from 'node:assert/strict'
import {carriedReturn,spatialSequence} from '../src/production/scene-space.mjs'
import {shareLayouts,returnSupported} from '../src/crew/semantic-review.mjs'

test('返回须逐字引用真实走位，不能拿取物、猜测、否定、台词或增写方向代替',()=>{
  const phrase='成叔提着醋瓶回来'
  const row={action:phrase+'，小禾揭开饭盒。'}
  assert(carriedReturn(row,phrase))
  for(const cue of ['回来','提着醋瓶回来','成叔提着醋瓶从走廊方向回来'])assert(!carriedReturn(row,cue))
  for(const action of ['成叔拿回来','成叔没提着醋瓶回来','如果成叔提着醋瓶回来','小禾喊“成叔提着醋瓶回来”','成叔说：“成叔提着醋瓶回来。”','成叔准备提着醋瓶回来'])
    assert(!carriedReturn({action},action))
  const shot=(id,world_mark,move_evidence,action)=>({shot_id:id,scene_id:'L',action,
    spatial_lock:{positions:[{character_id:'C1',world_mark,move_evidence}]}})
  const changes=move=>spatialSequence([shot('A','厨房',null,'成叔探出头来。'),shot('B','门口',move,row.action)]).filter(x=>x.message.includes('物理站位'))
  assert.equal(changes(phrase).length,0)
  assert.equal(changes('回来').length,1)
  assert.equal(changes('成叔提着醋瓶从走廊方向回来').length,1)
})
test('同场已解析的前镜可继续引用，禁止重复编号、循环、跨场、冲突和未解析引用',()=>{
  const row=(shot_id,layout_ref,scene_id='L')=>({shot_id,scene_id,spatial_lock:{layout_ref}})
  const a=row('A')
  a.spatial_lock.layout={points:{柱子:[1,2]}}
  const b=row('B','A'),c=row('C','B')
  const result=shareLayouts([a,b,c])
  assert.deepEqual(result[2].spatial_lock.layout,a.spatial_lock.layout)
  assert.notEqual(result[2].spatial_lock.layout,result[1].spatial_lock.layout)
  for(const rows of [[a,b,b,c],[a,row('B','C'),c],[a,row('B','A','X'),c],[a,row('B','Z'),c],[a,{...b,spatial_lock:{layout_ref:'A',layout:{points:{柱子:[3,4]}}}},c]]){
    assert.equal(shareLayouts(rows).at(-1).spatial_lock.layout,undefined)
  }
})

test('返回的本人、原文与同场前镜证据须同时有效',()=>{
  const fact={action:'成叔提着醋瓶回来。'}
  const actor={character_id:'C1',move_evidence:'成叔提着醋瓶回来'}
  const person={id:'C1',name:'老成',aliases:['成叔']}
  assert(returnSupported([undefined,fact],actor,[person]))
  assert(!returnSupported([undefined,fact],actor,[{...person,id:'C2'}]))
  assert(!returnSupported([undefined,fact],actor,[person,{...person,id:'C2'}]))
  assert(!returnSupported([{action:'成叔端着醋瓶回来。'}],actor,[person]))
  assert(!returnSupported([fact],actor,null))
})
