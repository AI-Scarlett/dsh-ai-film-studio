import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {CrewStore} from '../src/crew/store.mjs'
import {ROLES} from '../src/crew/roles.mjs'
import {runCrewRole} from '../src/crew/runner.mjs'
import {createCrewHandler} from '../src/crew-routes.mjs'
import {crewProgress,decideRole,sourceKey,dependencies} from '../src/crew/workflow.mjs'
import {spatialFindings,spatialContract} from '../src/crew/spatial.mjs'
import {inheritProject} from '../src/crew/inheritance.mjs'

const door={id:'d',active_leaf:'single',hinge_side:'left',actor_side:'outside',view_side:'inside',actor_id:'Alice',swing:'inward',motion:'push',from:'closed',to:'ajar'}
const lock={axis_id:'corridor',camera_side:'A',camera_anchor:'窗框右边',camera_facing:'朝走廊',positions:[{character_id:'Alice',screen_side:'right',facing:'inside',gaze_target:'门把手'}],reference_ids:['Alice','Room'],cut_type:'match',match_in:'手触门把',match_out:'门开一线',door}
const shot={shot_id:'s',scene_id:'Room',beat_id:'B1',character_ids:['Alice'],action:'推开木门',spatial_lock:lock}
const project={project_id:'p',name:'scene',brief:'Alice enters.',screenplays:[{version:1,body:'Alice enters.'}],analysis_reports:[{beats:[{beat_id:'B1',summary:'enter'}]}],shots:[shot]}
const camera={shot_id:'s',spatial_lock:lock,composition:'门框',lighting:'日光',camera_motion:{primary:'static',relation:'simultaneous'},focal_length:'85mm',shot_size:'近景',focus_target:'门把手',depth_of_field:'浅景深',lighting_contrast:'中反差',light_quality:'柔光',shadow_detail:'右侧留浅影',color_temperature:'5300K',aperture:'f/2.0',camera_height:'1米',camera_angle:'平视',framing_must_include:['脸部','门把手']}
const model={provider:'mock',model:'model'}
async function tempStore(t){
  const dataDir=await mkdtemp(join(tmpdir(),'dsh-crew-trace-test-'))
  const store=await new CrewStore({dataDir}).open()
  t.after(async()=>{store.db.close();await rm(dataDir,{recursive:true,force:true})})
  return store
}

test('physical door swing, axis and action continuity do not change with camera side',()=>{
  for(const id of ['04','05','06','08','10','11','12']) assert.ok(spatialContract(id))
  const next={...shot,shot_id:'t',spatial_lock:{...lock,match_in:lock.match_out,door:{...door,from:'ajar',to:'open'}}}
  const run=second=>spatialFindings('04',{shots:[shot,second]},[shot,second]).map(x=>x.code)
  assert.deepEqual(run(next),[])
  assert.ok(run({...next,spatial_lock:{...next.spatial_lock,door:{...next.spatial_lock.door,view_side:'outside'}}}).includes('view_flip'))
  assert.ok(run({...next,spatial_lock:{...next.spatial_lock,positions:[{...lock.positions[0],screen_side:'left'}]}}).includes('position_flip'))
  assert.ok(run({...next,action:'敲击木门'}).includes('door_move'))
  assert.deepEqual(run({...next,spatial_lock:{...next.spatial_lock,door:{...next.spatial_lock.door,motion:'pull'},camera_side:'B'}}),['axis_flip','door_geometry'])
  const errors=run({...next,spatial_lock:{...next.spatial_lock,match_in:'无来源',door:{...door,hinge_side:'right'}}})
  for(const v of ['unmatched_cut','door_flip','door_jump']) assert.ok(errors.includes(v))
  assert.ok(spatialFindings('04',{shots:[shot]},[{...shot,dialogue:'等等。'}]).some(f=>f.code==='dialogue_loss'))
  assert.ok(spatialFindings('04',{shots:[]},[{shot_id:'s',action:'推开木门'}]).some(f=>f.code==='missing_lock'))
})

test('downstream cannot silently drop the axis, lens, light topology, references or review pair',()=>{
  const run=(id,data)=>spatialFindings(id,data,[shot]).map(f=>f.code)
  assert.deepEqual(run('05',{shot_camera_specs:[camera]}),[])
  assert.ok(run('05',{shot_camera_specs:[{...camera,aperture:''}]}).includes('optics'))
  assert.ok(run('06',{shot_performances:[{shot_id:'s'}]}).includes('lock_changed'))
  assert.ok(run('08',{scenes:[{scene_id:'Room',spatial_topology_locked:{center:'桌'}}]}).includes('door_topology'))
  assert.ok(run('10',{image_tasks:[{shot_id:'s',spatial_lock:lock,reference_slots:[{asset_id:'Room'}]}]}).includes('reference_missing'))
  assert.ok(run('11',{shots:[{shot_id:'s',spatial_lock:lock,asset_refs:[]}]}).includes('reference_missing'))
  assert.ok(run('12',{reviews:[{shot_id:'s',verdict:'APPROVED'}]}).includes('review_scope'))
})

