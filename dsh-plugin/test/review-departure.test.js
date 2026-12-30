import test from 'node:test'
import assert from 'node:assert/strict'
import {castTargets} from '../src/literary-review.mjs'
import {reviewStage} from '../src/stage-review.mjs'

const bios=[
  {name:'张明山',tier:'C',evidence:'明山告辞'},
  {name:'韩林',tier:'A',evidence:'既出，林语家人',choice:'明山离开后向家人发问。'}
]
const draft={character_bios:bios}
const result='换成他人，便与韩林离开后向家人发问的情节不符。'
const change='明山离开后，韩林才当着家人的面发问。'
function trial(respond,cast=bios){
  const bridge={stageReview:true,completeJson:async({prompt})=>{
    const {feedback}=JSON.parse(prompt)
    const [r,c]=respond(feedback)
    return {decision:'pass',issues:[],patches:[],checks:[
      ['C1','明山告辞','他亲自告辞才会留下独处的机会'],
      ['C2','既出，林语家人',r,c]]}
  }}
  return reviewStage({bridge,stage:'story_preview',selection:{model:'fixture'},draft:{...draft,character_bios:cast},
    storyEvents:true,proseRecheck:true,reviewTargets:d=>castTargets(d.character_bios)})
}
test('独审两列把同一离场写成不同人物，依据小传要求复核，不改草稿',async()=>{
  let count=0
  const seen=structuredClone(draft)
  const done=await trial(feedback=>{
    if(++count===1)return [result,change]
    assert.match(feedback.join(),/C2.*离场.*checks/u)
    return [result.replace('韩林离开','张明山离开'),change]
  })
  assert.equal(count,2)
  assert.deepEqual(draft,seen)
  assert.equal(done.report.checks[1].result,result.replace('韩林离开','张明山离开'))
  assert.deepEqual(done.report.changes,[])
})
test('假设、同人简称、两人均离场或小传证据不足时保留独审判断',async()=>{
  for(const [r,cast] of [['若韩林离开后才发问，就无法成立。',bios],
    [result.replace('韩林','张明山'),bios],[result,[bios[0],{...bios[1],choice:''}]],
    [result,[{...bios[0],choice:'韩林离开后，明山才返回。'},bios[1]]]]){
    const done=await trial(()=>[r,change],cast)
    assert.equal(done.report.attempts,1)
  }
})
test('持续矛盾时沿用原轮次上限，拒绝签收',async()=>{
  await assert.rejects(trial(()=>[result,change]),e=>e.code==='STAGE_REVIEW_BLOCKED')
})
