import test from 'node:test'
import assert from 'node:assert/strict'
import {countConflicts,layoutText,sceneSpaceErrors,spaceErrors} from '../src/production/scene-space.mjs'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {ROLES} from '../src/crew/roles.mjs'
import {runCrewRole} from '../src/crew/runner.mjs'
import {crewSnapshot} from '../src/production/run-store.mjs'
import {sourceKey,dependencies} from '../src/crew/workflow.mjs'

const brush={place:'毛刷原位',item:'旧毛刷及缠绕其上的棉线',structure:'刷柄缠线',forbidden:'盖'}
const lamp={place:'西格',item:'铜灯',structure:'焊死在支架上',forbidden:'灯罩'}
const plan={points:{人位:[0,1],柜面:[1,1],毛刷原位:[1,2],西格:[-1,2]},landmarks:['柜面'],furniture:[],slots:[brush,lamp]}
const fixed={...plan,slots:[lamp]}
const actions=['从柜上抽出缠着棉线的旧毛刷','她将手中的毛刷轻轻送回柜上原处','毛刷留在原处']
test('同一格位检测取下、持有和归还，保留点位、真实固定结构及异物冲突',()=>{
  for(const cue of [...actions.slice(0,2),'手持毛刷至本镜末','毛刷离开原处后','她拿起一把旧毛刷','她把旧毛刷放回柜上','旧毛刷被拿起']){
    const issues=countConflicts(cue,plan)
    assert.equal(issues.length,1,cue)
    assert.ok(issues[0].includes(cue))
    assert.match(issues[0],/旧毛刷.*固定格位 毛刷原位.*prop_handoff/u)
    assert.deepEqual(countConflicts(cue,fixed),[])
  }
  for(const cue of ['她拿走铜灯','她把铜灯搬动','铜灯被她拿走','拿起焊死的铜灯'])
    assert.match(countConflicts(cue,fixed).join(),/固定格位 西格/u,cue)
  assert.match(countConflicts('铜灯加上灯罩',fixed).join(),/结构不符/u)
  assert.match(countConflicts('铜灯放在毛刷原位',plan).join(),/不应摆放铜灯/u)
  const empty={image_prompts:{prompt:layoutText(fixed)},spatial_topology_locked:{layout:fixed}}
  assert.deepEqual(sceneSpaceErrors(empty,fixed),[])
  assert.match(sceneSpaceErrors(empty,plan).join(),/场景平面图与分镜不一致/u)
  assert.match(sceneSpaceErrors({...empty,spatial_topology_locked:{layout:plan}},plan).join(),/空镜缺固定道具格位/u)
})
test('近似物、坐标、附属物、意图、否定、台词不构成取走证据',()=>{
  for(const cue of [actions[2],'拿起铜灯旁的书','拿起铜灯架','把书送回毛刷原位','拿起新毛刷','从旧毛刷上抽出一根棉线',
    '从柜中取下棉线','她把手套塞到刷柄下','她没有拿起旧毛刷','不可拿走铜灯','如果拿起毛刷','准备抽出旧毛刷',
    '她说：“拿走铜灯”。','她说「拿走旧毛刷」','她说‘拿起毛刷’','毛刷原位在柜上']){
    assert.deepEqual(countConflicts(cue,plan),[],cue)
  }
  const two={...plan,slots:[...plan.slots,{place:'东格',item:'新毛刷'}]}
  assert.deepEqual(countConflicts('她手持毛刷',two),[])
  assert.match(countConflicts('她手持旧毛刷',two).join(),/^旧毛刷/u)
  assert.match(countConflicts('她手持新毛刷',two).join(),/^新毛刷/u)
})

const role=ROLES.find(r=>r.id==='04')
const selection={provider:'test',model:'fixture'}
const batch=actions.map((action,i)=>({shot_id:'CLIP_00'+(i+1),scene_id:'L1',beat_id:'B',duration_sec:4,
  action,dialogue:'',character_ids:['C1'],refs:['L1','C1']}))
const draft=layout=>({status:'REVIEW',shots:batch.map((s,i)=>({...s,
  audience_focus:'注视毛刷',info_change:'柜面的物件',edit_cue:'手停下后切',sound_design:'刷毛轻响',
  narrative_purpose:'交代动作',shot_size_intent:'中景',
  spatial_lock:{axis_id:'柜台',camera_side:'A',cut_type:'reframe',transition_reason:'切向柜台',match_in:'对着柜台',match_out:'对着柜台',
    camera_anchor:'柜台外侧',camera_facing:'柜面',...(i?{layout_ref:'CLIP_001'}:{layout}),reference_ids:['L1'],
    positions:[{character_id:'C1',world_mark:'人位',screen_side:'auto',facing:'柜面',gaze_target:'柜面'}],
    view:{eye:[0,-3],target:[0,1],hfov:50}}}))})
