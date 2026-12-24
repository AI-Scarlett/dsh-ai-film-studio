import test from 'node:test'
import assert from 'node:assert/strict'
import {runCrewRole} from '../src/crew/runner.mjs'
import {runProductionPipeline} from '../src/crew/pipeline.mjs'
import {currentRoles} from '../src/crew/workflow.mjs'
import {ROLES} from '../src/crew/roles.mjs'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'

const selection={provider:'fixture',model:'offline'}
const pass={decision:'pass',issues:[],patches:[]}
const repair=(path,value)=>({decision:'repair',issues:['与原文不符'],patches:[{path,value,basis:'source'}]})
const project={project_id:'offline',screenplays:[{version:1,body:'女孩打开书包。'}],beats:[{beat_id:'B1'}],shots:[{shot_id:'S1',action:'女孩打开书包。'}]}
function fixture(){
  const rows={},events=[]
  return {events,rows,snapshot:()=>rows,recordCrewEvent:(_p,_r,e)=>events.push(e),
    save:(_p,id,data)=>rows[id]={...data,version:1}}
}

test('12 role briefs use the same selected model and preserve negative findings',async()=>{
  for(const role of ROLES){
    const bridge={stageReview:true,completeJson:async req=>{
      assert.equal(req.selection,selection)
      assert.equal(req.role_id,role.id)
      assert.ok(req.system.includes(role.summary))
      return pass
    }}
    const draft={verdict:'REVISION_REQUIRED'}
    const out=await reviewCrewBatch({role,selection,bridge,source:'原文',batch:[],draft})
    assert.equal(out.report.status,'passed')
    assert.deepEqual(out.draft,draft)
  }
})

test('formal writer: missing text repaired, rechecked, then independently audited, never auto-approved',async()=>{
  const store=fixture(),calls=[]
  const bridge={stageReview:true,complete:async()=>JSON.stringify({title:'书包',status:'APPROVED'}),
    completeJson:async req=>{
      assert.deepEqual(req.selection,selection)
      calls.push(req.label)
      if(req.label.startsWith('生产约束检查'))return {summary:'已核',findings:[]}
      const {draft,errors,source}=JSON.parse(req.prompt)
      assert.match(source,/女孩打开书包/)
      if(errors.length){assert.match(errors[0],/screenplay_text/);return repair(['screenplay_text'],'女孩打开书包。')}
      assert.equal(draft.screenplay_text,'女孩打开书包。')
      return pass
    }}
  const {output}=await runCrewRole({bridge,store,project,roleId:'01',model:selection})
  assert.equal(output.status,'REVIEW')
  assert.equal(output.stage_reviewed,true)
  assert.equal(output.raw_batches[0].stage_review.attempts,2)
  assert.equal(JSON.parse(output.raw_batches[0].raw).screenplay_text,undefined)
  assert.equal(output.data.screenplay_text,'女孩打开书包。')
  assert.equal(currentRoles(project,store.rows).size,0)
  assert.equal(store.events.filter(e=>e.kind==='audit').length,calls.length)
  assert.match(calls.at(-1),/^生产约束检查/)
})

test('crew review cannot patch a verdict or release a draft that needs clarification',async()=>{
  const store=fixture(), bridge={stageReview:true,complete:async()=>JSON.stringify({reviews:[{shot_id:'S1',verdict:'REVISION_REQUIRED'}]}),
    completeJson:async()=>repair(['reviews',0,'verdict'],'APPROVED')}
  const run=()=>runCrewRole({bridge,store,project,roleId:'12',model:selection,skip_upstream_reason:'独立测试'})
  await assert.rejects(run,{code:'STAGE_REVIEW_BLOCKED'})
  bridge.completeJson=async()=>repair(['reviews',0,'extra'],{verdict:'APPROVED'})
  await assert.rejects(run,{code:'STAGE_REVIEW_BLOCKED'})
  bridge.completeJson=async()=>({decision:'clarify',issues:['需确认'],patches:[]})
  await assert.rejects(run,{code:'STAGE_NEEDS_CONFIRMATION'})
  assert.deepEqual(store.rows,{})
})

test('batch repair changes only the requested shot and stores the reviewed result in the checkpoint',async()=>{
  const store=fixture(), checkpoints=[]
  store.saveCheckpoint=(_p,_id,_fp,entry)=>checkpoints.push(entry)
  const bridge={stageReview:true,complete:async()=>JSON.stringify({shot_camera_specs:[{shot_id:'S1',composition:'人物居中'}]}),
    completeJson:async req=>{
      const {draft}=JSON.parse(req.prompt)
      return draft.shot_camera_specs[0].composition==='人物居中'?repair(['shot_camera_specs',0,'composition'],'书包居中'):pass
    }}
  const {output}=await runCrewRole({bridge,store,project,roleId:'05',model:selection,skip_upstream_reason:'单批次测试'})
  assert.equal(output.status,'DRAFT')
  assert.equal(output.data.shot_camera_specs[0].composition,'书包居中')
  assert.equal(checkpoints[0].mergedData.shot_camera_specs[0].composition,'书包居中')
  assert.equal(checkpoints[0].raw_batches[0].stage_review.attempts,2)
})

test('legacy stage review repairs the draft before waiting for human approval',async()=>{
  const bridge={stageReview:true,current:()=>selection,completeJson:async req=>{
    if(req.label.startsWith('制作流水线'))return {shots:[{shot_id:'S1',purpose:'放下书包',audience_focus:'小夏的手',info_change:'看到书包里的信',edit_cue:'信封出现后切',sound_design:'拉链声与手同步'}]}
    if(req.label.startsWith('生产约束检查'))return {summary:'ok',findings:[]}
    return JSON.parse(req.prompt).draft.shots[0].purpose==='放下书包'?repair(['shots',0,'purpose'],'打开书包'):pass
  }}
  const out=await runProductionPipeline({bridge,project})
  assert.equal(out.status,'needs_review')
  assert.equal(out.pending_output.shots[0].purpose,'打开书包')
  assert.equal(out.project.director_plan,undefined)
})
