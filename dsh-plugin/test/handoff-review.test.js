import test from 'node:test'
import assert from 'node:assert/strict'
import {remoteHost,journeyGuide} from '../src/journey-cast.mjs'
import {reviewStage} from '../src/stage-review.mjs'
const quote='小秋起初作为周伯的使者渡江而来。'
const world={characters:[{character_id:'C1',name:'小秋'},{character_id:'C2',name:'周伯'}]}
const event={required_characters:['C1','C2'],speech:[],required_actions:['小秋作为周伯的使者渡江而来'],required_visual_evidence:['小秋渡江']}
test('使者奉命出行，委派关系单独出现时只要求核实同行人',()=>{
 const original=structuredClone(event)
 assert.match(journeyGuide([quote]),/使者/u)
 const r=remoteHost(quote,event,world)
 assert.deepEqual(r.fields,['required_characters'])
 assert.match(r.message,/周伯/u)
 assert.deepEqual(event,original)
})
test('实际同行、明确动作、说话、同名、多义叙述不按单纯委派判错',()=>{
 for(const s of [quote+'周伯也在船上。','小秋与周伯同行。','他说：「'+quote+'」','小秋作为周伯的使者，周伯亲自送行。'])assert.equal(remoteHost(s,event,world),undefined)
 for(const data of [{required_characters:['C1']},{speech:[{speaker:'周伯'}]},{required_actions:['周伯和小秋同行']},{required_visual_evidence:['周伯送行']}])
  assert.equal(remoteHost(quote,{...event,...data},world),undefined)
 assert.equal(remoteHost(quote,event,{characters:[...world.characters,{name:'周伯',character_id:'C3'}]}),undefined)
})
test('正文和事件混合返修漏 basis 不能靠单改 ending 抹除撤回的内容异议',async()=>{
 const body='村人聚在一起。孩子回家了。乡里自此兴旺起来。',ending='乡里自此兴旺起来。'
 const issue='原文没有兴旺的因果关系。'
 const calls=[]
 const replies=[
  {decision:'repair',issues:[issue],patches:[{path:['body'],value:'候选未采用。'},{path:['events'],value:['候选未采用。'],basis:'source'}]},
  {decision:'repair',issues:['核实结尾'],patches:[{path:['ending'],value:ending,basis:'format'}]},
  {decision:'pass',issues:[],patches:[]}
 ]
 const out=await reviewStage({stage:'story_preview',selection:{model:'fixture'},draft:{body,ending:'起来。',events:['孩子回家了。']},
   storyEvents:true,proseRecheck:true,repairLimit:4,verifyLastRepair:true,allowPatch:()=>true,
   validate:d=>d.ending===ending?[]:['ending 只含末句的一部分。'],
   bridge:{stageReview:true,completeJson:r=>{calls.push(JSON.parse(r.prompt));return replies.shift()}}})
 assert.equal(out.draft.body,body)
 assert.equal(calls.length,3)
 for(const req of calls.slice(1)){
  assert.ok(req.feedback.includes(issue))
  assert.ok(!JSON.stringify(req).includes('候选未采用。'))
 }
})
import {checkExtraction} from '../src/story-evidence.mjs'
import {plan,prose} from './fixtures/gate-evidence.mjs'
function failures(quote,actions,extras={},story={}){
 const b=plan(),s={...prose,body:quote,events:[quote],...story}
 b.world_and_assets.characters.push({name:'老陈',character_id:'C2',motivation:'参与',voice_profile:'正常'})
 b.visual_events=[{...b.visual_events[0],required_actions:actions,...extras}]
 return checkExtraction(b,s).map(e=>e.message).join()
}
test('无主语的转任不得在提取时指定人选，明确人物或有原话时不拦截',()=>{
 const q='二十多年后，在中书，为转屯田郎中。',a=['呈现小秋二十多年后的任职变化']
 assert.match(failures(q,a),/任职主体/u)
 assert.doesNotMatch(failures('二十多年后，小秋在中书，为转屯田郎中。',a),/任职主体/u)
 assert.doesNotMatch(failures(q,['二十多年后转任。']),/任职主体/u)
})
test('推置船上与既登舟在同一事件出现时区分行动和已完成结果',()=>{
 const q='众人将小秋推置其上。小秋既登舟，'
 const a=['众人将小秋推置小舟','小秋登上小舟']
 assert.match(failures(q,a),/重复登船/u)
 for(const t of [[a[0],'小秋已在船上'],[a[0],'小秋回头'],['众人推船',a[1]]])
  assert.doesNotMatch(failures(q,t),/重复登船/u)
 assert.doesNotMatch(failures(q.replace('既','又'),a),/重复登船/u)
})
test('纯叙述性反问不是可见动作，真实提问保留',()=>{
 assert.match(failures('难道不好吗？',['以反问收束']),/收束说明/u)
 assert.doesNotMatch(failures('小秋问：「难道不好吗？」',['小秋开口反问']),/收束说明/u)
})
test('唯一小传明确发言且该句引文完整时指出说话人冲突，不代写说话人',()=>{
 const line='遇见小秋，他只道歉说「失礼了」。'
 const bio={name:'小秋',evidence:line,behavior:'只道歉说「失礼了」；原文未载其他反应。'}
 const check=(bios,speaker='老陈')=>failures(line,['开口说话'],{speech:[{speaker,text:'失礼了'}]},{character_bios:bios})
 assert.match(check([bio]),/小传.*发言人/u)
 assert.doesNotMatch(check([bio],'小秋'),/小传.*发言人/u)
 assert.doesNotMatch(check([{...bio,behavior:'听见有人说「失礼了」。'}]),/小传.*发言人/u)
 assert.doesNotMatch(check([bio,{...bio,name:'另一人'}]),/小传.*发言人/u)
})
import {developStory} from '../src/story-development.mjs'
import {GATE0_RULES} from '../src/production/story-acts.mjs'
import {bioVersion} from '../src/story-biographies.mjs'
test('有对白用正文总字数当发声证据时补证，保留实际动作超时否决',async()=>{
 const speech={speaker:'小秋',direction:'当面说',text:'找到了。'}
 const first=prose.events[0]+'，小秋说：「找到了。」'
 const body=prose.body.replace(prose.events[0],first)
 const draft={...prose,body,events:[first,...prose.events.slice(1)],bio_version:bioVersion(body,prose.character_bios)}
 for(const [requirement,expected,note] of [
  ['',2],['全文朗读',1],['正文最多10字',1],
  ['',2,'现有#字按普通发声速度已超时。'],['全文朗读',1,'现有#字按普通发声速度已超时。'],
  ['',1,'现有#字按普通发声速度已超时，另有必要停顿超时。'],
  ['',1,'仅对白按普通发声速度已超时。'],['',1,'现有1字按普通发声速度已超时。']
 ]){
  const b=plan(),calls=[],key='AI_BUDGET_EXCEEDED'
  b.visual_events[2].preconditions.P1='小秋库房'
  Object.assign(b.visual_events[0],{description:first,speech:[speech]})
  const out=await developStory({completeJson:async r=>{
    if(r.label.includes('圣经1'))return b
    if(!r.label.includes('Gate0'))return {}
    calls.push(r)
    if(r.repair)return {checks:[{rule_id:key,status:'FAIL',evidence:prose.events[0],field:'five_act_narrative.act_1_setup',fix_instruction:'现场实际动作超时'}]}
    const total=JSON.parse(r.prompt.split('\n').at(-1)).five_act_narrative.total_char_count
    return {checks:GATE0_RULES.map(rule_id=>rule_id===key?
      {rule_id:key,status:'FAIL',evidence:String(total),field:'five_act_narrative.total_char_count',fix_instruction:note?.replace('#',total)??'按普通发声约每秒3.8字核算，压缩正文。'}:
      {rule_id,status:'PASS',evidence:rule_id==='DRAMA_FLAT_ENDING'?prose.events[2]:prose.events[0]})}
  }},{logline_idea:body,requirement},{prose:draft,originalProse:body,faithfulProse:true,targetSec:25,repairLimit:0,sparseStateReview:true})
  assert.equal(calls.length,expected)
  assert.equal(out.reason,'STORY_REVISION')
  if(expected===2){
   assert.match(calls[0].system,/登记发言共.*字.*动作下限/u)
   assert.match(calls[1].system,/登记发言.*总字数/u)
   assert.equal(out.failed_items[0].fix_instruction,'现场实际动作超时')
  }
 }
})
