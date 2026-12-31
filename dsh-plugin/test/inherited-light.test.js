import test from 'node:test'
import assert from 'node:assert/strict'
import {firstCameras,lightContinuity,sceneDraft,sceneLightErrors,translatedLightErrors} from '../src/production/lighting.mjs'

const shots=['A','B'].map(shot_id=>({shot_id,scene_id:'L'}))
const a={shot_id:'A',lighting:{key_light:'南窗环境光'},color_temperature:'约4300K，中性略暖',
  light_quality:'柔光',lighting_contrast:'中反差',shadow_detail:'椅下有浅影，墙面补光'}
const plans=(lighting_change,changes={})=>[a,{...a,shot_id:'B',lighting_change,...changes}]
const notes=['延续前镜同一舞台主光；掌声持续传上舞台但不触发调光。','无；同场同机位，光线方向、色温和质感承接前镜。','同场同侧连续镜头，维持上一镜日落主光方向、冷暖关系与柔和质感。',
 '无；同场同机位，延续前镜舞台光线，画外掌声不触发调光','无；同场同机位，延续前镜舞台光线，掌声持续不触发调光']

test('a camera preface and subject-first light inheritance do not require a new lighting plate',()=>{
  for(const note of [...notes,'同场同侧，主光方向沿用上一镜。','反差与光质延续前镜。']){
    const map=firstCameras(shots,plans(note,{color_temperature:'约4300K，延续前镜暖色'}))
    assert.deepEqual(map.get('L').variants,[],note)
    assert.deepEqual(map.get('L').continuations,['B'],note)
    assert.equal(sceneDraft([{scene_id:'L'}],map,true)[0].lighting_variants,undefined)
  }
})
test('an inheritance statement cannot mask a real change in light or a missing reason',()=>{
  for(const note of notes)for(const changes of [{color_temperature:'约3800K，中性略暖'},{light_quality:'硬光'},
    {lighting_contrast:'低反差'},{lighting:{key_light:'北窗环境光'}}]){
    const cameras=plans(note,changes)
    assert.equal(firstCameras(shots,cameras).get('L').variants.length,1)
    assert.equal(lightContinuity(shots,cameras).length,1)
  }
  for(const note of ['延续前镜主光，但开灯；掌声持续传上舞台但不触发调光。','延续前镜主光；掌声传来但触发调光，灯光调暗','延续前镜主光；掌声持续触发调光','同场同侧连续镜头，维持上一镜表演节奏。','同场同机位，光线转为暖色后承接前镜。','同场同侧，维持上一镜主光方向但按亮灯具。','同场同机位，光源待确认。']){
    assert.deepEqual(firstCameras(shots,plans(note)).get('L').continuations,[],note)
  }
})

