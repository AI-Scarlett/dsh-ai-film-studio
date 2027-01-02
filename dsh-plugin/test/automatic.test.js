import {reviewPass} from './fixtures/review.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {createAutomaticService,runAutomatic,createRunStore,toolReceipt,spokenDraft,verifiedSource} from '../src/production/automatic.mjs'
import {createHash} from 'node:crypto'
import {parsePack} from '../src/production/audit.mjs'
import {scheduleRoles,runSceneBatches} from '../src/production/schedule.mjs'
import {continuityHints,repairTargets,sceneNotes} from '../src/crew/first-pass.mjs'
import {mergeSceneDraft} from '../src/crew/judgement.mjs'
import {missingVisuals} from '../src/crew/workflow.mjs'
const text='《钟铺》\n第一场 内 钟表店 日\n小夏抬起头。\n小夏：“慢慢来。”'
const selection={provider:'fixture',model:'offline'}
const req={text,selection,runId:'fixture-0000000001'}
test('byte verification before any generation, corrected import cannot mutate the original snapshot',async()=>{
 const store=createRunStore(':memory:'),lease=store.claim(req.runId),bridge=fixture()
 try{
   lease.save({status:'cancelled',text:'甲\n乙丙'})
   const body={sourceRunId:req.runId,sourceCorrections:[[2,1,2,'丁']],lineEnding:'crlf',selection,sourceSha256:createHash('sha256').update('甲\r\n乙丁').digest('hex')}
   assert.equal(verifiedSource(body,store),'甲\r\n乙丁')
   await assert.rejects(runAutomatic({...body,sourceSha256:'bad'},{store,bridge}),/SHA-256/)
   assert.equal(bridge.calls.length,0);assert.equal(store.read(req.runId).text,'甲\n乙丙')
 }finally{lease.release();store.close()}
})
test('parenthesised editorial alternatives retain original text while preserving spoken main choice',()=>{
 const r=spokenDraft('阿甲：“捎几片茶叶（/茶花）回来。”',{})
 assert.equal(r.text,'阿甲：“捎几片茶叶回来。”');assert.equal(r.choices[0].original,'捎几片茶叶（/茶花）回来。')
})
function fixture({reject=false}={}){
 const calls=[]
 const bridge={calls,async completeJson({role_id:id,prompt,selection:chosen,label}){
  assert.deepEqual(chosen,selection);calls.push(id)
  if(id==='00')return {summary:'钟表店',evidence:[4],cast:['小夏'],shots:[],turns:[{line:4,speaker:'小夏',text:'慢慢来。',mode:'on_screen'}]}
  if(label.startsWith('自动成文'))return {shots:JSON.parse(prompt).shots.map(s=>({shot_id:s.shot_id,prompt:s.compiled_prompt}))}
  const match=prompt.match(/本批目标镜头：([^\n]+)/u),ids=match?match[1].split('、'):[]
  const each=fn=>ids.map(shot_id=>({shot_id,...fn(shot_id==='CLIP_002',shot_id)}))
  const common=i=>({scene_id:'scene_1',duration_sec:4,beat_id:i?'E002':'E001',dialogue:i?'慢慢来。':''})
  const entry={
    '01':{scene_blocks:[{scene_block_id:'s',scene_name:'钟表店',event_ids:['E001','E002'],action_and_dialogue:[{type:'action',content:'小夏抬起头。'},{type:'dialogue',speaker:'小夏',line:'慢慢来。'}]}]},'02':{overall_score:95,issues:[]},
   '03':{characters:[{character_id:'C001',name:'小夏',voice_profile:{timbre:'清亮',speaking_rate:'慢速'}}]},
   '04':{shots:each(i=>({...common(i),audience_focus:'人物目光',info_change:'揭示视线落点',sound_design:'静默等待回应',edit_cue:'视线停住后切',narrative_purpose:'抬头',shot_size_intent:'近景',action:'小夏抬头',spatial_lock:{axis_id:'desk',camera_side:'A',camera_anchor:'工作台左角前方',camera_facing:'小夏',cut_type:i?'match':'reestablish',match_in:i?'抬起头':'低头',match_out:i?'望向右侧':'抬起头',positions:[{character_id:'C001',screen_side:'left',facing:'右',gaze_target:'工作台'}],reference_ids:['C001']}}))},
   '05':{shot_camera_specs:each(()=>({focal_length:'50mm',shot_size:'近景',focus_target:'小夏眼睛',depth_of_field:'浅景深',lighting_contrast:'中反差',light_quality:'柔光',shadow_detail:'右侧留浅影',color_temperature:'5200K',aperture:'f/4',camera_height:'眼平',camera_angle:'平视',composition:'人物居左',framing_must_include:['小夏'],camera_motion:{primary:'static'},lighting:{key_light:'左窗'}}))},
   '06':{shot_performances:each(()=>({character_id:'C001',start_pose:'低头',end_pose:'抬头',vocal_direction:'柔和',micro_timeline:[{time:'0-4s',action:'抬起头'}]}))},
   '07':{character_visual_assets:[{character_id:'C001',base_reference_sheet_spec:{prompt_zh:'短发小夏',prompt_en:'short hair',consistency_anchor_prompt:'短发'}}]},'08':{scenes:[{scene_id:'scene_1',scene_name:'钟表店',light_source:'窗外侧光',color_temperature:'5200K',lighting_contrast:'中反差',light_quality:'柔光',shadow_detail:'右侧留浅影',lighting_purpose:'突出眼神',image_prompts:{prompt:'钟表店，窗外侧光5200K，中反差，柔光，右侧留浅影',prompt_en:'Clock shop, 5200K soft light from side window, medium contrast, faint shadow on right'}}]},'09':{props:[],costumes:[]},
   '10':{image_tasks:each(()=>({task_type:'ASSET',prompt:'手部',target_model:'通用',aspect_ratio:'16:9',reference_slots:[{asset_id:'C001'}]}))},
   '11':{shots:each(i=>({...common(i),asset_refs:['C001'],camera_intent:'静止',action_sequence:{起势:'望向桌面',物理过程:'小夏抬头',落点:'看向画右'}}))},
   '12':{reviews:each((i,shot_id)=>({verdict:reject && !i && calls.filter(r=>r==='12').length===1?'REVISION_REQUIRED':'APPROVED',visual_check:'画面读出人物抬头',audio_check:'静默留下反应时间',combined_check:'停顿后抬头交代反应',context_compared:['CLIP_001',shot_id],prompt_quote:'小夏抬头',prompt_fingerprint:id==='12'?JSON.parse(prompt.split('【本阶段白名单上下文】')[1].split('\n')[1]).final_segments.find(v=>v.shot_id===shot_id).prompt_fingerprint:'',issues:[],rework_tasks:reject&&!i&&calls.filter(r=>r==='12').length===1?[{responsible_agent:'11',status:'PENDING',revision_instruction:'复核抬头方向'}]:[]}))}}
  return entry[id]
 }}
 return bridge
}
test('scene repair distinguishes reversed turns from ambiguous speakers and retains the global logline',()=>{
 const a={type:'dialogue',speaker:'甲',line:'好。'},b={...a,speaker:'乙'}
 const block=(scene_block_id,...action_and_dialogue)=>({scene_block_id,action_and_dialogue})
 const original={logline:'全片',scene_blocks:[block('S1',a),block('S2',a,b),block('S3',a)]}
 const patch=(...scene_blocks)=>mergeSceneDraft(original,{scene_blocks,logline:'局部'})
 assert.throws(()=>patch(block('片2',b,a)),/发言顺序改变.*S2/)
 assert.throws(()=>patch(block('片1',a)),/唯一定位/)
 assert.throws(()=>patch(block('S1',a,b)),/唯一定位/)
 assert.throws(()=>patch(block('S2',a,{...b,speaker:'丙'})),/唯一定位/)
 assert.throws(()=>patch(block('S1',a),block('S2',b,a),block('S3',a)),/整稿/)
 const r=patch(block('S3',a),block('片2',a,b));assert.deepEqual(r.patched_scenes,['S3','S2']);assert.equal(r.logline,'全片');assert.equal(r.scene_blocks[0],original.scene_blocks[0])
})
test('automatic retries invalid scene repairs with the original anchors, without accepting reordered speech',async()=>{
 const store=createRunStore(':memory:'),bridge=fixture(),answer=bridge.completeJson
 let tries=0
 bridge.completeJson=async args=>{
   const data=await answer(args)
   if(args.role_id==='12' && tries===1)Object.assign(data.reviews[0],{verdict:'REVISION_REQUIRED',rework_tasks:[{responsible_agent:'01',revision_instruction:'复核动作'}]})
   if(args.role_id==='01'){
     tries++
     if(tries===2)data.scene_blocks[0].action_and_dialogue[1].speaker='错误角色'
     if(tries===3)assert.match(args.prompt,/原场号和发言顺序锁定.*小夏.*\n.*整稿发言/)
   }
   return data
 }
 try{await runAutomatic(req,{store,bridge});const s=store.read(req.runId);assert.equal(tries,3);assert.equal(s.outputs['01'].version,2);assert.equal(s.outputs['01'].raw_batches[0].error,'SCENE_MISMATCH')}
 finally{store.close()}
})
test('visual roster checks missing and duplicate IDs, retries before downstream work and stops after three attempts',async()=>{
 const c={character_id:'C001'}
 assert.deepEqual(missingVisuals({characters:[c,{id:'C002'}]},{character_visual_assets:[c,c]}),['C001','C002'])
 for(const recover of [true,false]){
  const store=createRunStore(':memory:'),bridge=fixture(),answer=bridge.completeJson
  let tries=0
  bridge.completeJson=async args=>{
   const data=await answer(args)
   if(args.role_id==='07'){
    assert.match(args.prompt,/造型基准/u)
    assert.doesNotMatch(args.prompt,/按原文事实及逐镜分配|edit_start_sec 和 edit_end_sec/u)
    if(++tries>1)assert.match(args.prompt,/缺失或重复的登记角色：C001/)
    if(!recover || tries===1)data.character_visual_assets=[]
   }
   return data
  }
  try{const r=await runAutomatic(req,{store,bridge});assert.equal(tries,recover?2:3);assert.equal(bridge.calls.includes('10'),recover);assert.equal(r.status,recover?'draft':'blocked')}
  finally{store.close()}
 }
})
test('automatic: all roles, end text evidence, one local repair, no false approvals',async()=>{
 const store=createRunStore(':memory:');const bridge=fixture({reject:true})
 const seen=[],reply=bridge.completeJson
 bridge.completeJson=async args=>{
   assert.ok(!Object.hasOwn(args,'methodProblem'))
   assert.ok(!Object.hasOwn(args,'methodFacts'))
   if(args.system?.includes('以下仅为拍摄与叙事的检查方法'))seen.push(args.role_id)
   return reply(args)
 }
 try{const r=await runAutomatic(req,{store,bridge});const s=store.read(req.runId)
 assert.equal(r.status,'draft',JSON.stringify({error:r.error,p:r.progress,i:r.issues.slice(0,5),calls:bridge.calls}))
 assert.equal(r.summary.reviewed_clips,2);assert.equal(r.summary.copyable_clips,2)
 assert.ok(seen.length && !seen.some(id=>['00','02','12'].includes(id)))
 assert.equal(s.trace.filter(t=>t.methods).length,seen.length)
 assert.equal(r.artifacts.find(a=>a.id==='case-methods').data.sources,32)
 assert.equal(r.usage.requests,bridge.calls.length)
 assert.equal(r.summary.approved,false);assert.equal(r.summary.formal_delivery,false)
 assert.equal(s.approved,undefined);assert.equal(r.approved,false);assert.equal(parsePack(r.markdown).length,2)
 assert.equal(Object.keys(s.outputs).length,12);assert.equal(s.outputs['11'].version,2);assert.equal(s.outputs['12'].version,2);assert.equal(s.outputs['11'].data.shots.length,2);assert.ok(s.clips.every(c=>c.reviewState==='model_reviewed'))
  assert.equal(r.summary.interrupted_repair,undefined);assert.equal(r.quality.fixed,1);assert.equal(r.quality.regressed,0);assert.ok(r.artifacts.some(x=>x.id==='baseline'))
  const n=bridge.calls.length;await runAutomatic(req,{store,bridge});assert.equal(n,bridge.calls.length)
 }finally{store.close()}
})
test('automatic overlaps independent work, respects dependencies and reports scene progress',async()=>{
 const store=createRunStore(':memory:'),bridge=fixture(),answer=bridge.completeJson
 const active=new Set(),finished=new Set();let peak=0,overlap=false
 bridge.completeJson=async args=>{
   const id=args.role_id
   if(id==='10')for(const key of ['04','05','06','07','08','09'])assert.ok(finished.has(key))
   active.add(id);peak=Math.max(peak,active.size)
   if(active.has('04') && active.has('07'))overlap=true
   await new Promise(r=>setImmediate(r));active.delete(id);finished.add(id)
   return answer(args)
 }
 try{
   const r=await runAutomatic(req,{store,bridge});assert.equal(r.status,'draft',r.error);assert.ok(overlap);assert.equal(peak,2)
   assert.equal(r.scenes[0].done['12'],2);assert.equal(r.scenes[0].readyForReview,2)
   assert.equal(r.artifacts.find(x=>x.id==='shot-master').data.length,2)
 }finally{store.close()}
})
test('an uncertain transport error never reposts a repair and cannot replace the full baseline',async()=>{
 const store=createRunStore(':memory:'),bridge=fixture({reject:true}),answer=bridge.completeJson
 let failures=0
 bridge.completeJson=async args=>{
   if(args.role_id==='11' && bridge.calls.includes('12')){failures++;throw Object.assign(new Error('断流'),{code:'LLM_CALL_FAILED',details:{output_chars:12}})}
   return answer(args)
 }
 try{
   const r=await runAutomatic(req,{store,bridge});assert.equal(failures,1);assert.equal(r.status,'blocked');assert.equal(r.retainedPrevious,true)
   const stop=r.summary.interrupted_repair
   assert.equal(stop.download,'baseline')
   assert.equal(stop.reason,r.error)
   assert.equal(stop.role,r.summary.first_blocker??null)
   assert.deepEqual(stop.codes,[...new Set(store.read(req.runId).candidate.issues.filter(i=>i.severity==='error').map(i=>i.code))])
   assert.ok(stop.codes.length)
   assert.deepEqual(r.issues.filter(i=>i.severity==='error'),store.read(req.runId).baseline.issues.filter(i=>i.severity==='error'))
   assert.equal(r.markdown,r.artifacts.find(a=>a.id==='baseline').data);assert.ok(r.artifacts.find(a=>a.id==='candidate').data.interrupted)
 }finally{store.close()}
})
test('a fatal refusal cancels a sibling before any additional paid work',async()=>{
 const store=createRunStore(':memory:'),bridge=fixture(),answer=bridge.completeJson
 let aborted=false
 bridge.completeJson=async args=>{
   if(args.role_id==='04'){await new Promise(r=>setImmediate(r));throw Object.assign(new Error('额度不足'),{code:'TOKEN_BUDGET_EXCEEDED'})}
   if(args.role_id==='07')await new Promise((_,reject)=>args.signal.addEventListener('abort',()=>{aborted=true;reject(args.signal.reason)},{once:true}))
   return answer(args)
 }
 try{const r=await runAutomatic(req,{store,bridge});assert.equal(r.status,'blocked');assert.ok(aborted);assert.equal(r.error,'额度不足');assert.ok(!bridge.calls.includes('05'))}finally{store.close()}
})
test('two scene lanes overlap without reordering shots within a scene',async()=>{
 const seen=[],live=new Set();let peak=0
 await runSceneBatches(['a','a','b','b','c'].map(scene_id=>[{scene_id}]),async([row],i)=>{
   assert.ok(!live.has(row.scene_id));live.add(row.scene_id);peak=Math.max(live.size,peak);seen.push(i)
   await new Promise(r=>setImmediate(r));live.delete(row.scene_id)
 },{limit:2})
 assert.equal(peak,2);assert.deepEqual(seen,[0,2,1,3,4])
})
test('bounded scheduler waits for in-flight tasks on failure and never schedules their children',async()=>{
 const roles=[{id:'a',upstream:[]},{id:'b',upstream:[]},{id:'c',upstream:['a']}],done=[]
 await assert.rejects(scheduleRoles(roles,async r=>{if(r.id==='a')throw Error('stop');await new Promise(f=>setImmediate(f));done.push(r.id)}),/stop/)
 assert.deepEqual(done,['b'])
})
test('story doctor corrects grounded defects before downstream spending and never forwards a whole late-scene patch to the opener',async()=>{
 const store=createRunStore(':memory:'),bridge=fixture(),answer=bridge.completeJson
 bridge.completeJson=async args=>{
   const response=await answer(args)
   if(args.role_id==='02' && bridge.calls.filter(x=>x==='02').length===1)response.issues=[{severity:'B',evidence:'小夏抬起头',suggestion:'先停住脚再抬头'}]
   return response
 }
 try{
   const r=await runAutomatic(req,{store,bridge})
   assert.equal(r.status,'draft',JSON.stringify(r.issues.slice(0,2)))
   assert.deepEqual(bridge.calls.slice(0,6),['00','01','02','01','02','03'])
   assert.equal(bridge.calls.filter(x=>x==='04').length,1)
   assert.equal(bridge.calls.filter(x=>x==='11').length,1)
   assert.ok(r.artifacts.find(a=>a.id==='first-pass').data.rows.find(r=>r.id==='11').first_structurally_accepted===2)
 }finally{store.close()}
 const notes=sceneNotes({scene_blocks:[{action_and_dialogue:[{type:'action',content:'锁好保险柜'},{type:'dialogue',line:'打烊了。'}]}]},[{shot_id:'x',dialogue:'开店吧。',act:1},{shot_id:'y',dialogue:'打烊了。',act:2}])
 assert.deepEqual(notes,{y:'锁好保险柜'})
})
test('a grounded repeat after literary repair stops before cast and director calls',async()=>{
 const store=createRunStore(':memory:'),bridge=fixture(),answer=bridge.completeJson
 bridge.completeJson=async args=>{
   const response=await answer(args)
   if(args.role_id==='02')response.issues=[{severity:'B',evidence:'小夏抬起头',suggestion:'先停住脚再抬头'}]
   return response
 }
 try{
   const r=await runAutomatic(req,{store,bridge})
   assert.equal(r.status,'blocked');assert.ok(r.issues.some(i=>i.code==='writer_unresolved'))
   assert.deepEqual(bridge.calls,['00','01','02','01','02'])
 }finally{store.close()}
})
test('prevent double-booked hands, distinguish review errors from generation defects',()=>{
 const events=[{id:'1',text:'快递员双手抱着纸箱。'},{id:'2',text:'他腾出双手鼓掌。'}]
 assert.equal(continuityHints({events}).length,1)
 assert.equal(continuityHints({events:[events[0],{id:'3',text:'他放下纸箱。'},events[1]]}).length,0)
 const preview={clips:[{id:'a',prompt:'正文片段长度足够提供证据',startSec:10,endSec:15,durationSec:5}]}
 const row={shot_id:'a',verdict:'REVISION_REQUIRED',prompt_quote:'正文片段长度足够',issues:[{responsible_agent:'12',suggestion:'重新写全片'},{responsible_agent:'05',problem:'音轨超过5秒',suggestion:'删词'},{responsible_agent:'11',suggestion:'移除重复动作'}]}
 const x=repairTargets({reviews:[row]},preview);assert.equal(x.rejected.length,2);assert.deepEqual([...x.tasks.keys()],['11'])
})
test('checkpoint mode resumes only the original job; no duplicate external action',async()=>{
 const store=createRunStore(':memory:'),bridge=fixture()
 try{let r=await runAutomatic({...req,options:{approvalMode:'checkpoints'}},{store,bridge});assert.equal(r.status,'paused',r.error);assert.deepEqual(bridge.calls,['00','01','02']);assert.ok(r.markdown)
 for(let i=0;i<3;i++)r=await runAutomatic({runId:r.runId,action:'resume'},{store,bridge})
 assert.equal(bridge.calls.filter(x=>x==='01').length,1);assert.equal(r.status,'draft',r.error || JSON.stringify(r.issues.slice(0,3)))}finally{store.close()}
})
test('tool receipt normalizes undefined values; cancellation and budget failures do not trigger automatic reposts',async()=>{
 assert.deepEqual(toolReceipt({x:undefined,y:[undefined],z:-0}),{y:[null],z:0});assert.throws(()=>toolReceipt({x:Infinity}))
 const service=createAutomaticService({dir:':memory:'});let count=0
 try{const bridge={async complete(){count++;throw Object.assign(new Error('额度限制'),{code:'TOKEN_BUDGET_EXCEEDED'})}}
 const started=await service.dispatch(req,bridge,true);assert.equal(started.status,'running');await new Promise(resolve=>setImmediate(resolve));const r=await service.dispatch({action:'status',runId:req.runId},null,true);assert.equal(r.status,'blocked',r.error);assert.equal(count,1);assert.equal(r.artifacts,undefined);assert.ok(r.hasMarkdown)
 const page=await service.dispatch({action:'artifact',artifactId:'markdown',runId:req.runId,limit:45},null,true);assert.equal(page.text.length,45)
 }finally{await service.close()}
})

