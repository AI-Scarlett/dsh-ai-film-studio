import test from 'node:test'
import assert from 'node:assert/strict'
import {firstCameras,lightContinuity,sceneDraft,sceneLightErrors} from '../src/production/lighting.mjs'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {ROLES} from '../src/crew/roles.mjs'

const shots=['A','B'].map(shot_id=>({scene_id:'L1',shot_id}))
const technical='侧脸浅影落在背光侧；环境光略抬暗部，无单独补光'
const light={light_source:'北窗天光',color_temperature:'冷光5200K',lighting_contrast:'中反差',light_quality:'柔光',shadow_detail:technical}
const first={shot_id:'A',...light},next={...light,shot_id:'B',lighting_change:'无；与同场前镜保持光线方向、冷暖与质感一致'}
const cameraMap=(last=next)=>firstCameras(shots,[first,last])
const prefix='排练室无人空镜，不出现人物、活动道具及其投影。北窗天光，冷光5200K，中反差，柔光；'
const suffix='空镜不画人物或活动道具。'
const image={prompt:prefix+technical.replace('；','，')+'。'+suffix,prompt_en:'Empty room, no people, movable props, or their cast shadows. Cool 5200K soft light, medium contrast.'}
const detail=technical+'。空镜不出现人物或活动道具的投影；该阴影表现作为后续人物入画条件。'
const scene={scene_id:'L1',...light,shadow_detail:detail,lighting_purpose:'阅读工作台的轮廓',lighting_variants:[],image_prompts:image}
const review=(row,check,extra={})=>reviewCrewBatch({
  role:ROLES.find(r=>r.id==='08'),selection:{provider:'fixture',model:'fixture'},source:'两镜采用同一灯位',
  autoDraft:true,batch:shots,sceneCameras:cameraMap(),draft:{status:'REVIEW',scenes:[row]},
  bridge:{stageReview:true,completeJson:q=>check(JSON.parse(q.prompt))},...extra})
const pass={decision:'pass',issues:[],patches:[]}

test('同场环境光连续稳定不应造出必填变体，08复核只清理空行和完全重复行',async()=>{
  const rows=[...shots,{scene_id:'L1',shot_id:'C'}]
  const cameras=['无；同场午后环境光保持稳定','无；承接前镜午后环境光方向与质感','无；同场环境光连续稳定']
    .map((lighting_change,i)=>({...light,shot_id:rows[i].shot_id,lighting_change}))
  const map=firstCameras(rows,cameras)
  assert.deepEqual(map.get('L1').continuations,['B','C'])
  assert.deepEqual(map.get('L1').variants,[])
  const base={...scene,shadow_detail:technical,image_prompts:{...image,prompt:prefix+technical+'。'+suffix}}
  assert.deepEqual(sceneDraft([base],map,true),[base])
  const extra={...base,lighting_variants:[{shot_id:'C'},{shot_id:'B',...base.image_prompts}]}
  const result=await review(extra,({draft,errors})=>{
    assert.deepEqual(errors,[])
    assert.deepEqual(draft.scenes[0].lighting_variants,[])
    return pass
  },{batch:rows,sceneCameras:map})
  assert.deepEqual(result.report.sceneLightRepairs,[{index:0,field:'lighting_variants'}])
  assert.equal(result.report.attempts,1)
  assert.deepEqual(sceneDraft([{...extra,locked:true}],map,true)[0].lighting_variants,extra.lighting_variants)
  const unique=[{shot_id:'C',prompt:'独有的空镜描述',prompt_en:'A different plate'}]
  assert.deepEqual(sceneDraft([{...base,lighting_variants:unique}],map,true)[0].lighting_variants,unique)
})

