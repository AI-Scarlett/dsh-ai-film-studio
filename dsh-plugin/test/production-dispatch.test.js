import {reviewPass} from './fixtures/review.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {groundedFixes,invalidateForRepair,meterAttempt,queueRoutes} from '../src/production/dispatch.mjs'
import {createRunStore,runAutomatic} from '../src/production/automatic.mjs'

const block=(id,content,event)=>({scene_block_id:id,scene_name:'店',event_ids:[event],action_and_dialogue:[{type:'action',content}]})
const script={scene_blocks:[block('S015','将相机放入包内。','E001'),block('S018','他依旧双手持物。','E002')]}
const issue={severity:'B',location:'S015、S018',original_content:'S015：“将相机放入包内。”S018：“他依旧双手持物。”',evidence:'两镜道具矛盾',suggestion:'补交接'}
test('multi-scene feedback requires quotations from every named source block',()=>{
  const wrong={...issue,original_content:'S015：“将相机放入包内。”S018：“将相机放入包内。”'}
  assert.deepEqual(groundedFixes({issues:[wrong,issue,{...issue,severity:'C'},{...issue,status:'RESOLVED'}]},script),[issue])
})
test('validated upstream routing resolves split shots and rejects mixed/invalid batches atomically',()=>{
  const tasks=new Map(),project={shots:['a','b'].map(shot_id=>({shot_id,event_ids:['E002']}))}
  const outputs={'01':{generation_status:'completed',data:script},'07':{generation_status:'completed'}}
  const t={owner:'01',message:'补交接',shot_ids:['S018'],severity:'error'}
  for(const q of [{owner:'07'},{owner:'00'},{shot_ids:['z']},{severity:'warning'}]){
    assert.equal(queueRoutes(tasks,'04',[t,{...t,...q}],project,outputs),false);assert.equal(tasks.size,0)
  }
  assert.ok(queueRoutes(tasks,'04',[t],project,outputs));assert.deepEqual([...tasks.get('01').keys()],['a','b'])
})
test('invalidation protects approval boundaries and preserves unrelated branches',()=>{
  const state={outputs:{'05':{human_decision:{action:'approve'}}},progress:['03','04','05','07','11'].map(id=>({id,status:'draft'})),passedStops:['02','04','11'],checkpoints:{'04':{},'05':{},'07':{}},lastReview:'old'}
  const tasks=new Map([['04',1]])
  assert.throws(()=>invalidateForRepair(state,tasks),/人工决定/);assert.equal(state.lastReview,'old')
  state.outputs={};invalidateForRepair(state,tasks);assert.deepEqual(state.passedStops,['02']);assert.deepEqual(state.checkpoints,{'07':{}})
  assert.equal(state.lastReview,undefined);assert.deepEqual(state.progress.filter(p=>p.status==='draft').map(p=>p.id),['03','07'])
})
test('per-role metering reconciles calls, tokens, failures, missing costs and zero cost',()=>{
  const usage={requests:0,failed:0,inputChars:0,outputChars:0,observedTokens:0,observedCostUsd:null}
  const a=meterAttempt(usage,{role_id:'01'},'complete'),b=meterAttempt(usage,{role_id:'01'},'completeJson')
  a.record({input_chars:12,output_chars:7,observed_tokens:14});b.record({input_chars:1,output_chars:2,observed_tokens:3,observed_cost_usd:0});b.fail()
  assert.equal(usage.observedTokens,17);assert.equal(usage.byRole['01'].generation.observedCostUsd,null);assert.equal(usage.byRole['01'].review.observedCostUsd,0);assert.equal(usage.byRole['01'].review.failed,1)
})

