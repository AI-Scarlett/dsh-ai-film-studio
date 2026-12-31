import test from 'node:test'
import assert from 'node:assert/strict'
import {costumeForClip} from '../src/production/costume-scope.mjs'
import {continuityLinks} from '../src/production/production-tables.mjs'

const sceneBlocks=[
  {scene_block_id:'B1',scene_id:'room',event_ids:['E1','E2']},
  {scene_block_id:'B2',scene_id:'room',event_ids:['E3']}
]
const costumes=[
  {costume_id:'coat',character_id:'C1',description:'外套',applicable_blocks:['B1']},
  {costume_id:'suit',character_id:'C1',description:'西装',applicable_blocks:['B2']}
]
function clip(id,eventIds){
  return {id,sourceKind:'crew',bindings:[{id:'C1'}],eventIds,
    shotIR:{director:{shot_id:id,scene_id:'room'},video:{action_sequence:{start:'进门',end:'停下'}}}}
}
const roleEvidence=[{role:'01',sceneBlocks},{role:'09',costumes}]

test('同景换装以事件归属分场，分镜次序、地点、服装顺序均不能替代场次依据',()=>{
  const r={clips:[clip('S1',['E3']),clip('S2',['E1','E2']),clip('S3',['E2'])],roleEvidence}
  const before=structuredClone(r)
  assert.deepEqual(continuityLinks(r).map(row=>[row[0],row[1],...row.slice(4)]),[
    ['S1','suit','西装','进门','停下'],['S2','coat','外套','进门','停下'],['S3','coat','外套','进门','停下']])
  assert.deepEqual(r,before)
  const reversed=[roleEvidence[0],{costumes:[...costumes].reverse()}]
  assert.deepEqual(continuityLinks({...r,roleEvidence:reversed}),continuityLinks(r))
})

test('适用块重叠、错误项目、重复编号、缺失范围或复用他人服装不能提供核对依据',()=>{
  for(const change of [
    (b,c)=>c[1].applicable_blocks.push('B1'),
    (b,c)=>c[1].applicable_blocks=['OTHER'],
    (b,c)=>c[1].costume_id=c[0].costume_id,
    (b,c)=>c.push({...c[0],character_id:'C2'}),
    (b,c)=>c[0].applicable_blocks=[],
    (b,c)=>c[0].applicable_blocks='B1',
    (b,c)=>delete c[0].applicable_blocks,
    b=>b[0].event_ids=[],
    b=>b[1].event_ids.push('E1'),
    b=>b[1].scene_block_id='B1',
    (b,c,r)=>r.clips[0].shotIR.director.scene_block_id='B2',
    (b,c,r)=>r.clips[0].shotIR.director.shot_id='other',
    (b,c,r)=>r.roleEvidence.push(r.roleEvidence[0]),
    (b,c,r)=>r.roleEvidence[0].role='04'
  ]){
    const r=structuredClone({clips:[clip('S',['E1'])],roleEvidence})
    change(r.roleEvidence[0].sceneBlocks,r.roleEvidence[1].costumes,r)
    assert.deepEqual(continuityLinks(r),[],String(change))
  }
})

test('一镜跨块仅接受每个事件均唯一映射到同一套衣物，单套有范围时也须核对',()=>{
  const one={...costumes[0],applicable_blocks:['B1','B2']}
  const choose=(events,options)=>costumeForClip(clip('S',events),'C1',options,sceneBlocks)
  assert.equal(choose(['E1','E3'],[one]),one)
  assert.equal(choose(['E1','E3'],costumes),undefined)
  assert.equal(choose(['E3'],[costumes[0]]),undefined)
  for(const events of [[],['E1','E1'],['B1'],['other'],undefined])assert.equal(choose(events,costumes),undefined)
  for(const applicable_blocks of [[],undefined]){
    const legacy={...one,applicable_blocks}
    assert.equal(costumeForClip({},'C1',[legacy]),legacy)
  }
})

test('合成参考图按实际角色绑定场次，服装不新增参考槽',()=>{
  const c=clip('S',['E3'])
  c.modality='multi_ref'
  c.bindings=[{kind:'layout',name:'门边站位',id:'layout:S:1',componentIds:['C1']}]
  const r={clips:[c],assets:[{id:'C1',name:'阿青',kind:'character'}],roleEvidence}
  assert.deepEqual(continuityLinks(r),[['S','suit','服装档案随角色核对','C1','西装','进门','停下']])
  assert.equal(c.bindings.length,1)
})

test('09 只收到必要的场次编号和事件，后续岗位按镜取得唯一服装',async()=>{
  const {wardrobeMap,scopedWardrobe}=await import('../src/production/costume-scope.mjs')
  const blocks=sceneBlocks.map(row=>({...row,action_and_dialogue:'原文不重复传给09'}))
  assert.deepEqual(wardrobeMap(blocks),[['B1',['E1','E2']],['B2',['E3']]])
  assert.deepEqual(wardrobeMap([...blocks,{scene_block_id:'B3',event_ids:['E1']}]),[])
  const shots=[{shot_id:'S',event_ids:['E3'],character_ids:['C1','C1']},{shot_id:'T',event_ids:['E1'],character_ids:['C1']}]
  assert.deepEqual(scopedWardrobe(shots,costumes,blocks),{selected:[['S','C1','suit'],['T','C1','coat']],errors:[]})
  assert.equal(scopedWardrobe(shots,costumes,[]).errors.length,2)
})
