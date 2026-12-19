import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {removeTempDir} from './helpers/temp-cleanup.mjs'
import {CrewStore} from '../src/crew/store.mjs'
import {runCrewRole,crewBatches,projectedInputs} from '../src/crew/runner.mjs'
import {autoDraftReadiness,dependencies,currentRoles,sourceKey,batchScope} from '../src/crew/workflow.mjs'
import {ROLES} from '../src/crew/roles.mjs'

const projectFor=(size=4)=>({project_id:'p',screenplays:[{version:1,body:'夜晚。阿森看着橱窗。'}],analysis_reports:[{screenplay_version:1,beats:[{beat_id:'B'}]}],
  shots:Array.from({length:size},(_,i)=>({shot_id:'V'+i,beat_id:'B',duration_sec:5,scene_id:'A',action:'转头'}))})
const model={provider:'fake',model:'test'}
const fail=code=>{ throw Object.assign(new Error(code),{code}) }
const row=shot_id=>({shot_id,action:'初稿',duration_sec:5,scene_id:'A',beat_id:'B',spatial_lock:{axis_id:'A'},shot_size_intent:'中景',narrative_purpose:'交代动作',dialogue:''})
const answer=ids=>JSON.stringify({shots:ids.map(row)})
const idsOf=req=>req.prompt.match(/本批目标镜头：([^\n]+)/u)?.[1].split('、') || []
async function kit(t, size) {
  const dataDir=await mkdtemp(join(tmpdir(),'crew-adaptive-'))
  const store=await new CrewStore({dataDir}).open()
  t.after(async()=>{store.db.close();await removeTempDir(dataDir,{recursive:true,force:true})})
  const project=projectFor(size)
  const call=(complete,opts={})=>runCrewRole({bridge:{complete},store,project,roleId:'04',model,skip_upstream_reason:'draft test',...opts})
  return {store,project,call}
}

async function seed(store,project,n=3) {
  const docs={'01':{scene_blocks:[{scene_block_id:'B'}]},'02':{overall_score:92,issues:[]},'03':{characters:[{character_id:'A'}]},'04':{shots:project.shots.map(s=>row(s.shot_id))}}
  for (const role of ROLES.slice(0,n)) {
    await store.save('p',role.id,{role_id:role.id,mode:'draft',status:'REVISION_REQUIRED',generation_status:'completed',
      source_key:sourceKey(project,role),dependencies:dependencies(role,store.snapshot('p')),data:{...docs[role.id],unresolved_issues:[{issue:'等待人工确认偏好'}]}})
  }
}

test('automatic photography scopes a director revision to the changed shot and neighbours',async t=>{
  const {project,store,call}=await kit(t,7);await seed(store,project,4)
  const requested=[]
  const complete=async req=>{const ids=idsOf(req);requested.push(...ids);return JSON.stringify({shot_camera_specs:ids.map(shot_id=>({shot_id,focal_length:'40mm',aperture:'f/4',camera_height:'眼平',camera_angle:'平视',framing_must_include:['人脸'],composition:'居中',camera_motion:{primary:'static'}}))})}
  await call(complete,{autoDraft:true,roleId:'05'});assert.equal(requested.length,7);requested.length=0
  await call(async()=>JSON.stringify({shots:[{...row('V3'),action:'缓慢转身'}]}),{autoDraft:true,context_scope:{shot_ids:['V3']}})
  const {output}=await call(complete,{autoDraft:true,roleId:'05'})
  assert.deepEqual(requested,['V2','V3','V4']);assert.equal(output.data.shot_camera_specs.length,7);assert.equal(output.inherited_from,1)
})

