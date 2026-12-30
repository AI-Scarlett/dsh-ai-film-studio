import test from 'node:test'
import assert from 'node:assert/strict'
import {resolveTransitions} from '../src/story-transitions.mjs'
test('观察项隔离提取描述，其他物件、状态、原文和完整审计记录保持不变',async()=>{
 const quotes=['阿宁把信封和铜锁放在窗台。','后来阿梅从门外看见信封，又拿起铜锁。']
 const bible={world_and_assets:{core_props:[{prop_id:'P1',name:'信封'},{prop_id:'P2',name:'铜锁'}]},
  visual_events:quotes.map((source_quote,i)=>({source_quote,event_id:'V'+(i+1),description:'未证实的提取描述'+i,preconditions:{P1:'当前地点未载',P2:'铜锁在桌上'},end_state:{P1:'信封在窗台',P2:'铜锁在窗台'}}))}
 const errors=['P1','P2'].map(key=>({field:'visual_events.1.preconditions',message:'冲突',transition:{key,from:0,to:1}}))
 const initial=structuredClone(bible)
 let count=0
 const result=await resolveTransitions({request:{},prose:{body:quotes.join('')},bible,errors,report:()=>{},repairLimit:1,round:1,
  bridge:{async completeJson(r){
   count++
   const p=JSON.parse(r.prompt)
   const [s,other]=p.changes||p.proposed
   assert.deepEqual(p.sightingIds,['T1'])
   assert.equal(s.previous.description,undefined)
   assert.equal(s.current.description,undefined)
   assert.match(r.system,/本次人物位置、本次物件位置/u)
   assert.equal(s.current.before,'当前地点未载')
   assert.equal(s.current.quote,quotes[1])
   if(other)assert.equal(other.current.description,'未证实的提取描述1')
   return {rows:[{id:'T1',quote:quotes[1],reason:'前后时间推进，观察地点未证明物件移动',...(count===1?{kind:'elapsed'}:{status:'PASS'})},
    ...(count===1?[{id:'T2',kind:'conflict',quote:quotes[0],reason:'实际位置没有交代'}]:[])]}
  }}})
 assert.deepEqual(bible,initial)
 assert.equal(count,2)
 assert.deepEqual(errors.map(e=>e.transition.key),['P2'])
 assert.equal(result[0].current.description,'未证实的提取描述1')
})
