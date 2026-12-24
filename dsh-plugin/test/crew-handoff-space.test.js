import test from 'node:test'
import assert from 'node:assert/strict'
import {spatialFindings} from '../src/crew/spatial.mjs'
import {autoDraftReadiness,sourceKey,dependencies} from '../src/crew/workflow.mjs'
import {ROLES} from '../src/crew/roles.mjs'

const lock={axis_id:'line',camera_side:'B',camera_anchor:'柜台外侧，朝柜台内',camera_facing:'店内',cut_type:'match',match_in:'停住',match_out:'停住',positions:[{character_id:'C1',screen_side:'offscreen',facing:'左',gaze_target:'柜台'}],reference_ids:['L1']}
const shot={shot_id:'s1',scene_id:'L1',action:'停住',dialogue:'好。',dialogue_character_id:'C1',dialogue_mode:'voice_over',refs:['L1']}
const dir={...shot,audience_focus:'人物目光',info_change:'交代视线落点',edit_cue:'视线停住后切',sound_design:'静默等待回应',spatial_lock:lock}
function setup(){
  const project={project_id:'p',shots:[shot]}
  const outputs={},data={'01':{scene_blocks:[{}]},'02':{overall_score:80},'03':{characters:[]},'04':{shots:[structuredClone(dir)]},'05':{shot_camera_specs:[{shot_id:'s1',shot_size:'中景',camera_height:'1.5m',camera_angle:'平视',focal_length:'40mm',aperture:'f/5.6',
    camera_motion:{primary:'固定机位'},composition:'柜台居中',focus_target:'柜台边缘',depth_of_field:'柜台清晰，远处虚化',lighting:'窗外左侧光',lighting_contrast:'中反差',light_quality:'柔光',shadow_detail:'右侧留浅影',color_temperature:'4500K',framing_must_include:['女孩旁的背包']} ]},'07':{character_visual_assets:[]},'08':{scenes:[{scene_id:'L1',light_source:'窗外左侧光',color_temperature:'4500K',lighting_contrast:'中反差',light_quality:'柔光',shadow_detail:'右侧留浅影',lighting_purpose:'突出背包',image_prompts:{prompt:'窗外左侧光4500K中反差柔光，右侧留浅影',prompt_en:'4500K soft light from left, medium contrast, faint shadow on right'},spatial_topology_locked:{landmark:'书包不出现在背上或画面中。'}}]},'09':{props:[],costumes:[]}}
  for(const role of ROLES.filter(r=>data[r.id]))outputs[role.id]={auto_draft:true,version:1,generation_status:'completed',source_key:sourceKey(project,role),dependencies:dependencies(role,outputs),data:data[role.id]}
  return {project,outputs,data}
}

test('static door descriptions do not request invented geometry; operations still require it',()=>{
  const check=action=>spatialFindings('04',{shots:[{...dir,action}]},[shot]).map(f=>f.code)
  for(const text of ['远景拍向玻璃大门','望向敞开的黑色铁艺大门','拍摄关着的木门','老秦转身回店，不碰门扇。','背影落在店门内侧，不操作门扇。','他没有开门','他不敢敲门','小乐从敞开的保温箱里取出两盒热饭，开心地捧着跑到门外','推着车走到门边','离开后跑到门口'])assert.deepEqual(check(text),[])
  for(const text of ['敲击木门','手掌拍着木门','手掌拍向木门','镜头拍向玻璃门，女孩推开玻璃门','拉开木门，背景为推拉门','没有开门但敲了门','开心地推开木门','走到门前再关门','不碰门扇，爷爷推开木门'])assert.ok(check(text).includes('door_geometry'))
})

test('local refs are not a cast list; visibility and unauthorized offscreen references return one actionable ticket',()=>{
  const {project,outputs,data}=setup(),row=data['04'].shots[0]
  assert.ok(autoDraftReadiness(project,outputs).ready.has('04'))
  row.spatial_lock.reference_ids.push('C1')
  assert.equal(autoDraftReadiness(project,outputs).problems['04'][0].code,'offscreen_reference')
  assert.ok(!spatialFindings('04',data['04'],[{...shot,refs:['L1','C1']}]).length)
  const changed={...project,shots:[{...shot,dialogue_mode:'on_screen'}]}
  outputs['04'].source_key=sourceKey(changed,ROLES.find(r=>r.id==='04'))
  const errors=autoDraftReadiness(changed,outputs).problems['04']
  assert.equal(errors.length,1);assert.equal(errors[0].shot_id,'s1');assert.equal(errors[0].responsible_agent,'04')
  assert.match(errors[0].message,/on_screen.*offscreen.*refs/)
  assert.deepEqual(row.spatial_lock.positions,lock.positions)
})