test('density limits batches; final text, neighbors and 10 slots are scoped without copying unrelated upstream output',()=>{
 const project=projectFor(10), simple=crewBatches(project.shots,'04')
 assert.deepEqual(simple.map(b=>b.length),[8,2]);assert.ok(crewBatches(project.shots.map(s=>({...s,handoff:{}})),'04').every(b=>b.length<=2))
 project.final_segments=project.shots.map(s=>({clip_id:s.shot_id,compiled_prompt:'正文'+s.shot_id}))
 project.assets={props:[{prop_id:'p1'},{prop_id:'p2'}]}
 const scope=batchScope(project,{'10':{raw:'do not propagate',data:{image_tasks:[{shot_id:'V1',reference_slots:[{asset_id:'@p1'}]},{shot_id:'V2',reference_slots:[{asset_id:'p2'}]}]}}},[project.shots[1]])
 assert.equal(scope.project.previous_shot.shot_id,'V0');assert.equal(scope.project.next_shot.shot_id,'V2')
 assert.deepEqual(scope.project.assets.props,[{prop_id:'p1'}]);assert.equal(scope.project.final_segments.length,1);assert.equal(scope.project.final_segments[0].clip_id,'V1')
 assert.equal(scope.outputs['10'].raw,undefined)
})

test('auto draft uses non-approved evidence without granting approval; invalid upstream returns a structured owner',async t=>{
 const {project,call,store}=await kit(t)
 await assert.rejects(call(()=>fail('not reached'),{autoDraft:true,skip_upstream_reason:''}),{code:'BAD_REQUEST'})
 await assert.rejects(call(()=>fail('not reached'),{autoDraft:true}),e=>e.code==='UPSTREAM_BLOCKED' && e.details.missing.includes('02') && e.details.issues[0].responsible_agent==='02')
 await seed(store,project)
 const calls=[]
 const {output}=await call(req=>{
   const ids=idsOf(req);calls.push(ids);assert.equal(req.role_id,'04');assert.match(req.prompt,/自动草稿/)
   return JSON.stringify({status:'APPROVED',shots:ids.map(id=>id==='V1' && req.retries===0 ? {shot_id:id}:row(id))})
 },{autoDraft:true})
 assert.deepEqual(calls,[['V0','V1','V2','V3'],['V1']]);assert.equal(output.status,'DRAFT');assert.equal(output.mode,'draft')
 assert.equal(output.raw_batches.length,2);assert.equal(output.batch_errors[0].shot_id,'V1')
 assert.equal(output.audit_source,'rules');assert.equal(output.data.production_constraint_audit.model_checked,false)
 assert.equal(store.crewCallCounts('p')[0].call_count,2)
 assert.ok(autoDraftReadiness(project,store.snapshot('p')).ready.has('04'));assert.ok(!currentRoles(project,store.snapshot('p')).size)
 const changed={...project,brief:'new'};assert.ok(!autoDraftReadiness(changed,store.snapshot('p')).ready.has('04'))
})

test('missing and malformed responses retry only missing IDs; independent successful halves survive process restart',async t=>{
 const {call,store}=await kit(t)
 const calls=[]
 const first=await call(req=>{
   const ids=idsOf(req);calls.push(ids)
   if(ids.length===4)return fail('LLM_TIMEOUT')
   if(ids.includes('V2'))return fail('LLM_FAILED')
   return answer(ids)
 })
 assert.deepEqual(calls,[['V0','V1','V2','V3'],['V0','V1'],['V2','V3']])
 assert.equal(first.output.generation_status,'partial');assert.deepEqual(first.output.missing,['V2','V3'])
 assert.equal(first.output.delivery_progress.completed_items,2);assert.deepEqual(store.snapshot('p'),{})
 store.db.close();await store.open();calls.length=0
 const next=await call(req=>{const ids=idsOf(req);calls.push(ids);return answer(ids.slice(0,1))})
 assert.deepEqual(calls,[['V2','V3'],['V3']]);assert.equal(next.output.delivery_progress.complete,true)
 assert.deepEqual(next.output.data.shots.map(s=>s.shot_id),['V0','V1','V2','V3']);assert.equal(next.output.raw_batches.length,3)
 assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM crew_checkpoints').get().n,0)
})

