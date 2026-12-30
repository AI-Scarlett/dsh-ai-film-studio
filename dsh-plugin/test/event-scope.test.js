import assert from 'node:assert/strict'
import test from 'node:test'
import {eventScopeCandidate,eventScopeTargets} from '../src/production/event-scope.mjs'
const events=['他性情孤僻。','他敲门。','门开了。']
const story={events,body:events.join(''),stage_review:{status:'passed'},bio_version:'yes',title:'敲门',character_bios:[],ending:events[2]}
const flow={story,mode:'faithful',inputKind:'prose',eventScopeReview:true}
const failure={field:'visual_events.0.required_actions',status:'FAIL',rule_id:'EVENT_STATE'}
const development={reason:'PRE_CHECK',status:'ABORTED',failed_items:[failure],bible:{visual_events:events.map((source_quote,i)=>({source_quote,required_actions:i?[source_quote]:[],speech:[],required_props:[],preconditions:{},end_state:{}}))}}
const reply={rows:[{index:0,quote:events[0],kind:'background'}]}
test('空动作返修只提请核实，不修改原稿，保留完整正文、结尾、其他事件和小传',()=>{
 const original=structuredClone(story)
 const ids=eventScopeTargets(flow,development,2)
 assert.deepEqual(ids,[0])
 assert.deepEqual(eventScopeCandidate(story,ids,reply),{title:story.title,body:story.body,ending:story.ending,events:events.slice(1),character_bios:[]})
 assert.deepEqual(story,original)
})
test('锁定、重复派发、越界、混合错误及包含实物或发言的场景均保留原阻断',()=>{
 for(const change of [{scope:'只改开头'},{locked:['原话']},{revisions:[{eventScope:[0]}]},{eventScopeReview:false},{mode:'original'}])
   assert.equal(eventScopeTargets({...flow,...change},development,2),undefined)
 assert.equal(eventScopeTargets(flow,development,0),undefined)
 for(const edit of [d=>d.failed_items.push({...failure,field:'visual_events[1].preconditions'}),d=>d.failed_items[0].field='visual_events.9.required_actions',d=>d.bible.visual_events[0].speech.push({}),d=>d.bible.visual_events[0].required_props.push('P1'),d=>d.bible.visual_events[0].end_state.P1='移走',d=>d.bible.visual_events[0].source_quote='其他句子']){
   const d=structuredClone(development);edit(d)
   assert.equal(eventScopeTargets(flow,d,2),undefined)
 }
})
test('作者未确认、改动引文、夹带整稿或改用其他下标均不可删项',()=>{
 for(const r of [null,{rows:[]},{...reply,body:'替换正文'},...[{kind:'action'},{quote:'改写'},{index:2},{value:'夹带'}].map(x=>({rows:[{...reply.rows[0],...x}]}))])
   assert.equal(eventScopeCandidate(story,[0],r),undefined)
})

import {developStory} from '../src/story-development.mjs'
import {GATE0_RULES} from '../src/production/story-acts.mjs'
import {body,prose,plan,events as quotes} from './fixtures/gate-evidence.mjs'
const rule_id='AI_MATERIAL_LOGIC_ERR'
const refusals=quotes.slice(0,2).map(evidence=>({rule_id,evidence,status:'FAIL'}))
const full=refusals.map((x,i)=>({...x,field:'visual_events['+i+'].description',fix_instruction:'核对本项对应描述'}))
async function audit(supplement,initial=refusals){
 const calls=[],bible=plan()
 bible.visual_events[2].preconditions.P1='小秋库房'
 const out=await developStory({completeJson:async r=>{
   if(r.label.includes('圣经1'))return bible
   if(!r.label.includes('Gate0'))return {}
   calls.push(r)
   if(r.repair)return {checks:supplement}
   return {checks:[...GATE0_RULES.filter(k=>k!==rule_id).map(rule_id=>({rule_id,status:'PASS',evidence:rule_id==='DRAMA_FLAT_ENDING'?quotes[2]:quotes[0]})),...initial]}
 }},{logline_idea:body},{prose,originalProse:body,faithfulProse:true,targetSec:25,repairLimit:0,sparseStateReview:true})
 return {calls,out}
}
test('同一规则多条退回缺字段，按原引文一次补齐，不能丢失第二处问题',async()=>{
 const {calls,out}=await audit([...full].reverse())
 assert.equal(calls.length,2)
 assert.ok(calls[1].repair)
 assert.match(calls[1].system,/不得改判/u)
 assert.equal(out.reason,'GATE0')
 assert.deepEqual(out.review.failed_fields,full.map(x=>x.field))
 assert.equal(out.review.passed,false)
})
test('缺字段退回不得改判，少答、换引文或伪造字段继续阻断',async()=>{
 for(const supplement of [[{...full[0],status:'PASS'}],full.slice(0,1),[{...full[0],field:'visual_events[55].description'},full[1]],[]]){
   const {out}=await audit(supplement)
   assert.equal(out.reason,'GATE0')
   assert.ok(!out.review.passed && !out.handoff)
   assert.equal(out.failed_items[0].related[0].evidence,quotes[1])
 }
})

