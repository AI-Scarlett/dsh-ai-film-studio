import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewStage} from '../src/stage-review.mjs'

const issue='第四段提前复述了后面的诗。'
const original='故地重游。先说落日，又写落日。'
const changed='故地重游。写落日。'
const replace=(key,value)=>({path:[key],value,basis:'source'})
const patch=(msg,edits)=>({decision:'repair',issues:[msg],patches:edits})
async function run({first=true}={}){
 const calls=[]
 const answers=[
  patch(issue,[...(first?[replace('body',changed)]:[]),replace('events',['已撤回的拼接句'])]),
  patch('events[0] 缺少开场。',[replace('events',['故地重游。'])]),
  patch('核实原文后修订正文。',[replace('body',changed)])
 ]
 await reviewStage({stage:'story_preview',selection:{provider:'fixture',model:'offline'},
  draft:{body:original,events:['落日。']},storyEvents:true,proseRecheck:true,repairLimit:4,verifyLastRepair:true,
  validate:d=>d.body.includes(d.events[0])?[]:['events[0] 不是连续原句'],
  allowPatch:()=>true,
  bridge:{stageReview:true,completeJson:async req=>{
   const p=JSON.parse(req.prompt)
   calls.push(p)
   assert.ok(!req.system.includes(issue))
   if(!answers.length)throw Error('stop before verdict')
   return answers.shift()
  }}}).catch(e=>{if(!e.message.includes('stop before verdict'))throw e})
 assert.equal(calls.length,4)
 return calls
}
test('正文与事件一起撤回后，单改摘录不能抹去正文争议',async()=>{
 const calls=await run()
 for(const i of [1,2]){
  assert.equal(calls[i].draft.body,original)
  assert.ok(calls[i].feedback.includes(issue))
  assert.match(calls[i].feedback.join(),/原稿.*重新核实/u)
  assert.ok(!JSON.stringify(calls[i]).includes('已撤回的拼接句'))
 }
 assert.ok(!calls[3].feedback.includes(issue))
 assert.equal(calls[3].draft.body,changed)
})
test('单独的事件错误不会成为正文退回依据',async()=>{
 const calls=await run({first:false})
 assert.ok(!calls[2].feedback.includes(issue))
})