const req={runId:'dispatch-review-123',text:'《钟铺》\n第一场 内 钟表店 日\n小夏抬起头。\n小夏：“慢慢来。”',selection:{provider:'fixture',model:'offline'}}
async function dispatchCase({repeat=false,unknown=false,checkpoint=false,warning=false,binding=false,badCategory=false}={}){
 const store=createRunStore(':memory:'),calls=[]
 const bridge={stageReview:true,completeJson:async({role_id:id,label,prompt,onUsage})=>{
   onUsage?.({input_chars:1,output_chars:1,observed_tokens:2})
   if(label.startsWith('智能复核')){
     if(id==='04' && binding){
       const message='CLIP_001 的 character_ids 和 refs 漏 C001'
       return {decision:'route',issues:[message],patches:[],tickets:[{owner:'02',code:'missing_asset',message,shot_ids:['CLIP_001']}]}
     }
     if(id==='04' && warning){
       const message='语速偏快，建议试读对白'
       return {decision:'warn',issues:[message],patches:[],tickets:[{owner:'04',code:'speech_window',message,shot_ids:['CLIP_001']}]}
     }
     if(id==='04' && (repeat||calls.filter(k=>k==='04').length===1)){
       const message='左手与右手的道具关系矛盾'
       const code=badCategory&&!JSON.parse(prompt).correction?'unexpected':'continuity'
       return {decision:'route',issues:[message],patches:[],tickets:[{owner:'01',code,message,shot_ids:[unknown?'CLIP_090':'CLIP_001']}]}
     }
     return reviewPass({prompt})
   }
   calls.push(id)
   if(id==='00')return {summary:'钟表店',evidence:[4],cast:['小夏'],shots:[],turns:[{line:4,speaker:'小夏',text:'慢慢来。',mode:'on_screen'}]}
   if(id==='01')return {scene_blocks:[{scene_block_id:'S001',scene_name:'钟表店',event_ids:['E001','E002'],action_and_dialogue:[{type:'action',content:'小夏抬起头。'},{type:'dialogue',speaker:'小夏',line:'慢慢来。'}]}]}
   if(id==='02')return {overall_score:90,issues:[]}
   if(id==='03')return {characters:[{character_id:'C001',name:'小夏',voice_profile:{timbre:'清亮',speaking_rate:'慢速'}}]}
   if(id==='04' && calls.filter(k=>k==='04').length>1 && !repeat)throw Object.assign(new Error('测试终点'),{code:'TOKEN_BUDGET_EXCEEDED'})
   if(id==='04')return {shots:prompt.match(/本批目标镜头：([^\n]+)/u)[1].split('、').map((shot_id,i)=>({shot_id,scene_id:'scene_1',duration_sec:4,beat_id:i?'E002':'E001',dialogue:i?'慢慢来。':'',audience_focus:'人物目光',info_change:'交代视线落点',edit_cue:'视线停住后切',sound_design:'静默等待回应',narrative_purpose:'抬头',shot_size_intent:'近景',action:'小夏抬头',spatial_lock:{axis_id:'desk',camera_side:'A',camera_anchor:'工作台左角前方',camera_facing:'小夏',cut_type:i?'match':'reestablish',match_in:i?'抬起头':'低头',match_out:i?'望向右侧':'抬起头',positions:[{character_id:'C001',screen_side:'left',facing:'右',gaze_target:'工作台'}],reference_ids:['C001']}}))}
   if(id==='07')return {character_visual_assets:[{character_id:'C001',base_reference_sheet_spec:{prompt_zh:'短发小夏',prompt_en:'short hair',consistency_anchor_prompt:'短发'}}]}
   throw new Error('额外请求:'+id)
 }}
 try{
   let result=await runAutomatic({...req,options:{concurrency:1,approvalMode:checkpoint?'checkpoints':'automatic'}},{bridge,store})
   if(checkpoint){assert.equal(result.status,'paused');result=await runAutomatic({runId:req.runId,action:'resume'},{store,bridge})}
   return {result,state:store.read(req.runId),calls}
 }finally{store.close()}
}
test('director ticket reruns writer and invalidates its dependents, original approval stop reappears',async()=>{
 const {state,result,calls}=await dispatchCase({checkpoint:true})
 assert.equal(state.tickets.length,1,JSON.stringify([result.progress,calls]));assert.equal(state.tickets[0].stage,'review_dispatch');assert.equal(result.status,'paused');assert.equal(result.approved,false)
 assert.equal(state.outputs['01'].version,2);assert.equal(state.outputs['02'].dependencies['01'],2);assert.equal(calls.filter(x=>x==='04').length,1)
})
test('an unsupported binding stops once and counts only real errors in the report',async()=>{
 const {state,result,calls}=await dispatchCase({binding:true})
 assert.equal(result.status,'blocked')
 assert.equal(calls.filter(id=>id==='02').length,1);assert.equal(calls.filter(id=>id==='04').length,1)
 assert.equal(state.tickets.length,0);assert.equal(result.summary.first_blocker,'04')
 assert.ok(result.summary.skipped_roles.includes('12'))
 assert.equal(result.summary.fallback_clips,2);assert.equal(result.summary.reviewed_clips,0)
 assert.equal(result.summary.copyable_clips,0)
 assert.match(result.error,/CLIP_001/)
 assert.deepEqual(result.issues.filter(i=>i.severity==='error').map(i=>i.code),['unwritable_route'])
 assert.match(result.markdown,/阻断 1 ｜/)
 assert.doesNotMatch(result.markdown,/missing_delivery|dialogue_changed/)
})
test('identical repeated review ticket does not trigger a third paid attempt',async()=>{
 const {state,result,calls}=await dispatchCase({repeat:true})
 assert.equal(result.status,'blocked');assert.equal(state.tickets.length,1,JSON.stringify([result.progress,calls]));assert.ok(result.issues.some(i=>i.code==='repeat_repair'));assert.equal(calls.filter(x=>x==='01').length,2)
})
test('unknown shot is not widened to a complete upstream rewrite',async()=>{
 const {state,result,calls}=await dispatchCase({unknown:true});assert.equal(result.status,'blocked');assert.equal(state.tickets.length,0);assert.equal(calls.filter(x=>x==='01').length,1);assert.match(result.progress.find(p=>p.id==='04').detail,/矛盾/)
})
test('advisory from the director is visible but does not start rework',async()=>{
 const {result,state}=await dispatchCase({warning:true,checkpoint:true})
 assert.equal(result.status,'paused',JSON.stringify(result.progress));assert.equal(state.tickets.length,0)
 assert.equal(state.outputs['04'].stage_reviewed,true);assert.ok(result.issues.some(i=>i.code==='speech_window'&&i.review_origin==='04'&&i.severity==='warning'))
})

