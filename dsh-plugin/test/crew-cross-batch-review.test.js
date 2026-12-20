import {test} from 'node:test'
import assert from 'node:assert/strict'
import {runCrewRole} from '../src/crew/runner.mjs'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {ROLES} from '../src/crew/roles.mjs'
import {crewSnapshot} from '../src/production/run-store.mjs'

const selection={provider:'test',model:'pinned'}
const pass={decision:'pass',patches:[],issues:[]}
const notice=(decision,owner,code,message)=>({decision,issues:[message],patches:[],tickets:[{message,owner,code,shot_ids:['CLIP_001']}]})
function fixture(){
 const source={oii:true,characters:[],scenes:[{id:'L1',name:'路边'}],props:[{id:'P1',name:'旧照片'}],dialogues:[],shots:[]}
 const blocks=[]
 for(let i=1;i<=19;i++){
   const id='S'+String(i).padStart(3,'0')
   source.shots.push({id,eventIds:['E'+i],dialogueIds:[],action:'原文动作'+id,oii:{sceneId:'L1',scene:'路边',castIds:[],propIds:[]}})
   const content=({15:'将单反装进相机包，收妥旧照片。',18:'右手仍持旧照片，左手拿单反。',19:'双手持物不变。'})[i] || '背着相机包走。'
   blocks.push({scene_block_id:id,scene_id:'L1',scene_name:'路边',characters:[],visible_ids:[],voice_only_ids:[],prop_ids:[],beat_result:'继续走',prop_states:[],action_and_dialogue:[{type:'action',content}]})
 }
 const project={project_id:'carry',auto_draft:true,storyboard_settings:{},shots:[],screenplays:[{version:1,body:source.shots.map(r=>r.action).join('\n')}],writer_source:source,writer_clips:[]}
 const state={history:[],outputs:{},trace:[],checkpoints:{},partial:{}}
 return {project,state,blocks,store:crewSnapshot(state,()=>{})}
}

test('unregistered prop state crosses batch boundary; assembly corrects both affected actions and keeps raw receipts',async()=>{
 const {project,state,blocks,store}=fixture(),calls=[]
 const bridge={stageReview:true,complete:async({prompt})=>{
   calls.push(prompt)
   const ids=prompt.match(/本批只交 ([^，]+)/u)[1].split('、')
   return JSON.stringify({scene_blocks:blocks.filter(b=>ids.includes(b.scene_block_id))})
 },completeJson:async req=>{
   assert.deepEqual(req.selection,selection)
   const {stage,draft}=JSON.parse(req.prompt)
   if(stage!=='crew_screenwriter_assembly')return notice('warn','01','speech_window','对白需试读')
   assert.equal(draft.rows.length,19)
   if(draft.rows[17].actions[0].startsWith('右手'))return {decision:'repair',issues:['持物复位'],patches:[17,18].map(i=>({path:['rows',i,'actions',0],value:'继续背着相机包。',basis:'source'}))}
   return pass
 }}
 const {output}=await runCrewRole({bridge,project,store,roleId:'01',model:selection,autoDraft:true,skip_upstream_reason:'test'})
 assert.equal(calls.length,2);assert.match(calls[1],/收妥旧照片/);assert.doesNotMatch(calls[1],/原文动作S001/);assert.match(calls[1],/原文动作S018/)
 assert.equal(output.assembly_review.attempts,2);assert.equal(output.stage_reviewed,true)
 assert.equal(output.stage_warnings.length,1);assert.equal(output.stage_warnings[0].severity,'warning')
 assert.match(output.raw_batches.at(-1).raw,/右手仍持旧照片/)
 assert.ok(output.data.scene_blocks.slice(17).every(b=>b.action_and_dialogue[0].content==='继续背着相机包。'))
 assert.equal(state.history.length,1);assert.equal(output.status,'DRAFT')
})

test('director batch receives scoped shooting guidance instead of a global statement requirement',async()=>{
 const bridge={stageReview:true,completeJson:async req=>{
   assert.doesNotMatch(req.system,/导演阐述 \+/);assert.match(req.system,/抬头.*开口同步/)
   return notice('warn','04','speech_window','对白窗口待试读')
 }}
 const {report}=await reviewCrewBatch({role:ROLES.find(r=>r.id==='04'),selection,bridge,autoDraft:true,batch:[],draft:{shots:[]}})
 assert.equal(report.status,'warning')
})

test('upstream tickets leave the role intact; no draft written',async()=>{
 const {project,state,store}=fixture()
 const bridge={stageReview:true,complete:async()=>JSON.stringify({shots:[{shot_id:'CLIP_001'}]}),completeJson:async()=>notice('route','01','continuity','前镜收妥道具，后镜又在手里')}
 project.auto_draft=false;project.shots=[{shot_id:'CLIP_001',action:'取出'}];project.beats=[{beat_id:'B1'}]
 await assert.rejects(runCrewRole({project,store,bridge,roleId:'04',model:selection,skip_upstream_reason:'test'}),e=>e.code==='STAGE_REVIEW_BLOCKED'&&e.report.tickets[0].owner==='01')
 assert.equal(state.history.length,0)
})