test('a third valid patch gets a fresh verification, never self-approves a shot',async()=>{
 const store=createRunStore(':memory:'),bridge=fixture(),answer=bridge.completeJson
 let checks=0
 bridge.stageReview=true
 bridge.completeJson=async args=>{
   if(!args.label.startsWith('智能复核'))return answer(args)
   if(args.role_id==='05'){
     checks++
     if(checks<=3)return {decision:'repair',issues:['需明确取景'],patches:[{path:['shot_camera_specs',0,'composition'],basis:'creative',value:'人物居左，保留视线空间'+checks+'成'}]}
     assert.equal(JSON.parse(args.prompt).draft.shot_camera_specs[0].composition,'人物居左，保留视线空间3成')
   }
   return reviewPass(args)
 }
 try{
   const result=await runAutomatic(req,{store,bridge})
   assert.equal(result.status,'draft',JSON.stringify(result.issues))
   assert.equal(checks,4)
   assert.equal(bridge.calls.filter(k=>k==='05').length,1)
   assert.equal(result.summary.approved,false)
 }finally{store.close()}
})

test('exhausted local camera patches do not cancel a concurrent upstream ticket',async()=>{
 const store=createRunStore(':memory:'),bridge=fixture(),answer=bridge.completeJson
 let checks=0,sent=false,notify
 const finished=new Promise(resolve=>{notify=resolve})
 bridge.stageReview=true
 bridge.completeJson=async args=>{
   const id=args.role_id
   if(!args.label.startsWith('智能复核')){
     if(id==='05' && checks===4)assert.match(args.prompt,/本批重新设计.*眼睛/)
     const data=await answer(args)
     if(id==='04' && sent)data.shots[0].camera='侧面平视'
     return data
   }
   if(id==='05' && !sent){
     if(++checks===8)notify()
     return {decision:'repair',issues:['无法看清眼睛'],patches:[{path:['shot_camera_specs',0,'composition'],basis:'creative',value:'人物居左，保留视线空间'+checks+'成'}]}
   }
   if(id==='06' && !sent){
     await finished
     sent=true
     const message='CLIP_001 机位和动作矛盾'
     return {decision:'route',issues:[message],patches:[],tickets:[{owner:'04',code:'camera',message,shot_ids:['CLIP_001']}]}
   }
   return reviewPass(args)
 }
 try{
   const result=await runAutomatic({...req,options:{concurrency:2}},{store,bridge})
   const s=store.read(req.runId)
   assert.equal(s.tickets.length,1,JSON.stringify(result.progress))
   assert.ok(s.trace.some(e=>e.kind==='batch_repair'&&e.role_id==='05'))
   assert.ok(s.trace.some(e=>e.kind==='review_deferred'&&e.role_id==='05'))
   assert.equal(result.status,'draft',JSON.stringify(result.progress))
   assert.deepEqual(s.outputs['04'].replaced_shots,['CLIP_001'])
   assert.equal(result.summary.approved,false)
 }finally{store.close()}
})

