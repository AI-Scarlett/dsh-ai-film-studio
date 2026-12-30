import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewStage} from '../src/stage-review.mjs'

const old='刘叔递信。',now='刘叔递过信。'
const issue='character_bios[0].evidence「刘叔递信。」不是本版正文的逐字摘录；正文写作「刘叔递过信。」'
async function check(issues,patch=now){
 let visits=0
 const result=await reviewStage({stage:'story_preview',selection:{provider:'fixture',model:'offline'},
  draft:{body:now,character_bios:[{evidence:old}]},storyEvents:true,proseRecheck:true,repairLimit:4,verifyLastRepair:true,
  bridge:{stageReview:true,completeJson:async req=>{
    if(!visits++)return {decision:'repair',issues,patches:[{path:['character_bios',0,'evidence'],value:patch,basis:'source'}]}
    const {draft,feedback}=JSON.parse(req.prompt)
    assert.equal(draft.character_bios[0].evidence,patch)
    return Promise.reject(new Error('feedback '+JSON.stringify(feedback)))
  }}}).catch(e=>{if(!e.message.startsWith('feedback '))throw e;return JSON.parse(e.message.slice(9))})
 assert.equal(visits,2)
 return result
}
test('已逐字修正的证据只提示按当前小传复验，未自动通过',async()=>{
 const feedback=await check([issue])
 assert.match(feedback.join(),/证据摘录已更新.*当前正文.*行动/u)
 assert.ok(!feedback.includes(issue))
})
test('混合事实问题、引文仍未匹配或旧值并不对应，保留原始退回',async()=>{
 for(const [problem,patch] of [[issue+'但此人没有递信。'],[issue,'刘叔接过信。'],[issue.replace('刘叔递信','他递信')]]){
  const feedback=await check([problem],patch)
  assert.ok(feedback.includes(problem))
 }
 const mixed=[issue,'实际是隔壁邻居递信。']
 const feedback=await check(mixed)
 assert.ok(mixed.every(x=>feedback.includes(x)))
})
