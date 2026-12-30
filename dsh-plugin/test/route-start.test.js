import test from 'node:test'
import assert from 'node:assert/strict'
import * as transitions from '../src/story-transitions.mjs'

const original='物缘袜而上，渐至股际。'
const quote='那物却沿着袜子往上爬，渐渐到了大腿。'
const bible=()=>({world_and_assets:{characters:[{name:'那物',character_id:'C2'}],core_props:[{prop_id:'P1',name:'袜子'}]},
 visual_events:[{event_id:'V1',source_quote:'梁彦抬脚踩它。',end_state:{C2:'结果未载'},preconditions:{}},
 {event_id:'V2',source_quote:quote,required_characters:['C2'],required_props:['P1'],preconditions:{C2:'在袜子下方，具体起点未载',P1:'穿在身上'},end_state:{C2:'到了大腿'}}]})
test('沿物上爬不能证明起点在物件下方，只退本事件人物起点',()=>{
 const b=bible(),before=structuredClone(b)
 const gaps=transitions.routeStartErrors(original,b)
 assert.deepEqual(gaps.map(e=>e.field),['visual_events.1.preconditions.C2'])
 assert.match(gaps[0].message,/路径.*起点/u)
 assert.deepEqual(b,before)
})
test('明确起点、状态未载、正文未写该路线、引语不强制改写',()=>{
 const b=bible()
 for(const text of ['本在袜子下方。物缘袜而上，渐至股际。','物自袜底缘袜而上。','「物缘袜而上。」','物沿墙爬上。']){
  assert.deepEqual(transitions.routeStartErrors(text,b),[])
 }
 for(const s of ['具体起点未载','是否在袜子下方未明','在袜子下方与否未载','已到大腿']){
  b.visual_events[1].preconditions.C2=s
  assert.deepEqual(transitions.routeStartErrors(original,b),[])
 }
})
test('场记首判及补证明确可选类别，未定义的连续标签不自动改判',async()=>{
 const b=bible(),errors=[{transition:{key:'C2',from:0,to:1},message:'复核'}]
 const calls=[]
 const bridge={completeJson:async r=>{
  calls.push(r)
  return {rows:[{id:'T1',kind:'continuous',quote,reason:'动作紧接发生'}]}
 }}
 const result=await transitions.resolveTransitions({bridge,request:{},prose:{body:'梁彦抬脚踩它。'+quote},bible:b,errors,round:1,repairLimit:4,report(){}})
 assert.equal(calls.length,2)
 for(const r of calls)assert.match(r.system,/kind 只可选.*equivalent.*conflict/u)
 assert.match(JSON.parse(calls[1].prompt).corrections[0].problem,/equivalent.*conflict/u)
 assert.deepEqual(result,[])
 assert.equal(errors.length,1)
})
