import test from 'node:test'
import assert from 'node:assert/strict'
import {shotTimes,nightLightConflicts,firstCameras,lightContinuity,sceneDraft,sceneLightErrors} from '../src/production/lighting.mjs'

const same=['同场连续，主光仍由南向北，不因靠近而改向','同场连续，只改取景到东南，主光方向与冷暖不变',
  '同场连续，推近不改变主光方向','同场连续，主光不因出句而改变','同场连续，拉宽后主光方向与冷暖不变']
const light={color_temperature:'5600K，日光略暖',lighting_contrast:'中反差',light_quality:'混合光',shadow_detail:'桌下浅影，北侧天光弱反射'}
const key='南侧偏高的日间天光，由南向北照向长桌'
const specs=[null,...same].map((lighting_change,i)=>({...light,shot_id:'C'+i,lighting_change,
  lighting:{key_light:i===5?'南侧偏高的日间天光，由南向北同时照见两桌':i?'南侧偏高的日间天光，由南向北照见桌面':key,fill_light:'北侧天光弱反射'}}))
const shots=specs.map(({shot_id})=>({shot_id,scene_id:'L'}))

test('同场取景与说话没有改变日光方向时，空镜不应自动补出空变体',()=>{
 const copy=structuredClone(specs)
 const map=firstCameras(shots,specs)
 assert.deepEqual(map.get('L').continuations,['C1','C2','C3','C4','C5'])
 assert.deepEqual(map.get('L').variants,[])
 assert.deepEqual(lightContinuity(shots,specs),[])
 const scene={...light,scene_id:'L',light_source:key,lighting_purpose:'显示桌面轮廓',
   image_prompts:{prompt:[key,...Object.values(light)].join('，'),prompt_en:'Empty room, warm 5600K mixed light, medium contrast.'},lighting_variants:[]}
 const [draft]=sceneDraft([scene],map,true)
 assert.deepEqual(draft.lighting_variants,[])
 assert.deepEqual(sceneLightErrors(draft,map.get('L')),[])
 const unique={shot_id:'C3',prompt:'保留原有布景',prompt_en:'Keep the decor.'}
 const empty={shot_id:'C1'}
 for(const [patch,expected] of [[{},[unique]],[{locked:true},[unique,empty]],[{approved:true},[unique,empty]]]){
  const row={...scene,...patch,lighting_variants:[unique,empty]}
  assert.deepEqual(sceneDraft([row],map,true)[0].lighting_variants,expected)
 }
 assert.deepEqual(specs,copy)
})

test('主光保持的完整声明不能掩盖实际的换灯、色温、方向或补光变化',()=>{
 for(const j of [1,2,4,5]){
  const v=specs[j]
  for(const patch of [{color_temperature:'4500K，日光略暖'},{lighting_contrast:'低反差'},{light_quality:'柔光'},
    {lighting:{...v.lighting,key_light:'北侧偏高的日间天光，由北向南照见桌面'}},
    {lighting:{...v.lighting,fill_light:'开启北侧补光灯'}}]){
   const cameras=[specs[0],{...v,...patch}]
   const current=[shots[0],shots[j]]
   assert.equal(firstCameras(current,cameras).get('L').variants.length,1)
   assert.equal(lightContinuity(current,cameras).length,1)
  }
 }
})
test('换光附注、无依据的同场连续和相反的方向声明均不自动消除变体',()=>{
 for(const lighting_change of ['同场连续，拉宽后主光方向与冷暖不变，点亮壁灯','同场连续，主光不因出句而改变；新增侧光',
   '同场连续，只改取景到东南，主光方向与冷暖不变，反差变低','同场连续，拉宽后提高亮度','同场连续，主光仍由北向南，不因靠近而改向']){
   const delivery=firstCameras(shots,[specs[0],{...specs[1],lighting_change}]).get('L')
   assert.equal(delivery.variants.length,1,lighting_change)
   assert.deepEqual(delivery.continuations,[])
 }
})

test('镜头内新灯位或更换光源不可被取景声明消除。场景主档无镜间补光比较义务',()=>{
 const pair=specs.slice(0,2)
 for(const key_light of ['南侧偏高的日间天光，由南向北照见桌面并点亮壁灯',
   '南侧偏高的日间天光，由南向北照向桌面，增设补光','临时灯架，由南向北照见桌面']){
   const changed=[pair[0],{...pair[1],lighting:{...pair[1].lighting,key_light}}]
   assert.equal(firstCameras(shots,changed).get('L').variants.length,1,key_light)
   assert.equal(lightContinuity(shots,changed).length,1,key_light)
 }
 const camera=pair[1]
 const scene={...light,light_source:camera.lighting.key_light,lighting_purpose:'显示桌面轮廓',
   image_prompts:{prompt:[camera.lighting.key_light,...Object.values(light)].join('，'),prompt_en:'Empty room, warm 5600K mixed light, medium contrast.'}}
 assert.deepEqual(sceneLightErrors(scene,camera),[])
})

test('反打和同机位延续不新增换光变体，但真实变温、二次调光仍需独立依据',()=>{
 for(const lighting_change of ['同场切至林秋不构成光源反转，沿用固定日光方向与色温。',
   '同场反打不翻转光源；沿用既定日光方向与色温。','与前镜同机位连续承接，沿用同场既定日光方向与色温。']){
   const variant=patch=>firstCameras(shots.slice(0,2),[specs[0],{...specs[1],lighting_change,...patch}]).get('L')
   assert.deepEqual(variant({}).continuations,['C1'])
   assert.equal(variant({color_temperature:'3200K'}).variants.length,1)
   assert.equal(variant({lighting_change:lighting_change+'点亮灯光。'}).variants.length,1)
 }
})
test('同一场地日夜复用按事件精确匹配，不取相邻场次，不猜跨时段',()=>{
 const rows=[['N'],['D'],['N','D'],[],['X']].map((event_ids,id)=>({scene_id:'L',shot_id:'S'+id,event_ids}))
 const script={scene_blocks:[{scene_id:'L',event_ids:['D'],time_weather:'白天'},{scene_id:'L',event_ids:['N'],time_weather:'冬夜'}]}
 assert.deepEqual([...shotTimes(rows,script)],[['S0','冬夜'],['S1','白天']])
 const c=rows.map(({shot_id})=>({shot_id,lighting:{key_light:'柔和日光从画面左前方照向人物'}}))
 assert.deepEqual(nightLightConflicts(rows,c,script).map(i=>i.id),['S0'])
 assert.deepEqual(nightLightConflicts(rows,c,{scene_blocks:[...script.scene_blocks,script.scene_blocks[1]]}),[])
})
test('夜景主辅光均审核，色温、否定句与人工光不等于白昼',()=>{
 const script={scene_blocks:[{scene_id:'L',time_weather:'2026年12月，冬夜'}]}
 const check=patch=>nightLightConflicts(shots,[{...specs[0],...patch}],script).length
 for(const key_light of ['日光灯','日光色温','日光平衡','模拟日光','人造阳光','无自然日光','夜间暖灯','artificial daylight','daylight-balanced LED'])
   assert.equal(check({lighting:{key_light}}),0,key_light)
 for(const key_light of ['柔和日光','阳光照向人物','无日光灯，窗外阳光直射','soft daylight','日间天光'])
   assert.equal(check({lighting:{key_light},light_source:'暖灯'}),1,key_light)
 assert.equal(check({lighting:{key_light:'灯',fill_light:'窗外阳光'}}),1)
 assert.equal(check({lighting:'柔和日光'}),1)
})
