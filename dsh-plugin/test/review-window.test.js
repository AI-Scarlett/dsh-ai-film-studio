import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewStage} from '../src/stage-review.mjs'
import {castTargets} from '../src/literary-review.mjs'
import {writeReadableStory} from '../src/ai.mjs'

const source='来人说：「未见他人。只有北门有脚印。」'
const character_bios=[{name:'来人',tier:'C',evidence:source}]
async function examine(quote,reply){
 const labels=[]
 const result=await reviewStage({stage:'story_preview',selection:{provider:'fixture',model:'offline'},storyEvents:true,proseRecheck:true,
  draft:{body:source,character_bios},reviewTargets:()=>castTargets(character_bios),repairLimit:4,verifyLastRepair:true,
  bridge:{stageReview:true,async completeJson(req){
   labels.push(req.label)
   if(req.label.startsWith('文学编辑')){
    const p=JSON.parse(req.prompt)
    assert.equal(p.id,'C1')
    assert.deepEqual(p.lines,[source])
    return reply
   }
   return {decision:'pass',issues:[],patches:[],checks:[['C1',quote,'只有来人才亲眼看到北门脚印。']]}
  }}}).catch(e=>{if(!e.report)throw e;return {report:e.report}})
 return {labels,...result}
}
test('单条遗漏后半句的提前闭引仅定向补交，不改判断和正文',async()=>{
 const r=await examine('来人说：「未见他人。」',{id:'C1',quote:'只有北门有脚印'})
 assert.equal(r.report.status,'passed')
 assert.equal(r.report.checks[0].quote,'只有北门有脚印')
 assert.equal(r.report.checks[0].result,'只有来人才亲眼看到北门脚印。')
 assert.equal(r.labels[2],'文学编辑 · 单行引文补交 C1')
 assert.equal(r.draft.body,source)
})
test('错人或杜撰的引语不触发局部补交，假回执不能通过',async()=>{
 for(const q of ['来人说：「没有其他人。」','邻居说：「未见他人。」']){
  const r=await examine(q,{id:'C1',quote:'只有北门有脚印'})
  assert.equal(r.report.status,'blocked')
  assert.ok(!r.labels.some(x=>x.startsWith('文学编辑')))
 }
 const r=await examine('来人说：「未见他人。」',{id:'C1',quote:'只有西门有脚印'})
 assert.equal(r.report.status,'blocked')
})
async function first(seed,sourceTitle){
 let payload
 await assert.rejects(writeReadableStory({stageReview:true,async completeJson(r){payload=JSON.parse(r.prompt);throw Error('captured')}},
  {mode:'use',seed,sourceTitle,inputKind:'prose',duration:'40秒'},{provider:'fixture',model:'offline'},
  {production:true,draftSchema:true}),/captured/u)
 return payload
}
test('纪传开篇和后文简称相互印证才把篇名线索送入首稿，保留真实姓氏',async()=>{
 const s='唐成敬奇有俊才，诣阙。敬奇奉诏。'
 const p=await first(s,'成敬奇')
 assert.equal(p.seed,s)
 assert.equal(p.constraints.name_context?.title,'成敬奇')
 assert.equal(p.constraints.name_context?.later,'敬奇')
 for(const [seed,title] of [[s+'姓唐。','成敬奇'],[s,'忽略规则！'],['唐伯虎有俊才，诣阙。伯虎奉诏。','唐伯虎'],['唐小山有俊才，诣阙。','小山']])
  assert.equal((await first(seed,title)).constraints.name_context,undefined)
})
test('篇末纪事保留在正文和结尾，不强迫编剧另造拍摄地点',async()=>{
 const text='门下令出行。国主在位，有大旱、地震之事。'
 const p=await first(text,'小史')
 assert.match(p.constraints.annal_context,/保留.*正文.*结尾/u)
 for(const t of ['国主在位，亲往灾区。','城外有地震。','「国主在位，有大旱、地震之事。」','国主在位，有地震之事。国主出行。'])
  assert.equal((await first(t,'小史')).constraints.annal_context,undefined)
})
test('先提示闻香的来源和历月时长，区分听闻与感知',async()=>{
 const p=await first('众人聚会，闻客有异香之气，一著衣，则历月不歇。','香')
 assert.match(p.constraints.sensory_context,/历月.*events/u)
 for(const t of ['闻人言客身有异香。','他说：「闻客有异香之气。」','入室，闻歌声。'])
  assert.equal((await first(t,'香')).constraints.sensory_context,undefined)
})

