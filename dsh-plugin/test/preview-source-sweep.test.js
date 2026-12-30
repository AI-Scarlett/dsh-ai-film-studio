import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewStage} from '../src/stage-review.mjs'
async function first(options={}){
 let request
 const draft={title:'归来',body:'他回来了。',events:['他回来了。'],character_bios:[{name:'某甲',choice:'他决定回家。'}]}
 await assert.rejects(reviewStage({stage:'story_preview',selection:{provider:'fixture',model:'offline'},
   source:{original:'据说他回来了。'},draft,storyEvents:true,proseRecheck:true,verifyLastRepair:true,repairLimit:4,
   validate:()=>['body 原文保留转述'],allowPatch:()=>false,...options,
   bridge:{stageReview:true,async completeJson(r){request=r;throw Error('capture')}}}),/capture/u)
 return request
}
test('完整预览首轮已有硬错误时同时核对小传事实、正文与摘录',async()=>{
 const r=await first()
 assert.match(r.system,/一次列全.*施动者.*动机.*小传/u)
 assert.deepEqual(JSON.parse(r.prompt).errors,['body 原文保留转述'])
})
test('有专项权限、锁定台词或本地无误时不扩大返修范围',async()=>{
 for(const config of [{storyCastOnly:true},{storyExcerptOnly:true},{validate:()=>[]},{proseRecheck:false},{source:{original:'原文',constraints:{locked:['原话']}}}])
   assert.doesNotMatch((await first(config)).system,/一次列全.*施动者/u)
})
