import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {buildCrewPrompt,ROLES} from '../src/crew/roles.mjs'

const role=ROLES.find(r=>r.id==='04')
const shot={shot_id:'S1',scene_id:'L1',action:'她望向画外的山峰，眼里泛起泪光。',character_ids:['C1'],spatial_task:{},refs:['L1','C1']}
function prompt(action){
  const shots=[{...shot,action}]
  return buildCrewPrompt(role,{project:{auto_draft:true,shots},context:{integrity:{status:'complete'},context:{shots}}})
}
function sample(){
  return {...shot,audience_focus:'眼睛',info_change:'泪光出现',edit_cue:'停稳后切',sound_design:'静默',
    spatial_lock:{axis_id:'视线',camera_side:'A',cut_type:'match',match_in:'望向山峰',match_out:'含泪',
      camera_anchor:'石阶座位东北侧',camera_facing:'演员',
      layout:{points:{演员石阶座位:[0,0],画外山峰:[0,8],石墙:[0,-8]},landmarks:['石墙'],furniture:[],slots:[]},
      positions:[{character_id:'C1',world_mark:'演员石阶座位',screen_side:'auto',facing:'朝向画外山峰',gaze_target:'画外山峰'}],
      reference_ids:['C1','L1'],view:{eye:[3,2],target:[0,0],hfov:50,hidden:{画外山峰:'在水平视角范围外'}}}}
}
async function check(row){
  const records=[]
  const bridge={stageReview:true,completeJson:async({prompt})=>{
    records.push(JSON.parse(prompt))
    return {decision:'pass',issues:[],patches:[]}
  }}
  try{
    const r=await reviewCrewBatch({bridge,role,autoDraft:true,selection:{provider:'test',model:'fixture'},
      draft:{shots:[row]},batch:[shot],source:'本次镜头',vendor:'seedance25@vercel-gateway',checkShot:()=>[]})
    return {first:records[0],draft:r.draft}
  }catch(error){
    assert.equal(error.code,'STAGE_REVIEW_BLOCKED')
    return {first:records[0],error}
  }
}
test('仅在明确望向画外时提示地标范围，画外音和普通稿不增加提示',()=>{
  assert.match(prompt(shot.action),/画外视线.*layout.points.*gaze_target/u)
  for(const s of ['她望向镜头。','她看向对面，画外音响起。','她看向画外音的方向。']){
    assert.doesNotMatch(prompt(s),/【画外视线】/u)
  }
})
test('画外视线点不自动变为固定背景，复核取原始坐标并保留遮挡证据',async()=>{
  const row=sample(),{first,draft}=await check(row)
  assert.deepEqual(first.errors,[])
  assert.match(first.source,/画外视线复算.*画外山峰","offscreen",-0.8321,null.*无须再加入 layout.landmarks/u)
  assert.deepEqual(draft.shots[0].spatial_lock.layout.landmarks,['石墙'])
  assert.deepEqual(draft.shots[0].spatial_lock.view.hidden,row.spatial_lock.view.hidden)
  const regular=sample()
  regular.spatial_lock.positions[0].gaze_target='石墙'
  assert.equal((await check(regular)).first.source,'本次镜头')
})
test('明确的方向错误、伪造水平出画和背面拍眼神仍要返工',async()=>{
  for(const [edit,reason] of [
    [lock=>lock.camera_anchor='石阶座位东南侧',/东南.*实际在东北/u],
    [lock=>lock.view.eye=[0,-3],/水平视场外.*水平取景内/u],
    [lock=>{lock.view.eye=[0,-3];lock.view.hidden.画外山峰='位于镜头朝向的反向'},/机位后方.*水平取景内/u],
    [lock=>{lock.view.eye=[0,-3];delete lock.view.hidden},/人物背后/u]
  ]){
    const row=sample()
    edit(row.spatial_lock)
    const {first,error}=await check(row)
    assert.ok(error)
    assert.match(first.errors.join(),reason)
  }
})