import {prepareStory} from '../src/production/story-first.mjs'
import {contentHash} from '../src/production-spec.mjs'
import {reviewPass} from './fixtures/review.mjs'
import {runAutomatic,createRunStore} from '../src/production/automatic.mjs'
import {LlmBridge,LlmBridgeError} from '../src/llm.mjs'
const selection={provider:'offline',model:'fixture'}
import {bioVersion} from '../src/story-biographies.mjs'
const expanded=body.replace('一周后。','一周后，货箱还没有送到，小秋担心辜负托付。')
async function exercise(mode){
 const approved={...prose,body:expanded,bio_version:bioVersion(expanded,prose.character_bios),events:[quotes[0],'天亮了。',...quotes.slice(1)],title:'货箱',ending:quotes[2],stage_review:{status:'passed'}}
 const f={...flow,story:approved,sourceHash:contentHash(body),targetSec:25,limits:{},locked:[],sparseStateReview:true}
 const b=plan(),calls=[]
 b.visual_events[2].preconditions.P1='小秋库房'
 b.visual_events.splice(1,0,{...b.visual_events[0],event_id:'E4',description:'天亮了。',required_props:[],required_actions:[],preconditions:{},end_state:{},required_visual_evidence:['天亮了。']})
 let audit=0,extracted=0
 const bridge={stageReview:true,async completeJson(req){
   calls.push(req.label)
   if(req.label.includes('圣经1')){
     if(++extracted===2)throw Error('reextracted')
     return structuredClone(b)
   }
   if(req.label.startsWith('故事策划师'))return {patches:[{field:'visual_events.1.required_actions',value:[]}]}
   if(req.label.includes('空动作归属核实'))return {rows:[{index:1,quote:'天亮了。',kind:mode==='decline'?'action':'background'}]}
   if(req.label.includes('story_preview')){
     audit++
     assert.deepEqual(JSON.parse(req.prompt).source.omitted,['天亮了。'])
     if(mode==='edit')return {decision:'repair',issues:['改稿'],patches:[{path:['title'],value:'替换',basis:'source'}]}
     return reviewPass(req)
   }
   throw Error(req.label)
 }}
 let error
 try{await prepareStory({selection,text:body,options:{maxRepairPasses:2},storyFlow:f},bridge,new AbortController().signal,()=>{},()=>{})}
 catch(e){error=e.message}
 return {f,approved,error,audit,extracted,calls}
}
test('空动作分类和只读复核均确认才整篇重提，不沿用旧档案',async()=>{
 const a=await exercise('pass')
 assert.equal(a.error,'reextracted',JSON.stringify([a.calls,a.error]))
 assert.equal(a.audit,1)
 assert.deepEqual(a.f.story.events,quotes)
 assert.deepEqual(a.f.revisions[0].story,a.approved)
 assert.deepEqual(a.f.story.body,expanded)
})
test('作者未同意或复核试图改稿，原稿和预检阻断均保留',async()=>{
 for(const mode of ['decline','edit']){
   const a=await exercise(mode)
   assert.ok(a.calls.some(l=>l.includes('空动作归属核实')),a.error)
   assert.equal(a.extracted,1)
   assert.equal(a.audit,mode==='edit'?1:0)
   assert.equal(a.f.story,a.approved)
   assert.equal(a.f.development.reason,'PRE_CHECK')
 }
})