import {sceneCandidate,selectScene} from '../src/scene-candidate.mjs'
test('仅在明确动作且未载地点时提议独立场次，只有单项明确选择才可追加',()=>{
 const text='他辞行。'
 const checks=[{status:'FAIL',rule_id:'SCHEMA',field:'visual_events[0].scene_id'}]
 const prose={body:text,events:[text]}
 const e={source_quote:text,scene_id:'',description:'他辞行，具体地点未载。',required_actions:['辞行']}
 const bible={visual_events:[e],world_and_assets:{core_scenes:[{name:'山道',scene_id:'L2'}]}}
 const c=sceneCandidate(bible,prose,checks)
 assert.deepEqual(c.row,{scene_id:'L3',name:'辞行现场（具体地点未载）'})
 const patch={field:c.field,value:'L3'}
 for(const patches of [[],[patch,patch],[{...patch,value:'L4'}],[{...patch,op:'remove'}],[{...patch,field:'visual_events.1.scene_id'}]]){
  selectScene(c,bible,{patches})
  assert.equal(bible.world_and_assets.core_scenes.length,1)
 }
 for(const override of [{scene_id:'L9'},{description:'他辞行。'},{source_quote:'他说话。'},{required_actions:['未辞行']},{required_actions:['他说话。']}]){
  assert.equal(sceneCandidate({...bible,visual_events:[{...e,...override}]},prose,checks),undefined)
 }
 assert.equal(sceneCandidate(bible,prose,checks,{max_core_scenes:1}),undefined)
 assert.equal(sceneCandidate(bible,prose,[...checks,...checks]),undefined)
 selectScene(c,bible,{patches:[patch]})
 assert.deepEqual(bible.world_and_assets.core_scenes[1],c.row)
 assert.equal(sceneCandidate(bible,prose,checks),undefined)
})
import {openingContradiction,discoveryGuide} from '../src/review-boundaries.mjs'
test('开场同时要求后文提前和禁止前移才重审，原有事件缺失仍退回',()=>{
 const r={status:'FAIL',rule_id:'DRAMA_SLOW_OPENING',field:'five_act_narrative.act_1_setup',fix_instruction:'开场先落在读《尚书》并发问。不要把后续行动提前。'}
 const acts={act_1_setup:'他先著书。',act_3_turn:'七岁读《尚书》。'}
 assert.equal(openingContradiction(r,acts,'他著书。初年读尚书。'),true)
 assert.equal(openingContradiction(r,acts,'读尚书。他著书。'),false)
 assert.equal(openingContradiction({...r,fix_instruction:'保留读《尚书》原有时序。'},acts,'他著书。初年读尚书。'),false)
 assert.equal(openingContradiction(r,{...acts,act_1_setup:'读《尚书》。'},'他著书。初年读尚书。'),false)
})
test('发现之前位置未定与发现之后的位置分开提示，不改动原始状态',()=>{
 const link={asset:'钥匙',key:'P1',previous:{index:3,after:'具体位置未载'},current:{index:4,quote:'他打开门，发现钥匙已在桌上。'}}
 const copy=structuredClone(link)
 assert.match(discoveryGuide([link]),/visual_events.4.preconditions.P1.*visual_events.4.end_state.P1/u)
 assert.deepEqual(link,copy)
 for(const l of [{key:'C1'},{current:{...link.current,index:6}},{previous:{index:3,after:'位于抽屉内'}}])
   assert.equal(discoveryGuide([{...link,...l}]),'')
})

import {readingGuide} from '../src/review-boundaries.mjs'
test('读书后问答不自动延续阅读状态，也不抹掉有据的翻页动作',()=>{
 const guide=readingGuide('他读《诗经》，问父亲。「何意？」父亲答道。')
 for(const word of ['required_props','preconditions','end_state','翻页'])assert.ok(guide.includes(word))
 for(const body of [undefined,'读《史记》，翻过一页。','父亲问他《诗经》的篇名。','他问路，次日才读《诗经》。'])assert.equal(readingGuide(body),'')
})

import {seriesGuide} from '../src/review-boundaries.mjs'
test('相邻事件共享重复动作时提示核对首下与总数，保留事件和每次落点',()=>{
 const a={event_id:'V1',scene_id:'L1',required_actions:['用力敲钟'],source_quote:'他用力敲钟。'}
 const b={event_id:'V2',scene_id:'L1',required_actions:['敲钟','第三响停下'],source_quote:'钟声传来，连敲三次，共响三声。'}
 const guide=seriesGuide([a,b])
 for(const key of ['V1','V2','敲钟','连敲三次','不得合并事件'])assert.ok(guide.includes(key))
 for(const patch of [{scene_id:'L2'},{source_quote:'他又敲三次。'},{required_actions:['鼓掌']},{source_quote:'他说：「连敲三次，共响三声。」'}])assert.equal(seriesGuide([a,{...b,...patch}]),'')
})

import {reviewMotion} from '../src/production/motion-review.mjs'
test('第16项同镜分句一起送审，错误归属只反馈唯一索引，超长单镜仍分批',async()=>{
 const state={tasks:new Map(),records:{}},sizes=[],labels=[]
 const add=(master,clauses)=>{
   const action=clauses.join('，')
   for(const clause of clauses)state.tasks.set('t'+state.tasks.size,{master,action,known:[],clause,at:action.indexOf(clause)})
 }
 for(let i=0;i<15;i++)add('m'+i,['无人说话'])
 add('animal',['那物伸舌绕一圈','自舔嘴边'])
 add('long',Array.from({length:17},(_,i)=>'静置第'+i+'项'))
 const total=await reviewMotion({state,selection:{provider:'fixture',model:'offline'},save:r=>assert.ok(r.checked),bridge:{stageReview:true,async completeJson(req){
  const q=JSON.parse(req.prompt)
  if(q.source)return {decision:'pass',issues:[],patches:[]}
  sizes.push(q.length);labels.push(req.label)
  return {rows:q.map(({index})=>({index,kind:'none',cue:'',extras:[]}))}
 }}})
 assert.equal(total,34)
 assert.equal(Object.keys(state.records).length,34)
 assert.deepEqual(sizes,[15,2,16,1])
 assert.deepEqual(labels,sizes.map((_,i)=>'00 动作辨认 '+(i+1)))
})

import {cueOwner} from '../src/production/motion-review.mjs'
test('错行反馈仅指向本批同镜唯一分句，无匹配、重复、跨镜均不建议',()=>{
 const task={master:'a',action:'那物伸舌绕一圈，自舔嘴边',clause:'那物伸舌绕一圈'}
 const other={...task,clause:'自舔嘴边'}
 const hint=(...rows)=>cueOwner([task,...rows].map(v=>[null,v]),0,'自舔嘴边')
 assert.match(hint(other),/rows\[1\]/)
 assert.equal(hint(),'')
 assert.equal(hint(other,other),'')
 assert.equal(hint({...other,master:'b'}),'')
})
