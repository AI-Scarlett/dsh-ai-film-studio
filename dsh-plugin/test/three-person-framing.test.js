import test from 'node:test'
import assert from 'node:assert/strict'
import {directorPositionError} from '../src/crew/spatial.mjs'
import {projectPoint} from '../src/production/scene-space.mjs'

const actors=['C1','C2','C3'],registered=new Set(actors)
function scene(refs,eye=[-3,-3],hfov=75){
 return {positions:actors.map(character_id=>({character_id,world_mark:character_id,screen_side:'auto'})),
 layout:{points:{C1:[-2,0],C2:[2,0],C3:[0,0]},slots:[],furniture:[]},
 view:{eye,target:[0,0],hfov},reference_ids:['L1',...refs],cut_type:'match'}
}
const error=(lock,ids)=>directorPositionError(lock,ids,registered)
test('三人同场时给出能排除额外人物的投影，不移动相机或演员，不替代审查',()=>{
 for(const [ids,eye,angle] of [[['C1','C3'],[-3,-3],30],[['C1'],[-4,-2],30]]){
  const kept=ids
  const lock=scene(kept,eye,angle),before=structuredClone(lock)
  const msg=error(lock,ids)
  assert.match(msg,/不在本片 character_ids.*投影候选/u)
  const {target,hfov}=JSON.parse(msg.match(/投影候选 (\{[^}]+\})/u)[1])
  assert.match(msg,/reframe.*transition_reason/u)
  for(const id of actors){
    const p=projectPoint(lock.layout.points[id],{eye,target,hfov})
    if(kept.includes(id))assert.ok(Math.abs(p.u)<=.9)
    else assert.ok(Math.abs(p.u)>1.1)
  }
  assert.deepEqual(lock,before)
 }
})
test('两端同框而中间须出画时提示几何冲突，不能靠调整视角假装可行',()=>{
 const ids=['C1','C2'],lock=scene(ids,[-4,-2])
 const msg=error(lock,ids)
 assert.match(msg,/C3.*两点之间.*不能.*同框/u)
 assert.doesNotMatch(msg,/投影候选/u)
})
test('缺点、遮挡、切镜、未登记人物和第三人已在画外均不提供候选',()=>{
 const ids=['C1','C3']
 for(const change of [l=>delete l.layout.points.C2,l=>l.view.hidden={C1:'柱后'},l=>l.cuts=[l.view],l=>l.positions[1].character_id='X',l=>l.reference_ids.push('C2'),l=>l.positions[2].world_mark='C1',l=>l.positions[1].move_evidence='进门']){
  const lock=scene(ids)
  change(lock)
  assert.doesNotMatch(error(lock,ids),/投影候选|两点之间/u)
 }
 const lock=scene(ids)
 lock.view={eye:[-1,-4],target:[-1,0],hfov:40}
 lock.positions[1].screen_side='offscreen'
 assert.equal(error(lock,ids),undefined)
})
