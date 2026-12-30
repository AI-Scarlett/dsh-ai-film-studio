import test from 'node:test'
import assert from 'node:assert/strict'
import * as api from '../src/stage-review.mjs'

const one='小陈问：「书呢？」'
const two='小周答：「写着『桃花』。」'
const end='李叔答：「书呢？」'
const body='进屋。\n\n'+one+two+'\n \n门开了。\n'+end+'\n他们走了。'

test('多句同段只计一个非空段，外层原话按位置定位，内层书名和同词不能补齐遗漏',()=>{
 const report=api.proseCoverage({body,events:[one,two,'门开了。']})
 assert.match(report,/5个非空段.*第2段.*第3处.*第4段/)
 assert.doesNotMatch(report,/桃花|小周|门开了/)
 const full=api.proseCoverage({body,events:[one+two,end]})
 assert.match(full,/5个非空段/)
 assert.doesNotMatch(full,/未覆盖/)
})

test('失配、歧义、残缺及画面文字不生成缺句断言，跨引号截取不会视为完整',()=>{
 for(const sample of [{body:one+one,events:[one]},{body:one,events:['改写']},{body:one,events:null},{body:'题字〈桃花〉。他转身。',events:['他转身。']},{body:'他说：「书呢？',events:['他说']}])
  assert.doesNotMatch(api.proseCoverage(sample),/未覆盖/)
 assert.match(api.proseCoverage({body:one,events:['小陈问：「书']}),/未覆盖.*第1处/)
})

test('独审每次根据当轮草稿重新计数，提醒不能替代判断',async()=>{
 let n=0
 const r=await api.reviewStage({stage:'story_preview',selection:{model:'fixture'},source:{original:body},draft:{body,events:[one,two,'门开了。']},
   storyEvents:true,proseRecheck:true,repairLimit:4,verifyLastRepair:true,allowPatch:()=>true,validate:()=>[],
   bridge:{stageReview:true,completeJson:({system})=>{
    if(!n++){
     assert.match(system,/未覆盖.*第3处.*核实/u)
     return {decision:'repair',issues:['events 漏列'],patches:[{path:['events'],basis:'source',value:[one,two,'门开了。',end]}]}
    }
    assert.doesNotMatch(system,/未覆盖.*第3处/u)
    return {decision:'pass',issues:[],patches:[]}
   }}})
 assert.equal(r.report.attempts,2)
})