test('scope repair creates a full same-source snapshot; out-of-range responses cannot overwrite previous rows',async t=>{
 const {project,call,store}=await kit(t)
 await call(req=>answer(idsOf(req)))
 const patch={context_scope:{shot_ids:['V2']}}
 const next=await call(req=>{
   assert.deepEqual(idsOf(req),['V2'])
   return JSON.stringify({shots:[{...row('V2'),action:'修复'},{...row('V1'),action:'越权'}]})
 },patch)
 assert.equal(next.output.inherited_from,1);assert.deepEqual(next.output.data.shots.map(s=>s.action),['初稿','初稿','修复','初稿'])
 assert.deepEqual(store.listVersions('p','04')[0].data.data.shots.map(s=>s.action),Array(4).fill('初稿'))
 await assert.rejects(call(()=>fail('not reached'),{...patch,project:{...project,brief:'changed'}}),{code:'SCOPED_SOURCE_MISMATCH'})
 await seed(store,project)
 await assert.rejects(call(()=>fail('not reached'),patch),{code:'SCOPED_SOURCE_MISMATCH'})
 assert.equal(store.get('p','04').version,2)
})

test('hard budget failures never retry; successful portion is resumable and changed inputs cannot reuse checkpoints',async t=>{
 const {call,project}=await kit(t,9);const requested=[]
 await assert.rejects(call(req=>{const ids=idsOf(req);requested.push(ids);if(ids.includes('V8'))fail('DAILY_COST_BUDGET_EXCEEDED');return answer(ids)}),{code:'DAILY_COST_BUDGET_EXCEEDED'})
 assert.equal(requested.length,2)
 const changed=[]
 await call(req=>{const ids=idsOf(req);changed.push(...ids);return answer(ids)},{project:{...project,project_id:'other'}})
 assert.equal(changed.length,9)
 const resumed=[];await call(req=>{const ids=idsOf(req);resumed.push(...ids);return answer(ids)})
 assert.deepEqual(resumed,['V8'])
 let retries=0
 const result=await call(()=>{retries++;return '{'},{project:projectFor(1)})
 assert.equal(retries,3);assert.equal(result.output.generation_status,'partial');assert.equal(result.output.raw_batches.length,3)
})

test('draft cannot replace a formal approved version even when source changed',async t=>{
 const {call,store}=await kit(t)
 await store.save('p','04',{mode:'formal',status:'APPROVED',data:{}})
 await assert.rejects(call(()=>fail('not reached')),{code:'ROLE_LOCKED'})
 await assert.rejects(store.save('p','04',{mode:'draft',status:'DRAFT',data:{}},1),{code:'ROLE_LOCKED'})
  assert.equal(store.get('p','04').version,1)
})

