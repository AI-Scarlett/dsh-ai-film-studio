import test from 'node:test'
import assert from 'node:assert/strict'
import {parseSource} from '../src/production/source.mjs'
import {buildMaster,planClips} from '../src/production/planner.mjs'
import {cardOption,selectCard,cardError} from '../src/production/narrative-card.mjs'
const anchor='他合上笔记。',quote='听说把花浸在其中，落花也能结实，和长在树上的没有两样。'
function sample(text=quote){
 const events=[anchor,text]
 const story={body:events.join(''),events,character_bios:[],title:'记录',ending:text,bio_version:'v',stage_review:{status:'passed'}}
 const flow={story,mode:'faithful',inputKind:'prose',eventScopeReview:true}
 const rows=events.map((source_quote,i)=>({source_quote,required_actions:i?[]:[anchor],description:i?'原文以听闻的方式称此事，未记载实际现场。':anchor,speech:[],required_props:[],preconditions:{},end_state:{}}))
 const dev={status:'ABORTED',reason:'PRE_CHECK',bible:{visual_events:rows},failed_items:[{rule_id:'EVENT_STATE',status:'FAIL',field:'visual_events.1.required_actions'}]}
 return {flow,dev}
}
const answer={rows:[{index:1,quote,kind:'post'}]}
test('有据的听闻与传播结果可交独审，正文、归属、顺序和结尾不动',()=>{
 const {flow,dev}=sample(),before=structuredClone(flow)
 const option=cardOption(flow,dev,4)
 const chosen=selectCard(flow.story,option,answer)
 assert.equal(chosen.body,before.story.body)
 assert.equal(chosen.ending,quote)
 assert.deepEqual(chosen.events,[anchor])
 assert.equal(cardError({...chosen,narrativeCard:option}),undefined)
 assert.ok(cardError({...chosen,narrativeCard:{...option,quote:quote.slice(2)}}))
 assert.ok(cardError({...chosen,narrativeCard:option,events:['别的事。']}))
 assert.deepEqual(flow,before)
 const other=sample('聚会散去后，不过一天，他的名声便传遍京城。')
 other.dev.bible.visual_events[1].description='原文未说明名声传播的具体过程。'
 assert.ok(cardOption(other.flow,other.dev,4))
})
test('动作、对白、状态、混合退回、未知来源及越权修改不能改用后期文字',()=>{
 for(const text of ['他打开瓶盖。','他说：「听说城里出了事。」','他听说此事，便离开了。','听说众人逃亡。']){
  const {flow,dev}=sample(text)
  assert.equal(cardOption(flow,dev,4),undefined)
 }
 for(const mutate of [(f,d)=>d.bible.visual_events[1].required_actions.push('取花'),(f,d)=>d.bible.visual_events[1].preconditions.P1='手中',
  (f,d)=>d.bible.visual_events[0].speech.push({}),f=>f.scope='限定',f=>f.locked=['甲'],f=>f.story.body+=quote,
  (f,d)=>d.failed_items.push({field:'场景'}),f=>f.story.narrativeCard={}]){
  const {flow,dev}=sample()
  mutate(flow,dev)
  assert.equal(cardOption(flow,dev,4),undefined)
 }
 const {flow,dev}=sample(),o=cardOption(flow,dev,4)
 for(const bad of [{rows:[]},{...answer,other:true},{rows:[{index:1,kind:'post',quote:quote.slice(2)}]}])
  assert.equal(selectCard(flow.story,o,bad),undefined)
})
test('后期文字归入前一镜，预留阅读时间，正文不转为对白或动作',()=>{
 const source=parseSource('《记录》\n第1场\n场景：书房\n'+anchor+'\n叙事字幕：'+quote)
 assert.equal(source.postTasks.length,1)
 assert.equal(source.dialogues.length,0)
 const master=buildMaster(source)
 assert.equal(master.length,1)
 const plan=planClips(source,master,{vendor:'seedance25@vercel-gateway',modality:'ref_video'},true)
 const clip=plan.clips.at(-1)
 assert.ok(clip.eventIds.includes(source.postTasks[0].eventIds[0]))
 assert.ok(!clip.action.includes(quote))
 assert.ok(clip.minSec>=Array.from(quote).length/5)
 assert.ok((clip.editSec??clip.durationSec)>=clip.minSec)
})
test('阅读时长不可越过单镜上限，字幕不可搭在说话镜头或无锚点位置',()=>{
 for(const [text,maxSec] of [['他合上笔记。',4],['小夏（平静）：“我记得。”',10],['',10]]){
  const source=parseSource('《记录》\n'+text+'\n叙事字幕：'+quote)
  const plan=planClips(source,buildMaster(source),{vendor:'seedance25@vercel-gateway',modality:'ref_video',maxSec},true)
  assert.ok(plan.issues.some(e=>e.severity==='error' && e.message.includes('叙事字幕')))
 }
})
test('已有片尾字幕不受新增的阅读估时约束',()=>{
 const source=parseSource('《记录》\n'+anchor+'\n片尾字幕：'+quote)
 const plan=planClips(source,buildMaster(source),{vendor:'seedance25@vercel-gateway',modality:'ref_video',maxSec:4},true)
 assert.equal(source.postTasks[0].label,'片尾字幕')
 assert.equal(plan.issues.some(e=>e.message.includes('叙事字幕')),false)
})