test('a creation role must resubmit an unresolved revision, a forbidden patch or an unchanged fix',async()=>{
 for(const mode of ['status','protected','noop']){
   const store=createRunStore(':memory:'),bridge=fixture(),answer=bridge.completeJson
   let generations=0,reviews=0
   bridge.stageReview=true
   bridge.completeJson=async args=>{
     if(!args.label.startsWith('智能复核')){
       const data=await answer(args)
       if(args.role_id==='05'){
         generations++
         if(generations===1 && mode==='status')Object.assign(data,{status:'REVISION_REQUIRED',unresolved_issues:[{evidence:'柜台遮挡视线'}]})
         if(generations===2){
           assert.match(args.prompt,/本批重新设计.*柜台遮挡视线/)
           data.shot_camera_specs[0].composition='人物居左，柜台在画外'
         }
       }
       return data
     }
     if(args.role_id==='05'){
       reviews++
       const spec=JSON.parse(args.prompt).draft.shot_camera_specs[0]
       assert.equal(spec.shot_id,'CLIP_001')
       if(generations===1 && mode!=='status'){
         return {decision:'repair',issues:['柜台遮挡视线'],patches:[{basis:'creative',
           path:['shot_camera_specs',0,mode==='protected'?'shot_id':'composition'],value:mode==='protected'?'CLIP_099':spec.composition}]}
       }
     }
     return reviewPass(args)
   }
   try{
     const r=await runAutomatic(req,{store,bridge})
     assert.equal(r.status,'draft',JSON.stringify(r.progress))
     assert.equal(generations,2)
     const created=store.read(req.runId).trace.filter(e=>e.kind==='request' && e.role_id==='05' && e.phase==='generation')
     assert.deepEqual(created.map(e=>e.repair),[false,true])
     assert.equal(reviews,mode==='status'?4:3,mode)
     assert.equal(store.read(req.runId).outputs['05'].data.shot_camera_specs[0].composition,'人物居左，柜台在画外')
   }finally{store.close()}
 }
})

