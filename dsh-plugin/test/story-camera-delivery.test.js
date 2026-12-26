import test from 'node:test'
import assert from 'node:assert/strict'
import {precheckStoryBible} from '../../.dsh/skills/story-developer/pre-check.mjs'
import {shortYearHint} from '../src/production/story-acts.mjs'
import {validateStoryBible} from '../src/story-development.mjs'
import {precheckDelivery} from '../src/production/delivery-precheck.mjs'

function storyResults(body,exact_era='2026年冬'){
  const input={world_and_assets:{core_scenes:[{}],core_props:[{}]},era_env_lock:{exact_era},
    five_act_narrative:{acts:Array.from({length:5},()=>({body}))}}
  const a=precheckStoryBible(input).failures.map(f=>f.rule)
  const b=validateStoryBible(input).errors.map(e=>e.code)
  assert.equal(a.includes('SHOT_VOCAB'),b.includes('BOUNDARY'),body)
  assert.equal(a.includes('VAGUE_ERA'),b.includes('VAGUE_ERA'),exact_era)
  return a
}
test('objects and quoted speech cannot trip the camera rule, outside directions still count',()=>{
  for(const text of ['全景落地窗外下起雨。','她站在全景阳台上。','擦净全景天窗。','推开全景玻璃窗。',
    '甲说：“不要拉镜头。”','她答「中景也好」。','『别跟拍我。』','她说：“有人喊「拉镜头」。”','他问："为什么要拉镜头？"'])
    assert.ok(!storyResults(text).includes('SHOT_VOCAB'),text)
  for(const text of ['拉镜头，带出全景阳台。','“别动。”切至近景。','全景：阳台上有人。','“别动。拉镜头。','全景落地窗外，镜头切到全景。'])
    assert.ok(storyResults(text).includes('SHOT_VOCAB'),text)
})
test('precise historical dates, including early dates, are not vague eras',()=>{
  for(const era of ['古代（唐代755年）','古代 公元前221年冬','古代（公元 9 年）','古代（唐代７５５年）','现代苏州 2026年秋'])
    assert.ok(!storyResults('雪落。',era).includes('VAGUE_ERA'),era)
  for(const era of ['古代唐朝','现代生活3年','当代 2020年代','古代某年','现代12026年','古代（公元0年）','现代 755年'])
    assert.ok(storyResults('雪落。',era).includes('VAGUE_ERA'),era)
})
test('panoramic venues are ordinary nouns and do not mask an adjacent camera instruction',()=>{
  for(const place of ['全景式咖啡厅','全景式咖啡馆','全景声影院','杜比全景声影厅',
    '杜比全景声家庭影院','全景餐厅','全景式餐厅','全景观景台','全景式观景台']){
    const body='她走进'+place+'，轻声说：“别拉镜头。”'
    assert.ok(!storyResults(body).includes('SHOT_VOCAB'),place)
    for(const line of ['全景：'+body,body+'拉镜头。',body+'切至近景。'])
      assert.ok(storyResults(line).includes('SHOT_VOCAB'),line)
  }
  for(const line of ['全景式运镜。','全景式拍摄咖啡厅。','全景，声响传来。','切到全景，咖啡厅亮灯。'])
    assert.ok(storyResults(line).includes('SHOT_VOCAB'),line)
})
test('camera-first moves require the camera subject and stay outside quoted speech',()=>{
  for(const move of ['镜头推至门边','镜头拉远','镜头摇向窗台','镜头移到屋外','镜头缓缓推近',
    '镜头 缓慢地 拉远','镜头向左平移','镜头慢慢摇向她','镜头快速推进']){
    const place='全景式观景台上，'
    assert.ok(storyResults(place+move+'。').includes('SHOT_VOCAB'),move)
    assert.ok(!storyResults(place+'她说：“'+move+'。”').includes('SHOT_VOCAB'),move)
  }
  for(const text of ['他们把椅子移到窗前，缓缓推近桌子。','他擦净镜头，拉远了椅子。','镜头盖移到包里。',
    '镜头上沾了水。','她举起镜头。孩子摇向左边。','擦擦镜头\n移到窗旁。','全景餐厅里，她将窗帘拉开。'])
    assert.ok(!storyResults(text).includes('SHOT_VOCAB'),text)
})
test('named era years are explicit and agree with the standalone correction helper',()=>{
  for(const era of ['古代（建安13年）','古代（贞观12年）','古代（东汉建安十三年）','古代（唐贞观 １２ 年）',
    '古代（康熙元年）','古代（乾隆二十一年）','古代（公元96年）','古代（公元前13年）',
    '古代（公元 前 ９ 年）','古代（西元前12年）','古代（纪元前 2 年）']){
    assert.ok(!storyResults('雪落。',era).includes('VAGUE_ERA'),era)
    assert.equal(shortYearHint(era),'',era)
  }
  for(const era of ['古代（建安）','古代（贞观0年）','古代（建安13年代）','古代（建安第几年）',
    '古代（唐朝12年）','古代（在长安生活13年）','古代（某年，公元前9年）','古代（96年）'])
    assert.ok(storyResults('雪落。',era).includes('VAGUE_ERA'),era)
  assert.equal(shortYearHint('古代（某年，公元前9年）'),'')
  assert.match(shortYearHint('古代（96年）'),/公元96年/u)
})
test('short ancient years need an era prefix and both validators explain the correction',()=>{
  for(const year of ['9','96','９６']){
    const exact_era='古代（'+year+'年）'
    const input={era_env_lock:{exact_era}}
    const pre=precheckStoryBible(input).failures.find(f=>f.rule==='VAGUE_ERA')
    const app=validateStoryBible(input).errors.find(e=>e.code==='VAGUE_ERA')
    for(const msg of [pre?.detail,app?.message]){
      assert.ok(msg.includes('公元'+year.normalize('NFKC')+'年'))
      assert.ok(msg.includes('公元前'+year.normalize('NFKC')+'年'))
      assert.match(msg,/西元/u)
    }
    for(const prefix of ['公元','公元前','西元','西元前'])
      assert.ok(!storyResults('冬雪初落。','古代（'+prefix+year+'年）').includes('VAGUE_ERA'),prefix+year)
  }
  for(const era of ['古代（96年）','古代（公元0年）','古代（96年代）','现代生活3年'])
    assert.ok(storyResults('冬雪初落。',era).includes('VAGUE_ERA'),era)
  assert.doesNotMatch(precheckStoryBible({era_env_lock:{exact_era:'现代'}}).failures.find(f=>f.rule==='VAGUE_ERA').detail,/公元/u)
})
const fields={shot_size:'中景',focal_length:'50mm',aperture:'f/2.8',camera_height:'1.6m',camera_angle:'平视',
  composition:'人物居中',framing_must_include:['杯子'],focus_target:'指尖',depth_of_field:'浅景深',
  lighting:{key_light:'左侧窗光'},color_temperature:'5000K',camera_motion:{primary:'固定'}}
