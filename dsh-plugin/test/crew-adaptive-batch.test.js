import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {removeTempDir} from './helpers/temp-cleanup.mjs'
import {CrewStore} from '../src/crew/store.mjs'
import {runCrewRole,crewBatches,projectedInputs,directorBoundary} from '../src/crew/runner.mjs'
import {autoDraftReadiness,dependencies,currentRoles,sourceKey,batchScope} from '../src/crew/workflow.mjs'
import {ROLES} from '../src/crew/roles.mjs'
import {crewSnapshot} from '../src/production/run-store.mjs'
import {invalidateForRepair} from '../src/production/dispatch.mjs'

const projectFor=(size=4)=>({project_id:'p',screenplays:[{version:1,body:'夜晚。阿森看着橱窗。'}],analysis_reports:[{screenplay_version:1,beats:[{beat_id:'B'}]}],
  shots:Array.from({length:size},(_,i)=>({shot_id:'V'+i,beat_id:'B',duration_sec:5,scene_id:'A',action:'转头'}))})
const model={provider:'fake',model:'test'}
const fail=code=>{ throw Object.assign(new Error(code),{code}) }
const row=shot_id=>({shot_id,action:'初稿',duration_sec:5,scene_id:'A',beat_id:'B',spatial_lock:{axis_id:'A'},shot_size_intent:'中景',audience_focus:'人物目光',info_change:'揭示视线落点',sound_design:'静默等待回应',edit_cue:'视线停住后切',narrative_purpose:'交代动作',dialogue:''})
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

test('upstream repair preserves only an intact director prefix, with adjacent shots and model checked',async()=>{
  const state={outputs:{},partial:{},history:[],trace:[],progress:[{id:'04'}],checkpoints:{},passedStops:[]}
  const project=projectFor(5)
  for(const [i,s] of project.shots.entries())s.scene_id='A'+i
  const store=crewSnapshot(state,()=>{})
  await seed({...store,save:(pid,id,out)=>store.save(pid,id,out,0,{})},project)
  const calls=[]
  let halt=true
  const bridge={stageReview:true,complete:async req=>{
    const ids=idsOf(req);calls.push(...ids)
    if(halt && ids.includes('V3'))fail('TOKEN_BUDGET_EXCEEDED')
    return JSON.stringify({status:'REVIEW',shots:ids.map(id=>({...row(id),scene_id:project.shots.find(s=>s.shot_id===id).scene_id})),unresolved_issues:[]})
  },completeJson:async()=>({decision:'pass',issues:[],patches:[]})}
  const run=(store,selection=model)=>runCrewRole({bridge,store,project,roleId:'04',model:selection,skip_upstream_reason:'test',autoDraft:true})
  await assert.rejects(run(store),{code:'TOKEN_BUDGET_EXCEEDED'})
  assert.deepEqual(calls,['V0','V1','V2','V3'])
  invalidateForRepair(state,new Map([['03',true]]))
  assert.equal(state.directorPrefix.completed_ids.length,3)
  state.outputs['03'].version++
  halt=false
  async function resume(change,selection){
    const copy=structuredClone(state);change(copy);calls.length=0
    const {output}=await run(crewSnapshot(copy,()=>{}),selection)
    assert.equal(output.data.shots.length,5)
    return [...calls]
  }
  assert.deepEqual(await resume(()=>{}),['V3','V4'])
  assert.equal((await resume(()=>{},{...model,model:'different'})).length,5)
  assert.equal((await resume(s=>{s.directorPrefix.mergedData.shots[0].action='篡改'})).length,5)
  assert.equal((await resume(s=>{s.directorPrefix.raw_batches[0].stage_review.status='blocked'})).length,5)
  // Migrate a legacy checkpoint using both hashes from its original log.
  const legacy=s=>{
    s.engine='production-auto/8';s.preflight={continuityBindings:[{}]}
    s.outputs['03'].version--
    for(const b of s.directorPrefix.raw_batches)delete b.reuse_hash
  }
  assert.deepEqual(await resume(legacy),['V3','V4'])
  assert.equal((await resume(s=>{legacy(s);s.trace.find(e=>e.kind==='generation').input_hash='bad'})).length,5)
  // Change the first scene. Rebuild its neighbour, then reuse V2 only
  // after the re-reviewed grip history and local inputs match exactly.
  project.shots[0].action='打开柜门'
  assert.deepEqual(await resume(()=>{}),['V0','V1','V3','V4'])
  project.shots[0].action='转头'
  project.shots[3].action='用右手翻页'
  assert.deepEqual(await resume(()=>{}),['V2','V3','V4'])
})

