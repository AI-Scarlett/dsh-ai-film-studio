import test from 'node:test'
import assert from 'node:assert/strict'
import {proseLabelErrors,proseLabelCues,sourceChecks} from '../src/story-utterances.mjs'
test('又名转写为景象又叫时仍提示核实名称，不改真实呼喊',()=>{
 const cues=proseLabelCues('故又名「鬼市」云。')
 assert.equal(proseLabelErrors(cues,'这景象又叫「鬼市」。').length,1)
 for(const s of ['她又叫「鬼市」。','他大叫：「鬼市！」','这景象又叫鬼市。','这景象又叫「仙楼」。','他说：「这景象又叫『鬼市』。」'])assert.deepEqual(proseLabelErrors(cues,s),[])
})
test('续娶不足以推定亲生母子，保留原文明示身份',()=>{
 assert.match(sourceChecks('继娶少妇。二子恐其复育。'),/母子/)
 for(const s of ['继娶少妇。','娶妻，生二子。','继娶少妇，后生二子。','他说：「继娶少妇，二子恐其复育。」'])assert.doesNotMatch(sourceChecks(s),/母子/)
})
import {indirectSpeechGuide} from '../src/story-utterances.mjs'
test('间接要求不补台词，按事件发言表限制，保留相邻发言',()=>{
 const action={event_id:'V2',required_actions:['主人请二人交谈'],speech:[]}
 const guide=indirectSpeechGuide([action,{...action,event_id:'V3',speech:[{speaker:'主人'}]}])
 assert.match(guide,/V2.*不补/u);assert.ok(!guide.includes('V3'))
 assert.equal(indirectSpeechGuide([{...action,speech:null}]),'')
 assert.equal(indirectSpeechGuide([{...action,required_actions:['主人前往客厅']}]),'')
})
test('明确名称不可改成试题，保留不相干的同名书目',()=>{
 const cues=proseLabelCues('故又名「鬼市」云。')
 assert.equal(proseLabelErrors(cues,'这景象又叫《鬼市》。').length,1)
 for(const text of ['他读《鬼市》。','这景象又叫鬼市。','这景象又叫《仙楼》。'])assert.deepEqual(proseLabelErrors(cues,text),[])
})

import {checkExtraction} from '../src/story-evidence.mjs'
test('全稿少一条发言只退回对应事件，不能借同词内引号补对白',()=>{
 const events=['甲说：「有『红梅』。」','他转身出门。','这可和「红梅」一并传作笑谈。']
 const story={body:events.join(''),events}
 const bible={world_and_assets:{core_scenes:[{}],characters:[{name:'甲',motivation:'寻人'}]},visual_events:events.map((source_quote,i)=>({source_quote,speech:i?[]:[{speaker:'甲',text:'有『红梅』。'}]}))}
 const fields=()=>checkExtraction(bible,story).filter(e=>e.field.endsWith('.speech')).map(e=>e.field)
 assert.deepEqual(fields(),['visual_events.2.speech'])
 assert.match(checkExtraction(bible,story).find(e=>e.field.endsWith('.speech')).message,/不补/)
 bible.visual_events[1].source_quote='他走了。'
 assert.equal(fields().length,3)
 bible.visual_events[1].source_quote=events[1]
 story.locked=[{speaker:'甲',text:'有『红梅』。'}]
 assert.equal(fields().length,3)
})

import {stateWriteGuide} from '../src/review-boundaries.mjs'
test('同一退修同时涉及道具登记、整表与单键时提示唯一写法，其他授权不变',()=>{
 const paths=['required_props','preconditions.P3','preconditions','end_state'].map(s=>('visual_events.5.'+s).split('.'))
 assert.match(stateWriteGuide(paths),/visual_events\.5\.preconditions.*禁止另交/)
 for(const subset of [paths.slice(1),paths.slice(0,2),paths.slice(2),[paths[0],paths[1],['visual_events','6','preconditions']]])assert.equal(stateWriteGuide(subset),'')
})

import {reviewStage} from '../src/stage-review.mjs'
test('导演已采纳的结果画面只由独审按现稿判定，不把旧指令当成新结论',async()=>{
 const seen=[]
 const bridge={stageReview:true,async completeJson(req){
  seen.push(JSON.parse(req.prompt))
  if(seen.length===1)return {decision:'repair',issues:['CLIP_002 没有明确可见的结果画面'],patches:[{path:['shots',0,'action'],basis:'creative',value:'书合在桌上，手已离开。'}]}
  return {decision:'pass',issues:[],patches:[]}
 }}
 const draft={shots:[{shot_id:'CLIP_002',action:'表现收书后的结果。'}]}
 await reviewStage({bridge,stage:'crew_director',role_id:'04',draft,selection:{provider:'fixture',model:'offline'},allowPatch:()=>true,
  verifyLastRepair:true,redesignScope:{key:'shots',ids:['CLIP_002']}})
 assert.equal(seen.length,2)
 assert.match(seen[1].feedback.join(),/当前动作.*同义/)
 assert.equal(seen[1].draft.shots[0].action,'书合在桌上，手已离开。')
})
test('造型独审前置只读边界，拒绝发型的同时撤回整批，只接收重新提交的衣着',async()=>{
 const asset={character_id:'C1',visual_dna_locked:{hair:'短发'},base_reference_sheet_spec:{base_attire:'素衣'}}
 const seen=[]
 const patch=(a,b,value)=>({path:['character_visual_assets',0,a,b],basis:'creative',value})
 const repair=patches=>({decision:'repair',issues:['核实服装轮廓'],patches})
 const bridge={stageReview:true,async completeJson(req){
  seen.push({system:req.system,...JSON.parse(req.prompt)})
  if(seen.length===1)return repair([patch('base_reference_sheet_spec','base_attire','未采用'),patch('visual_dna_locked','hair','长发')])
  if(seen.length===2)return repair([patch('base_reference_sheet_spec','base_attire','窄袖')])
  return {decision:'pass',issues:[],patches:[]}
 }}
 const res=await reviewStage({bridge,stage:'crew_character_designer',role_id:'07',draft:{character_visual_assets:[asset]},selection:{provider:'fixture',model:'offline'},allowPatch:()=>true,verifyLastRepair:true})
 assert.match(seen[0].system,/visual_dna_locked.*只读/)
 assert.match(seen[1].feedback.join(),/锁定.*整批/)
 assert.deepEqual(seen[1].draft.character_visual_assets[0],asset)
 assert.deepEqual(res.draft.character_visual_assets[0],{...asset,base_reference_sheet_spec:{base_attire:'窄袖'}})
})

import {physicalBeats,stagingDefects} from '../src/storyboard/staging.mjs'
test('接住促请与话锋不是实物交接，保留同句实物、提问纸条和话筒',()=>{
 const stage={limit:1,windowSec:2.616,timeline:[]}
 for(const action of ['接住促请','接住张茂先的促请，保持原位。','接过话锋','接住对方的问话','接过话题后回答']){
   assert.deepEqual(physicalBeats(action),[],action)
   assert.deepEqual(stagingDefects(stage,{action}),[])
 }
 for(const action of ['接住话筒','接住话题卡','接过问话记录','接住促请信','接住促请，接住折扇。']){
   assert.equal(physicalBeats(action).filter(b=>b.kind==='exchange').length,1,action)
   assert.match(stagingDefects(stage,{action}).join(),/3.15/)
 }
})
