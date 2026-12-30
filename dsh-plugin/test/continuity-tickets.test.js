import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewStage} from '../src/stage-review.mjs'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {ROLES} from '../src/crew/roles.mjs'
import {queueRoutes} from '../src/production/dispatch.mjs'
import {runFinalReviewBatches} from '../src/production/schedule.mjs'

function sample(){
  const ids=['CLIP_001','CLIP_002']
  const clips=ids.map((shot_id,i)=>({shot_id,dialogue_ids:i?[]:['D1']}))
  const reviews=[
    {shot_id:ids[0],verdict:'APPROVED',issues:[{severity:'C',responsible_agent:'06',problem:'对白窗无余量。',
      evidence:'估算对白窗为2369毫秒。',suggestion:'试读确认完整对白与尾音。'}],rework_tasks:[]},
    {shot_id:ids[1],verdict:'REVISION_REQUIRED',issues:[{severity:'B',responsible_agent:'11',
      problem:'转身指令复演前镜动作。'}],rework_tasks:[]}
  ]
  const issues=['CLIP_002：译文多出一次转身，须按起势重译复核。','CLIP_001：对白估时与预留窗口相等，尚无实测截词依据。保留试读提醒，不构成返工。']
  const answer={decision:'route',issues,patches:[],tickets:[
    {owner:'11',code:'prompt',message:issues[0],shot_ids:[ids[1]]},
    {owner:'06',code:'speech_window',message:issues[1],shot_ids:[ids[0]]}]}
  const options={stage:'crew_continuity',role_id:'12',selection:{provider:'test',model:'test'},
    ticketScope:{clips,ids,owners:['04','06','11']},draft:{reviews},verifyLastRepair:true}
  return {options,answer,clips,reviews}
}
const run=({answer,options},callback=()=>answer)=>reviewStage({...options,bridge:{stageReview:true,completeJson:callback}})

test('终审跨镜派单保留硬否决，试读提醒不流入返工队列',async()=>{
  const v=sample(),before=structuredClone(v)
  await assert.rejects(run(v),e=>{
    assert.equal(e.code,'STAGE_REVIEW_BLOCKED')
    assert.equal(e.report.status,'blocked')
    assert.deepEqual(e.report.tickets,[{...v.answer.tickets[0],severity:'error'}])
    assert.deepEqual(e.report.advisories,[{...v.answer.tickets[1],severity:'warning'}])
    const tasks=new Map()
    assert.ok(queueRoutes(tasks,'12',e.report.tickets,{shots:v.clips},{'11':{generation_status:'completed'}}))
    assert.deepEqual([...tasks.keys()],['11'])
    assert.deepEqual([...tasks.get('11').keys()],['CLIP_002'])
    return true
  })
  assert.deepEqual(v,before)
})

test('错码、缺失 patches 先退回，纠正后保留原问题、责任岗、镜号及类别',async()=>{
  const v=sample(),first=structuredClone(v.answer),fixed={...v.answer,issue_ids:['I1','I2']}
  delete first.patches
  first.tickets[0].message='摘要'
  const changed=structuredClone(fixed)
  changed.tickets[1].code='timing'
  const replies=[first,changed,{decision:'repair',issues:[],patches:[],issue_ids:fixed.issue_ids},fixed]
  const prompts=[]
  await assert.rejects(run(v,async({prompt})=>{prompts.push(JSON.parse(prompt));return replies.shift()}),e=>{
    assert.deepEqual(e.report.ticket_errors.map(r=>r.code),['mixed','category'])
    assert.equal(e.report.tickets.length,1)
    assert.equal(e.report.advisories.length,1)
    return true
  })
  assert.deepEqual(prompts[1].correction.reading,[false,true])
  assert.match(prompts[3].feedback.join(''),/speech_window/u)
})

test('拒绝硬错降级、错镜、冒领、混写和未验证的试读项',async()=>{
  for(const change of [
    v=>v.reviews[0].issues[0].severity='A',
    v=>v.reviews[0].issues[0].evidence+='核听确认尾音被截断。',
    v=>v.reviews[0].verdict='REVISION_REQUIRED',
    v=>v.reviews[0].rework_tasks.push({severity:'B'}),
    v=>v.reviews[1].issues[0].severity='C',
    v=>v.answer.tickets[1].owner='04',
    v=>v.answer.tickets[1].shot_ids=['CLIP_002'],
    v=>v.answer.tickets[1].severity='error',
    v=>v.answer.tickets[1].message=v.answer.issues[1]+='实测已截词。',
    v=>v.answer.tickets[1].message=v.answer.issues[1]+='CLIP_002 也需复核。',
    v=>v.clips[0].dialogue_ids=[],
    v=>v.options.validate=()=>['缺少真实依据'],
    v=>v.options.stage='crew_director',
    v=>v.answer.patches.push({path:['reviews',1,'verdict'],value:'APPROVED',basis:'format'})
  ]){
    const v=sample()
    change(v)
    await assert.rejects(run(v),e=>e.code==='STAGE_REVIEW_BLOCKED' && !e.report.tickets.length && !e.report.advisories,String(change))
  }
})

test('分批合并不遗失其他批的试读提醒',async()=>{
  const batches=[[{shot_id:'A'}],[{shot_id:'B'}]]
  await assert.rejects(runFinalReviewBatches(batches,async([{shot_id}])=>{
    throw Object.assign(new Error('退回'),{code:'STAGE_REVIEW_BLOCKED',report:{checked:true,
      tickets:[{severity:'error',owner:'11',shot_ids:[shot_id]}],advisories:[{message:'提醒'+shot_id}]}})
  }),e=>e.report.tickets.length===2 && e.report.advisories.map(v=>v.message).join()==='提醒A,提醒B')
})

test('仅给含试读项与硬退回或转身冲突的终审补充复核提示',async()=>{
  for(const mixed of [true,false]){
    const {options,clips,reviews,answer}=sample()
    if(!mixed){reviews[1].issues=[];reviews[1].verdict='APPROVED'}
    let instructions
    const bridge={stageReview:true,completeJson:async({system})=>{instructions=system;return answer}}
    await assert.rejects(reviewCrewBatch({...options,role:ROLES.find(r=>r.id==='12'),autoDraft:true,
      batch:clips,checkShot:()=>[],source:'正文',finalTexts:new Map([['CLIP_002','The person turns toward the door.']]),bridge}))
    assert.equal(instructions.includes('已有依据的试读提醒'),mixed)
    assert.equal(instructions.includes('区分上一镜已落定'),mixed)
  }
})
