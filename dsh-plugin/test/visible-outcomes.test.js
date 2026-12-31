import test from 'node:test'
import assert from 'node:assert/strict'
import {checkExtraction} from '../src/story-evidence.mjs'
import {closingOpinionIssue,sourceChecks} from '../src/story-utterances.mjs'
import {scriptCastGuard} from '../src/production/script-cast.mjs'
const cast=[{character_id:'C1',name:'小秋',motivation:'回家'}]
function failures(q,a,v=[],extra={},s={}){
 const e={source_quote:q,speech:[],required_actions:a,required_visual_evidence:v,...extra}
 return checkExtraction({visual_events:[e],world_and_assets:{characters:cast,core_scenes:[{}]}},
   {body:q,events:[q],...s}).map(t=>t.field)
}
test('有真实结局仍须排除混入的叙事结论，不替换原文',()=>{
 const a=['小秋痊愈。','呈现众人将此归因于孝心这一叙事结论，不补造发言。']
 assert.deepEqual(failures('小秋痊愈。',a),['visual_events.0.required_actions'])
 assert.deepEqual(failures('小秋痊愈。',['小秋痊愈。','众人上前迎接小秋。']),[])
})
test('内心判断不能同时作为动作和可见证据，保留已发生的行动',()=>{
 const q='小秋认为有人作弊，向老师报告。',a=['小秋认为有人作弊。','小秋向老师报告。']
 assert.deepEqual(failures(q,a,a),['visual_events.0.required_actions','visual_events.0.required_visual_evidence'])
 assert.deepEqual(failures(q,a.slice(1),a.slice(1)),[])
 assert.deepEqual(failures('小秋认为有人作弊，向老师报告。',['小秋向老师报告。'],['小秋向老师报告。']),[])
})
test('方向意图不是已经走过的路线，不误伤后来的实际行动',()=>{
 const q='小秋逃走，想向西走大路，向东走山路。'
 assert.deepEqual(failures(q,['夜里逃走','意图向西走大路'],['逃走','小秋意图前往大路']),['visual_events.0.required_actions','visual_events.0.required_visual_evidence'])
 assert.deepEqual(failures(q,['夜里逃走'],['逃走']),[])
 assert.deepEqual(failures('小秋向东走山路。',['小秋向东走山路'],['小秋上山']),[])
})
test('人名作主语的独立亲情比较留在正文，保留引语和有动作的尾句',()=>{
 const issue=(ending,seed='鞠爱过于所生。')=>closingOpinionIssue(seed,{ending,body:'他送孩子回家。\n'+ending,events:['他送孩子回家。',ending]})
 assert.match(issue('李先生疼爱小秋，胜过亲生子女。'),/评语/u)
 assert.equal(issue('李先生抱起小秋，胜过亲生子女。'),'')
 assert.equal(issue('他说：「李先生疼爱小秋，胜过亲生子女。」'),'')
 assert.equal(issue('李先生疼爱小秋，胜过亲生子女。','他送孩子回家。'),'')
})
const guard=()=>scriptCastGuard({story:'小秋投稿。小秋直入议事厅。此成笑耳。',original:'小秋投稿。直入议事厅。小秋曰：「好了。」此成笑耳。',
 world:{characters:cast,core_scenes:[{scene_id:'L1',name:'投稿现场（地点未载）'},{scene_id:'L2',name:'议事厅'}]},
 events:[{event_id:'V1',scene_id:'L1',source_quote:'小秋投稿。'},{event_id:'V2',scene_id:'L2',source_quote:'小秋直入议事厅。'}]})
