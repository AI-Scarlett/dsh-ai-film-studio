import test from 'node:test'
import assert from 'node:assert/strict'
import {sceneSpaceErrors,layoutText} from '../src/production/scene-space.mjs'

const scarf={place:'身旁空位',item:'灰围巾',structure:'叠放在长椅座面上',forbidden:'不可添加其他物件或附属部件'}
const other={place:'靠窗格',item:'茶壶',structure:'敞口',forbidden:'不可添加盖子'}
const layout={points:{身旁空位:[0,0],靠窗格:[1,0]},slots:[scarf],furniture:[],landmarks:[]}
const cue='固定道具格位：身旁空位：灰围巾，结构：叠放在长椅座面上，禁止项：不可添加其他物件或附属部件'
const check=(prompt,plan=layout)=>sceneSpaceErrors({spatial_topology_locked:{layout:plan},image_prompts:{prompt}},plan)

test('结构与禁止项标签可隔开同一格位的完整登记，不影响原无标签清单',()=>{
  for(const line of [cue,cue.replaceAll('：',': ').replaceAll('，',', '),cue.replace('身旁空位：','身旁空位固定放'),layoutText(layout)])
    assert.deepEqual(check('无人空镜；'+line+'；同场固定机位。'),[])
})
test('缺项、逆序、附加否定、错误内容或跨句拼接均不能借标签通过',()=>{
  for(const bad of [cue.split('，禁止项')[0],cue.replace('结构：叠放在长椅座面上，',''),cue.replace('禁止项：不可','禁止项：不不可'),
    cue.replace('结构：叠放','结构：不叠放'),cue.replace('，禁止项：','；禁止项：'),cue.replace('不可添加','可添加'),
    cue.replace('不可添加','不允许添加'),cue+'，上述禁止项无效',cue.replace('结构：','禁止项：').replace('，禁止项：不可','，结构：不可'),
    cue.replace('灰围巾','红围巾'),cue+'；'+cue.replace('叠放','不叠放')])
    assert.ok(check(bad).length,bad)
})
test('固定格与邻位一一对应，跨物件交换结构或禁止项仍须拦截',()=>{
  const pair={...layout,slots:[{...scarf,adjacent:other.place},other]}
  const row='靠窗格：茶壶，结构：敞口，禁止项：不可添加盖子'
  const good=cue+'，紧邻茶壶；'+row
  assert.deepEqual(check(good,pair),[])
  for(const bad of [cue+'；'+row,good.replace('紧邻茶壶','紧邻水杯'),
    good.replace(scarf.structure,'占位').replace(other.structure,scarf.structure).replace('占位',other.structure),
    good.replace(scarf.forbidden,'占位').replace(other.forbidden,scarf.forbidden).replace('占位',other.forbidden),
    good.replace(scarf.place,other.place)])assert.ok(check(bad,pair).length,bad)
})

test('已否定的禁止项不额外加无，名词类禁止项仍须带否定',()=>{
  for(const forbidden of ['不添加人物或其他物件','不新增人物','不允许堆放','请勿摆放杯子','禁止摆放其他物品','不可穿戴']){
    const plan={...layout,slots:[{...scarf,forbidden}]}
    const text=layoutText(plan)
    assert.ok(text.includes(scarf.structure+'，'+forbidden))
    assert.deepEqual(check(text,plan),[])
    assert.ok(check(text.replace(forbidden,'允许摆放'),plan).length)
  }
  const plan={...layout,slots:[{...scarf,forbidden:'金属拉链'}]}
  assert.match(layoutText(plan),/无金属拉链/u)
})