test('a provider size rejection splits 09 automatically only without billing or output evidence',async()=>{
 for(const mode of ['413','LLM_CONTEXT_LIMIT','billed','uncertain']){
   const store=createRunStore(':memory:'),bridge=fixture(),answer=bridge.completeJson,groups=[]
   bridge.stageReview=true
   bridge.completeJson=async args=>{
     if(args.label.startsWith('智能复核'))return reviewPass(args)
     if(args.role_id==='09'){
       groups.push(args.prompt.match(/本批目标镜头：([^\n]+)/u)?.[1] || 'whole')
       if(groups.length===1){
         if(mode==='billed')args.onUsage({observed_tokens:200})
         throw Object.assign(new Error('input too long'),{code:mode==='LLM_CONTEXT_LIMIT'?mode:'LLM_CALL_FAILED',
           details:{status:mode==='LLM_CONTEXT_LIMIT'?400:413,billing_uncertain:mode==='uncertain'}})
       }
     }
     return answer(args)
   }
   try{
     const r=await runAutomatic(req,{store,bridge})
     const safe=['413','LLM_CONTEXT_LIMIT'].includes(mode)
     assert.equal(r.status,safe?'draft':'blocked',JSON.stringify(r.progress))
     assert.deepEqual(groups,safe?['whole','CLIP_001','CLIP_002']:['whole'])
     const generated=store.read(req.runId).trace.filter(e=>e.kind==='request' && e.role_id==='09' && e.phase==='generation')
     assert.deepEqual(generated.map(e=>e.repair),groups.map(()=>false))
     if(safe)assert.equal(store.read(req.runId).outputs['09'].raw_batches.length,2)
   }finally{store.close()}
 }
})

test('09 resumes a verified prefix after service rejection and discards a corrupt checkpoint',async()=>{
 for(const corrupt of [false,true]){
   const store=createRunStore(':memory:'),bridge=fixture(),answer=bridge.completeJson,groups=[]
   bridge.stageReview=true
   let stopped=false
   bridge.completeJson=async args=>{
     if(args.label.startsWith('智能复核'))return reviewPass(args)
     if(args.role_id==='09'){
       const group=args.prompt.match(/本批目标镜头：([^\n]+)/u)?.[1] || 'whole'
       groups.push(group)
       if(group==='whole')throw Object.assign(new Error('too long'),{code:'LLM_CONTEXT_LIMIT'})
       if(group==='CLIP_002' && !stopped){
         stopped=true
         throw Object.assign(new Error('provider refused'),{code:'LLM_AUTH_FAILED'})
       }
     }
     return answer(args)
   }
   try{
     const first=await runAutomatic(req,{store,bridge})
     assert.equal(first.status,'blocked')
     const s=store.read(req.runId)
     assert.deepEqual(s.checkpoints['09'].completed_ids,['CLIP_001'])
     if(corrupt){
       const lease=store.claim(req.runId)
       s.checkpoints['09'].mergedData.props.push({prop_id:'injected'})
       lease.save(s);lease.release()
     }
     const r=await runAutomatic({runId:req.runId,action:'resume'},{store,bridge})
     assert.equal(r.status,'draft',JSON.stringify(r.progress))
     const full=['whole','CLIP_001','CLIP_002']
     assert.deepEqual(groups,[...full,...(corrupt?full:['CLIP_002'])])
     assert.equal(store.read(req.runId).checkpoints['09'],undefined)
     assert.deepEqual(store.read(req.runId).outputs['09'].data.props,[])
   }finally{store.close()}
 }
})

test('an explicit zero repair budget keeps an unresolved shot blocked and does not resubmit it',async()=>{
 const store=createRunStore(':memory:'),bridge=fixture(),answer=bridge.completeJson
 bridge.stageReview=true
 bridge.completeJson=async args=>{
   if(!args.label.startsWith('智能复核'))return answer(args)
   if(args.role_id==='05')return {decision:'repair',issues:['柜台遮挡视线'],patches:[]}
   return reviewPass(args)
 }
 try{
   const result=await runAutomatic({...req,options:{maxRepairPasses:0}},{store,bridge})
   assert.equal(result.status,'blocked')
   assert.equal(bridge.calls.filter(id=>id==='05').length,1)
   assert.ok(result.issues.some(i=>i.code==='stage_blocked' && i.message.includes('柜台遮挡视线')))
   assert.equal(result.summary.approved,false)
 }finally{store.close()}
})

