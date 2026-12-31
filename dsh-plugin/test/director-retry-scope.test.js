import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {runCrewRole} from '../src/crew/runner.mjs'
import {ROLES} from '../src/crew/roles.mjs'
import {dependencies,sourceKey} from '../src/crew/workflow.mjs'
import {crewSnapshot} from '../src/production/run-store.mjs'

const model={provider:'fake',model:'test'}
const row=(shot_id,action='转头')=>({shot_id,action,duration_sec:5,scene_id:'A',beat_id:'B',
  spatial_lock:{axis_id:'A'},shot_size_intent:'中景',audience_focus:'人物目光',info_change:'揭示视线落点',
  sound_design:'静默等待回应',edit_cue:'视线停住后切',narrative_purpose:'交代动作',dialogue:''})
const pass={decision:'pass',issues:[],patches:[]}
const issue='V1 调整动作收势'
const route={decision:'route',issues:[issue],patches:[],
  tickets:[{owner:'04',shot_ids:['V1'],message:issue,code:'blocking'}]}
const edit=(index,value)=>({path:['shots',index,'action'],value,basis:'creative'})

function check(ids,completeJson,change=()=>{}){
  const shots=[row('V0'),row('V1')]
  change(shots)
  return reviewCrewBatch({role:{id:'04',key:'director'},draft:{shots},batch:[row('V0'),row('V1')],
    directorRetakeIds:ids,selection:model,autoDraft:true,checkShot:()=>[],source:'他转头看向窗外。',
    bridge:{stageReview:true,completeJson}})
}

test('定向重交全批复核。越界补丁整批撤销，再按稳定镜号修复',async()=>{
  const seen=[]
  const {draft}=await check(['V1'],async req=>{
    const view=JSON.parse(req.prompt)
    seen.push(view.draft.shots.map(s=>s.action))
    assert.match(req.system,/定向重交/u)
    if(seen.length===1)return {decision:'repair',issues:[issue],patches:[edit(1,'未提交'),edit(0,'代改')]}
    if(seen.length===2)return {decision:'repair',issues:[issue],patches:[edit(1,'转头看向窗外')]}
    return pass
  })
  assert.deepEqual(seen,[['转头','转头'],['转头','转头'],['转头','转头看向窗外']])
  assert.deepEqual(draft.shots.map(s=>s.action),seen.at(-1))
})

test('空目标、重复、无效镜号和合并行错序在复核前拦截',async()=>{
  let n=0
  for(const ids of [[],['V1','V1'],['V2'],['V1']]){
    await assert.rejects(check(ids,async()=>{n++;return pass},rows=>{if(ids.length===1 && ids[0]==='V1')rows.reverse()}),
      {code:'STAGE_REVIEW_BLOCKED'})
  }
  assert.equal(n,0)
})

test('定向重交禁止改镜号、锁定行和锁定的空间字段',async()=>{
  for(const [keys,value,protect] of [
    [['shot_id'],'V2',()=>{}],
    [['action'],'走远',rows=>{rows[1].locked=true}],
    [['spatial_lock','match_out'],'走远',rows=>{rows[1].spatial_lock.locked=true}]
  ]){
    let n=0
    await assert.rejects(check(['V1'],async req=>{
      if(n++)assert.match(JSON.parse(req.prompt).feedback.join(' '),/超出可改范围/u)
      return {decision:'repair',issues:[issue],patches:[{path:['shots',1,...keys],value,basis:'creative'}]}
    },protect),{code:'STAGE_REVIEW_BLOCKED'})
    assert.ok(n>=2)
  }
})

// The in-memory crew store uses the same role and source bindings as production.
async function run(complete,completeJson,allowBatchRedesign=true,count=1){
  const state={outputs:{},partial:{},history:[],trace:[],progress:[{id:'04'}],checkpoints:{},passedStops:[]}
  const project={project_id:'p',screenplays:[{version:1,body:'夜晚。阿森看着橱窗。'}],
    analysis_reports:[{screenplay_version:1,beats:[{beat_id:'B'}]}],shots:[{shot_id:'V1',beat_id:'B',duration_sec:5,scene_id:'A',action:'转头'}]}
  for(let i=2;i<=count;i++)project.shots.push({...project.shots[0],shot_id:'V'+i})
  const store=crewSnapshot(state,()=>{})
  const docs={'01':{scene_blocks:[{scene_block_id:'B'}]},'02':{overall_score:92,issues:[]},'03':{characters:[{character_id:'A'}]}}
  for(const role of ROLES.slice(0,3))await store.save('p',role.id,{role_id:role.id,mode:'draft',
    status:'REVISION_REQUIRED',generation_status:'completed',source_key:sourceKey(project,role),
    dependencies:dependencies(role,store.snapshot('p')),data:{...docs[role.id],unresolved_issues:[{issue:'等待确认偏好'}]}},0,{})
  return runCrewRole({bridge:{stageReview:true,complete,completeJson},store,project,roleId:'04',model,
    skip_upstream_reason:'test',autoDraft:true,allowBatchRedesign})
}
const deliver=action=>JSON.stringify({status:'REVIEW',shots:[row('V1',action)],unresolved_issues:[]})
test('首次格式错误后首次语义退修可用剩余一次，第三次仍须独立复核',async()=>{
  const prompts=[]
  let audits=0
  const {output}=await run(async req=>{
    prompts.push(req.prompt)
    return prompts.length===1?'{"shots":[':deliver(prompts.length===2?'转头':'转头停住')
  },async()=>audits++?pass:route)
  assert.equal(prompts.length,3)
  assert.match(prompts[2],/V1 调整动作收势/u)
  assert.equal(audits,2)
  assert.equal(output.data.shots[0].action,'转头停住')
})
test('禁用重交或连续退回不追加第四次生成',async()=>{
  for(const allow of [false,true]){
    let n=0
    await assert.rejects(run(async()=>++n===1?'{"shots":[':deliver('转头'+n),async()=>route,allow),
      {code:'STAGE_REVIEW_BLOCKED'})
    assert.equal(n,allow?3:2)
  }
})
test('导演整批重交的单镜传输重试保留具体退回意见',async()=>{
  const prompts=[]
  let audits=0
  await run(async req=>{
    prompts.push(req.prompt)
    if(prompts.length===2)throw Object.assign(new Error('暂时中断'),{code:'ECONNRESET'})
    return deliver(prompts.length===1?'转头':'转头停住')
  },async()=>audits++?pass:route)
  assert.equal(prompts.length,3)
  assert.match(prompts[2],/V1 调整动作收势/u)
  assert.equal(audits,2)
})