test('scene topology compares only defined camera locations and current required framing, not targets or conditional props',()=>{
  const {project,outputs,data}=setup(),check=()=>autoDraftReadiness(project,outputs)
  assert.equal(check().problems['08'][0].code,'prop_visibility')
  outputs['05'].source_key='stale';assert.equal(check().problems['08'][0].code,'STALE_DEPENDENCY')
  outputs['05'].source_key=sourceKey(project,ROLES.find(r=>r.id==='05'))
  data['05'].shot_camera_specs[0].framing_must_include=['背包若入画放在一旁']
  assert.ok(check().ready.has('08'))
  const topology=data['08'].scenes[0].spatial_topology_locked
  topology.landmark='B侧机位位于柜台后、面向顾客。'
  assert.equal(check().problems['08'][0].code,'camera_landmark')
  data['04'].shots[0].spatial_lock.camera_anchor='柜台后，朝柜台外侧'
  assert.ok(check().ready.has('08'))
})

test('unaccounted loss and reacquisition of a prop must have evidence; remaining beside a person is not a new transfer',()=>{
  const states=[{shot_id:'s3',holder:'C1'},{shot_id:'s1',holder:'C1'},{shot_id:'s2',holder:null,position:'具体放置位置未说明'}]
  const run=()=>spatialFindings('09',{props:[{prop_id:'P1',state_timeline:states}]},['s1','s2','s3'].map(shot_id=>({shot_id})))
  const [issue]=run();assert.equal(issue.shot_id,'s2');assert.match(issue.message,/P1.*s1.*s3/)
  assert.equal(states[0].shot_id,'s3');states[2].position='取下背包放在一旁';assert.deepEqual(run(),[])
})

test('writer contract is rechecked before a saved draft reaches the director',()=>{
  const {project,outputs}=setup();project.writer_source={dialogues:[{speaker:'某人',text:'早。'}]}
  const state=autoDraftReadiness(project,outputs)
  assert.equal(state.problems['01'][0].code,'WRITER_CONTRACT');assert.ok(!state.ready.has('04'))
})

test('reestablish is not a substitute for visible transition evidence',()=>{
  const {project,outputs,data}=setup()
  project.shots.push({...shot,shot_id:'s2'})
  const next={...dir,shot_id:'s2',spatial_lock:{...lock,camera_side:'A',cut_type:'reestablish'}}
  data['04'].shots.push(next);outputs['04'].source_key=sourceKey(project,ROLES.find(r=>r.id==='04'))
  assert.equal(autoDraftReadiness(project,outputs).problems['04'][0].code,'missing_transition')
  next.spatial_lock.transition_reason='镜头沿桌角移动，经过正面中性机位后落在窗侧。'
  assert.ok(autoDraftReadiness(project,outputs).ready.has('04'))
})

test('a scoped director rewrite must meet the untouched next shot before merge',async()=>{
  const {reviewCrewBatch}=await import('../src/crew/semantic-review.mjs')
  const next={...dir,shot_id:'s2'}
  const draft={shots:[{...dir,spatial_lock:{...lock,camera_side:'A'}}]}
  const role=ROLES.find(r=>r.id==='04')
  let calls=0
  const bridge={stageReview:true,completeJson:async({prompt})=>{
    const {errors}=JSON.parse(prompt)
    if(!calls++){
      assert.ok(errors.some(e=>e.includes('只读后镜') && e.includes('s2')))
      return {decision:'repair',issues:['须衔接后镜'],patches:[{path:['shots',0,'spatial_lock','camera_side'],basis:'source',value:'B'}]}
    }
    assert.deepEqual(errors,[])
    return {decision:'pass',issues:[],patches:[]}
  }}
  const r=await reviewCrewBatch({bridge,role,draft,batch:[shot],autoDraft:true,selection:{provider:'fixture',model:'offline'},
    vendor:'seedance25@vercel-gateway',checkShot:()=>[],directorEdges:[{id:'s1',next}]})
  assert.equal(r.draft.shots[0].spatial_lock.camera_side,'B')
  assert.equal(next.spatial_lock.axis_id,'line')
  assert.equal(calls,2)
})