test('automatic photography scopes a director revision to the changed shot and neighbours',async t=>{
  const {project,store,call}=await kit(t,7);await seed(store,project,4)
  const requested=[]
  const complete=async req=>{const ids=idsOf(req);requested.push(...ids);return JSON.stringify({shot_camera_specs:ids.map(shot_id=>({shot_id,focal_length:'40mm',shot_size:'中景',focus_target:'眼睛',depth_of_field:'浅景深',lighting:'侧窗光',lighting_contrast:'中反差',light_quality:'柔光',shadow_detail:'右侧留浅影',color_temperature:'5100K',aperture:'f/4',camera_height:'眼平',camera_angle:'平视',framing_must_include:['人脸'],composition:'居中',camera_motion:{primary:'static'}}))})}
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

test('补交只计缺失镜头，超时拆组和相邻正常组不计返修',async t=>{
  const {call}=await kit(t)
  const events=[]
  const result=await call(req=>{
    const ids=idsOf(req)
    events.push([ids,!!req.repair])
    if(ids.length===4)return fail('LLM_TIMEOUT')
    return answer(ids[0]==='V0'?ids.slice(0,1):ids)
  })
  assert.ok(result.output.delivery_progress.complete)
  assert.deepEqual(events,[[['V0','V1','V2','V3'],false],[['V0','V1'],false],[['V1'],true],[['V2','V3'],false]])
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
    return JSON.stringify({reviews:ids.map(shot_id=>({shot_id,visual_check:'画面读出人物抬头',audio_check:'静默留下反应时间',combined_check:'停顿后抬头交代反应',context_compared:['V'+(Number(shot_id.slice(1))-1),shot_id],verdict:'APPROVED',issues:[],rework_tasks:[],final_prompt:'核验正文片段'+shot_id}))})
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
    return JSON.stringify({reviews:ids.map(shot_id=>({shot_id,visual_check:'画面读出人物抬头',audio_check:'静默留下反应时间',combined_check:'停顿后抬头交代反应',context_compared:['V0',shot_id],verdict:'APPROVED',issues:[],rework_tasks:[],final_prompt:project.final_segments.find(s=>s.shot_id===shot_id).compiled_prompt}))})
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
  const performed=[],prompts=[]
  const options={autoDraft:true,roleId:'05',input:'unchanged',inputBase:'unchanged'}
  const complete=async req=>{
    prompts.push(req.prompt)
    assert.doesNotMatch(req.prompt,/DO_NOT_FORWARD/u)
    const ids=idsOf(req);performed.push(...ids)
    return JSON.stringify({shot_camera_specs:ids.map(shot_id=>({shot_id,focal_length:'40mm',shot_size:'中景',focus_target:'眼睛',depth_of_field:'浅景深',lighting:'侧窗光',lighting_contrast:'中反差',light_quality:'柔光',shadow_detail:'右侧留浅影',color_temperature:'5100K',aperture:'f/4',camera_height:'眼平',camera_angle:'平视',framing_must_include:['人脸'],composition:'居中',camera_motion:{primary:'static'}}))})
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
  const edge=prompts.at(-1).split('\n').find(s=>s.startsWith('【同场已交前镜末态，只读】'))
  assert.ok(edge?.startsWith('【同场已交前镜末态，只读】V1 '),'scoped 05 repair needs the previous committed camera before review')
  const tail=prompts.at(-1).split('\n').find(s=>s.startsWith('【同场保留后镜灯光，只读】'))
  assert.match(tail,/V3.*5100K/u)
  assert.doesNotMatch(tail,/composition|framing_must_include|camera_motion/u)
  const [light]=JSON.parse(edge.slice(edge.indexOf(' ')+1))
  assert.deepEqual([light.lighting_contrast,light.light_quality,light.shadow_detail,light.color_temperature],
    ['中反差','柔光','右侧留浅影','5100K'])
  assert.equal(light.lighting,'侧窗光')
  assert.equal(light.composition,undefined)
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

test('interrupted acting retains a verified multi-actor prefix only up to the first changed neighbour',async()=>{
  const state={outputs:{},partial:{},history:[],trace:[],progress:[{id:'04'},{id:'06'}],checkpoints:{},passedStops:[]}
  const project=projectFor(6)
  for(const [i,s] of project.shots.entries()){
    s.scene_id='A'+i
    s.character_ids=['C001','C002']
  }
  const store=crewSnapshot(state,()=>{})
  await seed({...store,save:(pid,id,out)=>store.save(pid,id,out,0,{})},project,4)
  for(const [i,s] of state.outputs['04'].data.shots.entries())s.scene_id='A'+i
  let halt=true
  const calls=[]
  const bridge={stageReview:true,complete:async req=>{
    const ids=idsOf(req);calls.push(...ids)
    if(halt && ids.includes('V4'))fail('TOKEN_BUDGET_EXCEEDED')
    return JSON.stringify({status:'REVIEW',shot_performances:ids.flatMap(shot_id=>['C001','C002'].map(character_id=>({
      shot_id,character_id,start_pose:'抬头',end_pose:'转身',micro_timeline:[{action:'停一步'}]}))),unresolved_issues:[]})
  },completeJson:async()=>({decision:'pass',issues:[],patches:[]})}
  const run=store=>runCrewRole({bridge,store,project,roleId:'06',model,skip_upstream_reason:'test',autoDraft:true})
  await assert.rejects(run(store),{code:'TOKEN_BUDGET_EXCEEDED'})
  assert.equal(state.checkpoints['06'].completed_ids.length,4)
  invalidateForRepair(state,new Map([['04',true]]))
  state.outputs['04'].version++
  state.outputs['04'].data.shots[4].action='快步上前'
  halt=false
  async function retry(change){
    const copy=structuredClone(state);change(copy);calls.length=0
    const {output}=await run(crewSnapshot(copy,()=>{}))
    assert.equal(output.data.shot_performances.length,12)
    return [...calls]
  }
  assert.deepEqual(await retry(()=>{}),['V3','V4','V5'])
  assert.equal((await retry(copy=>{copy.crewPrefixes['06'].mergedData.shot_performances[0].end_pose='越权修改'})).length,6)
  assert.equal((await retry(copy=>{copy.crewPrefixes['06'].raw_batches[0].stage_review.status='blocked'})).length,6)
})

test('long 09 role partitions by real byte size, reviews each window and merges chronological custody once',async()=>{
  const project=projectFor(12)
  const state={outputs:{},partial:{},history:[],trace:[],progress:[],checkpoints:{},passedStops:[]}
  const store=crewSnapshot(state,()=>{})
  project.world_defaults={tone_style:'夜色'}
  project.characters=[{character_id:'A',name:'阿森'}]
  project.assets={props:[{prop_id:'P',name:'铜灯'}]}
  await seed({...store,save:(pid,id,out)=>store.save(pid,id,out,0,{})},project,4)
  const seven=ROLES.find(r=>r.id==='07')
  state.outputs['07']={role_id:'07',generation_status:'completed',version:1,source_key:sourceKey(project,seven),dependencies:dependencies(seven,state.outputs),data:{character_visual_assets:[{character_id:'A'}]}}
  for(const row of state.outputs['04'].data.shots)row.prop_handoff='递灯到右手。'.repeat(600)
  const touched=[],reviews=[]
  let invalid=0
  const bridge={stageReview:true,complete:async req=>{
    const ids=idsOf(req)
    const ctx=JSON.parse(req.prompt.split('【本阶段白名单上下文】')[1].split('\n')[1])
    assert.ok(Buffer.byteLength(JSON.stringify(ctx))<=96000)
    assert.equal(ctx.world_defaults.tone_style,'夜色')
    assert.equal(ctx.characters[0].name,'阿森')
    assert.equal(ctx.shots.length,ids.length)
    if(touched.length)assert.ok(req.prompt.includes('"last":{"shot_id":"'+touched.at(-1)+'"'))
    const fresh=!touched.length
    if(fresh && !invalid++){
      return JSON.stringify({costumes:[{costume_id:'',character_id:'A'}],props:[]})
    }
    if(fresh){
      assert.match(req.prompt,/缺失或重复 costume_id/)
      assert.equal(reviews.length,0)
    }
    touched.push(...ids)
    return JSON.stringify({costumes:fresh?[{costume_id:'K',character_id:'A'}]:[],
      props:[{prop_id:'P',...(fresh?{name:'铜灯'}:{}),state_timeline:ids.map(shot_id=>({shot_id,holder:'A'}))}]})
  },completeJson:async req=>{reviews.push(req.label);return {decision:'pass',issues:[],patches:[]}}}
  const {output}=await runCrewRole({bridge,store,project,roleId:'09',model,skip_upstream_reason:'test',autoDraft:true})
  assert.ok(reviews.length>=2)
  assert.equal(state.trace.filter(e=>e.kind==='pre_review_reject').length,1)
  assert.equal(output.raw_batches.length,reviews.length+1)
  assert.equal(output.stage_reviewed,true)
  assert.equal(output.data.costumes.length,1)
  assert.equal(output.data.props.length,1)
  assert.deepEqual(output.data.props[0].state_timeline.map(r=>r.shot_id),project.shots.map(s=>s.shot_id))
  assert.deepEqual(touched,project.shots.map(s=>s.shot_id))
})

test('a targeted director repair receives non-adjacent cuts of the same sequence as read-only evidence',async t=>{
  const {project,store,call}=await kit(t,6)
  project.auto_draft=true
  project.shots[3].scene_id='B'
  for(const [i,index] of [0,4].entries())Object.assign(project.shots[index],{
    source_shot_id:'S01',source_camera_note:{sequence:'先远景，再特写',part:i+1,total:2}})
  await seed(store,project,4)
  let evidence
  const {output}=await call(req=>{
    evidence=req.prompt
    return JSON.stringify({shots:[{...row('V4'),camera:'特写'},{...row('V0'),camera:'越界'}]})
  },{autoDraft:true,context_scope:{shot_ids:['V4']}})
  assert.match(evidence,/同一原镜其他分片，只读.*V0/)
  assert.ok(evidence.includes(directorBoundary(project.shots[4],project.shots[3])))
  assert.match(evidence,/逐镜预排.*"previous":\{"shot_id":"V3","scene_id":"B"\}.*reestablish/)
  assert.deepEqual(idsOf({prompt:evidence}),['V4'])
  assert.equal(output.data.shots[0].camera,undefined)
  assert.equal(output.data.shots[4].camera,'特写')
})

test('interrupted final review reuses noncontiguous verified batches only with unchanged neighbours and evidence',async()=>{
  const project=projectFor(8),calls=[],audits=[]
  project.auto_draft=true
  const state={outputs:{},partial:{},history:[],trace:[],progress:[{id:'12'}],checkpoints:{},passedStops:[]}
  const store=crewSnapshot(state,()=>{})
  project.shots.forEach((s,i)=>s.scene_id='scene'+i)
  const each=f=>project.shots.map(s=>({shot_id:s.shot_id,...f(s.shot_id)}))
  const docs={'05':{shot_camera_specs:each(()=>({focal_length:'50mm'}))},'06':{shot_performances:each(()=>({character_id:'A'}))},
    '07':{character_visual_assets:[]},'08':{scenes:[]},'09':{costumes:[],props:[]},'10':{image_tasks:each(()=>({reference_slots:[]}))},'11':{shots:each(row)}}
  await seed({...store,save:(pid,id,out)=>store.save(pid,id,out,0,{})},project,4)
  state.outputs['04'].data.shots.forEach((r,i)=>r.scene_id=project.shots[i].scene_id)
  for(const role of ROLES.slice(4,11))await store.save('p',role.id,{role_id:role.id,mode:'draft',generation_status:'completed',source_key:sourceKey(project,role),dependencies:dependencies(role,state.outputs),data:docs[role.id]},0,{})
  project.final_segments=each(id=>({compiled_prompt:'核验真实正文片段'+id}))
  let halt=true
  const run=(state,selection=model)=>runCrewRole({store:crewSnapshot(state,()=>{}),roleId:'12',project,model:selection,autoDraft:true,skip_upstream_reason:'test',bridge:{
    stageReview:true,complete:async req=>{
      const ids=idsOf(req);calls.push(...ids)
      if(halt && ids.includes('V6'))fail('TOKEN_BUDGET_EXCEEDED')
      return JSON.stringify({status:'REVIEW',reviews:ids.map(id=>{
        const i=project.shots.findIndex(s=>s.shot_id===id)
        const compared=[id,...(i?['V'+(i-1)]:[]),...(i===5?['V0']:[])]
        return {shot_id:id,visual_check:'画面读出人物抬头',audio_check:'静默留下反应时间',combined_check:'停顿后抬头交代反应',context_compared:compared,verdict:halt&&i===2?'REVISION_REQUIRED':'APPROVED',issues:[],rework_tasks:[],final_prompt:project.final_segments[i].compiled_prompt}
      }),unresolved_issues:[]})
    },completeJson:async req=>{audits.push(req.label);return {decision:'pass',issues:[],patches:[]}}
  }})
  await assert.rejects(run(state),{code:'TOKEN_BUDGET_EXCEEDED'})
  assert.equal(state.checkpoints['12'].completed_ids.length,6)
  invalidateForRepair(state,new Map([['11',true]]))
  state.outputs['11'].version++
  halt=false
  const retry=async(change,selection)=>{
    const copy=structuredClone(state)
    change(copy)
    calls.length=audits.length=0
    const {output}=await run(copy,selection)
    assert.equal(output.data.reviews.length,8)
    assert.equal(output.stage_reviewed,true)
    assert.equal(calls.length,audits.length)
    return [...calls]
  }
  assert.deepEqual(await retry(()=>{}),['V2','V6','V7'])
  assert.equal((await retry(copy=>{copy.crewPrefixes['12'].raw_batches[0].raw='edited'})).length,8)
  assert.equal((await retry(copy=>{copy.crewPrefixes['12'].mergedData.reviews[3].issues.push({severity:'A'})})).length,8)
  assert.equal((await retry(()=>{},{...model,model:'another'})).length,8)
  project.final_segments[0].compiled_prompt='修改第一个镜头'
  assert.deepEqual(await retry(()=>{}),['V0','V1','V2','V5','V6','V7'])
  invalidateForRepair(state,new Map([['12',true]]))
  assert.equal(state.crewPrefixes['12'],undefined)
})

test('long prop ledgers split on output volume even with compact inputs',async()=>{
 const {propWindows}=await import('../src/crew/prop-windows.mjs')
 const project=projectFor(91)
 const role=ROLES.find(r=>r.id==='09')
 const windows=propWindows(role,project,{})
 assert.ok(windows.every(rows=>rows.length<=12))
 assert.deepEqual(windows.flat(),project.shots)
})

for(const invalidQuote of ['abcdefffdecabeffabcd?','She gently withdraws her hand.'])test('12 must reissue invalid evidence before upstream routing '+invalidQuote,async t=>{
 const {project,store,call}=await kit(t,5)
 const each=f=>project.shots.map(s=>({shot_id:s.shot_id,...f(s.shot_id)}))
 const docs={'05':{shot_camera_specs:each(()=>({focal_length:'50mm'}))},'06':{shot_performances:each(()=>({character_id:'A'}))},
   '07':{character_visual_assets:[]},'08':{scenes:[]},'09':{costumes:[],props:[]},'10':{image_tasks:each(()=>({reference_slots:[]}))},'11':{shots:each(row)}}
 await seed(store,project,4)
 for(const role of ROLES.slice(4,11))await store.save('p',role.id,{mode:'draft',generation_status:'completed',source_key:sourceKey(project,role),dependencies:dependencies(role,store.snapshot('p')),data:docs[role.id]})
 project.final_segments=each(id=>({compiled_prompt:'she gently withdraws her hand. 审核镜头文字不能省略'+id,prompt_fingerprint:'a'.repeat(64)}))
 const requests=[]
 const warnings=invalidQuote.startsWith('She')?[{severity:'C',problem:'语速估算无余量',suggestion:'试读确认尾音。'}]:[]
 const {output}=await call(req=>{
   const ids=idsOf(req);requests.push(ids)
   if(requests.length===2)assert.match(req.prompt,/终审引文无效.*大小写/u)
   return JSON.stringify({reviews:ids.map(shot_id=>({shot_id,visual_check:'画面读出人物抬头',audio_check:'静默留下反应时间',
     combined_check:'停顿后抬头交代反应',context_compared:['V'+(Number(shot_id.slice(1))-1),shot_id],
     verdict:'APPROVED',issues:requests.length===1 && shot_id==='V3'?warnings:[],rework_tasks:[],prompt_quote:requests.length===1 && shot_id==='V3'?invalidQuote:'审核镜头文字不能省略'+shot_id}))})
 },{autoDraft:true,roleId:'12'})
 assert.deepEqual(requests,[['V0','V1','V2','V3','V4'],['V3']])
 assert.equal(output.data.reviews.length,5)
 assert.deepEqual(output.data.reviews[3].issues,warnings)
 assert.equal(output.data.reviews[3].prompt_quote,'审核镜头文字不能省略V3')
 assert.ok(output.raw_batches.some(r=>r.error==='REVIEW_CITATION' && !r.accepted_ids.length))
})

test('同镜同窗的试读提醒在引文重交时只计一次，不合并不同证据等级或时段',async()=>{
 const {sameTrialWarning}=await import('../src/crew/runner.mjs')
 const before={severity:'C',responsible_agent:'06',location:'S2，1.25–3.619 秒及收幅',problem:'对白估时恰好占满预排窗，缺少估算余量；目前没有实测截词证据。',suggestion:'试读确认。'}
 const after={...before,location:'S2，1.25-3.619秒',problem:'估时与预排窗等长，未留余量；尚无实测。'}
 assert.ok(sameTrialWarning(before,after))
 for(const edit of [{severity:'B'},{responsible_agent:'05'},{location:'S2，0.25-3.619秒'},{problem:'口型错位'},{evidence:'实测发现超限'},{location:'S2'}])
  assert.equal(sameTrialWarning(before,{...after,...edit}),false)
})

test('试读提醒仅可在原句和零余量毫秒完全一致时补足缺失的时段信息',async()=>{
 const {sameTrialWarning}=await import('../src/crew/runner.mjs')
 const a={severity:'C',responsible_agent:'06',problem:'估算对白恰好用尽预留窗，尚无实测。',suggestion:'试读核对。',evidence:'对白“回来啦。”估算790毫秒，发言窗790毫秒，剩余0毫秒。'}
 const b={...a,location:'起幅 1–1.79 秒'}
 assert.ok(sameTrialWarning(a,b))
 assert.equal(sameTrialWarning(a,{...b,evidence:b.evidence.replace('啦','吧')}),false)
 assert.equal(sameTrialWarning(a,{...b,evidence:b.evidence.replace('790','791')}),false)
 assert.equal(sameTrialWarning({...a,location:'0–0.79秒'},b),false)
})

test('限制较长导演复核时保留场次、缺口及预算边界，手工和其他角色不变',()=>{
 const shots=projectFor(11).shots.map((s,i)=>({...s,scene_id:i<6?'A':'B'}))
 const p={auto_draft:true,shot_order:shots.map(s=>s.shot_id)}
 const selected={...p,director_review_limit:4}
 const sizes=(rows,config)=>crewBatches(rows,'04',config).map(b=>b.length)
 assert.deepEqual(sizes(shots,p),[6,5])
 assert.deepEqual(sizes(shots,selected),[3,3,3,2])
 assert.deepEqual(sizes(shots,{...p,director_review_limit:25}),[6,5])
 assert.deepEqual(sizes(shots,{director_review_limit:4}),sizes(shots,{}))
 assert.deepEqual(crewBatches(shots,'05',selected),crewBatches(shots,'05',p))
 const withGap=shots.filter((_,i)=>i!==3)
 assert.deepEqual(sizes(withGap,selected),[3,2,3,2])
 assert.deepEqual(crewBatches(withGap,'04',selected).flat(),withGap)
 for(const opts of [{crewBatchBytes:250},{crewOutputTokens:3000}]){
   const budget={...selected,storyboard_settings:opts}
   assert.ok(sizes(shots,budget).every(n=>n<=2))
 }
 for(let n=1;n<=45;n++){
   const rows=projectFor(n).shots
   const groups=crewBatches(rows,'04',{auto_draft:true,director_review_limit:4})
   assert.ok(groups.every(b=>b.length<=4))
   assert.deepEqual(groups.flat(),rows)
 }
})
test('导演同场分组与独审逐组对应，中断续跑保留已审前缀和上一镜信息',async()=>{
 const state={outputs:{},partial:{},history:[],trace:[],progress:[{id:'04'}],checkpoints:{},passedStops:[]}
 const project={...projectFor(7),auto_draft:true,director_review_limit:4}
 const store=crewSnapshot(state,()=>{})
 await seed({...store,save:(pid,id,out)=>store.save(pid,id,out,0,{})},project)
 const calls=[],reviews=[]
 let halt=true
 const bridge={stageReview:true,complete:async req=>{
   const ids=idsOf(req)
   calls.push(ids)
   if(ids[0]==='V4'){
     if(halt)fail('TOKEN_BUDGET_EXCEEDED')
     assert.match(req.prompt,/V3/u)
   }
   return JSON.stringify({status:'REVIEW',shots:ids.map(row),unresolved_issues:[]})
 },completeJson:async req=>{
   reviews.push(req.label)
   return {decision:'pass',issues:[],patches:[]}
 }}
 const run=()=>runCrewRole({bridge,store,project,roleId:'04',model,skip_upstream_reason:'test',autoDraft:true})
 await assert.rejects(run(),{code:'TOKEN_BUDGET_EXCEEDED'})
 assert.deepEqual(state.checkpoints['04'].completed_ids,['V0','V1','V2','V3'])
 assert.equal(reviews.length,1)
 halt=false
 const {output}=await run()
 assert.equal(reviews.length,2)
 assert.deepEqual(calls.map(x=>x.length),[4,3,3])
 assert.deepEqual(output.data.shots.map(x=>x.shot_id),project.shots.map(x=>x.shot_id))
 assert.equal(output.status,'DRAFT')
})

test('自动分镜损坏的外层拆成两次格式返修，只重交各自镜号，不回传坏内容',async t=>{
 const {project,store,call}=await kit(t,2)
 await seed(store,project)
 const events=[]
 const {output}=await call(req=>{
   const ids=idsOf(req)
   events.push({ids,repair:!!req.repair,hint:req.prompt.includes('顶层 shots 数组'),leak:req.prompt.includes('不可回传的残片')})
   if(events.length===1)return '{"shots":[{"shot_id":"V0","action":"不可回传的残片"}'
   return answer(ids)
 },{autoDraft:true})
 assert.deepEqual(events,[
   {ids:['V0','V1'],repair:false,hint:false,leak:false},
   {ids:['V0'],repair:true,hint:true,leak:false},
   {ids:['V1'],repair:true,hint:true,leak:false}])
 assert.equal(output.status,'DRAFT')
 assert.deepEqual(output.data.shots.map(r=>r.shot_id),['V0','V1'])
 assert.equal(output.raw_batches[0].error,'LLM_BAD_JSON')
})

test('自动分镜未确认计费或传输报错不拆成格式返修，无效回包最多按剩余次数返修',async t=>{
 for(const kind of ['uncertain','provider','broken','timeout']){
   const {project,store,call}=await kit(t,kind==='broken'?1:2)
   await seed(store,project)
   const events=[]
   const run=()=>call(req=>{
     const ids=idsOf(req)
     events.push([!!req.repair,req.prompt.includes('顶层 shots 数组')])
     if(kind==='uncertain')throw Object.assign(Error('未决'),{code:'LLM_TIMEOUT',billing_uncertain:true})
     if(kind==='provider')return fail('LLM_BAD_JSON')
     if(kind==='broken')return '[]'
     if(events.length===1)return fail('LLM_TIMEOUT')
     return answer(ids)
   },{autoDraft:true})
   const {output}=await run()
   if(kind==='uncertain' || kind==='provider'){
     assert.equal(output.error_code,kind==='uncertain'?'LLM_TIMEOUT':'LLM_BAD_JSON')
     assert.notEqual(output.generation_status,'completed')
   }
   const plain=[false,false],fix=[true,true]
   assert.deepEqual(events,kind==='broken'?[plain,fix,fix]:kind==='timeout'?[plain,plain,plain]:[plain],kind)
 }
})

test('director planning distinguishes an explicit empty cast from missing data and a change of scene',()=>{
  const first={shot_id:'K1',scene_id:'A',character_ids:['X','Y']}
  assert.equal(directorBoundary({...first,shot_id:'K2',character_ids:['Y','X']},first),'')
  assert.equal(directorBoundary({shot_id:'K2',scene_id:'A'},first),'')
  const switched=directorBoundary({shot_id:'K2',scene_id:'A',character_ids:['Y'],refs:['A','Y']},first)
  assert.match(switched,/同场.*reframe/)
  assert.doesNotMatch(switched,/换场用|"X"/)
  const empty=directorBoundary({shot_id:'K3',scene_id:'B',character_ids:[],refs:['B','P']},first)
  assert.match(empty,/换场用 cut_type=reestablish.*无人入画.*camera_anchor.*camera_facing/)
  assert.match(empty,/"refs":\["B","P"\]/)
  assert.doesNotMatch(directorBoundary({shot_id:'K4',scene_id:'B'},first),/无人入画/)
  assert.doesNotMatch(directorBoundary({shot_id:'K1',character_ids:[]}),/换场用|同场/)
})

test('both director and reviewer see the physical predecessor and only the planned references',async t=>{
  const {store,project,call}=await kit(t,3)
  for(const [i,s] of project.shots.entries()){
    s.scene_id=['A','B','C'][i]
    s.character_ids=i===2?[]:['X']
    s.refs=i===2?['C','P']:[s.scene_id,'X']
  }
  await seed(store,project)
  const evidence=directorBoundary(project.shots[2],project.shots[1])
  assert.match(evidence,/"previous":\{"shot_id":"V1","scene_id":"B"\}/)
  const seen=[]
  const bridge={stageReview:true,complete:async req=>{
    const ids=idsOf(req)
    if(ids.includes('V2'))seen.push(req.prompt.includes(evidence))
    return JSON.stringify({status:'REVIEW',shots:ids.map(id=>({...row(id),scene_id:project.shots.find(s=>s.shot_id===id).scene_id})),unresolved_issues:[]})
  },completeJson:async req=>{
    const {source}=JSON.parse(req.prompt)
    if(source?.includes(evidence))seen.push('review')
    return {decision:'pass',issues:[],patches:[]}
  }}
  await call(bridge.complete,{bridge,autoDraft:true})
  assert.deepEqual(seen,[true,'review'])
})

test('终审逐镜复用随同场首镜依据变化，独立场景仍可沿用',()=>{
  const p={...projectFor(5),auto_draft:true,shot_order:['V0','V1','V2','V3','V4']}
  p.shots=p.shots.map((s,i)=>({...s,scene_id:i===4?'elsewhere':'room',character_ids:['x']}))
  const directors=p.shots.map(s=>({...s,spatial_lock:{positions:[{character_id:'x',world_mark:'门边',screen_side:'left'}]}}))
  const performances=p.shots.map(s=>({shot_id:s.shot_id,character_id:'x',start_pose:'抬头',end_pose:'低头'}))
  const permitted={'04':{version:1,data:{shots:directors}},'06':{version:1,data:{shot_performances:performances}}}
  const role=ROLES.find(r=>r.id==='12')
  const project=()=>projectedInputs(p,permitted,role,'system',model,'').hashes
  const initial=project()
  performances[0].start_pose='转头'
  assert.notEqual(initial.V3,project().V3)
  assert.equal(initial.V4,project().V4)
})

test('04导演生成和独审看到同一份当镜注意力与人物选择依据',async t=>{
  const {project,store,call}=await kit(t,1)
  const s=project.shots[0]
  s.action='阿森闻声回头，目光停在窗边。'
  s.script_moments=[{actor:'C1',cue:'阿森闻声回头'}]
  await seed(store,project)
  const prompts=[]
  const bridge={stageReview:true,complete:async req=>{
    prompts.push(req.prompt)
    return JSON.stringify({status:'REVIEW',shots:[{...row('V0'),action:s.action}],unresolved_issues:[]})
  },completeJson:async req=>{
    prompts.push(JSON.stringify(JSON.parse(req.prompt).source))
    return {decision:'pass',issues:[],patches:[]}
  }}
  await call(bridge.complete,{autoDraft:true,bridge})
  assert.equal(prompts.length,2)
  for(const text of prompts){
    assert.match(text,/导演参考，非验收条件/)
    assert.match(text,/人物选择的可见依据/)
    assert.match(text,/听觉、反应/)
  }
})

test('09 分批末镜持物，下一镜挂稳只作复核依据。服饰证据溢出先退本批，不消耗独审',async()=>{
  const project=projectFor(13)
  project.shots[6].action='从衣袋取出挂件，仍握在手中'
  project.shots[7].action='挂上挂件，确认挂稳后松手'
  project.characters=[{character_id:'A',name:'阿森'}]
  project.assets={props:[{prop_id:'P',name:'挂件'}]}
  const state={outputs:{},partial:{},history:[],trace:[],progress:[],checkpoints:{},passedStops:[]}
  const store=crewSnapshot(state,()=>{})
  await seed({...store,save:(pid,id,out)=>store.save(pid,id,out,0,{})},project,4)
  const seven=ROLES.find(r=>r.id==='07')
  state.outputs['07']={role_id:'07',generation_status:'completed',version:1,source_key:sourceKey(project,seven),dependencies:dependencies(seven,state.outputs),data:{character_visual_assets:[{character_id:'A'}]}}
  state.outputs['04'].data.shots[7].prop_handoff='P挂稳留在桶沿'
  let calls=0,audits=0
  const bridge={stageReview:true,complete:async req=>{
    const ids=idsOf(req)
    assert.doesNotMatch(req.prompt,/无变化用空数组|本批变化的 state_timeline/)
    assert.match(req.prompt,/持续持有、原位不动也逐镜登记/)
    assert.match(req.prompt,/颜色与版型不得合并/)
    const first=ids.includes('V6')
    if(first){
      assert.match(req.prompt,/后批首镜，只读.*V6.*V7.*挂稳后松手.*P挂稳留在桶沿/)
      assert.match(req.prompt,/衣袋.*description/)
      assert.equal(audits,0)
      if(calls)assert.match(req.prompt,/field_evidence 超过三条/)
    }else assert.doesNotMatch(req.prompt,/后批首镜，只读/)
    calls++
    const fields=['material','color','cut'].map((field,i)=>({field,value:['棉','蓝色','直筒'][i],basis:'design'}))
    if(calls===1)fields.push({field:'cut',value:'衣袋',basis:'design'})
    return JSON.stringify({costumes:first?[{costume_id:'K',character_id:'A',description:'蓝色直筒棉外套，有衣袋',field_evidence:fields}]:[],
      props:[{prop_id:'P',...(first?{name:'挂件'}:{}),state_timeline:ids.map(shot_id=>({shot_id,holder:first?'A':null}))}]})
  },completeJson:async req=>{
    if(!audits++)assert.match(req.prompt,/后批首镜，只读.*P挂稳留在桶沿/)
    return {decision:'pass',issues:[],patches:[]}
  }}
  const {output}=await runCrewRole({bridge,store,project,roleId:'09',model,skip_upstream_reason:'test',autoDraft:true})
  assert.equal(calls,3)
  assert.equal(audits,2)
  assert.equal(output.data.costumes[0].field_evidence.length,3)
  assert.deepEqual(output.data.props[0].state_timeline.map(r=>r.shot_id),project.shots.map(s=>s.shot_id))
})

test('09 核对逐镜持物和原位道具仅限本批，编号不匹配前缀，同名无唯一依据不猜',async()=>{
  const {propChecklist}=await import('../src/crew/prop-windows.mjs')
  const shots=projectFor(4).shots
  const assets=[{id:'P01',name:'花桶'},{id:'P010',name:'向日葵'},{id:'P03',name:'挂件'},{id:'P04',name:'挂件'}]
  const directors=['继续持有P010','花桶原位不动','挂件未出现','P03挂好'].map((prop_handoff,i)=>({...shots[i],prop_handoff}))
  const check=q=>propChecklist(shots.slice(0,3),q,assets)
  const note=check(directors)
  assert.ok(note.endsWith(JSON.stringify([['V0',['P010']],['V1',['P01']]])))
  assert.doesNotMatch(note,/V3|P03|P04/)
  assert.equal(check([...directors,...directors]),'')
  assert.equal(check(directors.map(s=>({...s,scene_id:'other'}))),'')
})

test('已审画外持物变化使11本镜缓存失效，参考清单未变也需核实，其他镜不受影响',()=>{
 const p={...projectFor(3),auto_draft:true,shot_order:['V0','V1','V2']}
 const tasks=p.shots.map(({shot_id})=>({shot_id,task_type:'I2V_KEYFRAME',reference_slots:[{asset_id:'A'}],prompt:'人物画内。'}))
 const permitted={'10':{version:1,stage_reviewed:true,data:{image_tasks:tasks}}}
 const role=ROLES.find(r=>r.id==='11')
 const project=()=>projectedInputs(p,permitted,role,'system',model,'').hashes
 const initial=project()
 tasks[1].prompt='另一只手仍持有花，但花在画外。'
 const after=project()
 assert.deepEqual(Object.keys(initial).filter(id=>initial[id]!==after[id]),['V1'])
})

test('双人多物起幅在派单前限制为两镜，按原顺序保留场景边界及简单批次',()=>{
 const shots=projectFor(6).shots.map((s,i)=>({...s,scene_id:i<3?'A':'B',character_ids:['1','2'],prop_ids:['P','Q']}))
 const batches=rows=>crewBatches(rows,'10',{auto_draft:true})
 const parts=batches(shots)
 assert.deepEqual(parts.map(b=>b.length),[2,1,2,1])
 assert.deepEqual(parts.flat(),shots)
 assert.deepEqual(batches(shots.map(s=>({...s,prop_ids:[]}))).map(b=>b.length),[3,3])
})
