import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewStage} from '../src/stage-review.mjs'
import {scriptTargets,checkLiteraryEvidence} from '../src/literary-review.mjs'
import {proseActionErrors} from '../src/story-utterances.mjs'
test('单字待辨引语限定在引号内部，不允许提交前后句代替',()=>{
 const q=scriptTargets('第1场\n场景：只写“外”\n小王转身。').filter(t=>t.id==='Q1')
 assert.equal(q.length,1)
 assert.match(checkLiteraryEvidence(q,[['Q1','在外犯事','这里标示了故事中的概略地点']]),/引号内.*1字.*第3项/u)
 assert.ok(Array.isArray(checkLiteraryEvidence(q,[['Q1','外','这里标示了故事中的概略地点']])))
})
test('结尾反问作比，不按新动作排镜，叙述收束必须保留',()=>{
 const seed='鸟相逐。噫！众人争利，何异鸟乎！'
 const line='众人争利，和鸟又有什么不同呢！'
 const check=(body,events)=>proseActionErrors(seed,{body,events,character_bios:[]}).filter(x=>x.includes('收束反问'))
 assert.equal(check('两鸟追逐。'+line,[line]).length,1)
 assert.deepEqual(check('两鸟追逐。'+line,['两鸟追逐。'+line]),[])
 assert.deepEqual(check('他说：「'+line+'」',[line]),[])
 assert.deepEqual(check('众人随后争利。',['众人随后争利。']),[])
})
test('混用草稿路径前缀仍原子拒绝，指出正确起点；小传必填字段不能留空',async()=>{
 const draft={body:'开门。',character_bios:[{inner:'想见他'}]}
 for(const mixed of [true,false]){
  const prompts=[]
  const patches=[{path:['draft','body'],value:'开门了。',basis:'source'},{path:[...(mixed?[]:['draft']),'character_bios',0,'inner'],value:'',basis:'source'}]
  await assert.rejects(reviewStage({draft,stage:'story_preview',storyEvents:true,proseRecheck:true,verifyLastRepair:true,repairLimit:4,
    selection:{provider:'fixture',model:'test'},allowPatch:()=>true,
    validate:d=>d.character_bios[0].inner?[]:['character_bios[0] 缺少 inner'],
    bridge:{stageReview:true,completeJson:async r=>{
      prompts.push(JSON.parse(r.prompt))
      if(prompts.length===1)return {decision:'repair',issues:['原稿未说明动机'],patches}
      throw Error('stop')
    }}}),/stop/u)
  assert.deepEqual(prompts[1].draft,draft)
  assert.match(prompts[1].feedback.join(),mixed?/混用.*draft.*character_bios/u:/inner.*不可清空.*原文/u)
 }
})