const pass={decision:'pass',issues:[],patches:[]}
test('04 复核按展开后的同场布局与原始动作核对；删去原动作、改格位名或直接通过均不能绕过',async()=>{
  const input=draft(plan)
  input.shots.forEach(r=>r.action='静止')
  const original=structuredClone(input)
  const seen=[]
  const bridge={stageReview:true,completeJson:async({prompt})=>{
    const body=JSON.parse(prompt)
    seen.push(body)
    if(seen.length===1)return {decision:'repair',issues:['改名'],patches:body.draft.shots.map((_,i)=>({
      path:['shots',i,'spatial_lock','layout','slots',0,'item'],basis:'creative',value:'假名'}))}
    return pass
  }}
  await assert.rejects(reviewCrewBatch({bridge,role,selection,batch,draft:input,autoDraft:true,checkShot:()=>[]}),{code:'STAGE_REVIEW_BLOCKED'})
  assert.deepEqual(seen[0].errors.map(e=>e.slice(0,8)),['CLIP_001','CLIP_002'])
  assert.match(seen[0].errors[1],/同场重交.*CLIP_001.*CLIP_002.*CLIP_003/u)
  assert.equal(seen.at(-1).draft.shots[0].spatial_lock.layout.slots[0].item,brush.item)
  assert.deepEqual(input,original)
  const first={...input.shots[0],script_anchor:'她拿起铜灯',camera:'拿起铜灯'}
  assert.deepEqual(spaceErrors(first),[])
  assert.match(spaceErrors({...first,prop_handoff:'她手持毛刷至本镜末'}).join(),/固定格位 毛刷原位/u)
})
test('跨批沿用与人审锁定的布局仍须报告矛盾，不引导重写已锁场景',async()=>{
  for(const prev of [true,false]){
    const input=draft(plan)
    const previousDirector=prev?input.shots.shift():undefined
    if(!prev)input.shots[0].spatial_lock.approved=true
    const original=structuredClone(input)
    const bridge={stageReview:true,completeJson:async({prompt})=>{
      const {errors}=JSON.parse(prompt)
      assert.match(errors.join(),/固定格位 毛刷原位/u)
      assert.doesNotMatch(errors.join(),/申请同场重交/u)
      return pass
    }}
    await assert.rejects(reviewCrewBatch({bridge,role,selection,batch:prev?batch.slice(1):batch,
      draft:input,previousDirector,autoDraft:true,checkShot:()=>[]}),{code:'STAGE_REVIEW_BLOCKED'})
    assert.deepEqual(input,original)
  }
})
test('04 只将误登的整场退回导演，保留其余固定器物，复审通过再写入',async()=>{
  const project={project_id:'cabinet',auto_draft:true,shots:batch,characters:[{character_id:'C1'}],
    screenplays:[{version:1,body:actions.join('。')}],beats:[{beat_id:'B'}],storyboard_settings:{}}
  const state={history:[],outputs:{},trace:[],checkpoints:{},partial:{}}
  const docs={'01':{scene_blocks:[{scene_block_id:'B'}]},'02':{overall_score:92,issues:[]},'03':{characters:[{character_id:'C1'}]}}
  for(const r of ROLES.slice(0,3))state.outputs[r.id]={role_id:r.id,version:1,mode:'draft',status:'DRAFT',generation_status:'completed',
    source_key:sourceKey(project,r),dependencies:dependencies(r,state.outputs),data:docs[r.id]}
  const calls=[],reviews=[]
  const bridge={stageReview:true,complete:async({prompt})=>{
    calls.push(prompt)
    return JSON.stringify(draft(calls.length===1?plan:fixed))
  },completeJson:async({prompt})=>{
    const p=JSON.parse(prompt)
    reviews.push(p)
    if(reviews.length===1){
      const message='本场毛刷取下后放回，须重交布局'
      return {decision:'route',issues:[message],tickets:[{owner:'04',code:'blocking',message,shot_ids:batch.map(s=>s.shot_id)}],patches:[]}
    }
    return pass
  }}
  const {output}=await runCrewRole({project,store:crewSnapshot(state,()=>{}),roleId:'04',model:selection,autoDraft:true,skip_upstream_reason:'test',bridge})
  assert.equal(calls.length,2)
  assert.match(reviews[0].errors.join(),/固定格位 毛刷原位/u)
  assert.match(calls[1],/重交布局/u)
  assert.deepEqual(reviews[1].errors,[])
  assert.deepEqual(output.data.shots.map(s=>s.action),actions)
  assert.ok(output.stage_reviewed)
  for(const s of output.data.shots)assert.deepEqual(s.spatial_lock.layout,fixed)
  assert.equal(state.history.length,1)
})
