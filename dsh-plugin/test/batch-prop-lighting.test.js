import {batchScope} from '../src/crew/workflow.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {ROLES,buildCrewContext,buildCrewPrompt} from '../src/crew/roles.mjs'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {referenceErrors} from '../src/crew/reference-coverage.mjs'

const role=id=>ROLES.find(v=>v.id===id)
const camera={shot_id:'S2',lighting:'主光为左侧窗口自然光，右侧反光板补光',color_temperature:'5100K',
  lighting_contrast:'中反差',light_quality:'柔光',shadow_detail:'杯底有浅影'}
const text='左窗为主光，右方反光板补光。5100K，中反差，柔光，杯底有浅影。'
function fixture(){
  const shots=['S1','S2','S3'].map(shot_id=>({shot_id,scene_id:'L1',character_ids:['C1'],action:'老人端着杯子',
    ai_mode:'ref_video',refs:['C1','P1:open'],visual_specs:[{id:'C1'},{id:'P1:open',parentId:'P1'}]}))
  const project={project_id:'p',auto_draft:true,shots,shot_order:shots.map(s=>s.shot_id),crew_batch:{shot_ids:['S2']}}
  const props=[{prop_id:'P1',name:'木箱'},
    {prop_id:'P2',name:'茶杯',visual_details:'白瓷青花杯',reference_sheet_spec:{prompt_zh:'完整设计稿不应复抄'},
      state_timeline:[{shot_id:'S1',holder:'C1'},{shot_id:'S2',holder:'C1',position:'双手捧住'},{shot_id:'S3',condition:'未来状态'}]},
    {prop_id:'P3',name:'手套',state_timeline:[{clip_id:'S2',offscreen:true,position:'仍在口袋'}]},
    {prop_id:'P4',name:'其他镜道具',state_timeline:[{shot_id:'S1'},{shot_id:'S3'}]},
    {prop_id:'P5',name:'仅登记',state_timeline:[{id:'S2'}]}]
  const image={shot_id:'S2',task_type:'I2V_KEYFRAME',reference_slots:[{asset_id:'C1'},{asset_id:'P1:open'}],prompt:text}
  const outputs={'05':{data:{shot_camera_specs:[camera]}},'06':{data:{shot_performances:[{shot_id:'S2',character_id:'C1',end_pose:'捧杯'}]}},
    '09':{data:{props}},'10':{data:{image_tasks:[image]}},'11':{data:{shots:[{shot_id:'S2',asset_refs:['C1','P1:open']}]}}}
  return {project,outputs}
}
test('new 09 designs with local evidence reach both prompt roles without becoming reference bindings',()=>{
  const {project,outputs}=fixture(),prior=structuredClone({project,outputs})
  for(const id of ['10','11']){
    const result=buildCrewContext(role(id),project,{outputs})
    assert.equal(result.status,'complete')
    const cards=result.context.assets.props
    assert.deepEqual(cards.map(c=>[c.prop_id,c.design_only]),[['P1',undefined],['P2',true],['P3',true]])
    assert.equal(cards[1].anchor,'白瓷青花杯')
    assert.deepEqual(cards[1].state_timeline.map(v=>v.shot_id),['S1','S2'])
    assert.equal(cards[2].state_timeline[0].offscreen,true)
    const prompt=buildCrewPrompt(role(id),{project,outputs,context:result})
    assert.match(prompt,/09的只读道具设计/)
    assert.doesNotMatch(prompt,/其他镜道具|未来状态|仅登记|完整设计稿不应复抄/)
    assert.deepEqual(referenceErrors(id,[project.shots[1]],outputs[id].data,outputs),[])
  }
  assert.deepEqual({project,outputs},prior)
  const bad=structuredClone(outputs['10'].data)
  bad.image_tasks[0].reference_slots.push({asset_id:'P2'})
  assert.match(referenceErrors('10',[project.shots[1]],bad,outputs).join(),/未指定的素材 P2/)
  const video=structuredClone(outputs['11'].data)
  video.shots[0].asset_refs.reverse()
  assert.match(referenceErrors('11',[project.shots[1]],video,outputs).join(),/逐项遵循/)
})
test('a batch with no reference slots gets only its own designs and ordinary bindings get no design-only instructions',()=>{
  const {project,outputs}=fixture()
  project.shots=[{shot_id:'S2',refs:[],action:'杯子静置'}]
  delete outputs['10']
  assert.deepEqual(buildCrewContext(role('10'),project,{outputs}).context.assets.props.map(p=>[p.prop_id,p.design_only]),
    [['P2',true],['P3',true]])
  const basic=fixture()
  basic.outputs['09'].data.props=basic.outputs['09'].data.props.slice(0,1)
  for(const id of ['10','11'])assert.doesNotMatch(buildCrewPrompt(role(id),basic),/design_only|09的只读道具设计/)
})
async function review(prompt,details={}){
  const {project,outputs}=fixture(),draft=outputs['10'].data
  draft.image_tasks[0].prompt=prompt
  const records=[]
  const bridge={stageReview:true,completeJson:async({system,prompt})=>{
    records.push({system,...JSON.parse(prompt)})
    return {decision:'pass',issues:[],patches:[]}
  }}
  const request={role:role('10'),source:buildCrewPrompt(role('10'),{project,outputs}),bridge,
    selection:{provider:'fixture',model:'offline'},batch:[{...project.shots[1],...details}],draft,checkShot:()=>[],
    autoDraft:true,cameras:new Map([['S2',camera]])}
  try{
    await reviewCrewBatch(request)
    return {first:records[0]}
  }catch(e){
    assert.equal(e.code,'STAGE_REVIEW_BLOCKED')
    return {first:records[0],blocked:true}
  }
}
test('10 review checks four verbatim light fields and consistency of source and direction',async()=>{
  const {first,blocked}=await review(text)
  assert.ok(!blocked)
  assert.deepEqual(first.errors,[])
  assert.match(first.system,/逐字要求仅限.*color_temperature.*lighting_contrast.*light_quality.*shadow_detail/)
  assert.match(first.system,/光源、方向和主辅光关系须一致，允许等义表述/)
  assert.doesNotMatch(first.system,/全镜光影原文须逐字保留/)
  assert.match(first.source,/09的只读道具设计/)
  for(const field of ['color_temperature','lighting_contrast','light_quality','shadow_detail']){
    const failed=await review(text.replace(camera[field],''))
    assert.ok(failed.blocked,field)
    assert.ok(failed.first.errors.some(e=>e.includes(camera[field])),field)
  }
})

