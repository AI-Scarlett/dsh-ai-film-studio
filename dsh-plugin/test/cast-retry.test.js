import test from 'node:test'
import assert from 'node:assert/strict'
import {castTargets} from '../src/literary-review.mjs'
import {reviewStage} from '../src/stage-review.mjs'
import {castRetry,bindQuotes} from '../src/doctor-quote-retry.mjs'
const characters=[{name:'阿岚',behavior:'雨里回头拾起书包。',identity:'开车的司机。'},{name:'小柏',behavior:'站在屋檐下等车。',identity:'放学的孩子。'}]
const units=castTargets(characters,[{name:'阿岚',tier:'A'}])
const pass=()=>({decision:'pass',issues:[],patches:[],checks:[
 ['C1','回头捡包','换成屋檐下的小柏就无法从车上回去拿书包','雨里停车回头，宁愿迟到也要把书包送还。'],
 ['C2','站在屋檐下','换作司机就无法表现原地等车的焦急。']]})
const selected={quotes:[['C1','回头拾起书包']]}
test('多人关系复核仅补错行引文，不让模型重写已核行、结论或小传',async()=>{
 const a=pass(),copy=structuredClone(a)
 let n=0
 const {draft,report}=await reviewStage({stage:'crew_character_architect',role_id:'03',draft:{characters},
   source:{},selection:{model:'offline'},reviewTargets:()=>units,bridge:{stageReview:true,completeJson:r=>{
    if(++n===1)return a
    const {targets}=JSON.parse(r.prompt)
    assert.deepEqual(targets,[{id:'C1',passages:units[0].passages,reason:a.checks[0][2],change:a.checks[0][3]}])
    assert.doesNotMatch(r.prompt,/站在屋檐下等车/u)
    return selected
   }}})
 assert.equal(n,2)
 assert.deepEqual(report.quoteRetry,{ids:['C1'],accepted:true})
 assert.equal(report.checks[0].quote,selected.quotes[0][1])
 assert.equal(report.checks[0].change,a.checks[0][3])
 assert.equal(report.checks[1].quote,a.checks[1][1])
 assert.deepEqual(a,copy)
 assert.deepEqual(draft,{characters})
})
test('错引返修不得跨人跨字段、改结论、错序或沿用过期人物资料',()=>{
 const a=pass()
 a.checks[1][1]='等校车'
 const retry=castRetry(units,a)
 assert.deepEqual(retry.targets.map(t=>t.id),['C1','C2'])
 const valid={quotes:[...selected.quotes,['C2','等车']]}
 assert.equal(bindQuotes(retry,units,valid).checks[1][1],'等车')
 for(const row of [['C1','屋檐下'],['C1','书包。开车'],['C1',''],['C1','雨里','改结论'],['C2','屋檐下'],['C1','回头捡包']]){
   assert.equal(bindQuotes(retry,units,{quotes:[row,valid.quotes[1]]}),undefined)
 }
 assert.equal(bindQuotes(retry,units,{...valid,decision:'pass'}),undefined)
 assert.equal(bindQuotes(retry,units,selected),undefined)
 assert.equal(bindQuotes(retry,units.slice().reverse(),valid),undefined)
})
test('换人、审稿还有其他缺陷或未裁定通过时不能申请局部补引',()=>{
 for(const mutate of [a=>a.checks[0][1]='屋檐下',a=>a.checks[0].pop(),a=>a.checks[1][2]='通过',
   a=>a.decision='warn',a=>a.issues.push('仍有问题'),a=>a.tickets=[{}],a=>a.patches.push({})]){
   const a=pass();mutate(a)
   assert.equal(castRetry(units,a),undefined)
 }
})

import {profileOptions,selectCastQuotes} from '../src/literary-review.mjs'
test('人物引文可以选当版本人字段编号，换人或换稿无效，独立评论保持原样',async()=>{
 const options=profileOptions(units,{characters})
 const q=options.find(x=>x.id==='C1' && x.field==='behavior')
 const a=pass()
 a.checks[0][1]=q.ref
 const {report}=await reviewStage({stage:'crew_character_architect',role_id:'03',draft:{characters},source:{},
  selection:{model:'offline'},reviewTargets:()=>units,bridge:{stageReview:true,completeJson:r=>{
    assert.ok(JSON.parse(r.prompt).evidence_options.some(o=>o[1]===q.ref))
    return a
  }}})
 assert.equal(report.checks[0].quote,q.quote)
 assert.equal(report.quoteSelections[0].field,'behavior')
 assert.equal(report.checks[0].change,a.checks[0][3])
 assert.equal(selectCastQuotes(a.checks,profileOptions(units,{characters,version:2})).table[0][1],'')
 a.checks[1][1]=q.ref
 assert.equal(selectCastQuotes(a.checks,options).table[1][1],'')
})
