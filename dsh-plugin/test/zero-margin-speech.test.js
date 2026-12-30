import test from 'node:test'
import assert from 'node:assert/strict'
import {checkTickets} from '../src/review-policy.mjs'
import {reviewStage} from '../src/stage-review.mjs'

const ids=['CLIP_001','CLIP_002']
const scope={ids,owners:['04'],clips:ids.map((shot_id,i)=>({shot_id,dialogue_ids:['D'+i]}))}
const estimate='两个对白窗分别为 1843ms 和 2369ms，均与估算时长相等，余量为 0。'
const note='此估算不是实测截词，但自然停顿及尾音需试读确认。'
const warn=message=>({decision:'warn',issues:[message],patches:[],
  tickets:[{owner:'04',code:'speech_window',message,shot_ids:ids}]})
const check=message=>checkTickets(warn(message),{role_id:'11',scope})

test('零余量估算未证实截词，首轮保留两个发声片段的试读提醒',async()=>{
  const message=estimate+note
  const {report}=await reviewStage({stage:'crew_video_prompt',role_id:'11',ticketScope:scope,
    selection:{provider:'fixture',model:'offline'},bridge:{stageReview:true,completeJson:async()=>warn(message)},
    draft:{shots:scope.clips}})
  assert.equal(report.attempts,1)
  assert.equal(report.status,'warning')
  assert.deepEqual(report.tickets,[{...warn(message).tickets[0],severity:'warning'}])
  for(const phrase of ['估算结果并非实测截词','无余量不等于实测截词','零余量不代表实测截词证据']){
    assert.equal(check(estimate+phrase+'，需试读。').tickets[0].severity,'warning')
  }
})

test('只排除局部否定的截词说明，先后出现的真实失败仍阻断',()=>{
  for(const fact of ['实测截词。','复测确认丢字。','核听确认尾音被截断。','台词缺失。','实测发现截词。']){
    for(const body of [fact+note,note+fact,estimate+fact]){
      assert.equal(check(estimate+body).error.code,'hard',body)
    }
  }
  assert.equal(check(estimate+'此估算不是实测确认截词。').error.code,'hard')
  assert.equal(check(estimate+'原来不是实测截词吗？').error.code,'hard')
})

test('草稿没有实测记录与实际核听失败分别处理',()=>{
  for(const reason of ['草稿未显示实测截词，需试读。','该估算差额提示语速余量偏紧，但并非实测截词，试读确认。']){
    assert.equal(check(estimate+reason).tickets[0].severity,'warning')
    assert.equal(check(estimate+reason+'核听发现丢字。').error.code,'hard')
  }
  assert.equal(check(estimate+'草稿未显示实测截词吗？').error.code,'hard')
})

test('顿号前的预估不作已截词处理，真实实测仍然阻断',()=>{
 const estimate='时长为估算、并非实测截词，需试读。'
 assert.equal(check(estimate).tickets[0].severity,'warning')
 for(const bad of ['实测截词。'+estimate,estimate+'实测截词。','时长为估算、并非实测确认截词。']){
   assert.equal(check(bad).error.code,'hard')
 }
})

test('否定句里的实测截词与必然冲突属于同一未证实判断，不吞掉单独的失败证据',()=>{
  for(const text of ['现有依据未显示实测截词或必然冲突','现有证据未显示实测截词','预排未显示实测截词或必然冲突']){
    const note=estimate+text+'；需试读确认原句完整、自然落稳。'
    assert.equal(check(note).tickets?.[0]?.severity,'warning',note)
    for(const fact of ['复测确认丢字。','实测截词。','漏镜。','实测确认截词。']){
      for(const body of [fact+note,note+fact])assert.equal(check(body).error?.code,'hard',body)
    }
    assert.equal(check(estimate+text+'吗？').error?.code,'hard')
  }
  for(const text of ['现有依据未显示实测确认截词','现有依据未显示实测截词或必然冲突已发生','现有依据未显示其他问题，实测截词或必然冲突']){
    assert.equal(check(estimate+text+'，需试读。').error?.code,'hard',text)
  }
})