test('production batch projection retains scoped design evidence before role filtering',()=>{
  const {project,outputs}=fixture()
  const scope=batchScope(project,outputs,[project.shots[1]])
  for(const id of ['10','11']){
    const ctx=buildCrewContext(role(id),scope.project,{outputs:scope.outputs})
    assert.deepEqual(ctx.context.assets.props.map(p=>p.prop_id),['P1','P2','P3'])
    const prompt=buildCrewPrompt(role(id),{...scope,context:ctx})
    assert.match(prompt,/09的只读道具设计/)
    assert.match(prompt,/双手捧住/)
    assert.doesNotMatch(prompt,/未来状态|其他镜道具|仅登记|完整设计稿不应复抄/)
  }
  project.auto_draft=false
  assert.deepEqual(batchScope(project,outputs,[project.shots[1]]).outputs['09'].data.props.map(p=>p.prop_id),['P1'])
})

test('多件活动道具逐镜明确持有人，声前与声后动作分开',()=>{
  const {project,outputs}=fixture()
  const prompt=()=>buildCrewPrompt(role('11'),{project,outputs})
  assert.doesNotMatch(prompt(),/【多件道具】|【画外发言前后】/)
  const shot=project.shots[1]
  Object.assign(shot,{dialogue_mode:'voice_over',staging:{timeline:[{startSec:0,endSec:1},{startSec:4,endSec:5}],speech:{startSec:1,endSec:4}}})
  outputs['09'].data.props.push({name:'伞',prop_id:'P8',state_timeline:[{shot_id:'S2',holder:'C1'}]})
  assert.match(prompt(),/【多件道具】.*持有人/)
  assert.match(prompt(),/【画外发言前后】.*先完成/)
})

