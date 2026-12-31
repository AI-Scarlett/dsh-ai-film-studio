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

test('同镜光影仅补入待审画面，不覆盖文本、不掩盖冲突或跨镜改写',async()=>{
 const {bindFrameLighting}=await import('../src/production/lighting.mjs')
 const camera={shot_id:'A',color_temperature:'夜景3200K',lighting_contrast:'中反差',light_quality:'柔光',shadow_detail:'阴影落向画面右侧；保留暗侧层次'}
 const source={stage_reviewed:true,status:'DRAFT',generation_status:'completed',data:{shot_camera_specs:[camera]}}
 const prompt='起幅只有递出的手和礼盒，夜景3200K，中反差，柔光。'
 const item={shot_id:'A',task_type:'I2V_KEYFRAME',prompt}
 const data={image_tasks:[{...item},{...item,shot_id:'B'}]}
 const bind=(d=data,o=source)=>bindFrameLighting(d,o,['A'])
 assert.deepEqual(bind(),[{shot_id:'A',fields:['shadow_detail']}])
 assert.ok(data.image_tasks[0].prompt.startsWith(prompt))
 assert.deepEqual(frameLightErrors(data.image_tasks[0].prompt,camera),[])
 assert.equal(data.image_tasks[1].prompt,prompt)
 assert.deepEqual(bind(),[])
 for(const changes of [{locked:true},{task_type:'ASSET'},{prompt:''},{prompt:prompt+'阴影投向画面左侧。'},{prompt:prompt+'日光6500K。'}])
    assert.deepEqual(bind({image_tasks:[{...item,...changes}]}),[])
 for(const edit of [{stage_reviewed:false},{data:{shot_camera_specs:[camera,camera]}}])
   assert.deepEqual(bind({image_tasks:[{...item}]},{...source,...edit}),[])
})

import {openingFacts} from '../src/production/crew-preview.mjs'
import {actionFromCrew} from '../src/production/shot-master.mjs'

test('verified cast boundary and readable literal post cue',()=>{
  const source={characters:[{id:'a',name:'陈默'},{id:'b',name:'叶青'}],scenes:[{id:'s',name:'城南书摊'}]}
  const adaptation={original:'傍晚，陈默在书摊卖书，为妹妹筹学费。书摊前只有陈默和叶青。',story:'陈默在为妹妹筹学费。'}
  const clip={startSec:0,endSec:3,shotIR:{director:{scene_id:'s'}},spatial:{lock:{positions:[{character_id:'a'},{character_id:'b'}]}}}
  const read=(a={},c={},l='陈默为妹妹筹学费')=>openingFacts({...adaptation,...a},source,{...clip,...c},l)
  assert.equal(read().scope,'书摊前只有陈默和叶青，此处不增添其他人')
  assert.ok(read().caption.endsWith('陈默在书摊卖书，为妹妹筹学费。'))
  for(const c of [{endSec:1},{dialogue:'你好'},{startSec:1}])assert.equal(read({},c).caption,undefined)
  for(const a of [{story:''},{original:adaptation.original+'不允许字幕。'},{original:'假如'+adaptation.original}])assert.equal(read(a).caption,undefined)
  assert.equal(read({}, {}, '陈默卖书').caption,undefined)
  assert.equal(read({original:adaptation.original.replace('叶青','叶青和其他顾客')}).scope,undefined)
  assert.deepEqual(read({}, {spatial:{}}),{})
})

test('time a first contact only with matching frame, staging and performances',()=>{
  const v={action_sequence:{起势:'陈默持书',物理过程:'陈默递向叶青，双方手部接触',落点:'陈默仍握住书'}}
  const actors=['a','b'].map(character_id=>({character_id,shot_id:'s',micro_timeline:[
    {time:'0-0.25',action:'保持姿势'},{time:'0.25-2.65',action:'双方手部接触'}]}))
  const plan={id:'s',staging:{windowSec:3,timeline:[{kind:'exchange',startSec:0.25,endSec:2.65}]}}
  const image={shot_id:'s',task_type:'I2V_KEYFRAME',prompt:'双方手部尚未接触'}
  const read=()=>actionFromCrew({},v,actors,plan,x=>x,[],{reviewedVideo:true,images:[image]}).action
  assert.match(read(),/尚未接触。第0.25秒至第2.65秒/u)
  actors[1].micro_timeline[1].time='1-2.65'
  assert.doesNotMatch(read(),/尚未接触/u)
  actors[1].micro_timeline[1].time='0.25-2.65'
  image.prompt='双方已接触'
  assert.doesNotMatch(read(),/尚未接触/u)
})

