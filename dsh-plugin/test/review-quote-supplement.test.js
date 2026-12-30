import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewStage} from '../src/stage-review.mjs'
import {splitHintTarget,checkLiteraryEvidence} from '../src/literary-review.mjs'

const source='明天，我等他们长大。\n老师眼眶微红。'
const units=[{id:'S2',label:'第二场',source}]
const checks=[['S2',source.slice(0,16).replace('\n',''),'删除本场就看不到老师眼眶微红的反应。']]
const answer={decision:'pass',issues:[],patches:[],checks}
function run(calls,supplement){
  const bridge={stageReview:true,completeJson:async req=>{
    calls.push(req)
    return req.label.includes('单行引文')?supplement:answer
  }}
  return reviewStage({bridge,selection:{model:'offline'},stage:'crew_script_doctor',role_id:'02',draft:{title:'测试稿'},
    source:{source},reviewTargets:()=>units,verifyLastRepair:true})
}

test('审校提示跨行时只请求单条新引文，已有结论和逐字校验不变',async()=>{
  assert.equal(typeof checkLiteraryEvidence(units,checks),'string')
  const calls=[],quote='老师眼眶微红。'
  const r=await run(calls,{id:'S2',quote})
  assert.equal(calls.filter(r=>r.label.includes('单行引文')).length,1)
  assert.deepEqual(JSON.parse(calls.at(-1).prompt).lines,source.split('\n'))
  assert.equal(r.report.checks[0].quote,quote)
  assert.equal(r.report.checks[0].result,checks[0][2])
  assert.equal(r.report.quoteSupplement.accepted,true)
  assert.equal(typeof checkLiteraryEvidence(units,checks),'string')
})
test('补交不能更换结论、虚构、跨场或再跨行，失效后不循环',async()=>{
  for(const change of [{quote:'老师微笑'},{quote:source},{id:'S3'},{decision:'pass'},{patches:[]}]){
    const calls=[]
    await assert.rejects(run(calls,{id:'S2',quote:'老师眼眶微红。',...change}),/逐字/u)
    assert.equal(calls.filter(r=>r.label.includes('单行引文')).length,1)
  }
})
test('否决、台词、漏行或改字的引文不能借换行补交',()=>{
  for(const extra of [{decision:'warn'},{issues:['需修改']},{patches:[{}]},{tickets:[{}]},{checks:[]},
    {checks:[['S2',checks[0][1]+'变',checks[0][2]]]}]){
    assert.equal(splitHintTarget(units,{...answer,...extra}),undefined)
  }
  assert.equal(splitHintTarget([{...units[0],id:'D1'}],{...answer,checks:[['D1',...checks[0].slice(1)]]}),undefined)
})
