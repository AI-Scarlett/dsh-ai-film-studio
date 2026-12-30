import test from 'node:test'
import assert from 'node:assert/strict'
import {buildMaster,planClips} from '../src/production/planner.mjs'

const options={vendor:'veo31@gateway',modality:'multi_ref'}
const action='阿青站起，走到窗边。小许弯腰，捡起手套。'
const sample=title=>({events:[{id:'E1',action,text:action,title}],dialogues:[],shots:[]})
const plan=source=>planClips(source,buildMaster(source),options,true).clips

test('同一原文事件按动作拆片后，自动标题取各自原句，母版保持不变',()=>{
  const source=sample(),master=buildMaster(source)
  const originals=structuredClone({source,master})
  const {clips}=planClips(source,master,options,true)
  assert.deepEqual({source,master},originals)
  assert.deepEqual(clips.map(c=>[c.cutPlan.part,c.title,c.action]),[
    [1,'阿青站起','阿青站起，走到窗边'],[2,'小许弯腰','小许弯腰，捡起手套']
  ])
  assert.equal(master[0].title,'阿青站起')
})

test('用户标题即使与自动标题相同也保留，除标题外的动作和预排数据一致',()=>{
  const omitTitle=({title,...rest})=>rest
  for(const name of ['窗边','阿青站起']){
    const named=plan(sample(name))
    assert.deepEqual(named.map(c=>c.title),[name,name])
    assert.deepEqual(named.map(omitTitle),plan(sample()).map(omitTitle))
  }
  const source=sample()
  source.events[0].shotId='S1'
  source.shots.push({id:'S1',title:'阿青站起',action,text:action,refs:[],eventIds:['E1']})
  assert.deepEqual(plan(source).map(c=>c.title),['阿青站起','阿青站起'])
})

test('长对白续片保留原话、声源与标题，不拿自动续接动作充当原句',()=>{
  const text='你看，窗边那副手套一直等着你回来。'.repeat(5)
  const source={events:[{id:'E1',action:'小许低头望着手套。',dialogueIds:['D1']}],
    shots:[],dialogues:[{id:'D1',eventId:'E1',text,mode:'on_screen',speaker:'小许'}]}
  const clips=plan(source)
  assert.ok(clips.length>1)
  assert.equal(clips.map(c=>c.dialogue).join(''),text)
  assert.ok(clips.every(c=>c.title==='小许低头望着手套' && c.mode==='on_screen' && c.speaker==='小许'))
})
