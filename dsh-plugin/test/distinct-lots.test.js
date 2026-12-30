import test from 'node:test'
import assert from 'node:assert/strict'
import {additionalLots,extractBatches} from '../src/story-extraction.mjs'
const events=['村人挖出一只木箱。','过了一会儿，又得木箱两只。']
test('明示同名物件另有新增数量时按两批识别，复见、转述和不同单位不推断',()=>{
 assert.deepEqual(additionalLots(events),[{first:'V1',additional:'V2',name:'木箱',amount:'两只'}])
 for(const text of ['后来，又见木箱两只。','他说：「又得木箱两只。」','如果又得木箱两只。','又得木箱两件。','又得铜箱两只。','找到了原来那只木箱。'])
  assert.deepEqual(additionalLots([events[0],text]),[])
})
async function run(repair){
 const calls=[]
 const bridge={async completeJson(req){
   const data=JSON.parse(req.prompt)
   calls.push(data)
   if(data.batch)return {visual_events:data.batch.map(({event_id})=>({event_id}))}
   return {project_setup:{logline:'寻宝'},era_env_lock:{},world_and_assets:{
     characters:[{name:'村人',character_id:'C1'}],core_scenes:[{name:'村口',scene_id:'L1'}],
     core_props:(repair && req.repair?['木箱（先前）','木箱（新增）']:['木箱']).map((name,i)=>({name,prop_id:'P'+i}))}}
 }}
 const bible=await extractBatches({bridge,request:{},prose:{body:events.join(''),events},input:{},report(){},faithfulProse:true,repairLimit:1})
 return {calls,bible}
}
test('同名批次共用编号时先修资产表，仍有冲突不派发事件',async()=>{
 const {calls,bible}=await run(true)
 assert.equal(calls.length,3)
 assert.match(calls[1].feedback,/两批/u)
 assert.deepEqual(calls[2].distinct_lots,additionalLots(events))
 assert.equal(bible.world_and_assets.core_props.length,2)
 await assert.rejects(run(false),/两批物件/u)
})
import {resolveTransitions} from '../src/story-transitions.mjs'
import {exitPatchGuide} from '../src/crew/semantic-review.mjs'
test('跨段完整拒绝仅将保留的单换行还原为空行，错字、缺词与通过意见不补证',async()=>{
 const [a,b]=events
 for(const [quote,kind,valid] of [[a+'\n'+b,'conflict',true],[a+b,'conflict',false],[a+'\n'+b.slice(1),'conflict',false],[a+'\n'+b,'equivalent',false]]){
  const errors=[{message:'核对',transition:{key:'C1',from:0,to:1}}]
  const body=a+'\n\n'+b
  const bible={world_and_assets:{characters:[{character_id:'C1',name:'村人'}],core_props:[]},visual_events:events.map((q,i)=>({event_id:'V'+i,source_quote:q,preconditions:{C1:'在场'},end_state:{C1:'挖箱'}}))}
  const receipts=await resolveTransitions({bridge:{completeJson:async()=>({rows:[{id:'T1',kind,quote,reason:'仍然存疑'}]})},request:{},prose:{body},bible,errors,repairLimit:0,round:1,report(){}})
  assert.equal(receipts.length,0)
  assert.equal(errors[0].evidence?.quote,valid?body:undefined)
 }
})
test('导演离场修订须给出动作原文和可单独修改的机位字段',()=>{
 const row={shot_id:'CLIP_004',action:'小李离开院子。',spatial_lock:{view:{},positions:[{}]}}
 assert.match(exitPatchGuide([row],{shots:[row]}),/CLIP_004.*exit_evidence.*view.eye.*view.hfov/u)
 assert.equal(exitPatchGuide([{...row,action:'小李停下。'}],{shots:[row]}),'')
 assert.equal(exitPatchGuide([row],{shots:[]}),'')
})