const camera={...a,color_temperature:'日落暖色，环境偏冷'}
function plate(prompt_en,fields={}){
  const scene={...camera,light_source:'窗外日落光',lighting_purpose:'突出木椅',...fields}
  const prompt=[scene.light_source,scene.color_temperature,scene.lighting_contrast,scene.light_quality,scene.shadow_detail].join('。')
  return {...scene,image_prompts:{prompt,prompt_en:prompt_en+'; medium contrast; soft light.'}}
}
test('creative tags do not turn lighting continuity into a relight or excuse a measurable conflict',()=>{
  for(const prefix of ['creative：','Creative: ','创作设定：','摄影设定: ','摄影提案：','布光提案：']){
    const note=prefix+'同场延续前镜人工主光方向、冷暖与质感；无已核实的实景光源可供对照。'
    const map=firstCameras(shots,plans(note))
    assert.deepEqual(map.get('L').continuations,['B'])
    const base=plate('Warm light at 4300K',{scene_id:'L',...a})
    const [plain]=sceneDraft([base],map,true)
    assert.equal(plain.lighting_variants,undefined)
    assert.deepEqual(sceneLightErrors(plain,map.get('L')),[])
    const variant={shot_id:'B',prompt:'不同取景的无人空镜',prompt_en:'Alternative framing'}
    const [redundant]=sceneDraft([{...base,lighting_variants:[variant]}],map,true)
    assert.deepEqual(redundant.lighting_variants,[variant])
    assert.match(sceneLightErrors(redundant,map.get('L')).join(),/同场延续镜/)
    assert.ok(lightContinuity(shots,plans(note,{color_temperature:'约3900K，中性略暖'})).length)
    assert.equal(firstCameras(shots,plans(prefix+'同场延续前镜用光，但亮起壁灯。')).get('L').variants.length,1)
  }
})
test('同场主辅光沿用时不建空变体，改变辅光色温仍需换光证据',()=>{
  const first={...a,color_temperature:'创作设定：窗光约5600K，室内反光约4300K。'}
  const notes=['创作设定：延续前镜窗侧主光方向与冷暖关系，不改变光源方位。','创作设定：沿用前镜光向、色温与反差。',
    '创作设定：沿用前镜光向、色温与反差，不以灯光变化提示认知。']
  for(const lighting_change of notes){
    const next={...first,shot_id:'B',lighting_change,color_temperature:'窗光约5600 K，室内反光约4300开尔文'}
    const map=firstCameras(shots,[first,next])
    assert.deepEqual(map.get('L').continuations,['B'])
    const scene={...plate('5600K window and 4300K ambient fill',{...first,scene_id:'L'}),lighting_variants:[]}
    const [clean]=sceneDraft([scene],map,true)
    assert.deepEqual(clean,scene)
    assert.deepEqual(sceneLightErrors(clean,map.get('L')),[])
    const incomplete={...clean,image_prompts:{...clean.image_prompts,prompt:'空镜，'+first.color_temperature+'中反差，柔光'}}
    assert.deepEqual(sceneLightErrors(incomplete,map.get('L')),['场景图中文提示词遗漏 light_source','场景图中文提示词遗漏 shadow_detail'])
    const changed={...next,color_temperature:next.color_temperature.replace('4300','3900')}
    assert.match(lightContinuity(shots,[first,changed])[0].message,/color_temperature/)
    assert.deepEqual(firstCameras(shots,[first,changed]).get('L').variants,[changed])
    const relit={...changed,lighting_change:'创作设定：入夜后调暗室内补光。'}
    assert.deepEqual(lightContinuity(shots,[first,relit]),[])
    assert.deepEqual(firstCameras(shots,[first,relit]).get('L').variants,[relit])
  }
})
test('when a variant really is required, report the exact missing text and affected language',()=>{
  const c={...a,shot_id:'B',color_temperature:'约3500K，顶灯偏暖'}
  const base=plate('Warm light at 4300K',{scene_id:'L',...a})
  const edited={shot_id:'B',prompt:'约3500K，中反差，柔光',prompt_en:'Warm 3500K, medium contrast, soft light'}
  const check=v=>sceneLightErrors({...base,lighting_variants:[v]},{...a,variants:[c]})
  assert.match(check(edited).join(),/缺 B 中文 prompt.*约3500K，顶灯偏暖/)
  assert.doesNotMatch(check(edited).join(),/prompt_en/)
  const corrected={...edited,prompt:c.color_temperature+'，中反差，柔光'}
  assert.deepEqual(check(corrected),[])
  assert.match(check({...corrected,prompt:corrected.prompt+'，补光约4300K'}).join(),/中文提示词新增.*4300K/)
  assert.match(check({...corrected,prompt_en:'warm 3500K'}).join(),/缺 B 英文 prompt_en/)
})
test('a qualitative sunset does not authorize a new numeric temperature in translated prompts',()=>{
  const en='Warm sunset and cool ambient light'
  assert.deepEqual(sceneLightErrors(plate(en),camera),[])
  for(const k of ['3200 K','3200K','3200 Kelvin']){
    assert.match(sceneLightErrors(plate(en+' at '+k),camera).join(),/未登记的色温 3200K/)
  }
  const audit=desc=>translatedLightErrors('Color temperature: '+desc+'; Contrast: medium contrast; Light quality: soft light.',camera)
  assert.deepEqual(audit(en),[])
  assert.match(audit(en+'; warm key 3200K').join(),/未登记的色温 3200K/)
})
test('an extra lamp is authorized by its own structured field, with both sources still required when declared together',()=>{
  const en='Warm key at 3200 K; cool fill at 5600 Kelvin'
  const scene=plate(en,{color_temperature:'暖色主光3200K',light_source:'窗外冷光5600K'})
  assert.deepEqual(sceneLightErrors(scene,camera),[])
  const both=plate(en,{color_temperature:'暖色主光3200K；冷光补光5600K'})
  assert.deepEqual(sceneLightErrors(both,camera),[])
  assert.match(sceneLightErrors(plate('Warm key 3200K',{color_temperature:both.color_temperature}),camera).join(),/须保留色温/)
  const separate={...camera,color_temperature:'暖色3200K',lighting:{fill_light:'冷光反射5600开尔文'}}
  const audit=text=>translatedLightErrors('Color temperature: '+text+'; Contrast: medium contrast; Light quality: soft light.',separate)
  assert.deepEqual(audit(en),[])
  assert.match(audit(en+'; lamp 2800K').join(),/未登记的色温 2800K/)
})
test('the translated relight may not borrow a number from the opening camera or another variant',()=>{
  const variant={...camera,shot_id:'B'}
  const first={...camera,color_temperature:'暖色主光3200K',variants:[variant]}
  const scene=plate('Warm key at 3200K',{color_temperature:first.color_temperature})
  const check=prompt_en=>sceneLightErrors({...scene,lighting_variants:[{shot_id:'B',prompt:'日落暖色，环境偏冷，中反差，柔光',prompt_en}]},first)
  const en='Warm sunset with cool ambient light; medium contrast; soft light'
  assert.deepEqual(check(en),[])
  assert.match(check(en+' at 3200 K').join(),/lighting_variants B.*3200K/)
  variant.lighting={...variant.lighting,fill_light:'暖色反射3200K'}
  assert.deepEqual(check(en+' at 3200 K'),[])
})

test('按分句识别机位、稳定主光和画外声，不忽略补光或真实变化',()=>{
 const text='同机位、同取景范围承接前镜，舞台主光方向与色温不变；画外掌声持续。'
 const map=(s,change)=>firstCameras(shots,plans(s,change)).get('L')
 assert.deepEqual(map(text).continuations,['B'])
 assert.deepEqual(map('').variants,[])
 assert.deepEqual(map(text,{lighting:{...a.lighting,fill_light:'开启补光'}}).variants.map(v=>v.shot_id),['B'])
 for(const note of [text+'亮度降低。',text.replace('持续','触发调光'),text.replace('不变','变化'),text.replace('色温','亮度')])
   assert.equal(map(note).variants.length,1,note)
})
