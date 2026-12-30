import test from 'node:test'
import assert from 'node:assert/strict'
import {ticketTargets,checkTickets} from '../src/review-policy.mjs'
import {storyUtterances} from '../src/story-utterances.mjs'
import {speechEstimate} from '../src/story-adaptation.mjs'
import {sceneCandidate,selectScene} from '../src/scene-candidate.mjs'

const scope={ids:['A','B'],owners:[],clips:[{shot_id:'A',event_ids:['E1','E2'],dialogue_ids:[]},
  {shot_id:'B',event_ids:['E3'],dialogue_ids:[]}]}
const message='执行窗口偏紧，E1、E2、E3需要呈现两个现场，建议试读试剪核验。'
const warning={owner:'04',code:'timing_estimate',message,shot_ids:['E1','E2','E3']}
const validate=t=>checkTickets({decision:'warn',issues:[t.message],patches:[],tickets:[t]},{role_id:'01',scope})
test('编剧的动作估时按事件映射，试读建议不把无声镜头改成发声镜头',()=>{
  assert.deepEqual(validate(warning).tickets?.[0].shot_ids,['A','B'])
  assert.equal(ticketTargets({...warning,code:'speech_window'},scope),null)
  assert.ok(validate({...warning,message:message+'台词缺失。'}).error)
  assert.ok(validate({...warning,shot_ids:['E1','E9']}).error)
  assert.ok(validate({...warning,shot_ids:['E1','E2']}).error)
  assert.ok(validate({...warning,message:message+'对白语速偏快。'}).error)
})
test('叙述中的称名保留文字但不产生发言、计时和说话人',()=>{
  const line='他说：「留下来。」'
  for(const end of ['或谓之「山珍」也。','有人称之为“山珍”。','人们又称其为「山珍」。']){
    assert.deepEqual(speechEstimate(line+end,{locate:true}),speechEstimate(line))
    assert.deepEqual(storyUtterances(end).turns,[])
  }
  assert.equal(storyUtterances('有人称之为「山珍」。'+line).turns[0].index,'有人称之为「山珍」。他说：'.length)
  for(const text of ['他对人说：「山珍」。','他喊道：「有人称之为『山珍』。」','称之为：「山珍」。','他说：「山珍」。或谓之「山珍」也。'])
    assert.equal(storyUtterances(text).turns.length,1)
  assert.ok(storyUtterances('有人称之为「山珍。').errors.length)
})
function sample(){
 const events=['甲私下潜藏。','乙递上奏状。']
 const bible={world_and_assets:{core_scenes:[{scene_id:'L1',name:'庭院'}]},visual_events:events.map((text,i)=>({
   scene_id:'',source_quote:text,description:text+'地点未载。',required_actions:[i?'递上奏状':'潜藏']}))}
 const checks=events.map((_,i)=>({field:'visual_events['+i+'].scene_id',rule_id:'SCHEMA',status:'FAIL'}))
 return {bible,checks,prose:{events,body:events.join('')}}
}
test('多处缺场次分别绑定出处，候选须整组明确选取才可登记',()=>{
 const {bible,prose,checks}=sample()
 const plan=sceneCandidate(bible,prose,checks)
 assert.deepEqual(plan?.map(p=>p.row.scene_id),['L2','L3'])
 const patches=plan.map(({field,row})=>({field,value:row.scene_id}))
 for(const bad of [[],patches.slice(1),[patches[0],patches[0]],patches.map((p,i)=>({...p,value:patches[1-i].value})),[...patches,{field:'x',value:'y'}]]){
   selectScene(plan,bible,{patches:bad})
   assert.equal(bible.world_and_assets.core_scenes.length,1)
 }
 selectScene(plan,bible,{patches:[...patches].reverse()})
 assert.equal(bible.world_and_assets.core_scenes.length,3)
})
test('场次候选不得绕过限额、捏造现场或合并相同动作',()=>{
 const {bible,prose,checks}=sample()
 assert.equal(sceneCandidate(bible,prose,checks,{max_core_scenes:2}),undefined)
 assert.equal(sceneCandidate(bible,prose,[checks[0],checks[0]]),undefined)
 for(const text of ['乙未递上奏状。','乙计划递上奏状。','乙听说递上奏状。','乙说：「递上奏状。」']){
   const example=sample()
   example.prose.events[1]=text
   example.prose.body=example.prose.events.join('')
   example.bible.visual_events[1].source_quote=text
   assert.equal(sceneCandidate(example.bible,example.prose,example.checks),undefined)
 }
})

import {formatRepairStage} from '../src/production/story-first.mjs'
test('只有场记和独审的明确状态任务可以进入已有的格式返修预算',()=>{
  for(const label of ['故事场记 · 状态判读 3.1','故事责编 · 状态复核 2.3分类补证'])
    assert.ok(formatRepairStage('TRANSITIONS',label))
  for(const label of ['格式返修 · 故事场记 · 状态判读 3.1','故事场记 · 状态判读','其他任务',null])
    assert.equal(formatRepairStage('TRANSITIONS',label),false)
  assert.equal(formatRepairStage('screenplay','故事场记 · 状态判读 3.1'),false)
})

test('动作说明引用原文不等同于角色发言，真实发言和没有出处的引文不建场次',()=>{
 const {bible,prose,checks}=sample()
 const e=bible.visual_events[0]
 e.description='原文称「私下潜藏」，未明确说明人物、对象或地点。'
 assert.ok(sceneCandidate(bible,prose,checks))
 for(const desc of ['原文称「已经潜藏」，地点未载。','甲说：「私下潜藏」，地点未载。']){
   e.description=desc
   assert.equal(sceneCandidate(bible,prose,checks),undefined)
 }
})
test('动作时间提醒只能使用有主机证据的完整事件范围',()=>{
 const message='执行窗口偏紧，E1–E3建议试读试剪核验。'
 assert.deepEqual(validate({...warning,message}).tickets[0].shot_ids,['A','B'])
 for(const shot_ids of [['E1','E3'],['E1','E1','E3']])
   assert.ok(validate({...warning,message,shot_ids}).error)
 const ambiguous={...scope,clips:[...scope.clips,{shot_id:'C',event_ids:['E3'],dialogue_ids:[]}]}
 assert.equal(ticketTargets({...warning,message},ambiguous),null)
})
