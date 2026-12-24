import test from 'node:test'
import assert from 'node:assert/strict'
import {castTargets,scriptTargets,blockTargets,checkLiteraryEvidence} from '../src/literary-review.mjs'
import {reviewStage} from '../src/stage-review.mjs'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {buildSystemPrompt} from '../src/crew/system-prompt.mjs'
import {buildStagePrompt} from '../src/crew/stage-engines.mjs'
import {ROLES} from '../src/crew/roles.mjs'
import {craftErrors,dramaticValue,distinctCast} from '../src/craft.mjs'
import {cameraInstructions,photographyOmissions,opticsErrors,shotOptics} from '../src/production/optics.mjs'
import {lightContinuity,sceneLightErrors,firstCameras,translatedLightErrors} from '../src/production/lighting.mjs'
import {compileBoundaryFrame} from '../src/storyboard/image-prompt-compiler.mjs'
import {validShotIR} from './fixtures/shot-ir.mjs'
const role=id=>ROLES.find(r=>r.id===id)
const selection={provider:'test',model:'fixture'}
const pass={decision:'pass',issues:[],patches:[]}
const patch=(path,value)=>({path,value,basis:'creative'})
const repair=(issues,patches)=>({decision:'repair',issues,patches})
const review=(id,draft,answer,opts={})=>reviewCrewBatch({role:role(id),selection,draft,batch:[],autoDraft:true,
  bridge:{stageReview:true,completeJson:req=>answer(JSON.parse(req.prompt),req.system)},checkShot:()=>[],...opts})

test('both crew modes and isolated stages carry the same professional duties',()=>{
  for(const [id,terms] of Object.entries({
    '01':['删戏测试','潜台词','换人测试'],'02':['逐句','认知','原句'],'03':['成长','压力','代价'],
    '04':['audience_focus','sound_design','info_change','edit_cue'],'05':['焦距','光圈','light_quality','lighting_contrast'],
    '06':['收势','重心'],'08':['lighting_purpose','shadow_detail'],'10':['反差','白底'],'11':['景深','光质'],
    '12':['visual_check','audio_check','combined_check'],
  })){
    for(const auto_draft of [true,false]){
      const system=buildSystemPrompt({role:role(id),project:{auto_draft}})
      for(const t of terms)assert.ok(system.includes(t),id+' '+t)
    }
  }
  assert.ok(role('08').upstream.includes('05'))
  assert.match(buildStagePrompt('camera').system,/lighting_contrast/)
  assert.match(buildStagePrompt('director').prompt,/sound_design/)
})

