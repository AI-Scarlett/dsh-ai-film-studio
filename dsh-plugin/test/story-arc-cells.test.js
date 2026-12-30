import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewStage} from '../src/stage-review.mjs'
import {castTargets,checkLiteraryEvidence,storyCheckPlan} from '../src/literary-review.mjs'

const bios=[{name:'阿南',tier:'A',evidence:'阿南打开门'},{name:'邻居们',tier:'B',evidence:'邻居们放下水桶'},{name:'信使',tier:'C',evidence:'信使送来信件'}]
const units=castTargets(bios)
const checks=units.map(({id,source},i)=>[id,source,'其他人此时不在门边，换人不能成立',...(i===2?[]:['冒着火势加剧的风险仍然选择留下'])])

test('预览人物表逐行提示需要独立判断的编号，限制无依据的代价和动机',()=>{
 for(const named of [false,true]){
  const plan=storyCheckPlan(units,{named})
  assert.match(plan.brief,/C1、C2 各.*change.*观众.*不编/u)
  assert.doesNotMatch(plan.brief,/C3|邻居们/u)
 }
})

test('第4列按实测原因退回，诊断不回显文字',()=>{
 for(const [v,re] of [[undefined,/字符串/],[' ',/空白/],['同上',/占位/],['短句呀',/仅3字/],['隐'.repeat(101),/101字/],[checks[1][2],/重复第3列/]]){
  const copy=structuredClone(checks)
  copy[1][3]=v
  const reason=checkLiteraryEvidence(units,copy)
  assert.match(reason,/C2 的第4列/u)
  assert.match(reason,re)
  assert.doesNotMatch(reason,/隐|短句呀|换人不能成立/u)
 }
})

test('逐行反馈全部无效判断，末轮仍错则阻断，不替模型写结论',async()=>{
 const draft={character_bios:bios}
 let n=0
 const bridge={stageReview:true,completeJson:async({prompt})=>{
  const {feedback}=JSON.parse(prompt)
  if(++n>1)assert.match(feedback.join(),/C1.*空白.*C2.*重复第3列/u)
  const rows=structuredClone(checks)
  rows[0][3]=' '
  rows[1][3]=rows[1][2]
  return {decision:'pass',issues:[],patches:[],checks:rows}
 }}
 await assert.rejects(reviewStage({bridge,selection:{model:'fixture'},stage:'story_preview',draft,storyEvents:true,verifyLastRepair:true,
  reviewTargets:()=>units}),e=>{
   assert.equal(e.code,'STAGE_REVIEW_BLOCKED')
   assert.match(e.message,/C2.*重复第3列/u)
   assert.equal(e.report.checkContentErrors.length,3)
   assert.deepEqual(e.report.changes,[])
   assert.doesNotMatch(JSON.stringify(e.report),/换人不能成立/u)
   return true
 })
 assert.equal(n,3)
})