const extra={lighting_contrast:'中反差',light_quality:'柔光',shadow_detail:'墙面补光'}
const photo=r=>precheckDelivery(r,{full:true}).warnings.filter(w=>w.includes('基础摄影'))
const json=camera=>({shots:[{shot_id:'S1'}],shot_camera_specs:[{shot_id:'S1',...extra,...camera}]})
test('test every base field by deleting just that value, not merely checking 12 keys',()=>{
  assert.deepEqual(photo(json(fields)),[])
  for(const key of Object.keys(fields)){
    const msg=photo(json({...fields,[key]:undefined}))
    assert.equal(msg.length,1,key)
    assert.ok(msg[0].startsWith('S1 ') && msg[0].includes(key),msg)
  }
  for(const [key,v] of [['lighting',{}],['camera_motion',{path:'直线'}],['framing_must_include',[]],['focus_target','待定'],['focal_length','0mm'],['aperture','f/0']])
    assert.ok(photo(json({...fields,[key]:v})).join('').includes(key),key)
})
const unit=(id,meta='')=>['### 单元 '+id+'（6 秒）',meta,'\x60\x60\x60text','[0-3s] 关门。[3-6s] 雨停。','\x60\x60\x60'].join('\n')
const md='景别 中景｜焦距 50mm｜光圈 f/2.8｜机高 1.4m｜角度 平视｜构图 人物居中｜必入画 手｜焦点 手｜景深 浅景深｜主光 左窗｜色温 5600K｜运镜 固定'
test('units, independent shot rows and action phases have independent counters',()=>{
  const body=unit('U1',md)+'\n'+unit('U2',md)
  const run=text=>precheckDelivery(text,{full:true})
  const res=run(body)
  assert.deepEqual([res.specChecks.units,res.specChecks.shotRows,res.readback.phases],[2,0,4])
  assert.deepEqual(photo(body),[])
  const doc='#### U1\n- **S01｜0–3s｜开门**\n'+md+'\n- **S02｜3–6s｜转头**\n'+md.replace('焦距 50mm｜','')+'\n'+body
  const mixed=run(doc)
  assert.deepEqual([mixed.specChecks.units,mixed.specChecks.shotRows,mixed.readback.phases],[2,2,4])
  assert.equal(photo(doc).length,1)
  assert.match(photo(doc)[0],/S02 .*focal_length/u)
  assert.equal(mixed.status,'review_required')
  assert.equal(mixed.failures.length,0)
})
const table=['### 单元 U1','| 镜号 | 秒数 | 景别 / 焦距 / 光圈 / 机高 / 角度 | 构图 / 必含 / 对焦 / 景深 | 运镜 | 光向 / 色温 / 反差 / 光质 / 阴影补光 |',
  '| --- | --- | --- | --- | --- | --- |','| S01 | 0–6s | 近景 / 50mm / f/2.8 / 1.2m / 平视 | 她在画左；必含手指；对焦手背；浅景深 | 固定 | 左窗暖光 3200K / 低反差 / 柔光 / 墙面补光 |',unit('U1')].join('\n')