async function revisionFixture(t){
 const service=createAutomaticService({dir:':memory:'}),bridge=fixture(),calls=[],answer=bridge.completeJson
 t.after(()=>service.close())
 bridge.stageReview=true
 bridge.completeJson=async args=>{
   calls.push(args)
   if(args.label.startsWith('指定字段返修')){
     const {request,previous}=JSON.parse(args.prompt)
     return {value:request==='保持机位静止并锁定焦点'?request:previous}
   }
   if(args.label.startsWith('智能复核'))return reviewPass(args)
   const data=await answer(args)
   if(args.role_id==='11' && args.prompt.includes('保持机位静止并锁定焦点'))data.shots[0].camera_intent='保持机位静止并锁定焦点'
   return data
 }
 const read=async runId=>{
   for(let i=0;i<100;i++){
     await new Promise(resolve=>setImmediate(resolve))
     const r=await service.dispatch({runId,action:'status',includeDetails:true})
     if(r.status!=='running')return r
   }
   assert.fail('run did not settle')
 }
 await service.dispatch(req,bridge)
 const parent=await read(req.runId)
 assert.equal(parent.status,'draft',JSON.stringify(parent.progress))
 const role=parent.revisionTargets.find(r=>r.id==='11')
 const field=role.fields.find(f=>f.shotId==='CLIP_001' && f.field==='camera_intent')
 const edit={action:'revise',runId:'revision-child-001',parentRunId:req.runId,expectedUpdatedAt:parent.updatedAt,
   roleId:role.id,roleVersion:role.version,mode:'local',fieldToken:field.token,instruction:'保持机位静止并锁定焦点'}
 calls.length=0
 return {service,bridge,calls,read,parent,edit}
}
test('local stage revision saves a separate, unreviewed copy offline with no stale approval, budget reset or automatic call',async t=>{
 const {service,bridge,calls,read,parent,edit}=await revisionFixture(t)
 assert.ok(!parent.revisionTargets.some(x=>['02','12'].includes(x.id)))
 assert.ok(!parent.revisionTargets.flatMap(r=>r.fields).some(f=>/^(dialogue|duration_sec|status|shot_id)$/.test(f.field)))
 for(const bad of [{roleId:'12'},{roleVersion:55},{expectedUpdatedAt:'old'},{fieldToken:'status'},{path:['summary']},{instruction:'   '},{options:{maxRequests:900}},{mode:'model',instruction:'文'.repeat(1001)}])
   await assert.rejects(service.dispatch({...edit,...bad},bridge),e=>e.code==='PRODUCTION_INPUT')
 await assert.rejects(service.dispatch(edit,bridge,true),/工作台/)
 const first=await service.dispatch(edit,null)
 assert.deepEqual(await service.dispatch(edit,null),first)
 await assert.rejects(service.dispatch({...edit,instruction:'另一种改法'},bridge),/编号/)
 const copy=await read(edit.runId)
 assert.equal(copy.status,'paused');assert.equal(copy.summary.reviewed_clips,0);assert.equal(copy.summary.copyable_clips,0)
 assert.deepEqual(copy.usage,parent.usage);assert.equal(copy.markdown,undefined)
 assert.deepEqual(copy.artifacts.find(a=>a.id==='revision').data.invalidated,['11','12'])
 assert.ok(!copy.artifacts.some(x=>x.id.startsWith('12-') || x.id==='11-v1'))
 const row=copy.artifacts.find(a=>a.id==='11-v2').data
 assert.equal(row.stage_reviewed,false);assert.equal(row.data.shots[0].camera_intent,edit.instruction)
 assert.equal(row.data.shots[1].camera_intent,'静止')
 assert.deepEqual(await read(req.runId),parent);assert.equal(calls.length,0)
 await service.dispatch({action:'resume',runId:edit.runId},bridge)
 const done=await read(edit.runId)
 assert.equal(done.status,'draft',JSON.stringify([done.error,done.progress]))
 assert.equal(done.revision.pending,false);assert.equal(done.summary.copyable_clips,2)
 assert.ok(calls.some(c=>c.label.includes('crew_revision')))
 assert.ok(calls.every(c=>c.label.includes('crew_revision') || c.role_id==='12'),JSON.stringify(calls.map(c=>[c.role_id,c.label])))
 assert.equal(done.artifacts.find(a=>a.id==='11-v2').data.stage_reviewed,true)
 assert.deepEqual(await read(req.runId),parent)
})
test('scoped instruction reaches 11 once, preserves the other shot, and rechecks delivery without regenerating upstream',async t=>{
 const {service,bridge,calls,read,parent,edit}=await revisionFixture(t)
 edit.mode='model'
 await assert.rejects(service.dispatch(edit,null),/模型/)
 await service.dispatch(edit,bridge)
 await service.dispatch(edit,bridge)
 const done=await read(edit.runId)
 assert.equal(done.status,'draft',JSON.stringify([done.error,done.progress]))
 assert.equal(done.revision.pending,false);assert.equal(done.summary.reviewed_clips,2)
 const generation=calls.filter(c=>c.role_id==='11'&&!c.label.startsWith('智能复核'))
 assert.equal(generation.length,1)
 assert.ok(generation[0].prompt.includes(edit.instruction));assert.equal(JSON.parse(generation[0].prompt).shot.shot_id,'CLIP_001');assert.ok(!generation[0].prompt.includes('CLIP_002'))
 assert.ok(calls.every(c=>['11','12'].includes(c.role_id)))
 const row=done.artifacts.find(a=>a.id==='11-v2').data
 assert.deepEqual(row.replaced_shots,['CLIP_001'])
 assert.equal(row.data.shots[0].camera_intent,edit.instruction)
 assert.deepEqual(row.data.shots[1],parent.artifacts.find(a=>a.id==='11-v1').data.data.shots[1])
 assert.deepEqual(await read(req.runId),parent)
})
test('ignored model instructions and local review conflicts cannot publish the previous version as a new result',async t=>{
 const {service,bridge,calls,read,edit}=await revisionFixture(t)
 const model={...edit,mode:'model',instruction:'更换镜头表现'}
 await service.dispatch(model,bridge)
 const ignored=await read(edit.runId)
 assert.equal(ignored.status,'blocked',JSON.stringify(ignored.progress))
 assert.equal(ignored.summary.copyable_clips,0);assert.match(ignored.error,/未修改指定内容/)
 assert.equal(ignored.markdown,undefined);assert.equal(ignored.summary.fallback_clips,0)
 assert.equal(calls.filter(c=>c.label.startsWith('指定字段返修')).length,2)
 assert.ok(!ignored.issues.some(i=>['duration_mismatch','dialogue_changed'].includes(i.code)))
 assert.ok(!ignored.artifacts.some(a=>a.id==='11-v2' || a.id==='12-v1'))
 const local={...edit,runId:'revision-child-002'}
 await service.dispatch(local,null)
 calls.length=0
 const run=bridge.completeJson
 bridge.completeJson=async args=>args.label.includes('crew_revision')?{decision:'clarify',issues:['与原镜冲突'],patches:[]}:run(args)
 await service.dispatch({action:'resume',runId:local.runId},bridge)
 const failed=await read(local.runId)
 assert.ok(['failed','blocked'].includes(failed.status));assert.match(failed.error,/原镜冲突/)
 assert.equal(failed.summary.copyable_clips,0);assert.equal(failed.revision.pending,true);assert.equal(calls.length,0)
})

