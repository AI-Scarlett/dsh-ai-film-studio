import test from 'node:test'
import assert from 'node:assert/strict'
import {resolveTransitions} from '../src/story-transitions.mjs'

function fixture(){
 const quotes=['他已经登上小船。','他还在岸边，无法登船。']
 const prose={body:quotes.join('')}
 const bible={world_and_assets:{core_props:[{prop_id:'P1',name:'小船'}]},visual_events:quotes.map((q,i)=>({
   event_id:'V'+i,source_quote:q,description:q,preconditions:{P1:i?'在岸边':'系岸'},end_state:{P1:i?'无法登船':'已登船'}
 }))}
 const conflicts=new Map(),verified=new Map()
 async function run(round,{cite=quotes[1],newQuote=cite,reason='前次已经登船，本次又无法登船。',kind='elapsed',close=newQuote}={}){
  const errors=[{message:'状态未定',transition:{from:0,to:1,key:'P1'}}]
  const bridge={async completeJson(r){
   const p=JSON.parse(r.prompt)
   if(p.changes)return {rows:[{id:'T1',kind:round===1?'conflict':kind,quote:round===1?cite:newQuote,reason}]}
   return {rows:[{id:'T1',status:'PASS',quote:close,reason:'有时间顺序'}]}
  }}
  const accepted=await resolveTransitions({bridge,prose,request:{},bible,round,errors,report:()=>{},conflicts,verified})
  return {accepted,errors}
 }
 return {run,bible,verified,prose,quotes}
}
test('原文、两端状态和双方引文未变时，时间推移不能直接消除前轮明示冲突',async()=>{
 const {run,bible,verified}=fixture()
 const a=await run(1)
 bible.visual_events[1].preconditions.P2='其他物件已修改'
 const b=await run(2)
 assert.equal(b.accepted.length,0)
 assert.equal(verified.size,0)
 assert.deepEqual(b.errors[0].evidence,a.errors[0].evidence)
 assert.match(b.errors[0].message,/同一引文/u)
})
test('正文或两端实质变更、新证据、无效引文和另一种判断不沿用旧冲突',async()=>{
 for(const mode of ['text','state','quote','review','bad','kind']){
  const {run,bible,prose,quotes}=fixture()
  await run(1,mode==='bad'?{cite:'并不存在的句子'}:{})
  if(mode==='text')prose.body=quotes.join('他下船。')
  if(mode==='state')bible.visual_events[0].end_state.P1='准备登船'
  const b=await run(2,mode==='quote'?{newQuote:quotes[0]}:mode==='review'?{close:quotes[0]}:mode==='kind'?{kind:'flashback'}:{})
  assert.equal(b.accepted.length,1,mode)
  assert.deepEqual(b.errors,[])
 }
})
