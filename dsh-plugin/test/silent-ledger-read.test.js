import assert from 'node:assert/strict'
import {test} from 'node:test'
import {jointRead} from '../src/production/joint-reader.mjs'
import {parseSource} from '../src/production/source.mjs'
import {timedEvidence} from '../src/production/ledger-evidence.mjs'

const text='16:9。傍晚的阳台，花匠朱婆婆戴着草帽。\n1 0-8 朱婆婆提起花洒。\n2 8-16 朱婆婆把花洒放下。'
const first={cast:['朱婆婆'],evidence:[2],turns:[],shots:[],summary:'浇花'}
const shots=[2,3].map(line=>({line,visible:['朱婆婆'],scene:'阳台'}))
test('missing silent shot rows are re-read once, not accepted as an empty cast',async()=>{
 for(const mode of ['recovered','partial','empty']){
  let count=0
  const bridge={async completeJson({system}){
   assert.match(system,/即使完全无对白/u)
   if(!count++)return first
   return {shots:mode==='recovered'?shots:mode==='partial'?shots.slice(0,1):[]}
  }}
  const r=await jointRead({text,source:parseSource(text),bridge})
  assert.equal(count,2)
  assert.equal(r.ok,mode==='recovered')
  if(!r.ok){assert.equal(r.corrections.length,0);continue}
  const d=parseSource(text,{},r.corrections)
  assert.deepEqual(d.characters.map(c=>c.name),['朱婆婆'])
  assert.deepEqual(d.events.map(e=>e.ledgerCast),[['C001'],['C001']])
 }
})
test('现场人物与录像并列时只绑定有现场动作的真人，画中人不推定入画',()=>{
 const script='16:9。清晨的出租屋床边，护士芮芮穿睡衣。\n1 0-8 芮芮按掉闹钟。屏幕上开始播放录像。\n2 8-16 屏幕里的芮芮抬手，床上的芮芮转脸。\n3 16-24 录像里的芮芮转身。'
 const shots=[2,3,4].map(line=>({line,visible:['芮芮'],depicted:['芮芮'],scene:'出租屋床边'}))
 const doc=parseSource(script,{},timedEvidence(parseSource(script),shots))
 assert.deepEqual(doc.events.map(e=>e.ledgerCast),[['C001'],['C001'],[]])
 assert.equal(doc.characters.length,1)
})
