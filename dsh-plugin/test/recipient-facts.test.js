import test from 'node:test'
import assert from 'node:assert/strict'
import * as facts from '../src/story-utterances.mjs'
import {reviewStage} from '../src/stage-review.mjs'
const original='其女嫁周氏，尝为舅求官。归告其夫曰：「舅得官矣。」'
const text='她为舅求官，回到室中告诉丈夫：「舅得官矣。」'
const data=()=>({project_setup:{logline:'女儿以为丈夫将得官。'},world_and_assets:{characters:[{name:'女儿',motivation:'替丈夫询问求官之事'},{name:'她的丈夫',motivation:'求官；未说明其他诉求。'}]},visual_events:[{description:'原文称其丈夫求官',required_visual_evidence:['为丈夫求官'],required_actions:['她向家人询问']}]})
test('把被告知者当成求助受益人时定位各个错误字段，不改动原表',()=>{
 const b=data()
 const rows=facts.recipientFactErrors(original,text,b)
 assert.deepEqual(rows.map(r=>r.field),['project_setup.logline','world_and_assets.characters.0.motivation','world_and_assets.characters.1.motivation','visual_events.0.description','visual_events.0.required_visual_evidence'])
 assert.ok(rows.every(r=>r.message.includes('舅')&&r.code==='RECIPIENT_FACT'))
 assert.deepEqual(b,data())
})
test('不把告知丈夫或原作明载丈夫本人求官当成误转',()=>{
 for(const seed of [original+'其夫亦求官。','为夫求官，告其夫曰：「夫得官矣。」','童子请舅求官。'])
  assert.deepEqual(facts.recipientFactErrors(seed,text,data()),[])
 const clean={project_setup:{logline:'妻子告诉丈夫舅得官的判断'},world_and_assets:{characters:[{name:'丈夫',motivation:'听到妻子说舅求官'}]},visual_events:[{description:'告诉丈夫：「舅得官矣。」',required_visual_evidence:['她对丈夫说话']}]}
 assert.deepEqual(facts.recipientFactErrors(original,text,clean),[])
})
test('小传补交通过后去掉过时的为空提示，保留未解决的事实异议',async()=>{
 const stale='character_bios[0].inner 为空，且程序已报告该必填项缺失。'
 const note='另须核实人物选择有没有原文依据。'
 const requests=[]
 await assert.rejects(reviewStage({stage:'story_preview',selection:{provider:'fixture',model:'offline'},
  draft:{body:'她来问路。',events:['她来问路。'],character_bios:[{inner:''}]},source:{original:'她来问路。'},storyEvents:true,proseRecheck:true,repairLimit:4,verifyLastRepair:true,
  validate:d=>d.character_bios[0].inner?[]:['character_bios[0] 缺少 inner'],
  bridge:{stageReview:true,completeJson:async r=>{
    requests.push(JSON.parse(r.prompt))
    if(requests.length>1)throw Error('checked')
    return {decision:'repair',issues:[stale+note,'还要复核称呼'],patches:[{path:['character_bios',0,'inner'],value:'她要找到路。',basis:'source'}]}
  }}}),/checked/u)
 const p=requests[1]
 assert.deepEqual(p.errors,[])
 assert.ok(!p.feedback.join('').includes('为空') && p.feedback.join('').includes(note))
 assert.ok(p.feedback.includes('还要复核称呼'))
})
