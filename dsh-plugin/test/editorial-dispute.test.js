import test from 'node:test'
import assert from 'node:assert/strict'
import {editorialFixes} from '../src/production/editorial-dispute.mjs'

const quote='阿宁从画外递入布兔，老人接稳。'
function state(){
  const claim={severity:'B',location:'E002',problem:'据此不能认定安安的手已经入画。',evidence:quote,
    suggestion:'保留原有动作，不补写入画。',original_content_raw:quote,original_content:quote,citation_sources:[{scene:'E002',quote}]}
  return {trace:[],unattended:{enabled:true},selection:{model:'offline'},outputs:{
    '01':{version:1,data:{scene_blocks:[{scene_block_id:'E002',action_and_dialogue:[{content:quote}]}]}},
    '02':{version:2,stage_reviewed:true,data:{issues:[claim]}}}}
}
test('an explicit no-change recommendation requires matching independent evidence, stored only for this exact version',async()=>{
 const s=state()
 let calls=0,saved=0
 const check=()=>editorialFixes(s,{stageReview:true,completeJson:async()=>{
   calls++
   return {decision:'preserve',reason:'交接在画外，原文没有支持额外的入画要求。',quotes:[quote]}
 }},null,()=>saved++)
 assert.deepEqual(await check(),[])
 assert.deepEqual(await check(),[])
 assert.equal(calls,1)
 assert.equal(saved,1)
 assert.equal(s.outputs['02'].data.issues[0].severity,'B')
 s.outputs['01'].version++
 await check()
 assert.equal(calls,2)
})
test('disagreement, bad quotes, partial corrections and a missing prior review cannot suppress a grounded repair',async()=>{
 for(const change of [{quotes:['错字']},{decision:'repair'},{reason:''}]){
  const s=state()
  const out=await editorialFixes(s,{stageReview:true,completeJson:async()=>({decision:'preserve',quotes:[quote],reason:'交接在画外，原文没有支持额外的入画要求。',...change})},null,()=>{})
  assert.equal(out.length,1)
 }
 const s=state(),r=s.outputs['02']
 r.stage_reviewed=false
 const bridge={stageReview:true,completeJson:()=>assert.fail()}
 assert.equal((await editorialFixes(s,bridge)).length,1)
 r.stage_reviewed=true
 r.data.issues[0].suggestion='补入既有服装。'
 assert.equal((await editorialFixes(s,bridge)).length,1)
})
