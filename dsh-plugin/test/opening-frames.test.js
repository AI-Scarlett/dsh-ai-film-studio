import assert from 'node:assert/strict'
import test from 'node:test'
import {ROLES,buildCrewPrompt} from '../src/crew/roles.mjs'
import {frameLightErrors} from '../src/production/lighting.mjs'

const marker='【逐镜起幅核对】'
function fixture(){
  const shots=['A','B','C'].map(shot_id=>({shot_id,scene_id:'L1',refs:['L1','C1'],character_ids:['C1']}))
  shots[0].spatial_lock={match_out:'小周收住笑容，双手捧着盒子'}
  shots[1].spatial_lock={match_in:'小周嘴角收住，仍捧盒',match_out:'小周松手后落泪'}
  shots[1].staging={timeline:[{startSec:2,cue:'松手'},{startSec:0.5,cue:'将盒子递给同伴'}]}
  const project={project_id:'test',auto_draft:true,shots,crew_batch:{shot_ids:['A','B']}}
  const camera={white_balance:'室内暖光3200K',lighting_contrast:'中反差',light_quality:'柔光'}
  const outputs={
    '05':{data:{shot_camera_specs:[
      {...camera,shot_id:'C',shadow_detail:'批外阴影'},
      {...camera,shot_id:'B',shadow_detail:'保留泪痕亮点；右侧环境补光'},
      {...camera,shot_id:'A',shadow_detail:'盒子下方有柔和阴影',color_temperature:'暖光3100K'}]}},
    '06':{data:{shot_performances:[
      {shot_id:'B',character_id:'C1',start_pose:'双手托盒',end_pose:'松手后落泪',vocal_direction:'不传语气'},
      {shot_id:'C',character_id:'C1',start_pose:'批外表演'},
      {shot_id:'A',character_id:'C1',start_pose:'低头看盒子',end_pose:'收住笑容'}]}},
    '08':{data:{scenes:[{scene_id:'L1',shadow_detail:'空镜通用阴影'}]}}
  }
  return {project,outputs}
}
const prompt=(data,id='10')=>buildCrewPrompt(ROLES.find(r=>r.id===id),data)
function index(data){
  const line=prompt(data).split('\n').find(s=>s.startsWith(marker))
  assert.ok(line)
  return JSON.parse(line.slice(line.indexOf('[')))
}

test('剧情首帧按镜号配对摄影与起姿，保留当下状态，不挪用邻镜或空镜光影',()=>{
  const data=fixture(),copy=structuredClone(data)
  const [a,b]=index(data)
  assert.deepEqual([a.shot_id,b.shot_id],['A','B'])
  assert.deepEqual(a.start_pose,[['C1','低头看盒子']])
  assert.deepEqual(b.start_pose,[['C1','双手托盒']])
  assert.equal(b.match_in,'小周嘴角收住，仍捧盒')
  assert.deepEqual(b.first_action,[0.5,'将盒子递给同伴'])
  assert.deepEqual(a.light_05,['暖光3100K','中反差','柔光','盒子下方有柔和阴影'])
  assert.deepEqual(b.light_05,['室内暖光3200K','中反差','柔光','保留泪痕亮点；右侧环境补光'])
  const camera=data.outputs['05'].data.shot_camera_specs[1]
  assert.deepEqual(frameLightErrors(b.light_05.join('。'),camera),[])
  assert.ok(frameLightErrors(a.light_05.join('。'),camera).length)
  assert.doesNotMatch(prompt(data),/批外阴影|批外表演|不传语气/)
  assert.match(prompt(data),/后续细节只在显露时适用/)
  assert.deepEqual(data,copy)
})

test('单镜重交仍可独立定位交接动作。摄影重复或缺项时不臆选其一',()=>{
  const data=fixture()
  const cameras=data.outputs['05'].data.shot_camera_specs
  cameras[1].shadow_detail='松手时保留手指微影'
  data.project.crew_batch.shot_ids=['B']
  assert.deepEqual(index(data).map(r=>r.shot_id),['B'])
  assert.doesNotMatch(prompt(data),/低头看盒子|盒子下方有柔和阴影/)
  data.project.crew_batch.shot_ids=['A','B']
  cameras.push({...cameras[2],shadow_detail:'另一条阴影'})
  assert.equal(index(data)[0].light_05,null)
  cameras.pop()
  delete cameras[2].shadow_detail
  assert.equal(index(data)[0].light_05,null)
})

test('常规光位变化、已存在的表情、无对应动作的描述与其他岗位沿用原输入',()=>{
  const data=fixture()
  assert.ok(!prompt(data,'11').includes(marker))
  for(const shadow of ['仅改变补光侧','保留皱眉时的眼部细节','保留泪痕亮点']){
    data.outputs['05'].data.shot_camera_specs[1].shadow_detail=shadow
    if(shadow.includes('泪'))data.project.shots[1].spatial_lock.match_in='起幅眼角已有泪痕'
    assert.ok(!prompt(data).includes(marker))
  }
})