import {resolveReviewOwner} from '../src/production/dispatch.mjs'
test('quoted, compiled evidence identifies a contributing role only when the video action did not author it',()=>{
 const shot_id='S1',cue='老陈将铜壶放在窗台上松手',tempo='全句约每秒3字'
 const project={final_segments:[{shot_id,compiled_prompt:cue+'。'+tempo+'，每秒约4字。'}]}
 const outputs={'11':{data:{shots:[{shot_id,action_sequence:{start:'转头'}}]}},
   '04':{generation_status:'completed',data:{shots:[{shot_id,prop_handoff:cue}]}},
   '06':{generation_status:'completed',data:{shot_performances:[{shot_id,vocal_direction:tempo}]}}}
 const owner=(message,shot_ids=[shot_id])=>resolveReviewOwner({owner:'11',code:'handoff',message,shot_ids},project,outputs).owner
 assert.equal(owner('重复追加“'+cue+'”'),'04')
 assert.equal(owner('语速冲突“'+tempo+'”'),'06')
 assert.equal(owner('语速冲突“全句约每秒2字”'),'11')
 assert.equal(owner('重复追加“'+cue+'”',['S1','S2']),'11')
 outputs['11'].data.shots[0].action_sequence.start=cue
 assert.equal(owner('重复追加“'+cue+'”'),'11')
})

test('corrected upstream ticket is dispatched once and failed fields survive storage without ticket text',async()=>{
 const {state,calls}=await dispatchCase({badCategory:true,checkpoint:true})
 const entries=state.trace.filter(e=>e.kind==='ticket_rejected')
 assert.equal(entries.length,1)
 assert.equal(entries[0].field,'tickets[0].code')
 assert.equal(entries[0].code,'category')
 assert.equal(entries[0].round,1)
 assert.equal(entries[0].message,undefined)
 assert.equal(state.tickets.length,1)
 assert.equal(calls.filter(id=>id==='04').length,1)
})

test('missing token receipts are counted separately from reported zero and failed requests',()=>{
 const total={requests:0,failed:0,inputChars:0,outputChars:0,observedTokens:0,observedCostUsd:null}
 for(const report of [{observed_tokens:0},{token_count_status:'observed',tokens_used:4},{token_count_status:'estimated',tokens_used:300},{}]){
   const m=meterAttempt(total,{role_id:'00',label:'状态复核'},'completeJson')
   m.record(report)
   if(!Object.keys(report).length)m.fail()
 }
 assert.equal(total.requests,4)
 assert.equal(total.observedTokens,4)
 assert.equal(total.failed,1)
 assert.equal(total.missingTokenReports,2)
 assert.equal(total.byRole['00'].review.missingTokenReports,2)
})

