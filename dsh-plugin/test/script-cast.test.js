import test from 'node:test'
import assert from 'node:assert/strict'
import {scriptCastGuard} from '../src/production/script-cast.mjs'

const event={event_id:'V9',required_characters:['C2']}
const world={characters:[{character_id:'C1',name:'小周',aliases:['邻居']},{character_id:'C2',name:'小梁'}]}
const action={line:17,text:'路人上前扶起小梁。',dialogueIds:[]}
const guard=(opts={})=>scriptCastGuard({world,events:[event],...opts})
test('事件名册按编号关联，已登记、原稿有据、对白引用和非现场行动不提示',()=>{
 const g=guard()
 assert.deepEqual(g.eventCast,[['V9',['小梁']]])
 for(const s of ['邻居上前扶起小梁。','路人没有上前。','小梁说路人上前。','路人上前的画面留在照片里。','围观者站在河对岸。','路人甲上前。','路人上前街的灯牌亮了。']){
   assert.equal(g.check('V9',{...action,text:s}),undefined,s)
 }
 for(const partial of [{post:true},{dialogueIds:['D3']}]){
   assert.equal(g.check('V9',{...action,...partial}),undefined)
 }
 for(const opts of [{original:'一名路人听见了。'},{story:'路人扶他。'},{events:[{...event,required_actions:['路人扶人']}]}]){
   assert.equal(guard(opts).check('V9',action),undefined)
 }
})
test('新行动者的证据指向当前事件和行，不按角色顺序替换',()=>{
 for(const text of ['路人上前扶起小梁。','  楚人走近小梁。','村民围住驴车。','官兵冲进店里。']){
   assert.match(guard().check('V9',{...action,text}),/^V9 第17行出现未登记动作主体/u)
 }
})
