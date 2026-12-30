import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as lit from '../src/literary-review.mjs'
const source='她在码头等了三天，直到最后一班渡船靠岸，才从船工手里接过那封沾着水迹的家书。'
const units=lit.castTargets([{tier:'A',name:'小冬',evidence:source},{tier:'B',name:'老陈',evidence:'船工扶她上岸。'}])
const result='换了小冬就没有连续三天等船的行动。',change='风浪阻断通航，她冒雨候船而错过末班车。'
const rows=[['C1',source,result,change],['C2','船工扶她上岸。','只有船工实际扶她上岸。','船还没停稳，他先把来人扶上岸。']]
const pass={decision:'pass',issues:[],patches:[]}
test('只有一处完整照抄本人长证据可申请单行补引，检查不改原审查表',()=>{
 const saved=structuredClone(rows)
 assert.equal(typeof lit.checkLiteraryEvidence(units,rows),'string')
 assert.deepEqual(lit.castQuoteTarget(units,rows,pass),{id:'C1',i:0,source,reason:result,change})
 assert.deepEqual(saved,rows)
})
test('拒绝其他人的长句、多项错误、无效判断、反对意见、工单及变更',()=>{
 for(const bad of [{decision:'warn'},{issues:['异议']},{tickets:[{}]},{patches:[{}]}])
  assert.equal(lit.castQuoteTarget(units,rows,{...pass,...bad}),undefined)
 for(const [i,j,v] of [[0,1,source+'。'],[0,2,'通过'],[1,1,'不在场'],[1,1,source],[1,0,'C1'],[1,3,'短']]){
  const copy=structuredClone(rows)
  copy[i][j]=v
  assert.equal(lit.castQuoteTarget(units,copy,pass),undefined)
 }
})

import {reviewStage} from '../src/stage-review.mjs'
async function perform(reply){
 const draft={body:source+'船工扶她上岸。',character_bios:[{evidence:source},{evidence:'船工扶她上岸。'}]}
 const labels=[]
 const result=await reviewStage({stage:'story_preview',selection:{provider:'fixture',model:'offline'},storyEvents:true,proseRecheck:true,
  draft,reviewTargets:()=>units,repairLimit:4,verifyLastRepair:true,
  bridge:{stageReview:true,async completeJson(req){
    labels.push(req.label)
    if(req.label.startsWith('文学编辑')){
     const p=JSON.parse(req.prompt)
     assert.equal(p.id,'C1')
     assert.equal(p.reason,resultText)
     assert.equal(p.change,change)
     return reply
    }
    return {...pass,checks:structuredClone(rows)}
  }}}).catch(e=>{if(!e.report)throw e;return {report:e.report}})
 assert.equal(labels.filter(s=>s.startsWith('文学编辑')).length,1)
 return result
}
const resultText=result
test('仅复核员补交的短引可以写入，沿用原判断、角色变化和完整草稿',async()=>{
 const quote='她在码头等了三天'
 const {draft,report}=await perform({id:'C1',quote})
 assert.equal(report.status,'passed')
 assert.equal(report.quoteSupplement.accepted,true)
 assert.equal(report.checks[0].quote,quote)
 assert.equal(report.checks[0].change,change)
 assert.equal(report.checks[0].result,result)
 assert.equal(draft.character_bios[0].evidence,source)
})
test('补引跨人、换编号、仍超长、空引、夹带改写和额外字段均阻断',async()=>{
 for(const reply of [{id:'C1',quote:'船工扶她上岸。'},{id:'C2',quote:'三天'},{id:'C1',quote:source},{id:'C1',quote:''},{id:'C1',quote:'三天',result:'另作裁决'}]){
   const {report}=await perform(reply)
   assert.equal(report.status,'blocked')
   assert.equal(report.quoteSupplement.accepted,false)
 }
})