test('终审逐镜读取未挂图的持物，检查当前持有人，不授权补图或带入后镜',()=>{
  const {project,outputs}=fixture()
  project.final_segments=[{shot_id:'S2',compiled_prompt:'门前的老人捧着一只白瓷杯。',reference_list:[{id:'C1'},{id:'P1:open'}]}]
  const context=buildCrewContext(role('12'),project,{outputs})
  assert.equal(context.status,'complete')
  assert.deepEqual(context.context.assets.props.map(c=>c.prop_id),['P1','P2','P3'])
  const text=buildCrewPrompt(role('12'),{project,outputs,context})
  const section=text.split('【逐镜持物核对】')[1].split('\n')[0]
  assert.match(section,/茶杯.*双手捧住.*compiled_prompt.*不占挂图槽/)
  assert.doesNotMatch(section,/手套|未来状态|其他镜道具|完整设计稿/)
  assert.deepEqual(context.context.final_segments[0].reference_list.map(r=>r.id),['C1','P1:open'])
})
test('图像与动作岗按镜列出多件持物，不能把画外和其他镜的物品带回',()=>{
  const {project,outputs}=fixture()
  const prop=outputs['09'].data.props[2]
  prop.state_timeline=[{shot_id:'S2',holder:'C1',position:'左手'}]
  for(const id of ['10','11']){
    const prompt=()=>buildCrewPrompt(role(id),{project,outputs})
    assert.match(prompt(),/逐镜持物核对.*茶杯.*手套.*左手/)
    prop.state_timeline[0].offscreen=true
    assert.doesNotMatch(prompt(),/逐镜持物核对/)
    delete prop.state_timeline[0].offscreen
  }
})

test('起幅先于实际发声时不能提前做发音口型，清晰可见及后续要求例外',async()=>{
 const speech={dialogue_ids:['D1'],dialogue_mode:'on_screen',staging:{speech:{startSec:0.25,endSec:2.1}}}
 const words='呈现对白开始时说话口型。'
 for(const bad of [words,'起幅时老人已经开口发声。','带着笑意，嘴部呈自然说话口型。','起幅时小满的双唇呈现发声口型。']){
   const result=await review(text+bad,speech)
   assert.ok(result.blocked)
   assert.match(result.first.errors.join(''),/起幅关键帧.*0\.25秒/)
 }
 for(const good of ['不'+words,'后续'+words,'全镜需要'+words,'说话口型清晰可见。','起幅尚未开口发声。','嘴部不呈自然说话口型。','嘴部自然闭合。','发声时，嘴部呈自然说话口型。','0.25秒后，嘴部呈自然说话口型。','说话时嘴部呈自然说话口型。','照明保留口型的暗部细节。'])
   assert.deepEqual((await review(text+good,speech)).first.errors,[])
 for(const changed of [{dialogue_mode:'voice_over'},{dialogue_ids:['D1','D2']},{staging:{speech:{startSec:0,endSec:1}}},{staging:{}}])
   assert.deepEqual((await review(text+words,{...speech,...changed})).first.errors,[])
})

test('无人场景英文照明说明仍须保持原稿中性身份，有明确性别或无法唯一绑定时不作断言',async()=>{
 const {sceneIdentityErrors}=await import('../src/crew/semantic-review.mjs')
 const source={characters:[{name:'老人'},{name:'阿青'}],events:[{text:'白发老人撑一把伞。'}]}
 const scene={image_prompts:{prompt:'保留老人面部的柔光',prompt_en:"Soft light on the elderly man's face."}}
 assert.equal(sceneIdentityErrors(scene,source).length,1)
 assert.deepEqual(sceneIdentityErrors({image_prompts:{...scene.image_prompts,prompt_en:"Soft light on the older person's face."}},source),[])
 for(const other of [{toneStyle:'白发女老人'}, {characters:[{name:'老人',profile:'年长男子'}]}, {characters:[...source.characters,{name:'老伯'}]}])
  assert.deepEqual(sceneIdentityErrors(scene,{...source,...other}),[])
})