test('automatic final review sees only targeted compiled text, has no formal privileges, and ages independently of generation',async t=>{
 const {project,store,call}=await kit(t,5)
 const each=f=>project.shots.map(s=>({shot_id:s.shot_id,...f(s.shot_id)}))
 const docs={'05':{shot_camera_specs:each(()=>({focal_length:'50mm'}))},'06':{shot_performances:each(()=>({character_id:'A'}))},
   '07':{character_visual_assets:[]},'08':{scenes:[]},'09':{costumes:[],props:[]},'10':{image_tasks:each(()=>({reference_slots:[]}))},'11':{shots:each(row)}}
 await seed(store,project,4)
 for(const role of ROLES.slice(4,11))await store.save('p',role.id,{mode:'draft',generation_status:'completed',source_key:sourceKey(project,role),dependencies:dependencies(role,store.snapshot('p')),data:docs[role.id]})
 await assert.rejects(call(()=>fail('not reached'),{autoDraft:true,roleId:'12'}),e=>e.code==='CONTEXT_INCOMPLETE' && e.responsible_agent==='11')
 project.final_segments=each(id=>({compiled_prompt:'核验正文片段'+id}))
 const calls=[]
 const result=await call(req=>{
   const ids=idsOf(req);calls.push(ids)
   for(const {shot_id,compiled_prompt} of project.final_segments)assert.equal(req.prompt.includes(compiled_prompt),ids.includes(shot_id))
    return JSON.stringify({reviews:ids.map(shot_id=>({shot_id,context_compared:['V'+(Number(shot_id.slice(1))-1),shot_id],verdict:'APPROVED',issues:[],rework_tasks:[],final_prompt:'核验正文片段'+shot_id}))})
 },{autoDraft:true,roleId:'12'})
  assert.equal(result.output.mode,'draft');assert.equal(calls.length,1);assert.deepEqual(calls.flat(),project.shots.map(s=>s.shot_id));assert.equal(result.output.data.reviews.length,5)
 const before=autoDraftReadiness(project,store.snapshot('p'))
 assert.equal(before.ready.size,12,JSON.stringify(before.problems));assert.equal(currentRoles(project,store.snapshot('p')).size,0)
 project.final_segments[0].compiled_prompt='内容发生变化'
  const after=autoDraftReadiness(project,store.snapshot('p'))
  assert.equal(after.ready.size,11);assert.equal(after.problems['12'][0].code,'STALE_FINAL_TEXT')
  const rechecked=[]
  const fresh=await call(req=>{
    const ids=idsOf(req);rechecked.push(...ids)
    return JSON.stringify({reviews:ids.map(shot_id=>({shot_id,context_compared:['V0',shot_id],verdict:'APPROVED',issues:[],rework_tasks:[],final_prompt:project.final_segments.find(s=>s.shot_id===shot_id).compiled_prompt}))})
  },{autoDraft:true,roleId:'12'})
  assert.deepEqual(rechecked,['V0','V1']);assert.equal(fresh.output.data.reviews.length,5)
})

test('same project changed input, model selection or checkpoint tampering forces regeneration',async t=>{
 const {store,call}=await kit(t,9)
 const setup=()=>call(req=>idsOf(req)[0]==='V8'?fail('LLM_FAILED'):answer(idsOf(req)))
 await setup()
 const switched=[]
 const run=opts=>call(req=>{const ids=idsOf(req);switched.push(...ids);return ids.includes('V8')?fail('LLM_FAILED'):answer(ids)},opts)
 await run({model:{...model,model:'changed'}});assert.equal(switched.length,9)
 switched.length=0;await run({input:'different narrative'});assert.equal(switched.length,9)
 store.db.prepare("UPDATE crew_checkpoints SET payload=json_set(payload, '$.mergedData.shots[0].action','tampered')").run()
 switched.length=0;await run({});assert.equal(switched.length,9)
})

test('05 does not see late final text; unchanged auto-draft content rebinds dependencies without a fictitious model call',async t=>{
  const {project,store,call}=await kit(t,8);await seed(store,project,4)
  const performed=[]
  const options={autoDraft:true,roleId:'05',input:'unchanged',inputBase:'unchanged'}
  const complete=async req=>{
    assert.doesNotMatch(req.prompt,/DO_NOT_FORWARD/u)
    const ids=idsOf(req);performed.push(...ids)
    return JSON.stringify({shot_camera_specs:ids.map(shot_id=>({shot_id,focal_length:'40mm',aperture:'f/4',camera_height:'眼平',camera_angle:'平视',framing_must_include:['人脸'],composition:'居中',camera_motion:{primary:'static'}}))})
  }
  const initial=(await call(complete,options)).output;performed.length=0
  project.final_segments=project.shots.map(s=>({shot_id:s.shot_id,compiled_prompt:'DO_NOT_FORWARD'}))
  await call(req=>answer(idsOf(req)),{autoDraft:true,context_scope:{shot_ids:['V3']}})
  const copy=(await call(complete,options)).output
  assert.equal(copy.reused,true);assert.equal(copy.dependencies['04'],2);assert.equal(copy.inherited_from,1)
  assert.deepEqual(copy.data.shot_camera_specs,initial.data.shot_camera_specs)
  assert.deepEqual(copy.raw_batches,[]);assert.deepEqual(performed,[]);assert.equal(copy.audit_source,'rules')
  assert.equal(store.listCrewEvents('p','05')[0].kind,'reuse');assert.equal(autoDraftReadiness(project,store.snapshot('p')).ready.has('05'),true)
  await call(complete,{...options,input:'修正V2',context_scope:{shot_ids:['V2']}})
  assert.deepEqual(performed,['V2']);performed.length=0
  await call(req=>answer(idsOf(req)),{autoDraft:true,context_scope:{shot_ids:['V3']}})
  await call(complete,{...options,forceRegenerate:true});assert.deepEqual(performed,project.shots.map(s=>s.shot_id))
})

