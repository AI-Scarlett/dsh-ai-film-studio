import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewStage} from '../src/stage-review.mjs'
const reply='他回答：「读书。」',ask='主人觉得奇怪，问他缘故，',extra='阿宝是他的小名。'
const body=ask+reply+extra
const source={original:'主人怪而问之，生曰：「读书。」宝，生小名也。'}
function run({correct=true,initial=[reply],note='events漏列「主人怪而问之」这一明确行动及其与回答之间的因果。'}={}){
 const prompts=[]
 const repair=value=>({decision:'repair',issues:[note],patches:[{path:['events'],basis:'source',value}]})
 const result=reviewStage({stage:'story_preview',selection:{model:'fixture'},source,draft:{body,events:initial},
   storyEvents:true,proseRecheck:true,repairLimit:4,verifyLastRepair:true,allowPatch:()=>true,
   validate:d=>d.events.includes(extra)?['events[1] 仅解释小名。']:[],
   bridge:{stageReview:true,completeJson:({prompt})=>{
     prompts.push(JSON.parse(prompt))
     if(prompts.length===1)return repair([ask+reply,extra])
     if(prompts.length===2 && correct)return repair([ask+reply])
     return {decision:'pass',issues:[],patches:[]}
   }}})
 return {result,prompts}
}
test('撤回补丁后核对原稿和当前漏项，不能把撤回值当作修复',async()=>{
 const {result,prompts}=run()
 const out=await result
 assert.deepEqual(prompts[1].draft.events,[reply])
 assert.match(prompts[1].errors.join(),/提问.*回答/u)
 assert.equal(prompts[2].errors.length,0)
 assert.deepEqual(out.draft.events,[ask+reply])
 assert.equal(out.report.changes.length,1)
})
test('同一遗漏未修复，空通过不能关闭',async()=>{
 const {result}=run({correct:false})
 await assert.rejects(result,{code:'STAGE_REVIEW_BLOCKED'})
})
test('已覆盖、否定意见、无据引文均不强制采纳',async()=>{
 for(const params of [{initial:[ask+reply]},{note:'并未漏列「主人怪而问之」。'},{note:'events漏列「侍者怪而问之」。'}]){
   const {result,prompts}=run({...params,correct:false})
   const out=await result
   assert.deepEqual(prompts[1].errors,[])
   assert.equal(out.report.changes.length,0)
 }
})
for(const priorError of [false,true])test((priorError?'原稿有误时，':'')+'四段返修仅缺换行时按安全摘录边界分段，仍须交独审',async()=>{
 const events=['先清点。','取出信封。','读完了。','他走了。','门关了。']
 const four=events[0]+'\n'+events[1]+events[2]+'\n'+events[3]+'\n'+events[4]
 const draft={body:events.join('\n').replace('先清点','先整理'),events:[...events],ending:events[4],character_bios:[{evidence:events[2]}]}
 draft.events[0]='先整理。'
 const patches=[{path:['body'],value:four,basis:'source'},{path:['events'],value:events,basis:'source'}]
 let n=0
 const out=await reviewStage({stage:'story_preview',selection:{model:'fixture'},source:{original:four},draft,
   storyEvents:true,proseRecheck:true,repairLimit:4,verifyLastRepair:true,allowPatch:()=>true,
   validate:d=>priorError&&d.body===draft.body?['原稿动作错误']:d.body.split('\n').length===5?[]:['正文须有五个非空自然段，用换行分隔'],
   bridge:{stageReview:true,completeJson:({prompt})=>{
     if(n++===0)return {decision:'repair',issues:['修订动作和摘录'],patches}
     assert.equal(JSON.parse(prompt).draft.body,events.join('\n'))
     return {decision:'pass',issues:[],patches:[]}
   }}})
 assert.equal(n,2)
 assert.equal(out.draft.body,events.join('\n'))
 assert.equal(out.report.changes[0].eventBreak,true)
 assert.equal(patches[0].value,four)
})
