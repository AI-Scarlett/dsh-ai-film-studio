import test from 'node:test'
import assert from 'node:assert/strict'
import {resolveTransitions,transitionBrief} from '../src/story-transitions.mjs'

const proof={dreamQuote:'梦见',previousQuote:'盒上有红印',wakeQuote:'醒来',quote:'发现红印',observationOnly:true}
const check={id:'T1',...proof,reason:'独立核实所见层次'}
async function trial({first={},second={},gap='醒来后，他去找。',before='发现前的位置原文未交代。',intro='他梦见',ending='后来他发现红印。'}={}){
 const lines=[intro+'盒上有红印。',gap,ending]
 const bible={world_and_assets:{core_props:[{prop_id:'P1',name:'盒子'}]},visual_events:lines.map((source_quote,i)=>({
    event_id:'E'+i,source_quote,description:source_quote,preconditions:{P1:before},end_state:{P1:'盒上有红印'}}))}
 const errors=[{message:'核对',transition:{key:'P1',from:0,to:2}}],calls=[]
 const original=structuredClone(bible)
 const result=await resolveTransitions({request:{},prose:{body:lines.join('')},bible,errors,round:1,report:()=>{},repairLimit:0,
  bridge:{async completeJson(req){
    calls.push(req)
    return {rows:[calls.length===1?{...check,reason:'第一人独有意见',kind:'dream_return',...first}:{...check,status:'PASS',...second}]}
  }}})
 assert.deepEqual(bible,original)
 return {result,errors,calls}
}
test('跨梦醒只核对两次观察，两岗分别提交四处原文，交接不随观察自动成立',async()=>{
 const {result,errors,calls}=await trial()
 assert.equal(errors.length,0)
 assert.equal(result.length,1)
 assert.equal(calls.length,2)
 assert.doesNotMatch(calls[1].prompt,/第一人独有意见|observationOnly|dreamQuote/u)
 assert.match(calls[1].system,/独立.*梦境/u)
 const brief=transitionBrief(result)[0]
 for(const [k,v] of Object.entries(proof)){
   assert.equal(result[0].review[k],v)
   assert.equal(brief[k],v)
 }
 assert.match(brief.scope,/不证明.*交接/u)
})
test('漏证、错引、真实移动、已知前态和独立复核退回均不可签收',async()=>{
 for(const key of ['first','second'])for(const patch of [{dreamQuote:'盒上'},{previousQuote:'醒来'},{wakeQuote:'去找'},{quote:'醒来'},{observationOnly:false},{dreamQuote:''}]){
   const out=await trial({[key]:patch})
   assert.equal(out.result.length,0)
   assert.equal(out.errors.length,1)
 }
 for(const input of [{gap:'醒来后有人搬走了盒子。'},{before:'阿甲持有，位置原文未交代。'},{intro:'书名《梦见》写着'},{second:{status:'FAIL'}},{first:{kind:'conflict'}}]){
   assert.equal((await trial(input)).result.length,0)
 }
})

test('入睡引文可含句首时间，不能移用前一场梦的证据',async()=>{
 const both={dreamQuote:'其夕熟寐'}
 const input={intro:'此前夜梦。其夕熟寐，',first:both,second:both}
 assert.equal((await trial(input)).result.length,1)
 assert.equal((await trial({...input,first:{dreamQuote:'此前夜梦'}})).result.length,0)
})
