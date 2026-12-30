import assert from 'node:assert/strict'
import test from 'node:test'
import {reviewStage} from '../src/stage-review.mjs'
const line='他牵着那匹刚刚找到的马走过村口，一眼看到了门前久候的父亲，便立即上前问候。'
const reason='保留父亲久候的画面，删去会失去回家时的情感铺垫。'
const units=[{id:'S1',label:'E1',source:line,passages:[line]},{id:'S2',label:'E2',source:'行人停下脚步。'},{id:'D1',label:'E3',source:line}]
const pass=()=>({decision:'pass',issues:[],patches:[],checks:units.map(u=>[u.id,u.source,reason])})
const good={quotes:[['S1','门前久候的父亲'],['D1','刚刚找到的马']]}
const run=fn=>reviewStage({stage:'crew_script_doctor',role_id:'02',draft:{items:[]},source:{},selection:{model:'offline'},reviewTargets:()=>units,bridge:{stageReview:true,completeJson:fn}})
test('02 只重交本轮所有超长引文，不改变草稿和结论',async()=>{
 let n=0
 const {report,draft}=await run(r=>{
  if(!n++)return pass()
  const p=JSON.parse(r.prompt)
  assert.deepEqual(p.targets.map(t=>t.id),['S1','D1'])
  assert.equal(p.draft,undefined)
  assert.equal(p.targets[0].reason,reason)
  return good
 })
 assert.equal(n,2)
 assert.equal(report.status,'passed')
 assert.equal(report.attempts,2)
 assert.deepEqual(report.checks.map(t=>t.quote),[good.quotes[0][1],units[1].source,good.quotes[1][1]])
 assert.ok(report.checks.every(t=>t.result===reason))
 assert.deepEqual(draft,{items:[]})
})
test('补交错序、漏项、增项、改意见、跨字段或超长必须拒绝，最多三轮',async()=>{
 for(const reply of [{quotes:good.quotes.slice(1)},{quotes:good.quotes.slice().reverse()},{...good,issues:['仍有问题']},{quotes:[['S1','另一个人'],good.quotes[1]]},{quotes:[['S1',line],good.quotes[1]]}]){
  let n=0
  await assert.rejects(run(()=>++n===1?pass():reply),{code:'STAGE_REVIEW_BLOCKED'})
  assert.equal(n,2)
 }
})
test('非逐字引文、空泛结论、带问题的判定均保留完整重审',async()=>{
 for(const mutate of [a=>a.checks[0][1]+='添',a=>a.checks[1][2]='通过',a=>a.issues.push('未解决')]){
  const a=pass();mutate(a)
  let n=0
  await assert.rejects(run(r=>{assert.ok(JSON.parse(r.prompt).draft);n++;return a}),{code:'STAGE_REVIEW_BLOCKED'})
  assert.equal(n,3)
 }
})

import {bindQuotes,quoteRetry} from '../src/doctor-quote-retry.mjs'
test('前置剧本超长引文仅一字误抄须独立重新选引，不能以近似引文通过',()=>{
 const rows=units.slice(2),a=pass()
 a.checks=a.checks.slice(2)
 a.checks[0][1]=line.replace('牵','拉')
 assert.equal(quoteRetry(rows,a),undefined)
 const retry=quoteRetry(rows,a,true)
 assert.equal(retry.targets[0].quote,line)
 assert.equal(bindQuotes(retry,rows,{quotes:[['D1','他拉着']]}),undefined)
 assert.equal(bindQuotes(retry,rows,{quotes:[['D1','久候的父亲']]}).checks[0][2],reason)
 assert.ok(a.checks[0][1].includes('拉'))
 assert.equal(quoteRetry([{...rows[0],source:line+line}],a,true),undefined)
 a.checks[0][1]=a.checks[0][1].replace('父亲','母亲')
 assert.equal(quoteRetry(rows,a,true),undefined)
})