import {openingSetting,stowedItems} from '../src/production/crew-preview.mjs'
test('intro date must agree across source, adaptation and exact scene block',()=>{
  const clip={startSec:0,shotIR:{director:{scene_id:'s'}},eventIds:['e']}
  const block={scene_id:'s',scene_name:'上海书摊',time_weather:'2025年11月，傍晚',event_ids:['e']}
  const when='2025年11月的上海，傍晚'
  const read=(changes={},story=when)=>openingSetting(when+'，老陈卖书。',story,[{...block,...changes}],clip)
  assert.equal(read(),when)
  for(const b of [{event_ids:[]},{scene_id:'s2'},{time_weather:'2025年10月，傍晚'},{scene_name:'南京书摊'}])assert.equal(read(b),'')
  assert.equal(read({},'去年傍晚'),'')
})

test('stowed item needs one unambiguous holder, storage and no image slot',()=>{
  const state={shot_id:'A',position:'陈默衣袋内；尚未取出。',condition:'收纳状态，外观未展示。',holder:'a'}
  const item={prop_id:'P',name:'橡皮',state_timeline:[state,{...state,shot_id:'B'}]}
  const read=(bindings=[])=>stowedItems([item],{id:'A',action:'陈默站着',bindings},[{id:'a',name:'陈默'}])
  assert.equal(read(),'橡皮仍藏在陈默衣袋内，全程不可见')
  assert.equal(read([{id:'P'}]),'')
  assert.equal(read([{componentIds:['P']}]),'')
  state.holder='b'
  assert.equal(read(),'')
  state.holder='a'
  item.state_timeline.push(state)
  assert.equal(read(),'')
})

import {scenePairLimit} from '../src/production/crew-preview.mjs'
test('同场双人限制逐镜继承，核实原文、故事、动作、已出镜双方并排除跨场或换人',()=>{
 const quote='台上只有老周和小秋',adapt={story:quote+'。',original:quote+'。'}
 const source={characters:[{id:'A',name:'老周'},{id:'B',name:'小秋'}],events:[quote,'两人握手'].map((text,i)=>({id:'E'+i,text,sceneLine:4,locationId:'L'}))}
 const positions=[{character_id:'A',screen_side:'left'},{character_id:'B',screen_side:'right'}]
 const c={shotIR:{director:{scene_id:'L'}},eventIds:['E1'],spatial:{lock:{positions}}}
 const read=()=>scenePairLimit(adapt,source,c)
 assert.equal(read(),quote)
 assert.equal(scenePairLimit({...adapt,original:'据说'+quote},source,c),'')
 const opening={...c,eventIds:['S','E0']}
 const header={id:'S',text:'场景：大舞台',sceneLine:4,locationId:'L'}
 const readOpening=()=>scenePairLimit(adapt,{...source,events:[header,...source.events]},opening)
 assert.equal(readOpening(),quote)
 header.text='三人一起登台'
 assert.equal(readOpening(),'')
 positions[1].screen_side='offscreen'
 assert.equal(read(),'')
 positions[1].screen_side='right'
 for(const edit of [{sceneLine:3},{locationId:'M'},{dialogueIds:['D1']},{text:'“'+quote+'”'}]){
   const row=source.events[0];source.events[0]={...row,...edit}
   assert.equal(read(),'');source.events[0]=row
 }
 source.events[1].text='第三人上台'
 assert.equal(read(),'')
})

test('逐镜隐物登记必须同时核实归属、藏处、不可见与否定交接，不能作为挂图',()=>{
 const row={holder:'C',shot_id:'S',position:'老周自己的衣袋内，未露出',visible:false,condition:'隐藏；无取出或交接依据。'}
 const read=(change={},bindings=[])=>stowedItems([{prop_id:'P',name:'车票',state_timeline:[{...row,...change}]}],
   {id:'S',bindings,action:'老周站着'},[{id:'C',name:'老周'}])
 assert.equal(read(),'车票仍藏在老周自己的衣袋内，全程不可见')
 assert.equal(read({},[{id:'P'}]),'')
 for(const patch of [{holder:'B'},{position:'小吴自己的衣袋内，未露出'},{visible:true},{visibleQuantity:1},{condition:'隐藏；随后取出。'},{position:'老周衣袋内；交给小吴；未露出'}])
   assert.equal(read(patch),'')
})