test('whole-stage instructions go through the crew and retain the parent role history',async t=>{
 const {service,bridge,calls,read,edit}=await revisionFixture(t)
 await service.dispatch({...edit,mode:'model',fieldToken:undefined},bridge)
 const result=await read(edit.runId)
 assert.equal(result.status,'draft',JSON.stringify(result.progress))
 assert.equal(result.revision.pending,false)
 assert.ok(calls.some(c=>c.role_id==='11' && c.prompt.includes(edit.instruction) && c.prompt.includes('本批目标镜头：CLIP_001、CLIP_002')))
 assert.ok(!calls.some(c=>c.label.includes('指定字段返修')))
 assert.ok(result.artifacts.some(a=>a.id==='11-v2'))
 assert.ok((await read(req.runId)).artifacts.some(a=>a.id==='11-v1'))
})

test('a field save survives interruption before review, with no repeated paid rewrite',async t=>{
 const {service,bridge,calls,read,edit}=await revisionFixture(t)
 const generate=bridge.completeJson
 let interrupted=true
 bridge.completeJson=async args=>{
   if(interrupted && args.label.includes('crew_revision')){
     interrupted=false
     throw Object.assign(new Error('测试额度'),{code:'TOKEN_BUDGET_EXCEEDED'})
   }
   return generate(args)
 }
 await service.dispatch({...edit,mode:'model'},bridge)
 const partial=await read(edit.runId)
 assert.equal(partial.status,'blocked');assert.equal(partial.revision.pending,true)
 assert.equal(partial.artifacts.find(a=>a.id==='revision').data.result,edit.instruction)
 await service.dispatch({action:'resume',runId:edit.runId},bridge)
 const result=await read(edit.runId)
 assert.equal(result.status,'draft',result.error)
 assert.equal(calls.filter(c=>c.label.startsWith('指定字段返修')).length,1)
 assert.equal(result.usage.byRole['11'].generation.requests,2)
 assert.equal(result.revision.pending,false)
})

test('a field request retries a rejected candidate with feedback, respecting the shared repair limit',async t=>{
 const {service,bridge,read,edit}=await revisionFixture(t)
 const old=bridge.completeJson
 const sent=[]
 let review=0
 bridge.completeJson=async args=>{
  if(args.label.startsWith('指定字段返修')){
    sent.push(JSON.parse(args.prompt))
    return {value:['保持机位不动','停','定'][sent.length-1]}
  }
  if(args.label.includes('crew_revision') && !review++)return {decision:'clarify',issues:['没有描述定机位'],patches:[]}
  return old(args)
 }
 await service.dispatch({...edit,mode:'model',instruction:'精简该字段的文字，保持语义。'},bridge)
 const r=await read(edit.runId)
 assert.equal(r.status,'draft',r.error)
 assert.equal(sent.length,3);assert.match(sent[1].feedback,/未缩短/);assert.match(sent[2].feedback,/定机位/)
 assert.equal(r.artifacts.find(a=>a.id==='revision').data.rejections.length,2)
 assert.equal(r.artifacts.filter(a=>a.id==='11-v2').length,1)
 assert.equal(r.artifacts.find(a=>a.id==='11-v2').data.data.shots[0].camera_intent,'定')
 assert.equal(r.artifacts.find(a=>a.id==='trace').data.tickets.filter(t=>t.stage==='field_revision').length,2)
})

test('an interrupted stream checkpoints independent work without replaying a paid call or starting another role',async()=>{
 const store=createRunStore(':memory:'),bridge=fixture(),answer=bridge.completeJson
 let interrupted=0
 bridge.completeJson=async args=>{
   if(args.role_id==='04'){
     await new Promise(r=>setImmediate(r))
     interrupted++
     throw Object.assign(new Error('stream interrupted'),{code:'LLM_CALL_FAILED',details:{output_chars:60}})
   }
   if(args.role_id==='07'){
     await new Promise(r=>setTimeout(r,12))
     args.signal.throwIfAborted()
   }
   return answer(args)
 }
 try{
   const result=await runAutomatic(req,{store,bridge})
   assert.equal(result.status,'blocked')
   assert.equal(interrupted,1)
   assert.ok(store.read(req.runId).outputs['07'])
   assert.ok(!bridge.calls.includes('05'))
   bridge.completeJson=answer
   const resumed=await runAutomatic({...req,action:'resume'},{store,bridge})
   assert.equal(resumed.status,'draft')
   assert.equal(bridge.calls.filter(id=>id==='07').length,1)
 }finally{store.close()}
})

test('a newly evidenced writer defect receives its own bounded review before casting',async()=>{
 const store=createRunStore(':memory:'),bridge=fixture(),answer=bridge.completeJson
 bridge.completeJson=async args=>{
   const response=await answer(args)
   if(args.role_id==='02'){
     const evidence=['小夏抬起头','慢慢来。'][bridge.calls.filter(id=>id==='02').length-1]
     if(evidence)response.issues=[{severity:'B',evidence,suggestion:'复核此处的表演接点'}]
   }
   return response
 }
 try{
   const r=await runAutomatic(req,{store,bridge})
   assert.equal(r.status,'draft',r.error)
   assert.deepEqual(bridge.calls.slice(0,8),['00','01','02','01','02','01','02','03'])
   assert.equal(store.read(req.runId).tickets.filter(t=>t.stage==='before_breakdown').length,2)
 }finally{store.close()}
})

test('a director timing route is re-read against the source, retimed by the host and reviewed through the prompt pack',async()=>{
 const store=createRunStore(':memory:'),bridge=fixture(),answer=bridge.completeJson
 let checks=0,reads=0
 bridge.stageReview=true
 bridge.completeJson=async args=>{
   if(args.label.startsWith('00 动作辨认')){
     reads++
     assert.equal(JSON.parse(args.prompt)[0].action.includes('赶至柜台'),true)
     return {rows:[{index:0,kind:'travel',cue:'赶至柜台'}]}
   }
   if(args.label.startsWith('智能复核')){
     if(args.role_id==='04' && ++checks===1){
       const message='CLIP_001 走到柜台的取用窗口不足，要求延长到99秒'
       return {decision:'route',issues:[message],patches:[],tickets:[{owner:'02',code:'timing',message,shot_ids:['CLIP_001']}]}
     }
     return reviewPass(args)
   }
   const data=await answer(args)
   if(args.role_id==='01')data.scene_blocks[0].action_and_dialogue[0].content='小夏赶至柜台。'
   if(args.role_id==='04')data.shots[0].action='小夏走到柜台'
   return data
 }
 try{
   const r=await runAutomatic({...req,text:text.replace('抬起头','赶至柜台'),options:{targetSec:4,approvalMode:'automatic',storyMode:'direct'}},{store,bridge})
   const s=store.read(req.runId)
   assert.equal(r.status,'draft',JSON.stringify([r.error,s.issues.slice(0,2),s.tickets]))
   assert.equal(reads,1)
   assert.equal(s.tickets.filter(t=>t.stage==='timing_check' && t.applied).length,1)
   assert.equal(s.preflight.shots[0].minSec,2.8)
   assert.equal(s.preflight.shots[0].staging.timeline[0].cue,'赶至柜台')
   assert.equal(bridge.calls.filter(x=>x==='01').length,1)
   assert.equal(bridge.calls.filter(x=>x==='04').length,2)
   assert.equal(r.summary.copyable_clips,2)
   assert.equal(r.summary.approved,false)
 }finally{store.close()}
})