test('literary review addresses every scene and turn, including repeated and uncertain quotations without guessing the speaker',()=>{
  const body='第一场\n父亲盛饭。\n父亲：“饭吃了没？”\n“锅里有饭。”\n父亲：“饭吃了没？”“你别走。”\n第二场\n儿子坐下。'
  const units=scriptTargets(body)
  assert.deepEqual(units.map(x=>x.id),['S1','S2','D001','Q1','D002','Q2'])
  assert.deepEqual(units.slice(2).map(v=>v.source),['饭吃了没？','锅里有饭。','饭吃了没？','你别走。'])
  assert.doesNotMatch(units[3].label,/父亲/)
  const blocks=blockTargets({scene_blocks:[{scene_block_id:'B9',action_and_dialogue:[
    {type:'action',content:'父亲盛饭。'},...['饭吃了没？','锅里有饭。','你别走。'].map(line=>({line,type:'dialogue',speaker:'父亲'}))]}]})
  assert.deepEqual(blocks.map(x=>x.id),['S1','D1','D2','D3'])
  assert.match(checkLiteraryEvidence(blocks,[]),/4 项/)
})
test('a bare pass, stale line and missing pressure choice each trigger evidence correction',async()=>{
  const bios=[{name:'父亲',tier:'A',evidence:'父亲默默盛饭'},{name:'邻居',tier:'C',evidence:'按住门'}]
  const units=castTargets(bios)
  const checks=[['C1','盛饭','父亲以添饭代替直接道歉','害怕儿子离家，冒着被拒的风险递碗'],['C2','按住门','邻居没有插嘴，只替父子挡住风']]
  assert.equal(typeof checkLiteraryEvidence(units,[checks[0].slice(0,3),checks[1]]),'string')
  assert.equal(typeof checkLiteraryEvidence(units,[checks[0],['C2','按住门','全部检查通过']]),'string')
  let calls=0
  const {report}=await reviewStage({selection,stage:'story_preview',draft:{character_bios:bios},
    reviewTargets:v=>castTargets(v.character_bios),instructions:distinctCast,
    bridge:{stageReview:true,completeJson:req=>{
      const {feedback}=JSON.parse(req.prompt)
      if(++calls===1)return pass
      if(calls===2){assert.match(feedback.join(),/checks/);return {...pass,checks:[checks[0],['C2','抬头','旧稿中邻居抬头看父亲']]}}
      assert.match(feedback.join(),/C2/)
      return {...pass,checks}
    }}})
  assert.equal(report.attempts,3)
  assert.equal(report.checks[0].change,checks[0][3])
  assert.equal(report.checks[1].change,undefined)
})
test('doctor links colloquial subtext to the exact line and cannot change source speech to pass',async()=>{
  const script={scene_blocks:[{scene_block_id:'B1',action_and_dialogue:[
    {type:'action',content:'争吵后父亲盛饭。'},{type:'dialogue',speaker:'父亲',line:'饭吃了没？'}]}]}
  const original=structuredClone(script)
  let calls=0
  const {report}=await review('02',{issues:[],overall_score:90},(req,system)=>{
    assert.ok(system.includes(dramaticValue))
    if(++calls===1)return repair(['尝试擅改对白'],[patch(['scene_blocks',0,'action_and_dialogue',1,'line'],'对不起。')])
    assert.match(req.feedback.join(),/范围/)
    return {...pass,checks:[['S1','父亲盛饭','争吵后首次主动示好'],['D1','饭吃了没','用家常问话试探儿子是否愿意和解']]}
  },{script})
  assert.equal(report.checks[1].label,'B1 父亲')
  assert.deepEqual(script,original)
})
const light={light_source:'北窗侧光',color_temperature:'5200K',lighting_contrast:'中反差',light_quality:'柔光',shadow_detail:'右侧浅影无补光'}
const spec={prompt:'空房，北窗侧光5200K，中反差，柔光，右侧浅影无补光',prompt_en:'Empty room, 5200K soft light from north window, medium contrast and faint shadows on right'}
const scene={scene_id:'L1',...light,lighting_purpose:'突出窗下的信封',image_prompts:spec}
const shots=['A','B'].map(shot_id=>({shot_id,scene_id:'L1'}))
const camera=shot_id=>shotOptics(validShotIR({shot_id,...light,lighting:'北窗侧光'}))
test('photography repairs absent light decisions locally, with no invented defaults',async()=>{
  const row=camera('B')
  const missing=['lighting_contrast','light_quality','shadow_detail']
  for(const key of missing)delete row[key]
  for(const key of missing)assert.ok(opticsErrors(row).some(m=>m.includes(key)))
  assert.doesNotMatch(cameraInstructions(row),/柔光|中反差|右侧浅影/)
  const result=await review('05',{shot_camera_specs:[row]},({errors})=>errors.length?
    repair(errors,missing.map(k=>patch(['shot_camera_specs',0,k],light[k]))):pass,{batch:shots.slice(1)})
  assert.equal(result.report.attempts,2)
  assert.deepEqual(opticsErrors(result.draft.shot_camera_specs[0]),[])
  assert.equal(row.light_quality,undefined)
})
test('same scene light changes need a reason and a corresponding translated empty location variant',async()=>{
  const a=camera('A'),b={...camera('B'),color_temperature:'3200K',light_quality:'硬光',lighting_contrast:'高反差'}
  const changes=lightContinuity(shots,[a,b])
  assert.equal(changes[0].id,'B');assert.match(changes[0].message,/lighting_contrast/)
  assert.deepEqual(lightContinuity([shots[0],{...shots[1],scene_id:'L2'}],[a,b]),[])
  assert.equal(lightContinuity(shots,[a,{...b,lighting_change:'同上'}]).length,1)
  assert.match(lightContinuity(shots,[a,{...camera('B'),light_source:'南窗侧光'}])[0].message,/light_source/)
  b.lighting_change='入夜后店主按亮台灯'
  assert.deepEqual(lightContinuity(shots,[a,b]),[])
  const map=firstCameras(shots,[a,b])
  assert.match(sceneLightErrors(scene,map.get('L1')).join(),/lighting_variants/)
  const repaired=await review('08',{scenes:[scene]},({draft,errors})=>{
    const path=['scenes',0,'lighting_variants',0]
    assert.equal(draft.scenes[0].lighting_variants[0].shot_id,'B')
    if(!errors.length)return pass
    return repair(errors,[patch([...path,'prompt'],'空房，台灯3200K高反差硬光'),patch([...path,'prompt_en'],'Empty room, 3200K hard light, high contrast')])
  },{sceneCameras:map})
  assert.equal(repaired.report.attempts,2)
  assert.deepEqual(sceneLightErrors(repaired.draft.scenes[0],map.get('L1')),[])
  const stale=structuredClone(repaired.draft.scenes[0])
  stale.lighting_variants[0].prompt_en='Empty room, 5200K hard light, high contrast'
  assert.match(sceneLightErrors(stale,map.get('L1')).join(),/lighting_variants.*B.*色温/)
  assert.ok(sceneLightErrors({...scene,image_prompts:{...spec,prompt:'只有窗户'}}).length)
  assert.ok(sceneLightErrors({...scene,image_prompts:{...spec,prompt_en:'low contrast, soft light'}}).length)
})
test('warmth and Kelvin decisions survive translation in their own field and in the scene',()=>{
  const warm={...scene,color_temperature:'暖光',image_prompts:{prompt:spec.prompt.replace('5200K','暖光'),prompt_en:spec.prompt.replace('5200K','warm')}}
  assert.deepEqual(sceneLightErrors(warm),[])
  assert.match(sceneLightErrors(warm,light).join(),/color_temperature/)
  for(const replacement of ['cool','neutral','']){
    const image_prompts={...warm.image_prompts,prompt_en:warm.image_prompts.prompt_en.replace('warm',replacement)}
    assert.match(sceneLightErrors({...warm,image_prompts}).join(),/色温/)
  }
  const video='Color temperature: cool; Contrast: medium contrast; Light quality: soft light; Shadows: warm'
  assert.match(translatedLightErrors(video,warm).join(),/Color temperature/)
  const mixed={...light,color_temperature:'窗外5200K，室内3200K'}
  assert.match(translatedLightErrors(video.replace('cool','5200K'),mixed).join(),/Color temperature/)
  assert.deepEqual(translatedLightErrors(video.replace('cool','5200 K outside, 3200 Kelvin inside'),mixed),[])
})
test('boundary frames inherit light while white sheets keep the lighting plan separate',()=>{
  for(const edge of ['start','end']){
    const frame=compileBoundaryFrame({...camera('B'),start_state:'举起信封',end_state:'放下信封'},edge)
    for(const value of Object.values(light))assert.ok(frame.prompt_zh.includes(value),value)
  }
  const white={...scene,background_mode:'white',image_prompts:{prompt:'白底空间设定',prompt_en:'White sheet'}}
  assert.deepEqual(sceneLightErrors(white),[])
  assert.doesNotMatch(white.image_prompts.prompt,/北窗侧光/)
  const raw=cameraInstructions(camera('B'))
  for(const v of ['中反差','柔光','右侧浅影无补光'])assert.ok(photographyOmissions(raw.replace(v,''),camera('B')).some(m=>m.includes(v)))
  assert.equal(translatedLightErrors('Color temperature: 5200K; Contrast: high contrast; Light quality: hard light',light).length,2)
  assert.deepEqual(translatedLightErrors('Color temperature: 5200K; Contrast: medium contrast; Light quality: soft light',light),[])
})
test('12 corrects missing checks without changing the verdict, and rejects a fabricated final quote',async()=>{
  const row={shot_id:'B',verdict:'APPROVED',context_compared:['A','B'],prompt_quote:'父亲把饭碗推到儿子身前'}
  const checks={visual_check:'画面里父亲把饭碗推到儿子身前',audio_check:'静音后配，听不到回应',combined_check:'递碗后留空拍，观众先读出歉意'}
  const result=await review('12',{reviews:[row]},({errors})=>errors.length?
    repair(errors,Object.entries(checks).map(([k,v])=>patch(['reviews',0,k],v))):pass,{batch:shots.slice(1)})
  assert.equal(result.report.attempts,2)
  assert.equal(result.draft.reviews[0].verdict,'APPROVED')
  assert.ok(craftErrors('12',{...checks,audio_check:'他大喊“快回来”'},row.prompt_quote).length)
  assert.ok(craftErrors('12',{...checks,audio_check:checks.visual_check}).length)
  assert.ok(craftErrors('12',{...checks,combined_check:'通过'}).length)
})

import {screenplaySpeechErrors} from '../src/source-contract.mjs'
test('an exact quote in another character, an action or a changed sound channel never discharges a speech lock',()=>{
  const seed='第一场\n父亲（画外音）：“饭吃了没？”\n父亲：“快进来。”'
  const request={requirement:'保留原话',locked_dialogues:[
    {speaker:'父亲',mode:'voice_over',text:'饭吃了没？'},{speaker:'父亲',mode:'on_screen',text:'快进来。'}]}
  assert.deepEqual(screenplaySpeechErrors(seed,seed,request),[])
  for(const body of [seed.replace('父亲','儿子'),seed.replace('（画外音）',''),seed.replace('父亲：“','墙上写着“'),seed.split('\n').reverse().join('\n')])
    assert.ok(screenplaySpeechErrors(seed,body,request).length)
})
