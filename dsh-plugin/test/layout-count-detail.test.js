import test from 'node:test'
import assert from 'node:assert/strict'
import {countConflicts} from '../src/production/scene-space.mjs'
import {firstCameras} from '../src/production/lighting.mjs'
const plan={furniture:[{name:'座椅',count:2,places:['甲座','乙座']}]}
test('两个具名点位各一把不等于全场共一把，仍阻断全场总数与单点数量矛盾',()=>{
  assert.deepEqual(countConflicts('西侧“甲座”与东侧“乙座”各有1把座椅，全场仅2把座椅。',plan),[])
  for(const text of ['甲座、乙座各有3把座椅','甲座、乙座各有1把座椅，全场仅1把座椅','共1把座椅。','甲座各有1把座椅']){
    assert.ok(countConflicts(text,plan).length,text)
  }
})
test('与前镜同场连续须有明确延续决定，色温变化或灯亮仍建变体',()=>{
  const shots=['A','B'].map(shot_id=>({shot_id,scene_id:'S'}))
  const plan=shots.map(s=>({...s,light_source:'左窗主光',color_temperature:'5000K',lighting_contrast:'中反差',light_quality:'柔光',shadow_detail:'背光侧脸有浅影'}))
  plan[1].lighting_change='与前镜同场连续，维持同一主光方向、色温与质感。'
  const read=()=>firstCameras(shots,plan).get('S')
  assert.deepEqual(read().continuations,['B'])
  plan[1].lighting_change+='走廊灯亮起。'
  assert.equal(read().variants.length,1)
})

import {screenMap,screenText} from '../src/production/scene-space.mjs'
test('同名同点的陈设与地标只描述一次，保留几何投影与其他同类实物',()=>{
  const lock={layout:{points:{灶台:[0,1],后墙:[1,1]},furniture:[{name:'灶台',places:['灶台']}],landmarks:['灶台','后墙']},view:{eye:[0,-3],target:[0,0],hfov:50}}
  assert.equal(screenMap(lock).filter(p=>p.key==='灶台').length,2)
  assert.equal(screenText(lock).match(/灶台/gu).length,1)
  assert.match(screenText(lock),/背景后墙/)
  lock.layout.points.另一侧=[-1,1]
  lock.layout.furniture[0].places.push('另一侧')
  assert.equal(screenText(lock).match(/灶台/gu).length,2)
})