test('guardrail recoveryStop never fans out to child batches',async t=>{
  const {project,store,call}=await kit(t,5);await seed(store,project)
  let calls=0
  await assert.rejects(call(()=>{calls++;throw Object.assign(new Error('terminal failure'),{code:'LLM_CALL_FAILED',recoveryStop:true})},{autoDraft:true}),{recoveryStop:true})
  assert.equal(calls,1);assert.equal(store.get('p','04'),null)
})

test('delta projection tracks active asset versions, wardrobe and touching edge; not unrelated actors or neighbours’ prose',()=>{
  const p={...projectFor(4),auto_draft:true,shot_order:['V0','V1','V2','V3']}
  p.shots=p.shots.map((r,i)=>({...r,character_ids:[i<2?'x':'y'],spatial_lock:{axis_id:'aa',camera_side:'A',positions:[],match_in:'进',match_out:'出'}}))
  const costumes=[{character_id:'x',condition:'干净'},{character_id:'y',condition:'磨损'}]
  const characters=[{character_id:'x',version:1},{character_id:'y',version:1}]
  p.assets={characters};const permitted={'07':{version:1,data:{character_visual_assets:characters}},'09':{version:1,data:{costumes}}}
  const role=ROLES.find(r=>r.id==='10')
  const projection=()=>projectedInputs(p,permitted,role,'system',model,'').hashes
  const initial=projection();const diff=(a,b)=>Object.keys(a).filter(k=>a[k]!==b[k])
  permitted['09'].version++;p.final_segments=[{shot_id:'V0',compiled_prompt:'与本岗无关'}]
  assert.deepEqual(projection(),initial)
  costumes[0].condition='潮湿';assert.deepEqual(diff(initial,projection()),['V0','V1']);const costume=projection()
  characters[1].version++;assert.deepEqual(diff(costume,projection()),['V2','V3']);const asset=projection()
  p.shots[1].action='松手';assert.deepEqual(diff(asset,projection()),['V1']);const action=projection()
  p.shots[1].spatial_lock.match_out='退一步';assert.deepEqual(diff(action,projection()),['V1','V2'])
})

test('automatic role batches split on scene, gaps, input size and output budget',()=>{
  const shots=projectFor(10).shots
  const p={auto_draft:true,shot_order:shots.map(shot=>shot.shot_id)}
  assert.equal(crewBatches(shots,'05',p).length,1)
  assert.deepEqual(crewBatches([shots[0],shots[3],shots[4]],'11',p).map(b=>b.length),[1,2])
  assert.deepEqual(crewBatches(shots.map((s,i)=>i<5?s:{...s,scene_id:'B'}),'11',p).map(b=>b.length),[5,5])
  assert.ok(crewBatches(shots,'05',{...p,storyboard_settings:{crewOutputTokens:2048}}).every(b=>b.length<=2))
  assert.ok(crewBatches(shots,'05',{...p,storyboard_settings:{crewBatchBytes:200}}).every(b=>b.length<=2))
})
