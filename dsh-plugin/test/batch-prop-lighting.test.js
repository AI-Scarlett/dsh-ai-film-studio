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

test('已绑定道具仍保留画外标记，不因绑定成为画内持物',()=>{
  const {project,outputs}=fixture()
  outputs['09'].data.props[0].state_timeline=[{shot_id:'S2',holder:'C1',offscreen:true}]
  for(const id of ['10','11','12']){
    const ctx=buildCrewContext(role(id),project,{outputs})
    assert.equal(ctx.context.assets.props.find(p=>p.prop_id==='P1').state_timeline[0].offscreen,true)
  }
})

test('固定物两次确认原位之间须逐镜检查，换场、换格、重名和持有不推断',async()=>{
  const {propWindowIssues,propChecklist}=await import('../src/crew/prop-windows.mjs')
  const {project:{shots}}=fixture()
  const d=shots.map(s=>({...s,spatial_lock:{layout:{slots:[{place:'左侧',item:'花桶'}]}}}))
  const a={prop_id:'P2',name:'花桶',state_timeline:[{shot_id:'S1',position:'摊前原位'},{shot_id:'S3',position:'固定位置'}]}
  const check=()=>propWindowIssues(shots,d,[a])
  assert.match(check().join(),/缺 S2/)
  assert.match(propChecklist(shots,d,[a]),/S2.*P2/)
  assert.deepEqual(propWindowIssues(shots,d,[a,{...a,prop_id:'P3'}]),[])
  d[1].scene_id='L2'
  assert.deepEqual(check(),[])
  d[1].scene_id='L1'
  d[1].spatial_lock.layout.slots[0].place='右侧'
  assert.deepEqual(check(),[])
  d[1].spatial_lock.layout.slots[0].place='左侧'
  a.state_timeline[0].holder='C1'
  assert.deepEqual(check(),[])
  const {artIssues}=await import('../src/crew/art-evidence.mjs')
  const review=()=>artIssues('09',{props:[a]})
  a.state_timeline.push({shot_id:'S2',position:'许晴手中、画外；林秋入镜询问。'})
  assert.deepEqual(check(),[])
  assert.match(review().join(),/offscreen=true/)
  a.state_timeline[2].offscreen=true
  assert.deepEqual(review(),[])
  a.state_timeline[2]={shot_id:'S2',position:'画外；随后入画'}
  assert.deepEqual(review(),[])
})

test('后期补挂只在已审摄影必入画、导演交接、同镜状态和原始登记一致时授权，预排与原锁只读',async()=>{
 const {framingRoster,cameraReferencePlan}=await import('../src/crew/reference-coverage.mjs')
 const shot={shot_id:'S',scene_id:'L',ai_mode:'ref_video',prop_ids:[],refs:['L'],visual_specs:[{id:'L'}]}
 const reviewed=data=>({auto_draft:true,stage_reviewed:true,generation_status:'completed',status:'DRAFT',data})
 const d={shot_id:'S',scene_id:'L',prop_handoff:'花桶原位不动',spatial_lock:{reference_ids:['L']}}
 const c={shot_id:'S',framing_must_include:['敞口空花桶的边沿']}
 const t={shot_id:'S',position:'摊前原位',condition:'空'}
 const p={prop_id:'P',name:'花桶',state_timeline:[t]},catalog=[{id:'P',name:'花桶'}]
 const outputs={'04':reviewed({shots:[d]}),'05':reviewed({shot_camera_specs:[c]}),'09':reviewed({props:[p]})}
 const before=structuredClone({shot,outputs})
 const apply=()=>cameraReferencePlan(shot,outputs,catalog)
 const plan=apply()
 assert.deepEqual(plan.refs,['L','P'])
 assert.deepEqual(plan.prop_ids,['P'])
 assert.match(framingRoster([plan]),/当前生效表.*"refs":\["L","P"\].*"prop_ids":\["P"\].*旧退回单.*实值冲突/)
 for(const k of ['prop_ids','refs','visual_specs','framing_refs'])assert.equal(framingRoster([{...plan,[k]:[]}]),'')
 assert.equal(framingRoster([plan,plan]),'')
 const {storageBrief}=await import('../src/crew/art-evidence.mjs')
 const shots=[{shot_id:'A',action:'她把票放进衣袋',prop_ids:['ticket'],refs:['ticket']},shot]
 assert.ok(storageBrief(shots).includes('["S",[],["L"]]'))
 const brief=storageBrief(shots,{writer_source:{props:catalog}},outputs)
 assert.ok(brief.includes('["S",["P"],["L","P"]]'))
 assert.ok(!brief.includes('["S",[],["L"]]'))
 assert.deepEqual({shot,outputs},before)
 const check=refs=>referenceErrors('10',[plan],{image_tasks:[{shot_id:'S',reference_slots:refs}]},outputs)
 assert.match(check(['L']).join(),/缺导演指定参考 P/)
 assert.deepEqual(check(['L','P']),[])
 assert.match(check(['L','P','X']).join(),/未指定/)
 for(const [object,key,value] of [[shot,'locked',true],[shot,'ai_mode','i2v'],[d,'prop_handoff','花桶在画外'],
   [c,'framing_must_include',['不要花桶入画']],[t,'offscreen',true],[t,'shot_id','other'],[outputs['09'],'stage_reviewed',false],
   [p,'name','桶'],[shot,'visual_state',[{id:'P',visible:false}]]]){
   const old=object[key];object[key]=value
   assert.equal(apply(),shot,key)
   object[key]=old
 }
 catalog.push({id:'X',name:'小花桶'})
 assert.equal(apply(),shot)
})

test('导演只核实同场前镜消失的道具参考，不跨场复制或把变体当缺失',async()=>{
 const {priorPropBrief}=await import('../src/crew/reference-coverage.mjs')
 const a={shot_id:'A',scene_id:'L',ai_mode:'ref_video',refs:['P'],prop_ids:['P'],visual_specs:[{kind:'prop',name:'手杖',id:'P'}]}
 const b={...a,shot_id:'B',refs:[],prop_ids:[],visual_specs:[]}
 const note=priorPropBrief([b],[a,b])
 assert.match(note,/手杖.*不能补号.*不强制藏物/)
 assert.deepEqual(b.refs,[])
 for(const change of [{scene_id:'M'},{ai_mode:'i2v'},{refs:['P']},{visual_specs:[{parentId:'P'}]}]){
   const v={...b,...change}
   assert.equal(priorPropBrief([v],[a,v]),'')
 }
})