test('环境光稳定不免除真实换光、补光开启和前后色温冲突检查',()=>{
  const note='无；同场环境光连续稳定'
  for(const lighting_change of [note,'无；同场午后环境光保持稳定。']){
    const changed={...next,lighting_change,color_temperature:'冷光6100K'}
    assert.match(lightContinuity(shots,[first,changed])[0].message,/color_temperature/)
    assert.deepEqual(cameraMap(changed).get('L1').variants,[changed])
  }
  for(const lighting_change of [note+'，壁灯亮起',note+'；增加补光','午后环境光转为夜间环境光后保持稳定']){
    const changed={...next,lighting_change}
    assert.deepEqual(cameraMap(changed).get('L1').variants,[changed],lighting_change)
    assert.deepEqual(sceneDraft([scene],cameraMap(changed),true)[0].lighting_variants,[{shot_id:'B'}])
  }
})

test('场景复核前用已登记的空镜限制补全同一条摄影原句，保留英文和原始输入',async()=>{
 const original=structuredClone(scene)
 assert.deepEqual(sceneLightErrors(scene,first),['场景图中文提示词遗漏 shadow_detail'])
 const result=await review(scene,({draft,errors})=>{
   assert.deepEqual(errors,[])
   assert.deepEqual(draft.scenes[0].image_prompts,{...image,prompt:prefix+detail+suffix})
   return pass
 })
 assert.deepEqual(result.report.sceneLightRepairs,[{index:0,field:'shadow_detail'}])
 assert.equal(result.report.attempts,1)
 assert.equal(result.report.checked,true)
 assert.deepEqual(scene,original)
 assert.deepEqual(sceneDraft(result.draft.scenes,cameraMap(),true),result.draft.scenes)
})

test('不改动未核准的改写、歧义、白底、英文冲突或锁定字段',()=>{
 for(const row of [
   {...scene,locked:true},{...scene,status:'APPROVED'},{...scene,background_mode:'white'},
   {...scene,field_decisions:{image_prompts:{action:'lock'}}},
   {...scene,shadow_detail:detail.replace('浅影','硬影')},
   {...scene,shadow_detail:detail+'但增加一组灯光。'},
   {...scene,image_prompts:{...image,prompt:image.prompt.replace('无单独补光','有强补光')}},
   {...scene,image_prompts:{...image,prompt:image.prompt+technical+'。'}},
   {...scene,image_prompts:{...image,prompt_en:image.prompt_en.replace('5200K','3000K')}},
   {...scene,image_prompts:{...image,prompt_en:'5200K soft light, medium contrast'}}
 ]){
   assert.deepEqual(sceneDraft([row],cameraMap(),true),[row])
 }
 assert.deepEqual(sceneDraft([scene],new Map(),true),[scene])
 assert.deepEqual(sceneDraft([scene],cameraMap()),[scene])
})

test('仅去掉明确同光的空行与中英逐字重复行，不丢失其他变体和来源信息',()=>{
 const duplicate={shot_id:'B',...image}
 const variants=[{...duplicate,prompt_en:'Table changes to 3800K hard light, high contrast.'},
  {...duplicate,time_weather:'清晨'}, {...duplicate,shot_id:'other'}, {...duplicate,prompt:'不同的陈设'}]
 const row={...scene,lighting_variants:[duplicate,...variants,{shot_id:'B'}]}
 const map=cameraMap()
 const [candidate]=sceneDraft([row],map,true)
 assert.deepEqual(candidate.lighting_variants,variants)
 assert.ok(sceneLightErrors(candidate,map.get('L1')).some(m=>m.includes('lighting_variants B')))
 assert.equal(row.lighting_variants.length,6)
 assert.deepEqual(sceneDraft([row],map)[0].lighting_variants,row.lighting_variants)
})

test('同场延续与实际换光分开处理，换光仍要求完整中英文空镜',()=>{
 const changed={...next,color_temperature:'3200K'}
 const motivated={...next,lighting_change:next.lighting_change+'，但按亮台灯'}
 for(const b of [changed,motivated]){
  const map=cameraMap(b)
  const [raw]=sceneDraft([scene],map,true)
  assert.deepEqual(raw.lighting_variants,[{shot_id:'B'}])
  assert.match(sceneLightErrors(raw,map.get('L1')).join(),/lighting_variants 缺 B/u)
 }
 assert.match(lightContinuity(shots,[first,changed])[0].message,/color_temperature/u)
 assert.deepEqual(cameraMap().get('L1').variants,[])
})