test('formal inheritance carries actual approved camera geometry and topology into shot provenance',()=>{
  const outputs={}
  const topology={center:'天井',doors:[door]}
  const data={'04':{shots:[shot]},'05':{shot_camera_specs:[camera]},'08':{scenes:[{scene_id:'Room',spatial_topology_locked:topology}]}}
  for(const role of ROLES) outputs[role.id]={mode:'formal',version:1,status:'APPROVED',human_decision:{action:'approve'},source_key:sourceKey(project,role),dependencies:dependencies(role,outputs),data:{...data[role.id],production_constraint_audit:{status:'passed'}}}
  const actual=inheritProject(project,outputs).shots[0]
  assert.deepEqual(actual.spatial_lock,lock)
  assert.equal(actual.aperture,'f/2.0')
  assert.equal(actual.field_sources.camera_height.source_role,'05')
  assert.equal(actual.field_sources.spatial_lock.source_role,'04')
  assert.deepEqual(actual.spatial_topology_locked,topology)
})

test('observed calls only: no fabricated legacy history, cache hit, explicit rework, failed bridge and owner readback',async t=>{
  const store=await tempStore(t)
  const bridge={current:()=>model,complete:async()=>JSON.stringify({screenplay_text:'Alice enters.'}),completeJson:async()=>({findings:[]})}
  const call=(roleId='01',overrides={})=>runCrewRole({roleId,project,bridge,store,input:'private test input',...overrides})
  await assert.rejects(call('05'),{code:'UPSTREAM_BLOCKED'})
  assert.deepEqual(store.listCrewEvents('p'),[])
  const {output}=await call()
  assert.equal(output.status,'REVIEW')
  await decideRole(store,project,{role_id:'01',version:1,action:'rework',reason:'修复剧情'})
  const next=await call()
  assert.equal(next.output.audit_source,'cache')
  assert.equal(next.output.rework.from_version,2)
  assert.equal(next.output.version,3)
  assert.deepEqual(store.listCrewEvents('p').map(e=>e.kind),['delivery','generation','decision','delivery','audit','generation'])
  await call('01',{bridge:{...bridge,complete:async()=>{throw new Error('private failure message')}}})
  const progress=crewProgress(store,project)
  assert.equal(progress[0].call_count,3)
  assert.equal(progress[0].audit_call_count,1)
  assert.equal(progress[0].version,3)
  assert.equal(progress[1].status,'NOT_RUN')
  assert.deepEqual(store.listCrewEvents('other'),[])
  assert.equal(store.listCrewEvents('p','01')[1].status,'failed')
  const req={method:'GET',url:'/film-studio/crew/history?project_id=p&role_id=01&limit=3&offset=1'}
  const handle=async deny=>{
    const handler=createCrewHandler({connection:{requestRejection:()=>deny?'deny':undefined},readProject:async()=>project,store,ready:Promise.resolve()})
    let result
    await handler(req,{writeHead(){},end(v){result=JSON.parse(v)}})
    return result
  }
  assert.equal((await handle(true)).ok,false)
  const {result}=await handle(false)
  assert.equal(result.events.length,3)
  assert.equal(result.role_progress.length,12)
  assert.doesNotMatch(JSON.stringify(result),/private test input|private failure message|Alice enters/)
  await store.save('p','02',{status:'DRAFT',data:{}})
  assert.equal(crewProgress(store,project)[1].logged,false)
})

test('camera delivery cannot self-approve missing aperture; corrected shot still needs human approval',async t=>{
  const store=await tempStore(t),outputs={}
  for(const role of ROLES.slice(0,4)) {
    outputs[role.id]=await store.save('p',role.id,{mode:'formal',status:'APPROVED',human_decision:{action:'approve'},
      source_key:sourceKey(project,role),dependencies:dependencies(role,outputs),data:{production_constraint_audit:{status:'passed'},...(role.id==='04'?{shots:[shot]}:{})}})
  }
  const run=aperture=>runCrewRole({store,roleId:'05',project,bridge:{current:()=>model,complete:async ({prompt})=>{
    assert.match(prompt,/framing_must_include/)
    return JSON.stringify({status:'APPROVED',shot_camera_specs:[{...camera,aperture}]})
  }}})
  const bad=await run('')
  assert.equal(bad.output.status,'REVISION_REQUIRED',bad.output.parse_error)
  assert.ok(bad.output.spatial_findings.some(f=>f.code==='optics'))
  await assert.rejects(decideRole(store,project,{role_id:'05',action:'approve',version:1}),{code:'REVIEW_BLOCKED'})
  await decideRole(store,project,{role_id:'05',action:'rework',version:1,reason:'补全光圈'})
  const fixed=await run('f/2.0')
  assert.equal(fixed.output.status,'REVIEW')
  assert.equal(crewProgress(store,project)[4].current,false)
  await decideRole(store,project,{role_id:'05',action:'approve',version:3,reason:'核对通过'})
  assert.equal(crewProgress(store,project)[4].current,true)
  assert.deepEqual(store.listCrewEvents('p','05').map(e=>e.status),['approve','REVIEW','returned','rework','REVISION_REQUIRED','returned'])
})

test('只有自动草稿可引用同场同镜已审空间锁；显式空值、改动和正式交付仍须拦截',()=>{
 const reviewed={stage_reviewed:true,generation_status:'completed',data:{shots:[shot]}}
 const run=(fields={},director=reviewed,draftInheritance=true)=>spatialFindings('06',
  {shot_performances:[{shot_id:'s',...fields}]},[shot],{'04':director},[],{draftInheritance}).some(f=>f.code==='lock_changed')
 assert.equal(run(),false)
 for(const change of [{spatial_lock:null},{scene_id:'Outside'},{spatial_lock:{...lock,camera_side:'B'}}])assert.equal(run(change),true)
 assert.equal(run({},{...reviewed,stage_reviewed:false}),true)
 assert.equal(run({},{...reviewed,data:{shots:[shot,shot]}}),true)
 assert.equal(run({},reviewed,false),true)
})
