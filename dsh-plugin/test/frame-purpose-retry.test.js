import assert from 'node:assert/strict'
import test from 'node:test'
import {framePurposeRetry} from '../src/crew/frame-purpose-retry.mjs'

function fixture(shot_id){
  const refs=['C1','L1']
  const shot={shot_id,ai_mode:'multi_ref',refs,visual_specs:[{id:'C1',kind:'character'},{id:'L1',kind:'scene'}],
    staging:{timeline:[{startSec:2,cue:'微笑'},{startSec:0.25,cue:'递出信封'}],speech:{startSec:2.5}}}
  const task={shot_id,task_type:'I2V_KEYFRAME',reference_slots:refs.map(asset_id=>({asset_id})),
    prompt:'她看着信封上的红印，手指仍夹住封角，尚未递出。'}
  return {shot,task}
}
const issues=['图像任务均标为 I2V_KEYFRAME，未区别制作首帧用图与视频实际输入。']
const records=brief=>JSON.parse(brief.slice(brief.indexOf('[{')))

test('10 targeted redesign supplies mode and evidence without changing the original or copying neighboring shots',()=>{
  const {shot,task}=fixture('A'),b=fixture('B')
  b.task.prompt='批内保留镜头不得重复'
  const original=structuredClone([shot,task])
  const brief=framePurposeRetry([b.shot,shot],[task,b.task],['A'],issues)
  assert.match(brief,/I2V_KEYFRAME 是制作标签.*multi_ref.*视频实际输入仅为所列参考图，不另挂首帧/u)
  assert.match(brief,/视线.*接触状态.*尚未发生/u)
  assert.doesNotMatch(brief,/批内保留镜头/u)
  assert.deepEqual(records(brief),[{shot_id:'A',ai_mode:'multi_ref',refs:['C1','L1'],reference_slots:['C1','L1'],
    registered_opening:[],first_action:[0.25,'递出信封'],speech_start:2.5,prior_prompt:task.prompt}])
  assert.deepEqual([shot,task],original)
})

test('10 registered keyframes remain video inputs and are never inferred from the task label',()=>{
  const {shot,task}=fixture('B')
  shot.ai_mode='i2v'
  shot.refs=['F1']
  task.reference_slots=[{asset_id:'F1'}]
  const brief=()=>framePurposeRetry([shot],[task],['B'],['请核对首帧用途'])
  assert.equal(brief(),'')
  shot.visual_specs=[{id:'F1',kind:'keyframe',boundary:'start'}]
  assert.deepEqual(records(brief())[0].registered_opening,['F1'])
  assert.doesNotMatch(brief(),/不另挂首帧/u)
  shot.visual_specs[0].boundary='end'
  assert.equal(brief(),'')
})

test('unrelated rejections, ambiguous tasks and mismatched slots receive no frame-purpose instruction',()=>{
  const {shot,task}=fixture('A')
  const brief=(tasks=[task],why=issues)=>framePurposeRetry([shot],tasks,['A'],why)
  for(const why of [[],['首帧用图灯光方向不一致'],['视频提示词缺少构图'],['实际输入音轨不一致']])
    assert.equal(brief([task],why),'')
  for(const tasks of [[],[task,task],[{...task,shot_id:'B'}],[{...task,task_type:'ASSET'}],
    [{...task,reference_slots:[...task.reference_slots].reverse()}],[{...task,reference_slots:[{asset_id:'Z'}]}]])
    assert.equal(brief(tasks),'')
  shot.ai_mode='t2v'
  assert.equal(brief(),'')
})
