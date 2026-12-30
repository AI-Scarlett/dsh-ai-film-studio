import test from 'node:test'
import assert from 'node:assert/strict'
import {spatialSequence} from '../src/production/scene-space.mjs'

function movement(action,cue=action,{previous=false,mark='椅子新位置',origin='何晴站位',chair='椅子',same=false}={}){
  const layout={points:{[origin]:[0,0],椅子初始位:[1,0],椅子新位置:same?[0,0]:[2,0],窗前:[3,0]},
    furniture:[{name:chair,count:1,places:['椅子初始位'],facing:'朝窗'}],slots:[],landmarks:[]}
  const shot=(id,world_mark,action,move_evidence)=>({shot_id:id,scene_id:'L',action,
    spatial_lock:{layout,positions:[{character_id:'C9',world_mark,move_evidence,screen_side:'auto'}]}})
  const first=shot('A',origin,previous?action:'何晴把椅子挪到一旁，仍站在一旁。')
  const second=shot('B',mark,previous?'何晴坐着望向窗外。':action+'，望向窗外。',cue)
  return spatialSequence([second],{history:[first]}).filter(f=>f.message.includes('物理站位'))
}

test('从具名站位到唯一椅子，本镜或前镜明确落座原句可作换位依据',()=>{
  for(const action of ['何晴在椅子上坐稳','何晴在已挪开的椅子上坐稳']){
    assert.deepEqual(movement(action),[])
    assert.deepEqual(movement(action,action,{previous:true}),[])
    assert.deepEqual(movement(action,action,{mark:'椅子初始位'}),[])
    assert.match(movement(action,'')[0].message,/本次落座可引用/u)
    assert.equal(movement(action,'坐稳').length,1)
  }
})
test('原地、既有姿态、否定、冒名、错误目标均不能视为移动',()=>{
  const cue='何晴在椅子上坐稳'
  for(const action of ['何晴在原地坐稳','何晴仍在椅子上坐稳','何晴在椅子上已坐稳','何晴没有在椅子上坐稳',
    '何晴在椅子上坐稳前','不让何晴在椅子上坐稳','苏岚在椅子上坐稳']){
    assert.equal(movement(action).length,1)
    assert.equal(movement(action,cue).length,1)
  }
  for(const opts of [{mark:'窗前'},{origin:'苏岚站位'},{origin:'旧座位'},{chair:'桌子'},{same:true}]){
    assert.equal(movement(cue,cue,opts).length,1)
  }
})

test('活动座椅以具名起落点及两镜道具交接支持落座，不靠固定家具推定',()=>{
  const layout={points:{何晴椅旁:[1,0],何晴坐位:[2,0],椅子起点:[0,0],椅子落点:[2,0]},furniture:[],landmarks:[],slots:[]}
  const first={shot_id:'A',scene_id:'L',action:'何晴挪动椅子。',prop_handoff:'椅子从椅子起点挪至椅子落点，何晴使用。',
    spatial_lock:{layout,positions:[{character_id:'C1',world_mark:'何晴椅旁'}]}}
  const second={shot_id:'B',scene_id:'L',action:'何晴在椅子上坐稳，望向窗外。',prop_handoff:'椅子保持在椅子落点，何晴坐稳。',
    spatial_lock:{layout,positions:[{character_id:'C1',world_mark:'何晴坐位',move_evidence:'在椅子上坐稳'}]}}
  const check=(a,b)=>spatialSequence([b],{history:[a]}).filter(f=>f.message.includes('物理站位'))
  assert.deepEqual(check(first,second),[])
  for(const edit of [
    (a,b)=>b.action='何晴仍在椅子上坐稳。',(a,b)=>b.action='别人坐稳。',a=>a.prop_handoff='椅子没有挪动。',
    a=>delete a.spatial_lock.layout.points.椅子起点,(a,b)=>b.prop_handoff='何晴未坐稳，椅子在椅子落点。',
    (a,b)=>b.spatial_lock.positions[0].move_evidence='坐稳',(a,b)=>b.spatial_lock.positions.push({character_id:'C2'})
  ]){
    const pair=structuredClone([first,second]);edit(...pair)
    assert.equal(check(...pair).length,1,String(edit))
  }
})

test('站位采用人物名时，跨镜同一接点明确此人仍在该座椅旁才可用短引文',()=>{
  const layout={points:{何晴站位:[.8,0],何晴坐位:[.4,0],椅子起点:[-.6,0],椅子落点:[0,0]},furniture:[],landmarks:[],slots:[]}
  const joint='椅子已挪至椅子落点；何晴仍在椅子旁，尚未坐稳。'
  const run=(match_out=joint,match_in=match_out,cue='在椅子上坐稳')=>{
    const a={scene_id:'L',shot_id:'A',action:'何晴挪动椅子。',prop_handoff:'椅子从椅子起点挪至椅子落点，何晴使用。',
      spatial_lock:{layout,match_out,positions:[{character_id:'C1',world_mark:'何晴站位'}]}}
    const b={scene_id:'L',shot_id:'B',action:'何晴在椅子上坐稳，望向窗外。',prop_handoff:'椅子保持在椅子落点，何晴坐稳。',
      spatial_lock:{layout,match_in,positions:[{character_id:'C1',world_mark:'何晴坐位',move_evidence:cue}]}}
    return spatialSequence([a,b]).filter(f=>f.message.includes('物理站位'))
  }
  assert.deepEqual(run(),[])
  for(const sentence of ['何晴不在椅子旁。','何晴仍在沙发旁。','苏琴仍在椅子旁。','假如何晴仍在椅子旁。','何晴仍在椅子旁边走过。','']){
    assert.equal(run(sentence).length,1,sentence)
  }
  assert.equal(run(joint,'何晴仍在椅子旁。').length,1)
  assert.equal(run(joint,joint,'坐稳').length,1)
})
