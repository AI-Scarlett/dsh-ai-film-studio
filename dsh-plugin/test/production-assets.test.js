import test from 'node:test'
import assert from 'node:assert/strict'
import {planAssets} from '../src/production/assets.mjs'

const h3={vendor:'minimax-h3@api'}
const source={
  characters:[{id:'buyer',name:'阿姨阿芳',aliases:['阿姨']},{id:'child',name:'挖笋小女孩',text:'光着沾满泥土的赤脚'},{id:'vendor',name:'摊主'}],
  scenes:[{id:'shop',name:'商店'}],
  props:[{id:'bag',name:'黄色编织袋与野山笋',text:'净含量50千克，袋内装野山笋'},
    {id:'feet',name:'沾满黄泥的孩童赤脚'}, {id:'cash',name:'三张百元人民币'}, {id:'shoe',name:'白鞋',text:'一双白鞋'}],
  shots:[{id:'group',refs:['vendor','child','buyer','shop','bag','cash']}],
  dialogues:[{id:'d1',characterId:'child',speaker:'阿妹'}]
}
const plan=rows=>planAssets(source,rows.map((row,i)=>({id:`clip${i}`,eventIds:[`event${i}`],...row})),h3)
const state=(result,i,id)=>result.timeline[i].states.find(s=>s.id===id)

test('three-view master assets, details and stable numbered identities',()=>{
  const r=plan([{sourceShotId:'group',action:'小女孩拖着编织袋',dialogueIds:['d1']},{sourceShotId:'group',action:'三人站在商店门前'}])
  assert.deepEqual(r.assets.find(a=>a.id==='shop').views,['front','left','right'])
  assert.deepEqual(r.assets.find(a=>a.id==='bag').views,['front','side','back'])
  assert.deepEqual(r.assets.find(a=>a.id==='child').views,['front','side','back'])
  const detail=r.assets.find(a=>a.id==='feet')
  assert.equal(detail.parentId,'child');assert.equal(detail.kind,'detail');assert.equal(detail.views,undefined)
  assert.deepEqual(r.bindings.clip0.filter(a=>a.subject).map(a=>[a.id,a.subject]),[['vendor',1],['child',2],['buyer',3]])
  assert.ok(r.bindings.clip0[1].aliases.includes('阿妹'))
  assert.deepEqual(r.bindings.clip0.map(a=>a.picture),[1,2,3,4,5,6,7])
  assert.equal(r.assets.filter(a=>a.kind==='layout').length,1)
  assert.equal(r.bindings.clip1.at(-1).kind,'layout')
  assert.equal(source.characters[1].aliases,undefined)
})

test('sealed container conceals contents until physical reveal, neither speech nor references introduce props',()=>{
  const r=plan([{sourceShotId:'group',action:'小女孩拖着编织袋，大叔问：“你打开麻袋了吗？”'},
    {action:'小女孩解开麻袋口的麻绳'},{action:'摊主抱起编织袋'},{action:'阿姨掏出三张百元大钞'}])
  const ref=r.bindings.clip0.find(a=>a.parentId==='bag')
  assert.equal(ref.kind,'variant');assert.doesNotMatch(JSON.stringify(ref),/野山笋/u)
  assert.equal(r.bindings.clip0.some(a=>a.id==='cash'),false)
  assert.equal(state(r,0,'bag').state,'封口');assert.equal(state(r,0,'bag').quantity,null)
  assert.equal(state(r,1,'bag').state,'敞开');assert.equal(state(r,2,'bag').holderId,'vendor')
  assert.match(r.bindings.clip2.find(a=>a.parentId==='bag').name,/敞开/u)
})

test('handoff keeps quantity and records actual receipt, not an offer or refusal',()=>{
  const r=plan([{action:'阿姨掏出三张百元大钞'},{action:'阿姨递钱，小女孩拒绝接过三张纸币'},
    {action:'小女孩接过三张百元人民币'},{action:'特写仅见一张纸币'},{action:'小女孩手持四张百元人民币'}])
  assert.deepEqual(r.timeline.map((_,i)=>state(r,i,'cash').quantity),[3,3,3,3,3])
  assert.equal(state(r,3,'cash').visibleQuantity,1)
  assert.deepEqual(r.timeline.map((_,i)=>state(r,i,'cash').holderId),['buyer','buyer','child','child','child'])
  assert.deepEqual(r.issues.filter(x=>x.severity==='error').map(x=>x.clipId),['clip4'])
})