test('a model revision can re-deliver just one complete shot, never a made-up shot or a field in parallel',async t=>{
 const {service,bridge,calls,read,parent,edit}=await revisionFixture(t)
 const req={...edit,mode:'model',shotId:'CLIP_001'}
 await assert.rejects(service.dispatch(req,bridge),/镜号/)
 delete req.fieldToken
 await assert.rejects(service.dispatch({...req,shotId:'CLIP_999'},bridge),/镜号/)
 await service.dispatch(req,bridge)
 const result=await read(req.runId)
 assert.equal(result.status,'draft',JSON.stringify([result.error,result.progress]))
 const data=result.artifacts.find(x=>x.id==='11-v2').data
 assert.deepEqual(data.replaced_shots,['CLIP_001'])
 assert.equal(data.data.shots[0].camera_intent,edit.instruction)
 assert.deepEqual(data.data.shots[1],parent.artifacts.find(x=>x.id==='11-v1').data.data.shots[1])
 assert.ok(calls.every(c=>['11','12'].includes(c.role_id)))
 assert.deepEqual(await read(req.parentRunId),parent)
 await assert.rejects(service.dispatch({...req,shotId:'CLIP_002'},bridge),/编号/)
})

test('targeted model correction rejects mixed, repeated and unknown shot scopes before submission',async t=>{
 const {service,bridge,calls,edit}=await revisionFixture(t)
 const request={...edit,mode:'model'}
 delete request.fieldToken
 for(const invalid of [{shotIds:[]},{shotIds:['CLIP_001','CLIP_001']},{shotIds:['CLIP_999']},{shotIds:'CLIP_001'},{shotId:'CLIP_002',shotIds:['CLIP_001']}]){
   await assert.rejects(service.dispatch({...request,...invalid},bridge),/镜号/)
 }
 assert.equal(calls.length,0)
})

test('only verified and local final tickets are collected, hard failures retain precedence',async()=>{
 const {runFinalReviewBatches}=await import('../src/production/schedule.mjs')
 const batches=['A','B','C'].map(shot_id=>[{shot_id,scene_id:'S'}])
 const seen=[]
 const blocked=id=>Object.assign(new Error('problem'),{code:'STAGE_REVIEW_BLOCKED',report:{checked:true,tickets:[{owner:'04',severity:'error',shot_ids:[id],message:id}]}})
 const run=fn=>runFinalReviewBatches(batches,async([r])=>{seen.push(r.shot_id);await fn(r.shot_id)},{limit:1})
 await assert.rejects(run(id=>{if(id!=='B')throw blocked(id)}),e=>e.report.tickets.map(t=>t.message).join('')==='AC')
 assert.equal(seen.join(''),'ABC')
 seen.length=0
 await assert.rejects(run(id=>{if(id==='A')throw blocked(id);throw Error('budget')}),/budget/)
 assert.equal(seen.join(''),'AB')
 seen.length=0
 await assert.rejects(run(()=>{throw blocked('wrong')}),/problem/)
 assert.equal(seen.join(''),'A')
})

test('a scoped sound revision uses the same reviewed scene and prop prompts and rechecks terminal text',async t=>{
 const service=createAutomaticService({dir:':memory:'}),bridge=fixture(),answer=bridge.completeJson
 t.after(()=>service.close())
 bridge.stageReview=true
 const calls=[]
 bridge.completeJson=async a=>{
   calls.push([a.role_id,a.label])
   if(a.label.startsWith('智能复核'))return reviewPass(a)
   if(a.label.startsWith('指定字段返修'))return {value:'墙上的时钟轻响。'}
   const data=await answer(a)
   if(a.role_id==='04')data.shots[0].sfx='时钟轻响。'
   return data
 }
 const read=async runId=>{
   for(let i=0;i<100;i++){
     await new Promise(resolve=>setImmediate(resolve))
     const r=await service.dispatch({runId,action:'status',includeDetails:true})
     if(r.status!=='running')return r
   }
   assert.fail('run did not settle')
 }
 await service.dispatch(req,bridge)
 const parent=await read(req.runId),target=parent.revisionTargets.find(r=>r.id==='04')
 const field=target.fields.find(f=>f.field==='sfx')
 calls.length=0
 const runId='revision-child-sound'
 await service.dispatch({action:'revise',runId,parentRunId:req.runId,expectedUpdatedAt:parent.updatedAt,
   roleId:'04',roleVersion:target.version,mode:'model',fieldToken:field.token,instruction:'明确声音来源'},bridge)
 const result=await read(runId)
 assert.equal(result.status,'draft',JSON.stringify([result.error,result.progress]))
 assert.ok(calls.some(([id])=>id==='12'))
 assert.ok(!calls.some(([id])=>['07','08','09'].includes(id)),JSON.stringify(calls))
 assert.deepEqual(await read(req.runId),parent)
})

test('exhausted automatic review offers a linked revision but never invokes it or resets the budget',async()=>{
 const store=createRunStore(':memory:'),bridge=fixture({reject:true}),answer=bridge.completeJson
 bridge.stageReview=true
 bridge.completeJson=async a=>a.label.startsWith('智能复核')?reviewPass(a):answer(a)
 try{
   const r=await runAutomatic({...req,options:{maxRepairPasses:0}},{store,bridge})
   const s=store.read(req.runId)
   assert.equal(r.status,'blocked')
   assert.equal(s.tickets.length,0)
   assert.equal(bridge.calls.filter(k=>k==='11').length,1)
   const {reviewRevision}=await import('../src/production/revision.mjs')
   const proposal=reviewRevision(s)
   assert.equal(proposal?.roleId,'11',JSON.stringify([r.issues.slice(-4),r.progress.at(-1)]))
   assert.deepEqual(proposal.shotIds,['CLIP_001'])
   assert.equal(proposal.instruction,'CLIP_001 复核抬头方向')
   assert.equal(proposal.expectedUpdatedAt,s.updatedAt)
   for(const change of [x=>x.clips[0].prompt+='改',x=>x.outputs['11'].version++,
     x=>x.outputs['11'].human_decision={action:'approve'},x=>x.outputs['12'].data.reviews[0].prompt_fingerprint='stale',
     x=>x.retainedPrevious=true,x=>x.status='running']){
     const copy=structuredClone(s)
     change(copy)
     assert.equal(reviewRevision(copy),undefined)
   }
 }finally{store.close()}
})

test('advice-off control keeps the crew pipeline, audit and production receipts without method injection',async t=>{
 const store=createRunStore(':memory:'),bridge=fixture()
 t.after(()=>store.close())
 const answer=bridge.completeJson
 bridge.completeJson=async args=>{
   assert.doesNotMatch(args.system||'',/以下仅为拍摄与叙事的检查方法/)
   return answer(args)
 }
 const result=await runAutomatic({...req,options:{methodAdvice:false}},{store,bridge})
 assert.equal(result.status,'draft')
 const evidence=result.artifacts.find(a=>a.id==='production-evidence').data
 assert.equal(evidence.snapshot.settings.methodAdvice,false)
 assert.equal(evidence.roles.length,12)
 assert.equal(evidence.metrics.requests,bridge.calls.length)
 assert.equal(evidence.metrics.reviewed,2)
 assert.ok(evidence.shots.every(r=>r.promptHash && !r.attachmentIssues.length))
 assert.equal(evidence.verification.uploadedMedia,null)
 assert.ok(store.read(req.runId).trace.filter(r=>r.kind==='request').every(r=>!r.methods && r.inputHash && r.outputHash))
})

