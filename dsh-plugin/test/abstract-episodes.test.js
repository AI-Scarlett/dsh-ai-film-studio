import test from 'node:test'
import assert from 'node:assert/strict'
import {proseActionErrors} from '../src/story-utterances.mjs'
import {developStory} from '../src/story-development.mjs'
import {body,prose,plan} from './fixtures/gate-evidence.mjs'
import * as context from '../src/prose-context.mjs'

const check=(source,opening)=>proseActionErrors(source,{body:opening+'\n小林敲门。',events:[opening,'小林敲门。'],character_bios:[]}).join()
test('原文和首项都仅写性情或早年声名与口音，背景不独立排演',()=>{
 assert.match(check('某人性妒忌，初不许人入。小林敲门。','某人性情妒忌。'),/性情.*背景/u)
 assert.match(check('林生年少时，旧有才名，语音亦楚。小林敲门。','林生年少时，旧有才名，语音亦楚。'),/声名.*口音/u)
 for(const [s,e] of [['某人性妒忌。小林敲门。','某人性情妒忌，起身关门。'],['某人性妒忌。小林敲门。','路人性情妒忌。'],['林生年少时，旧有才名，语音亦楚。小林敲门。','林生开口说话，语音亦楚。']])
  assert.doesNotMatch(check(s,e),/性情.*背景|声名.*口音/u)
})
test('仅有于外犯事的叙述，不能锁定具体处所或裁决人同场',()=>{
 assert.match(check('家仆尝于外犯事，主人欲申宪。','家仆曾在府外犯事，主人想依法处置。'),/于外.*同场/u)
 for(const [s,e] of [['家仆尝于府外犯事，主人欲申宪。','家仆曾在府外犯事，主人想依法处置。'],['家仆尝于外犯事，主人欲申宪。','家仆曾在外犯事。'],['家仆尝于外犯事，主人欲申宪。','家仆曾在外犯事，主人到了府外。']])
   assert.doesNotMatch(check(s,e),/于外.*同场/u)
})
test('单独收束反问的叹词不产生新的动作，原有发言不改',()=>{
 const source='鱼相逐。噫！两人相斗，何异鱼乎！'
 for(const start of ['唉，','噫！','哎呀，']){
  const line=start+'两人相斗，和鱼又有什么不同呢！'
  const check=body=>proseActionErrors(source,{body,events:[line],character_bios:[]}).join()
  assert.match(check('鱼相逐。'+line),/收束反问/u)
  assert.doesNotMatch(check('他叹道：「'+line+'」'),/收束反问/u)
 }
})
test('只以某种处事取向行事不构成剧本动作，真实执行、发言或多动作留待复核',()=>{
 const line={text:'小林以不偏不倚的处事取向行事。',dialogueIds:[]}
 assert.equal(context.onlyDisposition([line]),true)
 for(const rows of [[{...line,dialogueIds:['D1']}],[{...line,text:'小林当场拒绝收礼。'}],[line,{...line,text:'小林将钱退回。'}],[]])
   assert.equal(context.onlyDisposition(rows),false)
})
test('空动作已退修，又明确提交同一空数组时保留阻断，不重复派发',async()=>{
 for(const path of ['visual_events.0.required_actions','visual_events[0].required_actions']){
   const b=plan(),sent=[]
   b.visual_events[0].required_actions=[]
   const out=await developStory({completeJson:async r=>{
     sent.push(r.label)
     return sent.length===1?b:{patches:[{field:path,value:[]}]}
   }},{logline_idea:body},{prose,faithfulProse:true,sparseStateReview:true,targetSec:25,repairLimit:4})
   assert.equal(sent.length,2)
   assert.equal(out.reason,'PRE_CHECK')
   assert.equal(out.failed_items[0].code,'EVENT_STATE')
   assert.equal(out.handoff,null)
 }
})
test('缺项、错字段或多余属性都不等于明确交回同一空表',async()=>{
 for(const patches of [[],[{field:'visual_events.1.required_actions',value:[]}],[{field:'visual_events.0.required_actions',value:[],note:'缺项'}]]){
   const b=plan(),sent=[]
   b.visual_events[0].required_actions=[]
   b.visual_events[2].preconditions.P1='小秋库房'
   const out=await developStory({completeJson:async r=>{
     sent.push(r.label)
     return sent.length===1?b:sent.length===2?{patches}:{patches:[{field:'visual_events.0.required_actions',value:['小秋接管了货箱']}]}
   }},{logline_idea:body},{prose,faithfulProse:true,sparseStateReview:true,targetSec:25,repairLimit:2})
   assert.equal(sent[2],'故事策划师 · 圣经3')
   assert.deepEqual(out.bible.visual_events[0].required_actions,['小秋接管了货箱'])
 }
})