async function doctor(t,extra={}){
 const store=createRunStore(':memory:'),calls=[]
 t.after(()=>store.close())
 const runId='doctor-format-001',raw='{"checks":}'
 const bridge={stageReview:true,current:()=>selection,async completeJson(r){
   calls.push(r.label)
   if(r.label?.includes('crew_script_doctor')){
     r.onUsage({status:'success',output_chars:raw.length,observed_output_tokens:8,...extra.metrics})
     if(extra.fake)throw new LlmBridgeError('bad','LLM_BAD_JSON',{kind:'bad_syntax',output_chars:raw.length})
     return LlmBridge.prototype.completeJson.call({complete:async()=>raw},r)
   }
   if(r.label?.startsWith('智能复核'))return reviewPass(r)
   if(r.role_id==='00')return {summary:'钟表店',evidence:[4],cast:['小夏'],shots:[],turns:[{line:4,speaker:'小夏',text:'慢慢来。',mode:'on_screen'}]}
   if(r.role_id==='01')return {scene_blocks:[{scene_block_id:'S001',scene_name:'钟表店',event_ids:['E001','E002'],action_and_dialogue:[{type:'action',content:'小夏抬起头。'},{type:'dialogue',speaker:'小夏',line:'慢慢来。'}]}]}
   if(r.role_id==='02')return {overall_score:91,issues:[]}
   throw Error('unexpected '+r.label)
 }}
 const result=await runAutomatic({runId,selection,text:'《钟铺》\n第一场 内 钟表店 日\n小夏抬起头。\n小夏：“慢慢来。”',
   options:{storyMode:'direct',maxRequests:extra.limit||10,approvalMode:'unattended',concurrency:1}},{store,bridge})
 return {calls,state:store.read(runId),result,n:calls.filter(x=>x.includes('crew_script_doctor')).length}
}
test('剧本医生格式失败保留真实错误并逐笔记账，最多三次，不放行',async t=>{
 const a=await doctor(t)
 assert.equal(a.n,3,JSON.stringify([a.calls,a.result.error]))
 assert.equal(a.state.usage.failed,3)
 assert.equal(a.state.usage.requests,a.calls.length)
 assert.ok(!a.state.unattended.uncertain)
 assert.equal(a.result.status,'blocked')
 assert.equal((await doctor(t,{limit:a.calls.length-2})).n,1)
})
test('伪造格式失败、部分返回、计量不符、费用不明均不得重发',async t=>{
 for(const opt of [{fake:true},{metrics:{partial:true}},{metrics:{output_chars:1}},{metrics:{billing_uncertain:true}}]){
   const a=await doctor(t,opt)
   assert.equal(a.n,1,JSON.stringify([a.calls,a.result.error]))
   assert.equal(a.state.unattended.uncertain,true)
 }
})

import {reviewStage} from '../src/stage-review.mjs'
test('剧本医生短引文格式纠错保持原判和原目标，不重新派整篇',async()=>{
 const source='他牵着那匹刚刚找到的马走过村口，一眼看到了门前久候的父亲，便立即上前问候。'
 const calls=[]
 const {report}=await reviewStage({stage:'crew_script_doctor',role_id:'02',draft:{items:[]},source:{},selection,
   reviewTargets:()=>[{id:'S1',label:'E1',source,passages:[source]}],bridge:{stageReview:true,completeJson(r){
     calls.push(r)
     if(calls.length===1)return {decision:'pass',issues:[],patches:[],checks:[['S1',source,'保留父亲久候的画面，删去会失去回家时的情感铺垫。']]}
     if(calls.length===2)throw Object.assign(Error('malformed'),{code:'LLM_BAD_JSON'})
     return {quotes:[['S1','门前久候的父亲']]}
   }}})
 assert.equal(calls.length,3)
 assert.equal(calls[2].prompt,calls[1].prompt)
 assert.match(calls[2].system,/上次格式无法解析/u)
 assert.equal(report.quoteRetry.accepted,true)
})
test('已存在的知情键只读，部分缺项只补指定一端，不改同表其他键',async()=>{
 const field='visual_events.1.preconditions'
 for(const patch of [{field:field+'.K2',value:'尚未知去向'},{field:field+'.K1',value:'改写'},{field,value:{K2:'删除原键'}}]){
   const b=plan(),calls=[]
   b.world_and_assets.core_props.pop()
   Object.assign(b.visual_events[1],{required_props:[],preconditions:{K1:'已接管'},end_state:{K1:'已接管',K2:'已知去向'}})
   b.visual_events[2].preconditions.P1='小秋库房'
   const out=await developStory({completeJson:async r=>{
     calls.push(r)
     if(r.label.includes('圣经1'))return b
     if(r.label.includes('圣经2'))return {patches:[patch]}
     return {}
   }},{logline_idea:body},{prose,originalProse:body,faithfulProse:true,targetSec:29,repairLimit:1,sparseStateReview:true})
   assert.match(calls[0].system,/跨时段的独立行动/u)
   assert.ok(calls[1].prompt.includes(field+'.K2'))
   const ok=patch.field===field+'.K2'
   assert.deepEqual(out.bible.visual_events[1].preconditions,ok?{K1:'已接管',K2:'尚未知去向'}:{K1:'已接管'})
   if(!ok)assert.equal(out.failed_items[0].code,'PATCH_REJECTED')
 }
})
test('同一原句的空壳退回和唯一完整退回合并，不重复派单，仍保留不同引文',async()=>{
 for(const pair of [[refusals[0],full[0]],[full[0],refusals[0]]]){
   const {out,calls}=await audit([],pair)
   assert.equal(calls.length,1)
   assert.deepEqual(out.failed_items,[full[0]])
   const other=await audit([full[1]],[...pair,refusals[1]])
   assert.equal(other.calls.length,2)
   assert.deepEqual(other.out.review.failed_fields,full.map(x=>x.field))
   assert.ok(!other.out.handoff)
 }
})

