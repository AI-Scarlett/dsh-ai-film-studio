import {test} from 'node:test'
import assert from 'node:assert/strict'
import {reviewStage} from '../src/stage-review.mjs'
const old='小夏拿起书；',body=old+'读到末页。',edited='小夏拿起书。读到末页。'
const issue='请核实开头叙述。'
const edit=(path,value)=>({path,value,basis:'source'})
async function trial({prior=false,fix=false,evidence=old}={}){
 const calls=[]
 const patches=[edit(['body'],edited)]
 if(fix)patches.push(edit(['character_bios',0,'evidence'],'小夏拿起书。'))
 const draft={body,character_bios:[{name:'小夏',evidence}],events:['读到末页。']}
 await assert.rejects(reviewStage({stage:'story_preview',selection:{provider:'fixture',model:'offline'},
  draft,storyEvents:true,proseRecheck:true,repairLimit:4,verifyLastRepair:true,allowPatch:()=>true,
  validate:d=>[...(prior && d.body===body?['先前的正文问题']:[]),...(d.body.includes(d.character_bios[0].evidence)?[]:['character_bios[0] evidence 须逐字摘录本版正文连续2至120字'])],
  bridge:{stageReview:true,completeJson:async req=>{
    calls.push(JSON.parse(req.prompt))
    if(calls.length===1)return {decision:'repair',issues:[issue],patches}
    throw Error('stop at recheck')
  }}}),/stop at recheck/u)
 return calls[1]
}
test('改正文损坏已匹配小传引文时整批退回，标明当前引文和原争议',async()=>{
 for(const prior of [false,true]){
  const r=await trial({prior})
  assert.equal(r.draft.body,body)
  assert.ok(r.feedback.includes(issue))
  assert.match(r.feedback.join(),/小夏拿起书；.*标点/u)
  assert.ok(!r.feedback.join().includes(edited))
 }
})
test('同步修正小传引文可正常复验，旧稿本身缺证不误判为新损坏',async()=>{
 const valid=await trial({fix:true})
 assert.equal(valid.draft.body,edited)
 assert.equal(valid.draft.character_bios[0].evidence,'小夏拿起书。')
 const oldError=await trial({evidence:'从未出现。'})
 assert.ok(!oldError.feedback.join().includes('已匹配引文'))
})

test('被撤回的提案拼接了两段时明确指出跨段，不复述未核准的字句',async()=>{
 const calls=[],draft={body,character_bios:[{name:'小夏',evidence:old}],events:['读到末页。']}
 await assert.rejects(reviewStage({stage:'story_preview',selection:{provider:'fixture',model:'offline'},
  draft,storyEvents:true,proseRecheck:true,repairLimit:4,verifyLastRepair:true,allowPatch:()=>true,
  validate:d=>d.body.includes(d.character_bios[0].evidence)?[]:['character_bios[0] evidence 须逐字摘录本版正文连续2至120字'],
  bridge:{stageReview:true,completeJson:async req=>{
    calls.push(JSON.parse(req.prompt))
    if(calls.length===1)return {decision:'repair',issues:[issue],patches:[edit(['body'],'小夏打开书。\n\n读到末页。'),edit(['character_bios',0,'evidence'],'小夏打开书。读到末页。')]}
    throw Error('stop at recheck')
  }}}),/stop at recheck/u)
 assert.equal(calls[1].draft.body,body)
 assert.match(calls[1].feedback.join(),/下标0.*跨段/u)
 assert.ok(!calls[1].feedback.join().includes('打开书'))
})
