import test from 'node:test'
import assert from 'node:assert/strict'
import {planAssets} from '../src/production/assets.mjs'

const options={vendor:'seedance25@vercel-gateway',modality:'ref_video'}
const source={
  characters:[{id:'d',name:'女儿'},{id:'m',name:'母亲'}],
  scenes:[{id:'l',name:'山村院门'},{id:'i',name:'木屋'}],
  props:[{id:'p',name:'保温提桶',text:'一个陈旧的银灰色铝制提桶，桶盖紧闭。'},
    {id:'b',name:'青花碗与热汤面',text:'两只蓝白青花粗瓷大碗。'},
    {id:'r',name:'手折红纸包与一沓零钱',text:'两双手共同托住一张红纸折好的纸包。'}],
  shots:[{id:'gate',refs:['m','l']},{id:'move',refs:['m','d','l','i']},{id:'hands',refs:['r']}],
}
const door=(doorState,doorEnd)=>({sceneId:'l',layout:'从院外正看，画左活动扇向内开，画右固定',doorState,doorEnd})
const ids=(r,k)=>r.bindings[k].map(a=>a.id)

test('door variants follow supplied physical layout, not a fixed door hand; start only, scoped refs',()=>{
  const r=planAssets(source,[
    {id:'0',refs:['d','l'],action:'女儿敲门',spatial:door('closed','closed')},
    {id:'1',sourceShotId:'gate',action:'母亲看清门外是女儿',spatial:door('closed','ajar')},
    {id:'2',sourceShotId:'move',action:'两人相迎',spatial:door('ajar','open')},
    {id:'3',sourceShotId:'move',action:'进屋',spatial:{sceneId:'i',offscreenIds:['m']}},
    {id:'4',refs:['m','l'],spatial:door('ajar','closed')}
  ],options)
  assert.deepEqual(ids(r,'1'),['m','l'])
  assert.deepEqual(ids(r,'2'),['m','d','l:ajar'])
  assert.deepEqual(ids(r,'3'),['d','i'])
  assert.equal(r.assets.filter(a=>a.usage==='master' && a.views?.length===3).length,7)
  assert.equal(r.assets.length,8)
  const variant=r.assets.find(a=>a.id==='l:ajar')
  assert.match(variant.prompt,/画左活动扇向内开/u)
  assert.equal(variant.parentId,'l');assert.equal(variant.views,undefined)
  assert.deepEqual(variant.clipIds,['2','4'])
  assert.equal(r.timeline[1].states.find(s=>s.id==='l').endState,'窄缝微开')
})

test('preserve bucket, bowl group count and sealed packet through transfer and disclosure',()=>{
  const r=planAssets(source,[
    {id:'a',sourceShotId:'move',action:'女儿拎着铝桶进屋',spatial:{sceneId:'i'}},
    {id:'b',action:'女儿把铝桶提上木桌'},
    {id:'c',action:'女儿掀开桶盖'},
    {id:'d',action:'女儿从铝桶旁端起一只青花碗'},
    {id:'e',action:'母亲掏出折好的红纸包'},
    {id:'f',action:'女儿接过红纸包'},
    {id:'g',sourceShotId:'hands',action:'母亲女儿两双手共同捧着微微打开的红纸包，露出零钱'}
  ],options)
  assert.ok(r.issues.some(i=>i.clipId==='a' && /清单缺少/.test(i.message)))
  assert.ok(!r.issues.some(i=>i.severity==='error'))
  const state=(i,id)=>r.timeline[i].states.find(x=>x.id===id)
  assert.equal(state(0,'p').quantity,1);assert.equal(state(0,'p').holderId,'d')
  assert.equal(state(1,'p').holderId,null)
  assert.equal(state(2,'p').state,'开盖');assert.ok(ids(r,'c').includes('p'))
  assert.ok(ids(r,'d').includes('p:open'));assert.equal(state(3,'b').quantity,2)
  assert.equal(state(4,'r').state,'封合');assert.equal(state(5,'r').holderId,'d')
  assert.equal(state(6,'r').quantity,null)
  assert.doesNotMatch(JSON.stringify(r.bindings.f),/零钱/u)
  assert.deepEqual(ids(r,'g'),['r:open']);assert.match(r.assets.find(a=>a.id==='r:open').prompt,/零钱/u)
})

test('explicit reference mode never substitutes a start frame; reusable group excludes portrait plates',()=>{
  const people=['小红','小张','小白'].map(name=>({id:name,name}))
  const refs=people.map(p=>p.id)
  const r=planAssets({characters:people,props:[{id:'shoe',name:'白鞋'}]},[
    {id:'a',refs,action:'三人围坐'}, {id:'b',refs:refs.slice().reverse(),action:'三人围坐'},
    {id:'c',refs,action:'小红面部特写'}, {id:'d',refs:['小红','shoe'],action:'小红穿上白鞋'}
  ],options)
  assert.equal(r.assets.filter(a=>a.kind==='layout').length,1)
  assert.equal(ids(r,'a').at(-1),ids(r,'b').at(-1))
  assert.deepEqual(ids(r,'c'),refs)
  assert.ok(!r.assets.some(a=>a.kind==='keyframe'))
  assert.deepEqual(ids(r,'d'),['小红','shoe'])
})