test('combined table parses f/2.8 without shifting columns, with explicit evidence for focus',()=>{
  assert.deepEqual(photo(table),[])
  for(const [v,key] of [['50mm','focal_length'],['f/2.8','aperture'],['1.2m','camera_height'],['平视','camera_angle'],
    ['必含手指；','framing_must_include'],['对焦手背；','focus_target'],['浅景深','depth_of_field'],['左窗暖光 ','lighting']]){
    const msg=photo(table.replace(v,'')).join('')
    assert.ok(msg.includes(key),v+' '+msg)
  }
})
test('a projection can supply composition only when the same shot explicitly positions a subject',()=>{
  const doc=table.replace('她在画左；必含手指；对焦手背','聚焦手背；必含手指')
    .replace('镜号 |','镜号 | 屏幕投影 |').replace('S01 |','S01 | 机位朝北；她居画右偏中，目光望向画左 |')
  assert.deepEqual(photo(doc),[])
  assert.deepEqual(photo(doc.replace('她居画右偏中','画左（手背）露出')),[])
  assert.match(photo(doc.replace('她居画右偏中，','')).join(''),/composition/u)
  assert.match(photo(doc.replace('屏幕投影','旁白')).join(''),/composition/u)
})
test('inline table, empty unit and fenced example cannot invent shot rows or unit specs',()=>{
  const doc=table.replace('### 单元 U1','### 单元 U1（6 秒）').replace('### 单元 U1（6 秒）\n\n\x60','\x60')
  const inspect=text=>precheckDelivery(text,{full:true}).specChecks
  const stats=({units,shotRows,unitSpecs})=>[units,shotRows,unitSpecs]
  assert.deepEqual(stats(inspect(doc)),[1,1,0])
  assert.deepEqual(photo(doc),[])
  assert.deepEqual(stats(inspect(unit('U2'))),[1,0,0])
  assert.match(photo(unit('U2')).join(''),/U2 .*focus_target/u)
  const sample=unit('U1')+'\n## 例子\n\x60\x60\x60json\n{"shot_size":"中景"}\n\x60\x60\x60'
  assert.equal(precheckDelivery(sample).specChecks,undefined)
  assert.deepEqual(stats(inspect(sample)),[1,0,0])
})
test('separate values and dotted labels preserve missing color and camera fields',()=>{
  const input=unit('U1',md.replace('主光 左窗','lighting.key_light: 左窗 4500K').replace('运镜 固定','camera_motion.primary: 固定'))
  assert.deepEqual(photo(input),[])
  assert.match(photo(input.replace('色温 5600K','色温：')).join(''),/color_temperature/u)
  assert.match(photo(input.replace('主光','灯光').replace('固定','待补')).join(''),/camera_motion/u)
})
test('explicit JSON unit specs stay separate from independent shot rows',()=>{
  const unit={unit_id:'U1',camera_spec:{...fields,focus_target:'',...extra}}
  const r=precheckDelivery({units:[unit]},{full:true})
  assert.deepEqual([r.specChecks.units,r.specChecks.shotRows,r.specChecks.unitSpecs],[1,0,1])
  assert.match(r.warnings.join(''),/U1 基础摄影 缺少或无效 focus_target/u)
  const shots=precheckDelivery({...json(fields),units:[unit]},{full:true}).specChecks
  assert.deepEqual([shots.units,shots.shotRows,shots.unitSpecs],[1,1,0])
})
