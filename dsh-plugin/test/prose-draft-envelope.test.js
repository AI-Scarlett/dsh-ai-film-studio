import {test} from 'node:test'
import assert from 'node:assert/strict'
import {reviewStage} from '../src/stage-review.mjs'
const draft={body:'他带走了两封信。',events:['两封信'],character_bios:[{evidence:'两封信'}]}
const edit=(path,value)=>({path,value,basis:'source'})
const body=edit(['draft','body'],'他带走了三封信。')
const events=edit(['draft','events'],['三封信'])
const bio=edit(['draft','character_bios',0,'evidence'],'三封信')
async function review(patches,options={}){
 const prompts=[]
 const original=structuredClone(patches)
 await assert.rejects(reviewStage({stage:'story_preview',storyEvents:true,proseRecheck:true,
  verifyLastRepair:true,repairLimit:4,selection:{provider:'fixture',model:'test'},draft,
  validate:d=>d.body.includes(d.character_bios[0].evidence)?[]:['character_bios[0] evidence 须逐字摘录本版正文连续2至120字'],
  allowPatch:path=>['body','character_bios'].includes(path[0]),
  bridge:{stageReview:true,completeJson:async r=>{
   prompts.push(JSON.parse(r.prompt))
   if(prompts.length===1)return {decision:'repair',issues:['核实信件数量'],patches}
   throw Error('stop at second')
  }},...options}),/stop at second/u)
 assert.deepEqual(patches,original)
 return prompts[1].draft
}
test('同一组草稿相对路径可统一去掉一层 draft，修改后仍重新审查',async()=>{
 const data=await review([body,events,bio])
 assert.deepEqual(data,{body:body.value,events:events.value,character_bios:[{evidence:bio.value}]})
})
test('混用路径、错层级、权限、数组冲突与失配引文一律整批退回',async()=>{
 for(const other of [edit(['events'],['三封信']),edit(['draft','body',0],'三封信'),edit(['draft','draft','body'],'三封信'),
   edit(['draft','events',0],'信件'),edit(['draft','price'],'三'),{...bio,basis:'other'}]){
   assert.deepEqual(await review([body,events,bio,other]),draft)
 }
 for(const options of [{storyCastOnly:true},{storyExcerptOnly:true},{allowPatch:()=>false},{proseRecheck:false}])
  assert.deepEqual(await review([body,events,bio],options),draft)
 assert.deepEqual(await review([body,events]),draft)
})
