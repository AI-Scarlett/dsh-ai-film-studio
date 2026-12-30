import test from 'node:test'
import assert from 'node:assert/strict'
import {parseSource} from '../src/production/source.mjs'
import {planProduction} from '../src/production/plan.mjs'

function story(action,choice='旧零钱（或 3 枚一元硬币）',extra=''){
  return [
    '### 一、核心角色设定',
    '1. **陈阿姨（售票员）**',
    '- **外表**：戴着红帽，手里拿着**木柄纸伞**。',
    '2. **小宋（乘客）**',
    '- **外表**：蓝外套，手中是**'+choice+'**。'+extra,
    '### 完整分场剧本',
    '#### 第一场：站台',
    '场景：外景｜车站',
    '时长：约 16 秒',
    action,
    '小宋：“能补票吗？”',
    '2. [中景] 陈阿姨合上纸伞，点点头。',
    '陈阿姨：“请上车。”',
  ].join('\n')
}

test('a counted alternative corroborated by the action is registered before reference planning, in the visible shot only',async()=>{
  const text=story('1. **[特写/正面]** 小宋摊开手，掌心躺着 **三枚发亮的 1 元硬币**。')
  const options={vendor:'minimax-h3@api',modality:'ref_video',referenceStyle:'native'}
  const plan=await planProduction({text,options})
  const [umbrella,coins]=plan.source.props
  assert.equal(umbrella.name,'木柄纸伞')
  assert.deepEqual(coins,{id:'P002',name:'一元硬币',text:'3枚一元硬币',quantity:3,unit:'枚',aliases:['一元硬币','硬币'],line:5})
  assert.equal(plan.clips.length,2)
  assert.deepEqual(plan.clips[0].referenceList.map(r=>r.id),['L001','C001','P002'])
  assert.equal(plan.clips[0].referenceList.at(-1).slot,'<Picture 3>')
  assert.ok(plan.clips[0].visualState.some(p=>p.id==='P002' && p.quantity===3 && p.visible))
  assert.ok(!plan.clips[1].referenceList.some(r=>r.id==='P002'))
  assert.ok(!plan.issues.some(i=>i.severity==='error'))
})

test('unambiguous counted alternatives can appear before or inside the parentheses',()=>{
  for(const label of ['纪念册(或 2 张旧车票)','两张旧车票（或纪念册）']){
    const doc=parseSource(story('1. [近景] 小宋拿出两张旧车票。',label))
    assert.deepEqual(doc.props.map(r=>[r.name,r.quantity]),[['木柄纸伞',undefined],['旧车票',2]])
  }
})

test('no registration from dialogue, unconfirmed alternatives, ambiguous assets, quantity or denomination changes',()=>{
  for(const action of [
    '小宋：“掌心有三枚一元硬币。”',
    '1. [特写] 小宋读到「手中有三枚一元硬币」。',
    '1. [画外] 小宋拿出三枚一元硬币。',
    '1. [特写] 小宋没有拿出三枚一元硬币。',
    '1. [特写] 小宋准备拿出三枚一元硬币。',
    '1. [特写] 小宋拿出零钱或三枚一元硬币。',
    '1. [特写] 小宋拿出三枚一元硬币。手中还有零钱。',
    '1. [特写] 小宋拿出两枚一元硬币。',
    '1. [特写] 小宋拿出三枚五角硬币。',
    '1. [特写] 小宋拿出三张一元硬币。',
    '1. [特写] 小宋拿出三枚一元硬币。手中还有一枚五角硬币。',
    '1. [特写] 小宋拿出三枚一元硬币的照片。',
    '1. [特写] 小宋手里有一元硬币。',
  ]){
    assert.deepEqual(parseSource(story(action)).props.map(r=>r.name),['木柄纸伞'],action)
  }
  const collision=story('1. [特写] 小宋拿出三枚一元硬币。',undefined,'另有**车票（或两枚一元硬币）**。')
  assert.deepEqual(parseSource(collision).props.map(r=>r.name),['木柄纸伞'])
})