const row=text=>({line:8,text,dialogueIds:[]})
for(const key of ['check','checkRestored'])test(key+' 不把末句评语单列为动作，也不把其他场景的地点倒填给前场',()=>{
 const g=guard()
 assert.match(g[key]('V2',row('小秋答毕，此事成笑。')),/评语/u)
 assert.match(g[key]('V1',row('小秋至议事厅投稿。')),/地点/u)
 for(const [id,s] of [['V1','小秋投稿。'],['V2','小秋直入议事厅。'],['V2','小秋笑了。'],['V1','小秋没有到议事厅。']])
  assert.ok(!g[key](id,row(s)))
 assert.ok(!g[key]('V1',{...row('小秋至议事厅投稿。'),dialogueIds:['D1']}))
})
test('只有间接询问误编台词时只要求修本事件，其他原话错误及锁定稿仍全面核对',()=>{
 const chunks=['小秋说：「来了。」','老师询问小秋迟到的缘由。','小秋答：「堵车。」']
 const f=(last='堵车。',locked=[])=>checkExtraction({world_and_assets:{characters:cast,core_scenes:[{}]},visual_events:chunks.map((source_quote,i)=>({
   source_quote,speech:[{speaker:'小秋',text:['来了。','迟到的缘由',last][i]}],required_actions:['动作']}))},{events:chunks,body:chunks.join(''),locked})
 assert.deepEqual(f().map(e=>e.field),['visual_events.1.speech'])
 assert.match(f()[0].message,/间接/u)
 assert.equal(f('不同').length,3)
 assert.equal(f('堵车。',[{}]).length,3)
})
test('两处地点与改名释义分别给首稿约束',()=>{
 assert.match(sourceChecks('遂就树擒之，斩于原处。'),/地点/u)
 assert.match(sourceChecks('觉来便思去之，不可名狱，遂去二犬，乃改为言。'),/改名/u)
})
import {plan,prose} from './fixtures/gate-evidence.mjs'
import {developStory} from '../src/story-development.mjs'
import {GATE0_RULES} from '../src/production/story-acts.mjs'
import {bioVersion} from '../src/story-biographies.mjs'
test('正文限时可读不能等同影片时长，显式朗读及限字仍受约束',async()=>{
 const speech={speaker:'小秋',direction:'当面说',text:'找到了。'}
 const first=prose.events[0]+'，小秋说：「找到了。」'
 const body=prose.body.replace(prose.events[0],first)
 const draft={...prose,body,events:[first,...prose.events.slice(1)],bio_version:bioVersion(body,prose.character_bios)}
 for(const [requirement,expected] of [['',2],['全文朗读',1],['正文最多10字',1]]){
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
      {rule_id:key,status:'FAIL',evidence:String(total),field:'five_act_narrative.total_char_count',fix_instruction:'将正文压至25秒内可读，并留出必要停顿。'}:
      {rule_id,status:'PASS',evidence:rule_id==='DRAMA_FLAT_ENDING'?prose.events[2]:prose.events[0]})}
  }},{logline_idea:body,requirement},{prose:draft,originalProse:body,faithfulProse:true,targetSec:25,repairLimit:0,sparseStateReview:true})
  assert.equal(calls.length,expected)
  assert.equal(out.reason,'STORY_REVISION')
  if(expected===2){
   assert.match(calls[1].system,/登记发言.*总字数/u)
   assert.equal(out.failed_items[0].fix_instruction,'现场实际动作超时')
  }
 }
})

test('仅一条无引号的提示被录成台词时保留错误并定位，不授权改写其他六场',()=>{
  const chunks=['风起。','小秋说：「走吧。」','灯亮了。','小秋说：「等等。」','她驻足。','大厅响起广播：请走东门。','小秋说：「听见了。」']
  const verify=(changed={},locked=[],events=chunks)=>{
    const words=['','走吧。','','等等。','','请走东门。','听见了。']
    const visual_events=events.map((source_quote,i)=>({source_quote,required_actions:['动作'],
      speech:words[i]?[{speaker:i===5?'广播':'小秋',text:changed[i]??words[i]}]:[]}))
    return checkExtraction({world_and_assets:{characters:[...cast,{name:'广播',motivation:'告知出口'}],core_scenes:[{}]},visual_events},
      {events,body:events.join(''),locked})
  }
  const err=verify()
  assert.deepEqual(err.map(e=>e.field),['visual_events.5.speech'])
  assert.match(err[0].message,/声源/u)
  assert.equal(verify({5:'请走西门。'}).length,7)
  assert.equal(verify({1:'错误'}).length,7)
  assert.equal(verify({},[{}]).length,7)
  assert.deepEqual(verify({},[],chunks.map((c,i)=>i===5?'广播：「请走东门。」':c)),[])
})