test('只重交有明确责任前缀的镜头，引用邻镜不扩大重交范围',async()=>{
  const {directorIssueScope}=await import('../src/crew/runner.mjs')
  const ids=Array.from({length:6},(_,i)=>'CLIP_00'+(i+1)),base={shots:ids.map(id=>row(id))}
  const scope=(...issues)=>directorIssueScope(issues,ids,base)?.ids
  assert.deepEqual(scope('CLIP_001 将接稳写进收幅；接稳应留给 CLIP_002。'),[ids[0]])
  assert.deepEqual(scope('CLIP_005：机位','CLIP_001 修声音','CLIP_005 修画面'),[ids[0],ids[4]])
  for(const issue of ['核实全场','CLIP_001、CLIP_002 接点','CLIP_001 调整共享平面图','CLIP_003 调整构图；CLIP_004 修动作','CLIP_007 轴线','CLIP_0010 轴线'])
    assert.equal(scope(issue),undefined)
  base.shots[0].locked=true
  assert.equal(scope('CLIP_001 站位'),undefined)
})

test('没有结构化工单时从单镜退回原文收窄生成，保留镜原样参与全批复验',async()=>{
  let calls=0,audits=0
  const {output}=await run(async req=>{
    calls++
    if(calls===1)return JSON.stringify({status:'REVIEW',shots:[row('V1'),row('V2')],unresolved_issues:[]})
    assert.match(req.prompt,/仅重交 V1。其他镜头接点只读/u)
    return deliver('转头停住')
  },async req=>{
    audits++
    const data=JSON.parse(req.prompt).draft
    assert.deepEqual(data.shots.map(r=>r.shot_id),['V1','V2'])
    assert.equal(data.shots[1].action,'转头')
    if(calls===2)return pass
    return {decision:'repair',issues:['V1 收势应留给 V2。'],patches:[edit(0,'转头')]}
  },true,2)
  assert.equal(calls,2)
  assert.ok(audits>=2)
  assert.deepEqual(output.data.shots.map(r=>r.action),['转头停住','转头'])
})

test('导演本岗工单夹带补丁须撤销，逐字保留原镜票据重新确认后才定向重交',async()=>{
  const {reviewStage}=await import('../src/stage-review.mjs')
  const draft={shots:[row('V0'),row('V1')]}
  for(const i of [0,1]){
    let n=0
    await assert.rejects(reviewStage({stage:'crew_director',role_id:'04',draft,
      selection:model,redesignScope:{key:'shots',ids:['V0','V1']},ticketScope:{ids:['V0','V1'],owners:['01']},
      bridge:{stageReview:true,completeJson:async()=>++n===1?{...route,patches:[edit(i,'禁止写入')]}:
        {...route,issue_ids:['I1']}}}),e=>{
      assert.deepEqual(e.report.changes,[])
      assert.deepEqual(e.report.redesign?.ids,i===1?['V1']:undefined)
      return e.code==='STAGE_REVIEW_BLOCKED'
    })
    assert.equal(draft.shots[i].action,'转头')
  }
})

test('定向重交通过的整批可在输入和接点未变时复用，拒绝缺证、篡改、改范围及部分通过',async()=>{
  const {checkpointSeal,reviewedScene}=await import('../src/crew/scene-receipts.mjs')
  const {digest}=await import('../src/crew/workflow.mjs')
  const shots=[row('V1'),row('V2')],ids=shots.map(r=>r.shot_id)
  const first={batch:1,attempt:1,shot_ids:ids,accepted_ids:[],error:'STAGE_REVIEW_BLOCKED',
    stage_review:{status:'blocked',repairable:true,tickets:[]},raw:'退回原稿'}
  const r={batch:1,attempt:2,shot_ids:ids,accepted_ids:ids,regenerated_ids:['V1'],raw:'重交',
    stage_review:{status:'passed',checked:true,tickets:[]},reuse_hash:'hash',reuse_meta:{status:'REVIEW'},rows_hash:digest(shots)}
  r.retake_hash=digest([first,r.regenerated_ids,r.reuse_hash])
  r.metadata_hash=digest([r.reuse_meta,r.stage_review,r.raw])
  const run=(edit=()=>{},hash='hash')=>{
    const v=structuredClone({raw_batches:[first,r],mergedData:{shots},completed_ids:ids,input_ids:ids,output_hash:digest({shots})})
    edit(v.raw_batches)
    v.seal=checkpointSeal(v)
    return reviewedScene(v,'shots',shots,hash,()=>true)
  }
  assert.deepEqual(run(),{rows:shots,record:r,rejected:first})
  assert.equal(run(undefined,'different'),undefined)
  for(const edit of [a=>a.shift(),a=>a[0].raw='改写',a=>a[1].regenerated_ids=['V2'],
    a=>a[1].accepted_ids=['V1'],a=>a[1].stage_review.status='blocked',a=>a[1].retake_hash=null])
    assert.equal(run(edit),undefined)
})