test('不可缩短已登记阴影来迁就缩写，复核员仍能指出真实冲突',async()=>{
 const calls=[]
 const r=await review(scene,req=>{
   calls.push(req)
   if(calls.length===1)return {decision:'repair',issues:['缩短原词'],patches:[{path:['scenes',0,'shadow_detail'],value:technical,basis:'format'}]}
   assert.match(req.feedback.join(),/超出可改范围/u)
   return pass
 })
 assert.equal(calls.length,2)
 assert.equal(r.draft.scenes[0].shadow_detail,detail)
 const conflict={...scene,image_prompts:{...image,prompt_en:image.prompt_en.replace('5200K','3000K')}}
 await assert.rejects(review(conflict,()=>pass),{code:'STAGE_REVIEW_BLOCKED'})
})

test('光质延续和反打造成的画面明暗不触发换光，灯具实际改变仍需交变体',()=>{
 for(const lighting_change of ['光质延续','无；同场冬日傍晚光线保持连续','光质延续，但反打后画面变暗，灯位不变','保持光源方向，因构图画面稍亮','反打画面略暗，未换光']){
   assert.deepEqual(cameraMap({...next,lighting_change}).get('L1').variants,[],lighting_change)
   assert.ok(lightContinuity(shots,[first,{...next,lighting_change,light_quality:'硬光'}]).length)
 }
 for(const lighting_change of ['光质延续，但灯具变暗','维持原光，反打后画面变暗，新增一盏灯','未换光，但按亮台灯']){
   assert.equal(cameraMap({...next,lighting_change}).get('L1').variants.length,1,lighting_change)
 }
 for(const lighting_change of [undefined,null,22,{},['保持光质']]){
   const map=cameraMap({...next,lighting_change})
   const row={...scene,lighting_variants:[{shot_id:'B'}]}
   assert.equal(sceneDraft([row],map,true)[0].lighting_variants.length,1)
   assert.ok(lightContinuity(shots,[first,{...next,lighting_change,light_quality:'硬光'}]).length)
 }
 for(const shadow_detail of [null,42,{},[]])assert.deepEqual(sceneDraft([{...scene,shadow_detail}],cameraMap(),true)[0].image_prompts,image)
 assert.deepEqual(sceneDraft([null],cameraMap(),true),[null])
})

test('a cut to a detail with the same key and warmth is a continuation, not a new lighting plate',()=>{
 const lighting_change='无；同场切至汤碗特写，不改变固定地标所示的主光方向或暖色调。'
 assert.deepEqual(cameraMap({...next,lighting_change}).get('L1').variants,[])
 assert.equal(cameraMap({...next,lighting_change,light_quality:'硬光'}).get('L1').variants.length,1)
 assert.equal(cameraMap({...next,lighting_change:'调亮补光，不改变主光方向。'}).get('L1').variants.length,1)
})

import {translatedLightErrors} from '../src/production/lighting.mjs'
test('an abbreviated approximation inside a Kelvin field does not end that field',()=>{
 const audit=a=>translatedLightErrors('Color temperature: warm white at '+a+'; Contrast: medium contrast; Light quality: soft light.',{...light,color_temperature:'暖白4000K'})
 assert.deepEqual(audit('approx. 4000 K'),[])
 assert.ok(audit('approx. 5000 K').length)
 assert.ok(audit('unknown. Unrelated lamp 4000K').length)
})

test('确认同光且有独立变体描述时，交原岗重建，不发起不可执行的删行补丁',async()=>{
  const row={...scene,lighting_variants:[{shot_id:'B',prompt:'独有空景',prompt_en:'Unique plate'}]}
  let calls=0
  await assert.rejects(review(row,()=>{calls++;return pass}),e=>e.code==='STAGE_REVIEW_BLOCKED' &&
    e.report.repairable && !e.report.checked && e.report.remaining[0].includes('L1 B'))
  assert.equal(calls,0)
  assert.equal(row.lighting_variants.length,1)
})
