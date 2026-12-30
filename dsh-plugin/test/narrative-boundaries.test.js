import test from 'node:test'
import assert from 'node:assert/strict'
import {proseActionErrors,sourceChecks} from '../src/story-utterances.mjs'
const inspect=(source,body)=>proseActionErrors(source,{body,events:[body],character_bios:[],ending:body}).join('；')
test('方位在门后是相对位置，不能改成指定朝向的城门',()=>{
 for(const [place,side] of [['府城','西'],['京城','北'],['都城','南'],['县城','东']]){
   const raw='旅人徒步及'+place+'门'+side+'。'
   assert.match(inspect(raw,'旅人走到'+place+side+'门。'),/方位/u)
   assert.match(sourceChecks(raw),/方位/u)
 }
})
test('正确转写、另有同名门、引文或路名不作方位互换',()=>{
 for(const [raw,draft] of [['他至县城门西。','他走到县城门的西侧。'],['他至县城西门。','他走到县城西门。'],['他至县城门西，复至县城西门。','他来到县城西门。'],['他问：「至县城门西。」','他走到县城西门。'],['他至县城门西街。','他走到县城西门。']])
   assert.doesNotMatch(inspect(raw,draft),/方位/u)
})
test('无答复且未交代问题，不用姓名补足提问',()=>{
 const source='主人问之，不答，直入内。'
 assert.match(inspect(source,'主人问那人是谁，那人不答，直入内。'),/问话内容/u)
 assert.match(sourceChecks(source),/问话内容/u)
})
test('明确问姓名、保持省略、回答另一个问题均保留',()=>{
 for(const [raw,draft] of [['因问姓名。','他问那人叫什么名字。'],['问之，不答。','他问那人，那人不答。'],['问之，不答。后又问姓名。','他问那人是谁，那人不答。'],['问之，不答。','他问那人，那人不答。后来他问那人是谁。']])assert.doesNotMatch(inspect(raw,draft),/问话内容/u)
})
import {remoteHost,journeyGuide} from '../src/journey-cast.mjs'
import {motionEvidence} from '../src/production/motion-review.mjs'
import {resolveTransitions} from '../src/story-transitions.mjs'
test('新引入的仆人紧接省略主语的梦境，不能径自锁给主人',()=>{
 const raw='郑员外，有管家仆，家称富足。忽梦一人来。'
 assert.match(inspect(raw,'郑员外家资富足，家中有管家仆。郑员外忽梦见一人来。'),/梦者/u)
 assert.match(sourceChecks(raw),/梦者/u)
 assert.doesNotMatch(inspect(raw,'郑员外有管家仆，家称富足。忽梦一人来。'),/梦者/u)
 assert.doesNotMatch(inspect(raw.replace('忽梦','郑员外忽梦'),'郑员外忽梦见一人来。'),/梦者/u)
})
const cast={characters:[{name:'李公',character_id:'C1'},{name:'阿新',character_id:'C2'}],core_scenes:[{scene_id:'L1'}]}
const visit='李公托人向阿新表达歉意，还派门生前去探看。'
const shot={scene_id:'L1',required_characters:['C1','C2'],required_actions:['李公托人向阿新表达歉意','李公派门生探看阿新'],required_visual_evidence:['李公派门生前去探看阿新'],speech:[]}
test('托人转达和派人探看都不能单独确定受访人在现场',()=>{
 assert.deepEqual(remoteHost(visit,shot,cast)?.fields,['required_characters'])
 assert.match(journeyGuide([visit]),/转达/u)
})
test('确有相见、回话、迎接或未列受访者不拦',()=>{
 for(const [q,e] of [[visit+'阿新出门迎接。',shot],[visit,{...shot,speech:[{speaker:'阿新'}]}],[visit,{...shot,required_characters:['C1']}],[visit,{...shot,required_actions:['阿新与门生相见']}],['李公与阿新一同前去探看。',shot]])assert.ok(!remoteHost(q,e,cast))
})
function motion(action){
 const state={tasks:new Map(),records:{},comprehensive:true}
 motionEvidence(state,{id:'M1',action})
 return [...state.tasks.values()].map(x=>x.clause)
}
test('已完成的归程作时间背景时保留会见移动',()=>{
 assert.deepEqual(motion('客人从京城回来后，前往会见县令。'),['前往会见县令'])
})
test('同镜可见的往返和出入保持计时',()=>{
 assert.ok(motion('客人从门口回来，随后走到桌前。').includes('客人从门口回来'))
 assert.ok(motion('客人从门口回来后，举起手里的纸。').includes('客人从门口回来后'))
})
async function audit(previous){
 const quotes=[previous,'隔日，村民取得那种药草。']
 const bible={world_and_assets:{core_props:[{prop_id:'P1',name:'药草'}]},visual_events:quotes.map((q,i)=>({event_id:'V'+i,source_quote:q,preconditions:{P1:'位置未载'},end_state:{P1:'归属未载'}}))}
 const proof={id:'T1',previousQuote:previous,quote:quotes[1],reason:'两次出现只涉及种类',categoryOnly:true}
 const errors=[{transition:{key:'P1',from:0,to:1},message:'不符'}],calls=[]
 const bridge={async completeJson(r){calls.push(r.label);return {rows:[r.label.includes('状态复核')?{...proof,status:'PASS'}:{...proof,kind:'category'}]}}}
 const accepted=await resolveTransitions({bridge,request:{},prose:{body:quotes.join('')},bible,errors,round:1,repairLimit:1,report:()=>{}})
 return {accepted,errors,calls}
}
test('只有复苏结果的原句不足以证明同类物件出现，补证仍无据就阻断',async()=>{
 const {accepted,errors,calls}=await audit('片刻后，病人复苏。')
 assert.equal(accepted.length,0)
 assert.match(errors[0].transitionReview,/物件/u)
 assert.match(calls[1],/补证/u)
})
test('两端有物件依据仍交两次独立审核',async()=>{
 const {accepted,errors,calls}=await audit('商人拿走药草。')
 assert.equal(accepted.length,1)
 assert.equal(errors.length,0)
 assert.match(calls[1],/状态复核/u)
})
