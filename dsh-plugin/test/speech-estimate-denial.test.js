import assert from 'node:assert/strict'
import test from 'node:test'
import {checkTickets} from '../src/review-policy.mjs'
import {reviewStage} from '../src/stage-review.mjs'

const scope={ids:['CLIP_001','CLIP_002'],owners:['04'],clips:[
  {shot_id:'CLIP_001',dialogue_ids:[]},{shot_id:'CLIP_002',dialogue_ids:['D002']}
]}
const warning=message=>({decision:'warn',issues:[message],patches:[],
  tickets:[{owner:'04',code:'speech_window',message,shot_ids:['CLIP_002']}]})
const check=message=>checkTickets(warning(message),{role_id:'11',scope})
const message='CLIP_002 的对白预排窗按估算恰好容纳整句，余量为零；这不是实测截词，但仍需试读确认停顿与尾音不被截断。'

test('相邻分句指代零余量时，视频岗首轮保留原镜试读提醒',async()=>{
  const draft={shots:[scope.clips[1]]}
  const {report}=await reviewStage({stage:'crew_video_prompt',role_id:'11',ticketScope:scope,draft,
    selection:{provider:'fixture',model:'offline'},bridge:{stageReview:true,completeJson:async()=>warning(message)}})
  assert.equal(report.attempts,1)
  assert.equal(report.status,'warning')
  assert.deepEqual(report.changes,[])
  assert.deepEqual(report.tickets,[{...warning(message).tickets[0],severity:'warning'}])
  for(const prefix of ['余量为零；并非','余量为 0 毫秒。这不代表','余量为 0.00s，这不等于','零余量，这不是','估算结果；这并非']){
    const note='对白试读的'+prefix+'实测截词证据。'
    assert.equal(check(note).tickets[0].severity,'warning',note)
  }
})

test('局部否定不得抵消实测、事实冲突或代替镜号校验',()=>{
  for(const fact of ['实测截词。','复测确认漏词。','核听确认尾音被截断。','台词缺失。','事实冲突。']){
    for(const row of [message+fact,fact+message])assert.equal(check(row).error.code,'hard',row)
  }
  for(const row of ['余量为零；这不是实测截词吗？','余量为零；这不是实测确认截词。','这是实测截词。','余量为零；另一条录音，这不是实测截词。']){
    assert.equal(check('对白试读。'+row).error.code,'hard',row)
  }
  const invalid=warning(message)
  invalid.tickets[0].shot_ids=['CLIP_001']
  assert.equal(checkTickets(invalid,{role_id:'11',scope}).error.code,'unknown_shot')
})

test('尚非实测截词限于紧接预估余量问题的否定，不覆盖后续测量',()=>{
  const note='对白按预排语速估算可能偏紧。这是估时余量问题，尚非实测截词；需试读。'
  assert.equal(check(note).tickets[0].severity,'warning')
  assert.equal(check(note+'实测截词。').error.code,'hard')
  assert.equal(check(note.replace('尚非','确认')).error.code,'hard')
})
