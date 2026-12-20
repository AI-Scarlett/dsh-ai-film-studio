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
async function dispatchCase({repeat=false,unknown=false,checkpoint=false,warning=false}={}){
 const store=createRunStore(':memory:'),calls=[]
 const bridge={stageReview:true,completeJson:async({role_id:id,label,prompt,onUsage})=>{
   onUsage?.({input_chars:1,output_chars:1,observed_tokens:2})
   if(label.startsWith('智能复核')){
     if(id==='04' && warning){
       const message='语速偏快，建议试读对白'
       return {decision:'warn',issues:[message],patches:[],tickets:[{owner:'04',code:'speech_window',message,shot_ids:['CLIP_001']}]}
     }
     if(id==='04' && (repeat||calls.filter(k=>k==='04').length===1)){
       const message='左手与右手的道具关系矛盾'
       return {decision:'route',issues:[message],patches:[],tickets:[{owner:'01',code:'continuity',message,shot_ids:[unknown?'CLIP_090':'CLIP_001']}]}
     }
     return {decision:'pass',issues:[],patches:[]}
   }
   calls.push(id)
   if(id==='00')return {summary:'钟表店',evidence:[4],cast:['小夏'],shots:[],turns:[{line:4,speaker:'小夏',text:'慢慢来。',mode:'on_screen'}]}
   if(id==='01')return {scene_blocks:[{scene_block_id:'S001',scene_name:'钟表店',event_ids:['E001','E002'],action_and_dialogue:[{type:'action',content:'小夏抬起头。'},{type:'dialogue',speaker:'小夏',line:'慢慢来。'}]}]}
   if(id==='02')return {overall_score:90,issues:[]}
   if(id==='03')return {characters:[{character_id:'C001',name:'小夏',voice_profile:{timbre:'清亮',speaking_rate:'慢速'}}]}
   if(id==='04' && calls.filter(k=>k==='04').length>1 && !repeat)throw Object.assign(new Error('测试终点'),{code:'TOKEN_BUDGET_EXCEEDED'})
   if(id==='04')return {shots:prompt.match(/本批目标镜头：([^\n]+)/u)[1].split('、').map((shot_id,i)=>({shot_id,scene_id:'scene_1',duration_sec:4,beat_id:i?'E002':'E001',dialogue:i?'慢慢来。':'',narrative_purpose:'抬头',shot_size_intent:'近景',action:'小夏抬头',spatial_lock:{axis_id:'desk',camera_side:'A',camera_anchor:'工作台左角前方',camera_facing:'小夏',cut_type:i?'match':'reestablish',match_in:i?'抬起头':'低头',match_out:i?'望向右侧':'抬起头',positions:[{character_id:'C001',screen_side:'left',facing:'右',gaze_target:'工作台'}],reference_ids:['C001']}}))}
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