test('a timing-only resume base requires an exact previous source including the shot order and all non-clock fields',async()=>{
 const {timingBase}=await import('../src/production/timing-repair.mjs')
 const {sourceKey}=await import('../src/crew/workflow.mjs')
 const role={id:'04'}
 const shots=['X','Y'].map((shot_id,i)=>({shot_id,action:'抬头',duration_sec:4,edit_sec:2,edit_start_sec:2*i,edit_end_sec:2*i+2,staging:{windowSec:2}}))
 const project={shots,writer_source:{}}
 const clocks=shots.map(r=>({id:r.shot_id,durationSec:4,editSec:r.edit_sec,startSec:r.edit_start_sec,endSec:r.edit_end_sec,staging:r.staging}))
 const key=sourceKey(project,role)
 const s={approvalMode:'automatic',adaptive:true,outputs:{'04':{source_key:key,status:'DRAFT',stage_reviewed:true}},options:{}}
 shots[1]={...shots[1],edit_sec:3,edit_end_sec:5,staging:{windowSec:3}}
 assert.deepEqual(timingBase(s,project,role,clocks),{key,changed:['Y']})
 assert.equal(timingBase(s,project,role,[...clocks].reverse()),undefined)
 assert.equal(timingBase({...s,options:{lockedDuration:true}},project,role,clocks),undefined)
 assert.equal(timingBase(s,{...project,brief:'新资料'},role,clocks),undefined)
 shots[0].action='低头'
 assert.equal(timingBase(s,project,role,clocks),undefined)
})

test('timing cannot change locked, edited, repeated, unrelated or ambiguous shots',async()=>{
  const {timingRequest,timingFits}=await import('../src/production/timing-repair.mjs')
  const s={approvalMode:'automatic',adaptive:true,cutVersion:5,outputs:{},options:{},tickets:[]}
  const c={id:'CLIP_001',masterId:'M1',action:'他赶至柜台',durationSec:4,editSec:1.5,staging:{timeline:[],windowSec:1.5}}
  const t={owner:'02',code:'timing',message:'要求100秒',severity:'error',shot_ids:[c.id]}
  const plan={source:{},clips:[c],issues:[]}
  const ask=(changes={},tickets=[t],action='他走到柜台')=>timingRequest({...s,...changes},plan,tickets,new Map([[c.id,action]]))
  const result=ask()
  assert.equal(result[0].minimumSec,2.8)
  for(const opt of [{strictDuration:true},{lockedDuration:true},{mode:'timed'},{locks:{shotDuration:true}},{locks:{camera:true}},{durationBudget:'5s'}])assert.equal(ask({options:opt}),undefined)
  for(const change of [{sourceProject:'foo'},{approvalMode:'checkpoints'},{edits:{CLIP_001:{}}},{outputs:{'04':{status:'LOCKED'}}},{outputs:{'05':{field_decisions:{x:{action:'lock'}}}}},{tickets:[{stage:'timing_check',keys:[result[0].key]}]}])assert.equal(ask(change),undefined)
  for(const invalid of [{owner:'03'},{severity:'warning'},{code:'asset'},{shot_ids:[]},{shot_ids:['CLIP_099']}])assert.equal(ask({},[t,{...t,...invalid}]),undefined)
  assert.equal(ask({},[t],'他没有走到柜台'),undefined)
  assert.equal(timingFits(result,plan,{}),false)
})

test('派单返修计量只认本岗实际目标，跳过同轮重算邻镜和独审',async()=>{
 const {assignedRepair}=await import('../src/production/dispatch.mjs')
 const request={label:'虚拟剧组 04 总导演 / 分镜导演',role_id:'04',methodFacts:[{id:'CLIP_002'}]}
 const queue={'04':[['CLIP_002','核对方向']]}
 const original=structuredClone({request,queue})
 assert.ok(assignedRepair(queue,'complete',request))
 assert.ok(assignedRepair({'04':[['*','全组核对']]},'complete',request))
 assert.ok(!assignedRepair(queue,'completeJson',request))
 for(const patch of [{role_id:'05'},{methodFacts:[{id:'CLIP_001'}]},{methodFacts:[]},{methodFacts:undefined},{label:'智能复核 · crew_director · 1'}])
   assert.equal(assignedRepair(queue,'complete',{...request,...patch}),false)
 for(const rows of [null,{},[],[['CLIP_002']],['CLIP_002']])assert.equal(assignedRepair({'04':rows},'complete',request),false)
 assert.deepEqual({request,queue},original)
})
