import test from 'node:test'
import assert from 'node:assert/strict'
import {buildCrewPrompt,ROLES} from '../src/crew/roles.mjs'
import {editClock,writerBrief} from '../src/crew/writer-contract.mjs'
import {doctorProjection,localFinding} from '../src/crew/doctor-citations.mjs'

const project={auto_draft:true,writer_source:{oii:true,targetSec:23,shots:[
  {id:'S001',startSec:0,endSec:14,oii:{background:['递袋子顾客的手'],subtitles:['天刚亮'],privateNote:'SECRET'}},
  {id:'S002',startSec:14,endSec:23,oii:{background:['邻镜背景']}}]},
 writer_clips:[{id:'A',sourceShotId:'S001',priorCut:true,cutPlan:true,startSec:0,endSec:10.787},
   {id:'B',sourceShotId:'S002',priorCut:true,cutPlan:true,startSec:10.787,endSec:26.837,dialogue:'邻镜台词'}]}
const scene={scene_block_id:'S001',action_and_dialogue:[{type:'action',content:'顾客伸手递袋子。'}]}
const script={scene_blocks:[scene]}
test('02 and the independent reviewer see the original local background and both clocks without adjacent script data',()=>{
 for(const review of [false,true]){
   const prompt=buildCrewPrompt(ROLES.find(r=>r.id==='02'),{project,review,outputs:{'01':{data:script}},
     context:{context:{},integrity:{status:'complete',missing:[],truncated:[]}}})
   assert.doesNotMatch(prompt,/SECRET|邻镜|S002/)
   assert.match(prompt,/【原镜校核】/)
   const [item]=JSON.parse(prompt.split('【上游版本及补充证据】')[1].split('\n')[0])
   assert.deepEqual(item.source_reference,[{id:'S001',time:[0,14],edit:[0,10.787],background:['递袋子顾客的手'],subtitles:['天刚亮']}])
   assert.equal(item.source_cuts.length,1)
   assert.deepEqual(item.film_clock,{source_end_sec:23,target_sec:23,planned_duration_sec:26.837,overrun_sec:3.837})
 }
})
test('writer keeps the explicit target and reports real overrun across batches',()=>{
 const p={...project,storyboard_settings:{targetSec:25}}
 assert.equal(editClock(p).overrun_sec,1.837)
 assert.match(writerBrief(p,['S001']),/"overrun_sec":1.837/)
 assert.equal(editClock({...project,writer_source:{oii:false}}),undefined)
 assert.equal(editClock({...project,writer_clips:[]}),undefined)
})
test('only anchored unique issue IDs may select verified local evidence',()=>{
 function find(id,message=id+'：核实动作来源。',repeat=false){
  const issue={issue_id:id,severity:'B',location:'S001',original_content:'S001：顾客伸手递袋子。',evidence:'待复核'}
  const answer={decision:'route',issues:[message],tickets:[{message,owner:'02',code:'source_conflict',shot_ids:['S001']}],patches:[]}
  return localFinding(doctorProjection({issues:repeat?[issue,issue]:[issue]},script).draft,answer,script)
 }
 assert.equal(find('01-01')?.id,'01-01')
 assert.equal(find('01-01','01-011：其他问题。'),undefined)
 assert.equal(find('01-01','第01-01行'),undefined)
 assert.equal(find('01-01',undefined,true),undefined)
 assert.equal(find('01'),undefined)
})

import {buildCrewContext} from '../src/crew/roles.mjs'
import {backgroundEvidence} from '../src/crew/writer-contract.mjs'
test('原镜局部入画的台词外动作、构图与道具传到编剧、审校和分片核对',()=>{
 const p=structuredClone(project)
 const first=p.writer_source.shots[0]
 Object.assign(first.oii,{expression:'店员捏合纸袋封口',composition:'前景纸袋虚焦'})
 const evidence=backgroundEvidence(first)
 assert.equal(backgroundEvidence(p.writer_source.shots[1]),undefined)
 assert.match(writerBrief(p,['S001']),/店员捏合纸袋封口/)
 const prompt=buildCrewPrompt(ROLES.find(r=>r.id==='02'),{project:p,outputs:{'01':{data:script}},
  context:{context:{},integrity:{status:'complete',missing:[],truncated:[]}}})
 assert.match(prompt,/前景纸袋虚焦/)
 assert.doesNotMatch(prompt,/SECRET|邻镜/)
 const shot={shot_id:'A',source_shot_id:'S001',source_staging:{...evidence,part:1,total:2,other:'SECRET'}}
 for(const id of ['04','06','09','10','11','12']){
   const read=s=>buildCrewContext(ROLES.find(r=>r.id===id),{...p,shots:[s],crew_batch:{role_id:id,shot_ids:['A']}}).context.shots[0]
   const data=read(shot)
   assert.equal(data.source_staging.part,1,id)
   assert.equal(data.source_staging.expression,'店员捏合纸袋封口')
   assert.doesNotMatch(JSON.stringify(data),/SECRET|邻镜/)
   assert.equal(read({...shot,source_shot_id:'S002'}).source_staging,undefined)
 }
})
