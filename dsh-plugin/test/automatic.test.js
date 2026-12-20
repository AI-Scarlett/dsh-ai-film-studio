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
   '04':{shots:each(i=>({...common(i),narrative_purpose:'抬头',shot_size_intent:'近景',action:'小夏抬头',spatial_lock:{axis_id:'desk',camera_side:'A',camera_anchor:'工作台左角前方',camera_facing:'小夏',cut_type:i?'match':'reestablish',match_in:i?'抬起头':'低头',match_out:i?'望向右侧':'抬起头',positions:[{character_id:'C001',screen_side:'left',facing:'右',gaze_target:'工作台'}],reference_ids:['C001']}}))},
   '05':{shot_camera_specs:each(()=>({focal_length:'50mm',aperture:'f/4',camera_height:'眼平',camera_angle:'平视',composition:'人物居左',framing_must_include:['小夏'],camera_motion:{primary:'static'},lighting:{key_light:'左窗'}}))},
   '06':{shot_performances:each(()=>({character_id:'C001',start_pose:'低头',end_pose:'抬头',vocal_direction:'柔和',micro_timeline:[{time:'0-4s',action:'抬起头'}]}))},
   '07':{character_visual_assets:[{character_id:'C001',base_reference_sheet_spec:{prompt_zh:'短发小夏',prompt_en:'short hair',consistency_anchor_prompt:'短发'}}]},'08':{scenes:[]},'09':{props:[],costumes:[]},
   '10':{image_tasks:each(()=>({task_type:'ASSET',prompt:'手部',target_model:'通用',aspect_ratio:'16:9',reference_slots:[{asset_id:'C001'}]}))},
   '11':{shots:each(i=>({...common(i),asset_refs:['C001'],camera_intent:'静止',action_sequence:{起势:'望向桌面',物理过程:'小夏抬头',落点:'看向画右'}}))},
   '12':{reviews:each((i,shot_id)=>({verdict:reject && !i && calls.filter(r=>r==='12').length===1?'REVISION_REQUIRED':'APPROVED',context_compared:['CLIP_001',shot_id],prompt_quote:'小夏抬头',prompt_fingerprint:id==='12'?JSON.parse(prompt.split('【本阶段白名单上下文】')[1].split('\n')[1]).final_segments.find(v=>v.shot_id===shot_id).prompt_fingerprint:'',issues:[],rework_tasks:reject&&!i&&calls.filter(r=>r==='12').length===1?[{responsible_agent:'11',status:'PENDING',revision_instruction:'复核抬头方向'}]:[]}))}}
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
 try{const r=await runAutomatic(req,{store,bridge});const s=store.read(req.runId)
 assert.equal(r.status,'draft',JSON.stringify({error:r.error,p:r.progress,i:r.issues.slice(0,5),calls:bridge.calls}))
 assert.equal(r.summary.reviewed_clips,2);assert.equal(r.summary.copyable_clips,2)
 assert.equal(r.summary.approved,false);assert.equal(r.summary.formal_delivery,false)
 assert.equal(s.approved,undefined);assert.equal(r.approved,false);assert.equal(parsePack(r.markdown).length,2)
 assert.equal(Object.keys(s.outputs).length,12);assert.equal(s.outputs['11'].version,2);assert.equal(s.outputs['12'].version,2);assert.equal(s.outputs['11'].data.shots.length,2);assert.ok(s.clips.every(c=>c.reviewState==='model_reviewed'))
  assert.equal(r.quality.fixed,1);assert.equal(r.quality.regressed,0);assert.ok(r.artifacts.some(x=>x.id==='baseline'))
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