test('automatic service corrects missing scene, lighting and three-pass review evidence on their owners without rewriting the script',async()=>{
 const store=createRunStore(':memory:'),bridge=fixture(),answer=bridge.completeJson
 const fixed=[]
 let sceneCalls=0
 bridge.stageReview=true
 bridge.completeJson=async req=>{
   if(req.label.startsWith('智能复核')){
     const {errors}=JSON.parse(req.prompt)
     if(!errors.length)return reviewPass(req)
     const id=req.role_id
     fixed.push(id)
     const values={'05':['shot_camera_specs','lighting_contrast','中反差'],'12':['reviews','audio_check','只听到小夏轻声劝告']}
     assert.ok(values[id],errors.join())
     const [collection,key,value]=values[id]
     assert.match(errors.join(),new RegExp(key))
     return {decision:'repair',issues:errors,patches:[{path:[collection,0,key],basis:'creative',value}]}
   }
   const data=await answer(req)
   if(req.role_id==='05')delete data.shot_camera_specs[0].lighting_contrast
   if(req.role_id==='08'){
     assert.match(req.prompt,/lighting_contrast/)
     assert.match(req.prompt,/中反差/)
     if(++sceneCalls===1)data.scenes=[]
   }
   if(req.role_id==='12')delete data.reviews[0].audio_check
   return data
 }
 try{
   const r=await runAutomatic(req,{store,bridge})
   assert.equal(r.status,'draft',r.error)
   assert.deepEqual(fixed,['05','12'])
   assert.equal(sceneCalls,2)
   assert.equal(bridge.calls.filter(r=>r==='01').length,1)
   assert.equal(r.summary.reviewed_clips,2)
   const report=r.artifacts.find(a=>a.id==='craft-md').data
   for(const key of ['文学编辑复核','角色辨识','静音看画面','只听声音','声画合看','只听到小夏轻声劝告'])assert.ok(report.includes(key),key)
   assert.doesNotMatch(r.markdown,/只听到小夏轻声劝告/)
   assert.ok(r.artifacts.find(a=>a.id==='storyboard-md').data.includes('声画关系'))
 }finally{store.close()}
})
for(const hold of [false,true])test('unattended lane drains in-flight sibling on '+(hold?'local supervisory hold':'throttling'),async()=>{
 const store=createRunStore(':memory:'),bridge=fixture(),answer=bridge.completeJson
 let siblingFinished=false,late=false
 bridge.completeJson=async args=>{
   if(args.role_id==='04'){
     await new Promise(resolve=>setImmediate(resolve))
     if(hold)throw Object.assign(new Error('BUDGET_HOLD'),{code:'BUDGET_HOLD',not_dispatched:true,recoveryStop:true})
     throw Object.assign(new Error('限流'),{code:'LLM_RATE_LIMITED',status:429,retryAfterMs:300000})
   }
   if(args.role_id==='07'){
     await new Promise(resolve=>setTimeout(resolve,20))
     args.signal.throwIfAborted()
     siblingFinished=true
   }else if(siblingFinished)late=true
   return answer(args)
 }
 try{
   const result=await runAutomatic({...req,options:{approvalMode:'unattended',storyMode:'direct'}},{store,bridge})
   const s=store.read(req.runId)
   assert.equal(result.status,'blocked')
   assert.equal(siblingFinished,true)
   assert.equal(late,false)
   assert.ok(!s.unattended.uncertain)
   assert.ok(s.trace.some(r=>r.role_id==='07'&&r.kind==='request'&&r.status==='returned'))
   assert.equal(s.trace.filter(r=>r.kind==='request').length,s.usage.requests)
 }finally{store.close()}
})

test('an unattended per-run reservation stops new dispatch without aborting an already billed sibling',async()=>{
 const store=createRunStore(':memory:'),bridge=fixture(),answer=bridge.completeJson
 let started=0,settled=0
 bridge.completeJson=async args=>{
   started++
   if(args.role_id==='04' || args.role_id==='07'){
     await new Promise(resolve=>setTimeout(resolve,20))
     args.signal.throwIfAborted()
   }
   const value=await answer(args)
   settled++
   return value
 }
 try{
   const result=await runAutomatic({...req,options:{approvalMode:'unattended',storyMode:'direct',maxRequests:5}},{store,bridge})
   const s=store.read(req.runId)
   assert.equal(result.status,'blocked')
   assert.ok(s.issues.some(i=>i.code==='REQUEST_BUDGET_EXCEEDED'))
   assert.ok(!s.unattended.uncertain)
   assert.equal(started,5)
   assert.equal(settled,5)
   assert.equal(s.usage.requests,5)
   assert.ok(bridge.calls.includes('04'))
   assert.ok(!bridge.calls.includes('07'))
 }finally{store.close()}
})

test('a lost director receipt still drains a concurrent paid role and blocks repeat submission',async t=>{
 const store=createRunStore(':memory:'),bridge=fixture(),answer=bridge.completeJson
 t.after(()=>store.close())
 const claim=store.claim
 store.claim=id=>{
   const lease=claim(id)
   return {...lease,saveMeter(usage,event){
     if(event?.role_id==='04')throw new Error('receipt unavailable')
     lease.saveMeter(usage,event)
   }}
 }
 let drained=false
 bridge.completeJson=async args=>{
   if(args.role_id==='04')await new Promise(resolve=>setImmediate(resolve))
   if(args.role_id==='07'){
     await new Promise(resolve=>setTimeout(resolve,20))
     args.signal.throwIfAborted()
     drained=true
   }
   return answer(args)
 }
 const result=await runAutomatic({...req,options:{approvalMode:'unattended',storyMode:'direct'}},{store,bridge})
 const s=store.read(req.runId)
 assert.equal(result.status,'blocked')
 assert.equal(drained,true)
 assert.equal(s.unattended.uncertain,true)
 assert.ok(s.trace.some(r=>r.role_id==='07'&&r.kind==='request'&&r.status==='returned'))
 assert.equal(s.trace.filter(r=>r.kind==='request').length,s.usage.requests)
 await assert.rejects(runAutomatic({action:'resume',runId:req.runId},{store,bridge}),/未结算/u)
})

test('automatic crew sends director advice only on the relevant action, excluding native dialogue in the same batch',async t=>{
 const action='小夏听完报价，笔尖停住，切近。'
 for(const enabled of [true,false]){
   const store=createRunStore(':memory:'),bridge=fixture(),answer=bridge.completeJson
   t.after(()=>store.close())
   const seen=[]
   bridge.completeJson=async args=>{
     assert.ok(!Object.hasOwn(args,'methodFacts'))
     if(args.role_id==='04')seen.push(args.system)
     const raw=await answer(args)
     if(args.role_id==='01')raw.scene_blocks[0].action_and_dialogue[0].content=action
     return raw
   }
   await runAutomatic({...req,text:text.replace('小夏抬起头。',action),options:{methodAdvice:enabled,storyMode:'direct'}},{store,bridge})
   const snapshot=store.read(req.runId)
   assert.ok(seen.length,JSON.stringify(snapshot.issues?.map(x=>x.code)))
   const advised=seen.filter(s=>s.includes('切近后看不出反应的变化'))
   assert.equal(Boolean(advised.length),enabled)
   for(const text of advised)assert.match(text,/仅用于 CLIP_001。切近后/u)
   const traces=snapshot.trace.filter(r=>r.stage==='04' && r.methods?.ids?.includes('shot-closeup-timing'))
   assert.equal(traces.length,advised.length)
 }
})

test('automatic rejects missing task action after every crew role has accepted the shots',async()=>{
 const store=createRunStore(':memory:'),bridge=fixture()
 try{
   const events=[{id:'E99',kind:'action',anchors:[['举起旗帜']]}]
   const r=await runAutomatic({...req,options:{events,maxRepairPasses:0}},{store,bridge})
   const s=store.read(req.runId)
   assert.equal(r.status,'blocked')
   assert.ok(s.eventProof?.issues.some(i=>i.code==='event_missing'),s.error)
   assert.equal(r.summary.delivery.ready,false)
   assert.equal(s.snapshot.settings.events[0].id,'E99')
 }finally{store.close()}
})