test('shoe contact selects one keyframe and later shots cannot reuse barefoot evidence',()=>{
  const r=plan([{action:'小女孩赤脚站立'},{action:'小女孩把赤脚套进白鞋，系好鞋带'},
    {action:'小女孩走向桌前',refs:['child','feet']},{action:'小女孩赤脚站在原地'}])
  assert.deepEqual(r.bindings.clip1.map(a=>a.kind),['keyframe'])
  assert.equal(state(r,1,'child').state,'穿鞋');assert.equal(state(r,1,'shoe').quantity,1)
  assert.equal(state(r,1,'shoe').holderId,'child')
  assert.ok(!r.bindings.clip2.some(a=>a.id==='feet'))
  assert.ok(r.issues.some(x=>x.severity==='error' && x.clipId==='clip3'))
})

test('reference limits use a complete composite; unknown or conflicting IDs block',()=>{
  const clip={id:'c',sourceShotId:'group'}
  const compact=planAssets(source,[clip],{vendor:'veo31@gateway'})
  assert.equal(compact.bindings.c.length,1)
  assert.deepEqual(compact.bindings.c[0].componentIds,source.shots[0].refs)
  assert.deepEqual(planAssets(source,[{...clip,modality:'t2v'}],h3).bindings.c,[])
  const invalid=plan([{refs:[{id:'buyer',name:'摊主'},'unknown']}])
  assert.equal(invalid.issues.filter(x=>x.severity==='error').length,2)
})

test('structured quantity and owner changes require evidence and preserve past snapshots',()=>{
  const r=plan([{propStates:[{id:'cash',holder:'buyer'}]},
    {propStates:[{id:'cash',quantity:2,holder:'child',quantity_reason:'取走一张',event_id:'event1'}]},
    {propStates:[{id:'cash',visible_quantity:3,holder:'unknown'}]}])
  assert.equal(state(r,0,'cash').quantity,3);assert.equal(state(r,1,'cash').quantity,2)
  assert.equal(state(r,2,'cash').holderId,'child');assert.equal(r.issues.length,2)
})

test('family-only composition excludes unrelated subject; the same guest can enter later',()=>{
  const characters=['妈妈','爸爸','哥哥','妹妹','路人'].map((name,i)=>({name,id:`c${i}`}))
  const refs=characters.map(c=>c.id)
  const {bindings}=planAssets({characters},[{id:'a',refs,action:'一家四口围坐'},{id:'b',refs,action:'一家四口围坐，路人走来'}],h3)
  assert.equal(bindings.a.at(-1).name,'4人站位合成图')
  assert.equal(bindings.b.at(-1).name,'5人站位合成图')
})

test('unopened contents and mismatched speaker or quantity evidence cannot silently pass',()=>{
  const r=plan([{action:'没有打开麻袋，露出满袋东西',dialogueIds:['d1'],speaker:'阿姨'},
    {action:'小女孩解开麻袋',propStates:[{id:'cash',start_quantity:1},{id:'cash'},{id:'missing'}]}])
  assert.equal(state(r,0,'bag').state,'封口')
  assert.equal(r.issues.filter(x=>x.severity==='error').length,5)
})

test('量词前缀道具的唯一简称能挂回原 ID，同名歧义、对白和明确画外不自动关联',()=>{
  const props=[{id:'P001',name:'最后一枝向日葵'}]
  const clips=[{id:'S1',action:'许晴接稳向日葵'},{id:'S2',action:'她说“向日葵”'},
    {id:'S3',action:'许晴接稳向日葵',spatial:{offscreenIds:['P001']}}]
  const ids=rows=>rows.map(a=>a.id)
  const {bindings}=planAssets({props},clips)
  assert.deepEqual(ids(bindings.S1),['P001'])
  assert.deepEqual(ids(bindings.S2),[])
  assert.deepEqual(ids(bindings.S3),[])
  assert.deepEqual(ids(planAssets({props:[...props,{id:'P002',name:'另一枝向日葵'}]},clips).bindings.S1),[])
  assert.equal(props[0].aliases,undefined)
})
