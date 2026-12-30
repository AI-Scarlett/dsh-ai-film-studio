import test from 'node:test'
import assert from 'node:assert/strict'
import {staticRelationshipEvents,proseActionErrors} from '../src/story-utterances.mjs'
import {bioErrors} from '../src/story-biographies.mjs'
import {createRunStore,runAutomatic} from '../src/production/automatic.mjs'
import {stageMetrics} from '../src/production/stage-metrics.mjs'

test('单列既有关系需要核实，保留变化与原话',()=>{
 const check=(line,body=line)=>staticRelationshipEvents({events:[line],body,character_bios:[{name:'王东亭'},{name:'谢公'}]})
 for(const line of ['王东亭与谢公交恶。','王东亭和谢公素来不睦。']){
  assert.match(check(line)[0],/关系背景/u)
  assert.deepEqual(check(line,'他说：「'+line+'」'),[])
  assert.deepEqual(check(line,'从此'+line),[])
 }
 for(const line of ['王东亭与谢公自此交恶。','王东亭与谢公交恶，转身走了。','王东亭与李公交恶。'])assert.deepEqual(check(line),[])
})
const seed='若才流及父，当收。儿以咨母。母曰：「汝等虽佳。」儿从之。'
const issues=(body,name='母亲',source=seed)=>proseActionErrors(source,{body,events:[body],character_bios:[{name}]}).join('\n')
test('条件比较不能被转换为才华来源',()=>{
 assert.match(issues('若他们才华流传自父亲，就要收捕。'),/才流及父/u)
 for(const x of ['若他们才华比得上父亲，就要收捕。','他说：「才华来自父亲。」','才华并非来自父亲。'])assert.doesNotMatch(issues(x),/才流及父/u)
})
test('原文明示儿辈问母，群称已登记、引语和只被提及时均不要求再加人物',()=>{
 const body='儿子们把这件事问母亲。儿子们听从了她。'
 assert.match(issues(body),/character_bios.*儿子们/u)
 for(const name of ['许允诸子','儿子们','许家兄弟','二子','孩子们'])assert.doesNotMatch(issues(body,name),/character_bios.*儿子们/u)
 for(const x of ['她保护儿子们。','她说：「儿子们问母亲。」','儿子们没有问母亲。'])assert.doesNotMatch(issues(x),/character_bios.*儿子们/u)
})
test('反复听闻与实际到场不可互换',()=>{
 const check=b=>issues(b,'家人','每闻客来，猫辄遁匿其中。')
 assert.match(check('每逢客来，猫便躲起来。'),/听闻/u)
 for(const x of ['每逢听说客来，猫便躲起来。','每逢客来访的消息传来，猫便躲起来。','每逢雨来，猫便躲起来。','他说：「每逢客来，猫便躲起来。」'])assert.doesNotMatch(check(x),/听闻/u)
})
test('小传跨行引文具体到字段',()=>{
 const evidence='甲。\r\n乙。'
 assert.match(bioErrors([{name:'甲',tier:'C',behavior:'等候',evidence}],evidence).join(' '),/character_bios\[0\].*evidence.*同一行/u)
})
async function failed(extra,meter=false){
 const store=createRunStore(':memory:'),runId='local-rejection-001'
 try{
  const bridge={async completeJson(req){
   if(meter)req.onUsage({observed_tokens:4})
   throw Object.assign(new Error('stop'),{code:'SUPERVISOR_FINDING'},extra)
  }}
  const r=await runAutomatic({runId,text:'《钟铺》\n第一场 内 钟表店 日\n小夏抬起头。\n小夏：“慢慢来。”',selection:{provider:'unit',model:'offline'},options:{maxRequests:1}},{store,bridge})
  const s=store.read(runId)
  assert.equal(s.usage.requests,1)
  assert.equal(s.usage.failed,1)
  return [r,s,stageMetrics(s)[0]]
 }finally{store.close()}
}
test('本地拒派预占预算，单列统计，实际零请求',async()=>{
 const [r,s,row]=await failed({not_dispatched:true})
 assert.equal(r.summary.model_requests,0)
 assert.equal(r.summary.request_attempts,1)
 assert.equal(r.summary.not_dispatched,1)
 assert.equal(s.usage.notDispatched,1)
 assert.equal(s.usage.byRole['00'].generation.notDispatched,1)
 assert.equal(row.notDispatched,1)
 assert.equal(row.transportSuccess,null)
 assert.equal(row.missingReports,0)
 const trace=[...s.trace,{...s.trace.find(t=>t.kind==='request'),status:'returned',usage:{}}]
 assert.equal(stageMetrics({...s,trace})[0].transportSuccess,1)
})
test('未知、已发送、计费、任务和输出证据均保守计数',async()=>{
 for(const e of [{not_dispatched:false},{cause:{sent:true}},{details:{requestSent:true}},{billing_uncertain:true},{response:{task_id:'t'}},{observed_tokens:1},{output:'x'},{usage:{input_tokens:5}},{cause:{response:{status:503}}},{meter:true}]){
  const [r,s]=await failed({not_dispatched:true,...e},e.meter)
  assert.equal(r.summary.model_requests,1)
  assert.equal(s.usage.notDispatched,undefined)
 }
})
import {resolveTransitions} from '../src/story-transitions.mjs'
test('惯常动作转入某日个案，场记与独审都核对依据，否决仍有效',async()=>{
 const prev='每逢下雨，他便收起伞。',now='一日，他收起伞。'
 const bible={world_and_assets:{core_props:[{prop_id:'P1',name:'伞'}]},
  visual_events:[{event_id:'V1',source_quote:prev,preconditions:{P1:"未载"},end_state:{P1:'收起'}},
   {event_id:'V2',source_quote:now,preconditions:{P1:'位置未载'},end_state:{P1:'收起'}}]}
 const errors=[{transition:{key:'P1',from:0,to:1},message:'核实'}]
 const calls=[]
 const bridge={completeJson:async r=>{
  const p=JSON.parse(r.prompt)
  calls.push([p.habitIds,r.system])
  return {rows:[{id:'T1',quote:prev+now,reason:'核对惯例与当日行为',...(p.changes?{kind:'elapsed'}:{status:'FAIL'})}]}
 }}
 const receipts=await resolveTransitions({bridge,bible,errors,request:{},prose:{body:prev+now},round:1,repairLimit:2,report(){}})
 assert.equal(calls.length,2)
 for(const [ids,system] of calls){assert.deepEqual(ids,['T1']);assert.match(system,/惯常/u)}
 assert.deepEqual(receipts,[])
 assert.equal(errors.length,1)
})