import * as scope from '../src/production/event-scope.mjs'
const merged=['雨停了。','她走出车站，来到码头。','他离开书店，回到家中。']
function separate(){
 const f={...flow,story:{...story,body:merged.join(''),events:merged,ending:merged.at(-1)}}
 const row=i=>({field:'visual_events['+i+'].scene_id',fix_instruction:'两个现场必须拆分事件。',evidence:merged[i]})
 const d={status:'ABORTED',reason:'GATE0',failed_items:[{...row(1),rule_id,status:'FAIL',related:[row(2)]}],
   bible:{visual_events:merged.map(source_quote=>({source_quote,speech:[]}))}}
 return {f,d}
}
const splits={rows:[{index:1,parts:['她走出车站，','来到码头。']},{index:2,parts:['他离开书店，','回到家中。']}]}
test('独审要求拆场时，只对同条和关联的确切引文申请重新分界',()=>{
 const {f,d}=separate()
 assert.deepEqual(scope.sceneSplitTargets(f,d,2),[1,2])
 for(const change of [{locked:['发言']},{scope:'锁定'},{revisions:[{eventScope:[0]}]},{eventScopeReview:false}])
  assert.equal(scope.sceneSplitTargets({...f,...change},d,2),undefined)
 for(const edit of [x=>x.failed_items[0].related[0].field='visual_events[2].description',
  x=>x.failed_items[0].related[0].evidence='别处',x=>x.failed_items[0].fix_instruction='请改场地编号',
  x=>x.bible.visual_events[1].speech.push({}),x=>x.failed_items[0].related.push({})]){
  const copy=structuredClone(d);edit(copy)
  assert.equal(scope.sceneSplitTargets(f,copy,2),undefined)
 }
})
test('拆分保持正文、小传和全部引文逐字不动，换序删改及仅拆一项均拒绝',()=>{
 const {f}=separate(),before=structuredClone(f.story)
 const candidate=scope.sceneSplitCandidate(f.story,[1,2],splits)
 assert.deepEqual(candidate.events,[merged[0],...splits.rows.flatMap(x=>x.parts)])
 assert.equal(candidate.body,before.body)
 assert.equal(candidate.events.join(''),before.body)
 assert.deepEqual(f.story,before)
 for(const edit of [x=>x.rows.pop(),x=>x.rows.reverse(),x=>x.rows[0].parts.reverse(),
  x=>x.rows[1].parts[0]+='又',x=>x.rows[0].parts=['她走出','车站，来到码头。'],x=>x.title='夹带',x=>x.rows[0].parts=[merged[1]]]){
  const r=structuredClone(splits);edit(r)
  assert.equal(scope.sceneSplitCandidate(f.story,[1,2],r),undefined)
 }
})
