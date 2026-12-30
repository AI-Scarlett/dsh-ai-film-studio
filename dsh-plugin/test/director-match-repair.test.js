import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {ROLES} from '../src/crew/roles.mjs'
import {spatialFindings} from '../src/crew/spatial.mjs'

const batch=['A','B','C'].map(shot_id=>({shot_id,scene_id:'L',action:'她注视柜上的茶杯。',character_ids:['C1'],spatial_task:{}}))
const joint='目光停在杯口'
function draft(){
  return {shots:batch.map(row=>({...row,audience_focus:'杯口',info_change:'茶杯尚有余热',edit_cue:'视线停稳后切',sound_design:'室内静默',
    spatial_lock:{axis_id:'柜台',camera_side:'A',cut_type:'match',match_in:row.shot_id==='C'?'她注视杯口':joint,match_out:joint,
      camera_anchor:'柜台外侧',camera_facing:'柜面',layout:{points:{人位:[0,1],柜面:[1,1]},landmarks:['柜面'],furniture:[],slots:[]},
      positions:[{character_id:'C1',world_mark:'人位',screen_side:'auto',facing:'柜面',gaze_target:'柜面'}],reference_ids:['C1'],
      view:{eye:[0,-3],target:[0,1],hfov:row.shot_id==='C'?45:50}}}))}
}
const review=(data,completeJson)=>reviewCrewBatch({role:ROLES.find(r=>r.id==='04'),autoDraft:true,
  selection:{provider:'test',model:'fixture'},bridge:{stageReview:true,completeJson},source:'她注视柜上的茶杯。',
  batch,draft:data,vendor:'seedance25@vercel-gateway',checkShot:()=>[]})
const pass={decision:'pass',issues:[],patches:[]}
const patch=(tail,value)=>({path:['shots',2,'spatial_lock',...tail],basis:'format',value})

test('04 拒绝整块 view 后仍能在原批次同时重交机位与 match_in，逐项复核才放行',async()=>{
  const data=draft(),before=structuredClone(data)
  let attempt=0
  const result=await review(data,({system,prompt})=>{
    const {draft,feedback,errors}=JSON.parse(prompt)
    attempt++
    assert.match(system,/reframe 和 reestablish.*match_in 与 match_out 均必填.*不可清空/u)
    assert.match(system,/仅同场且本镜 cut_type=match 时，match_in 须逐字继承前镜 match_out/u)
    if(attempt===3){
      assert.deepEqual(errors,[])
      assert.equal(draft.shots[2].spatial_lock.match_in,joint)
      assert.equal(draft.shots[2].spatial_lock.view.hfov,50)
      return pass
    }
    assert.match(errors.join(),/C 前镜收幅与起幅接点不一致.*前镜 B 的 match_out/u)
    assert.match(errors.join(),/观察点改变/u)
    const view=draft.shots[2].spatial_lock.view
    if(attempt===2){
      assert.equal(draft.shots[2].spatial_lock.match_in,'她注视杯口')
      assert.equal(view.hfov,45)
      assert.match(feedback.join(),/仅说明 view 补丁格式.*禁止整体替换 view.*整批均未写入.*另交.*match_in/u)
    }
    return {decision:'repair',issues:['修复第三镜接点和视角'],patches:[patch(['match_in'],joint),
      attempt===1?patch(['view'],{...view,hfov:50}):patch(['view','hfov'],50)]}
  })
  assert.equal(attempt,3)
  assert.equal(result.report.changes.length,1)
  assert.deepEqual(data,before)
})

test('仅修机位仍拦截错误接点，重构图允许等义接点但须有过渡依据',async()=>{
  const data=draft()
  data.shots[2].spatial_lock.view.hfov=50
  await assert.rejects(review(data,()=>pass),{code:'STAGE_REVIEW_BLOCKED'})
  const last=data.shots[2].spatial_lock
  last.cut_type='reframe'
  last.view.hfov=45
  assert.ok(spatialFindings('04',data,batch).some(e=>e.code==='missing_transition'))
  last.transition_reason='沿用目光落点，收紧取景至杯口'
  assert.deepEqual(spatialFindings('04',data,batch),[])
})

test('04 标明同场换点后的连续站位，单独换点或跨场不提示，真实移动仍须取证',async()=>{
  const data=draft()
  for(const s of data.shots.slice(1))s.spatial_lock.positions[0].world_mark='柜面'
  const {stationRuns}=await import('../src/stage-review.mjs')
  assert.deepEqual(stationRuns(data.shots),[['C1','A','人位','B','C','柜面']])
  const other=structuredClone(data.shots)
  other[2].scene_id='M'
  assert.deepEqual(stationRuns(other),[])
  other[2].scene_id='L'
  other[2].spatial_lock.positions=[]
  assert.deepEqual(stationRuns(other),[])
  let checked=false
  await assert.rejects(review(data,({system})=>{
    assert.match(system,/连续站位.*C1.*人位.*柜面.*实际走位.*逐镜核实.*同轮/u)
    checked=true
    return pass
  }),{code:'STAGE_REVIEW_BLOCKED'})
  assert.equal(checked,true)
})
