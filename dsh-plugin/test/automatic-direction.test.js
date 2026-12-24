import {reviewPass} from './fixtures/review.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewMotion,motionEvidence} from '../src/production/motion-review.mjs'
import {physicalBeats,planGroups,stagePerformance} from '../src/storyboard/staging.mjs'
import {planProduction} from '../src/production/plan.mjs'
import {auditDelivery,parsePack} from '../src/production/audit.mjs'
import {validateFinal} from '../src/production/crew-preview.mjs'
import {translateBatch} from '../src/production/prompt-translation.mjs'
import {resolveReviewOwner} from '../src/production/dispatch.mjs'
import {spatialTasks,spatialReceipts} from '../src/production/spatial.mjs'
const selection={provider:'test',model:'reader'}
const pass={decision:'pass',patches:[],issues:[]}
const state=()=>({tasks:new Map(),records:{}})
const shot={id:'M001',action:'他走到门前，右手握拳急促敲击木门，左手提着纸袋'}
test('an ambiguous change of support must be read and independently checked before extending the cut',async()=>{
 const s=state(),shot={id:'M001',action:'病房里，孩子扶着床沿下了地'}
 assert.deepEqual(motionEvidence(s,shot),[])
 assert.equal(s.tasks.size,1)
 const bridge={stageReview:true,async completeJson(req){
   return req.label.startsWith('00 动作辨认')?{rows:[{index:0,kind:'posture',cue:'扶着床沿下了地'}]}:pass
 }}
 await reviewMotion({state:s,bridge,selection,save:()=>{}})
 const evidence=motionEvidence(s,shot)
 const stage=stagePerformance({action:shot.action,windowSec:4,evidence})
 assert.equal(stage.minimumSec,2.1)
 assert.equal(stage.timeline[0].kind,'posture')
 assert.deepEqual(motionEvidence(s,{...shot,action:'病房里，孩子还没有扶着床沿下了地'}),[])
})
test('reviewed physical evidence changes group boundaries and camera timing, replays without another request',async()=>{
 const s=state(),calls=[]
 assert.deepEqual(motionEvidence(s,shot),[])
 const bridge={stageReview:true,async completeJson(req){
   calls.push(req.label)
   return calls.length===1?{rows:[{index:0,kind:'precision',cue:'急促敲击木门'}]}:pass
 }}
 const run=()=>reviewMotion({state:s,bridge,selection,save:report=>assert.equal(report.checked,true)})
 assert.equal(await run(),1)
 const evidence=motionEvidence(s,shot)
 assert.equal(await run(),0)
 assert.equal(calls.length,2)
 assert.equal(physicalBeats(shot.action).length,1)
 const parts=planGroups(shot.action,{maxSec:8,maxActions:3,sourceSec:4,sourceMove:'跟拍',evidence})
 assert.deepEqual(parts,['他走到门前','右手握拳急促敲击木门，左手提着纸袋'])
 assert.equal(stagePerformance({action:parts[0],windowSec:4,evidence}).camera.primary,'follow')
 const planned=stagePerformance({action:parts[1],windowSec:4,evidence})
 assert.equal(planned.camera.primary,'static')
 assert.equal(planned.timeline[0].kind,'precision')
 assert.equal(planned.minimumSec,3.45)
 assert.deepEqual(motionEvidence(s,{...shot,action:shot.action.replace('木门','铁门')}),[])
})
test('a guessed action or misplaced quote cannot pass review, even with a pass verdict',async()=>{
 for(const cue of ['打开门','左手提着纸袋']){
   const s=state();motionEvidence(s,shot)
   const bridge={stageReview:true,completeJson:async req=>req.label.startsWith('00')?{rows:[{index:0,kind:'precision',cue}]}:pass}
   await assert.rejects(reviewMotion({state:s,bridge,selection,save:()=>assert.fail()}),{code:'STAGE_REVIEW_BLOCKED'})
   assert.deepEqual(s.records,{})
 }
})
test('an invalid decision is repaired by two constrained leaf changes and independently checked',async()=>{
 const s=state();motionEvidence(s,shot)
 let n=0
 const bridge={stageReview:true,completeJson:async req=>{
   if(!n++)return {rows:[]}
   const p=JSON.parse(req.prompt)
   if(!p.errors.length)return pass
   return {decision:'repair',issues:['漏动作'],patches:['kind','cue'].map((key,i)=>({basis:'source',path:['rows',0,key],value:['precision','敲击木门'][i]}))}
 }}
 await reviewMotion({state:s,bridge,selection,save:()=>{}})
 assert.equal(n,3)
 assert.equal(motionEvidence(s,shot)[0].cue,'敲击木门')
})
const text='《钟铺》\n第一场 内 钟表店 日\n小夏抬起头。\n小夏：“慢慢来。”'
test('ordinary scripts use a common subsecond clock only with editable timing and preserve export speech',async()=>{
 const req={text,options:{targetSec:3,vendor:'veo31@gateway',modality:'t2v'}}
 const adaptive={adaptive:true}
 const plan=await planProduction(req,adaptive)
 const c=plan.clips.at(-1)
 assert.equal(c.clocks.spokenSec,0.79)
 assert.equal(c.clocks.bufferSec,0.5)
 assert.ok(c.editSec>=c.minSec && c.editSec<c.durationSec)
 assert.equal(plan.totalSec,3)
 assert.deepEqual(auditDelivery(plan.source,parsePack(plan.markdown),plan.options).issues.filter(i=>['speech_window','dialogue_too_long'].includes(i.code)),[])
 for(const [options,context] of [[{},{}],[{}, {...adaptive,cutVersion:3}],[{lockedDuration:true},adaptive],[{locks:{shotCount:true}},adaptive]]){
   const locked=await planProduction({...req,options:{...req.options,...options}},context)
   assert.equal(locked.clips.at(-1).clocks.bufferSec,1.5)
 }
})
test('translation checkpoints valid siblings, retries only an invalid clip and protects quoted dialogue',async()=>{
 const p=await planProduction({text,options:{vendor:'veo31@gateway',modality:'t2v'}},{adaptive:true})
 const calls=[],accepted=[]
 const bridge={stageReview:true,async completeJson(req){
   if(req.label.startsWith('智能复核'))return pass
   const rows=JSON.parse(req.prompt).shots
   calls.push(rows.map(r=>r.shot_id))
   if(calls.length===2)assert.deepEqual(accepted.map(r=>r.shot_id),[p.clips[0].id])
   return {shots:rows.map(({shot_id,compiled_prompt})=>({shot_id,prompt:compiled_prompt.replace(/小夏抬起头|小夏开口说话|小夏/gu,'Xia').replace(calls.length===1?'⟦0⟧':'never','')}))}
 }}
 const failed=await translateBatch({batch:p.clips,source:p.source,options:p.options,selection,bridge,onAccepted:(rows,r)=>{assert.equal(r.status,'passed');accepted.push(...rows)}})
 assert.deepEqual(failed,[])
 assert.deepEqual(calls.map(c=>c.length),[2,1])
 const final=accepted[1].prompt
 assert.ok(final.includes('"慢慢来。"'))
 for(const change of [final.replace('慢慢来。','别急。'),final.replace('3.8','8'),final.replace('Xia','小夏'),final.replace('Xia','"新画面"')]){
   assert.ok(validateFinal(p.clips[1],change,p.source,p.options).length)
 }
})
test('only unambiguous upstream wording may reassign a final camera defect',()=>{
 const quote='画框右侧保留完整的交接双手'
 const t={owner:'11',shot_ids:['K'],code:'camera',message:'构图“'+quote+'”与入画范围矛盾'}
 const camera={shot_id:'K',composition:quote}
 const sources={'11':{data:{shots:[{shot_id:'K'}]}},'05':{generation_status:'completed',data:{shot_camera_specs:[camera]}}}
 const project={final_segments:[{shot_id:'K',compiled_prompt:quote}]}
 assert.equal(resolveReviewOwner(t,project,sources).owner,'05')
 camera.framing_must_include=[quote]
 assert.equal(resolveReviewOwner(t,project,sources),t)
})
test('spatial work cannot close with an unreviewed or incomplete handoff',()=>{
 const plan={clips:[{id:'A'},{id:'B',spatial:{hinged:true}}],issues:[{code:'spatial_unresolved',clipId:'B',message:'门扇'}]}
 const task=spatialTasks(plan).get('B')
 assert.deepEqual(task.owners,['04','05','08'])
 assert.equal(task.previous,'A')
 const shots=[{shot_id:'B',spatial_task:task}]
 assert.equal(spatialReceipts(shots,{},new Set())[0].status,'pending')
 assert.equal(spatialReceipts(shots,{},new Set(task.owners))[0].status,'conflict')
})

test('a DP may choose one timed move only when performance and eye line still fit',async()=>{
 const {cameraOption,bindCamera,stagingDefects}=await import('../src/storyboard/staging.mjs')
 const setup={action:'她眼神由惊讶转为释然，轻声回答',speaking:true,speechSec:7,windowSec:8,framing:'中景'}
 const stage=stagePerformance(setup)
 assert.equal(stage.camera.primary,'static')
 const move=cameraOption(stage,setup)
 assert.equal(move.primary,'push')
 assert.ok(move.endSec<=stage.windowSec-0.75)
 assert.equal(cameraOption(stage,{...setup,sourceMove:'固定机位'}),undefined)
 assert.equal(cameraOption(stage,{...setup,locked:true}),undefined)
 assert.equal(cameraOption(stage,{...setup,framing:'手部特写'}),undefined)
 assert.equal(cameraOption({...stage,windowSec:3},setup),undefined)
 const offered={...stage,cameraOption:move}
 const chosen={primary:'缓慢推近',path:'沿原轴至眼神落点后停稳'}
 assert.deepEqual(stagingDefects(offered,chosen),[])
 assert.deepEqual(stagingDefects(offered,{...chosen,path:'1至4秒轻推近，4至8秒停稳不再跟随'}),[])
 assert.ok(stagingDefects(offered,{...chosen,path:'0至3秒轻推近，随后停稳'}).length)
 assert.ok(stagingDefects(offered,{primary:'缓慢推近'}).length)
 assert.ok(stagingDefects(offered,{primary:'环绕'}).length)
 const resolved=bindCamera(offered,chosen)
 assert.equal(resolved.camera.primary,'push')
 assert.deepEqual(resolved.timeline,stage.timeline)
 assert.deepEqual(resolved.speech,stage.speech)
 assert.equal(resolved.cameraOption,undefined)
 assert.equal(bindCamera(offered,{primary:'固定'}).camera.primary,'static')
 assert.equal(offered.camera.primary,'static')
})

test('a foreign-language quote of a leaked director sound ID identifies the owner, without treating quoted dialogue as an ID',async()=>{
 const {lintPromptPackSegment}=await import('../src/exporters/final-prompt.mjs')
 const t={owner:'11',shot_ids:['K'],code:'prompt',message:'环境音含“Continue the wind bed from CLIP_001”'}
 const sources={'11':{data:{shots:[{shot_id:'K'}]}},'04':{generation_status:'completed',data:{shots:[{shot_id:'K',sfx:'延续CLIP_001的风声'}]}}}
 const compiled_prompt='Continue the wind bed from CLIP_001. Tone & Style: cool.'
 const project={final_segments:[{shot_id:'K',compiled_prompt}]}
 assert.equal(resolveReviewOwner(t,project,sources).source_field,'sfx')
 const check=s=>lintPromptPackSegment({compiled_prompt:s,prompt_dialect:{lang:'en'}})
 assert.ok(!check(compiled_prompt).ok)
 assert.ok(!check('In the original shot 1, speak softly. Tone & Style: cool.').ok)
 assert.ok(check('She says "In the original shot 1". Tone & Style: cool.').ok)
 assert.ok(check('She says "CLIP_001". Tone & Style: cool.').ok)
})

test('a global timbre with a shot number goes back to 03 before it can enter other shots',async()=>{
 const {reviewCrewBatch}=await import('../src/crew/semantic-review.mjs')
 const {ROLES}=await import('../src/crew/roles.mjs')
 const bridge={stageReview:true,async completeJson(req){
   const p=JSON.parse(req.prompt)
   if(!p.errors.length)return reviewPass(req)
   assert.match(p.errors[0],/voice_profile.timbre/)
   return {decision:'repair',issues:p.errors,patches:[{basis:'source',path:['characters',0,'voice_profile','timbre'],value:'清亮'}]}
 }}
 const draft={characters:[{character_id:'C1',voice_profile:{timbre:'清亮。原镜1带哭腔'}}]}
 const result=await reviewCrewBatch({role:ROLES.find(r=>r.id==='03'),selection,bridge,autoDraft:true,batch:[],draft})
 assert.equal(result.draft.characters[0].voice_profile.timbre,'清亮')
 assert.equal(result.report.status,'passed')
 assert.equal(result.report.attempts,2)
})

test('a natural single take wins before the vendor split even without a project-wide target',async()=>{
 const options={approvalMode:'automatic',vendor:'veo31@gateway'}
 const quote='爷爷，这 3 块钱……能帮我把那个叔叔的腿敲断吗？'
 const input={text:'《修车铺》\n第一场 外 修车摊 晚\n小雨（哭腔）：“'+quote+'”',options}
 const old=await planProduction(input,{adaptive:true,cutVersion:4})
 const current=await planProduction(input,{adaptive:true})
 assert.equal(old.clips.filter(c=>c.dialogue).length,2)
 const spoken=current.clips.filter(c=>c.dialogue)
 assert.equal(spoken.length,1)
 assert.equal(spoken[0].dialogue,quote)
 assert.equal(spoken[0].durationSec,8)
 assert.ok(spoken[0].staging.speech.endSec<8)
})
test('long continuing dialogue respects punctuation, shortens only unused tails and rebuilds the edit clock',async()=>{
 const line='如果你愿意，明天一早我们就去山里看日出……'
 const request={text:text.replace('慢慢来。',line.repeat(3)),options:{approvalMode:'automatic',vendor:'veo31@gateway'}}
 const plan=await planProduction(request,{adaptive:true})
 const parts=plan.clips.filter(c=>c.dialogue)
 assert.deepEqual(parts.map(c=>c.dialogue),[line,line,line])
 assert.deepEqual(parts.map(c=>c.durationSec),[6,6,6])
 for(let i=1;i<parts.length;i++){
   const a=parts[i-1],b=parts[i]
   assert.equal(a.endSec,b.startSec)
   assert.ok(a.minSec<=a.editSec && a.editSec<a.durationSec)
   assert.equal(Math.round((a.editSec-a.staging.speech.endSec+b.staging.speech.startSec)*1000),800)
 }
 const back=parsePack(plan.markdown)
 assert.deepEqual(back.map(c=>[c.startSec,c.endSec]),plan.clips.map(c=>[c.startSec,c.endSec]))
 assert.equal(auditDelivery(plan.source,back,plan.options).coverage.dialogues.percent,100)
 const locked=await planProduction({...request,options:{...request.options,locks:{shotDuration:true}}},{adaptive:true})
 assert.ok(locked.clips.every(c=>c.editSec==null))
})

test('dialogue staging assigns each original visual clause once and never treats a narrative goal as an action',async()=>{
 const {reviewDialogue}=await import('../src/production/dialogue-staging.mjs')
 const text=['角色 A：小夏','角色 B：父亲','镜头 1','时间：00:00.000 至 00:12.000',
  '画面描述：小夏放下书包，父亲转头。','角色：小夏、父亲','台词对白：小夏：“我回来了。”；父亲：“嗯。”；小夏：“你在呀。”','分镜功能：深化人物关系'].join('\n')
 const motion=state()
 const run=()=>planProduction({text},{adaptive:true,cutVersion:5,motion})
 const a=await run()
 assert.equal(motion.alignments.size,1)
 assert.ok(a.clips.every(c=>!c.action.includes('深化人物关系')))
 const calls=[]
 const bridge={stageReview:true,async completeJson(r){
   calls.push(r.label)
   if(calls.length===1)return {rows:[{index:0,slots:[0,2]}]}
   return pass
 }}
 await reviewDialogue({state:motion,bridge,selection,save(){}})
 const b=await run()
 assert.deepEqual(b.clips.map(c=>c.action),['小夏放下书包','父亲开口说话','父亲转头'])
 assert.deepEqual(b.clips.map(c=>c.dialogue),a.clips.map(c=>c.dialogue))
 assert.equal(await reviewDialogue({state:motion,bridge,selection,save(){}}),0)
 assert.equal(calls.length,2)
})
test('a summary requires matching words, no physical work and independent review, while slots cannot reorder or omit actions',async()=>{
 const {stageDialogue,reviewDialogue}=await import('../src/production/dialogue-staging.mjs')
 const lines=['明年还能穿。','不用了。','行。'].map((text,i)=>({id:'D'+i,text,speaker:'小夏',mode:'on_screen'}))
 const shot={parts:lines.map(({id},i)=>({dialogueIds:[id],action:i?'小夏开口说话':'小夏拿起书包，小夏说衣服明年还能穿，父亲低下头',speechOnly:i>0}))}
 const raw={id:'S001',oii:{}}
 for(const slots of [[0,-1,2],[2,1,0],[0,-1,4],[-1,1,2],[0,1]]){
   const s=state()
   stageDialogue(s,shot,raw,lines)
   const bridge={stageReview:true,completeJson:async r=>r.label.startsWith('00')?{rows:[{index:0,slots}]}:pass}
   const run=()=>reviewDialogue({state:s,bridge,selection,save(){}})
   if(slots.join(',')==='0,-1,2'){
     await run()
     assert.deepEqual(stageDialogue(s,shot,raw,lines).map(p=>p.action),['小夏拿起书包','小夏开口说话','父亲低下头'])
     assert.equal(Object.values(s.records)[0].units[1],'小夏说衣服明年还能穿')
   }else{
     await assert.rejects(run(),{code:'STAGE_REVIEW_BLOCKED'})
     assert.deepEqual(s.records,{})
   }
 }
})
test('an explicit pullback stays after a completed detail, while sparse actions are sent for review',async()=>{
 const {moveIndex,movementOf}=await import('../src/storyboard/staging.mjs')
 assert.equal(movementOf('缓拉收尾'),'pull')
 assert.equal(movementOf('禁止缓拉'),undefined)
 assert.equal(moveIndex(['手指按下开关','灯亮。镜头拉远至窗外。'],'缓拉收尾'),1)
 const s=state()
 const row={id:'M2',action:'爸爸的手指按下窗框旁的白色开关，灯笼瞬间同时亮起耀眼的红光，窗外深蓝夜空中绽放一朵绚丽烟花。镜头拉远至居民楼外景全景。'}
 motionEvidence(s,row)
 assert.ok([...s.tasks.values()].some(t=>t.clause.includes('开关')))
 assert.ok([...s.tasks.values()].every(t=>!t.clause.includes('镜头拉远')))
})

test('a known gesture in one clause does not hide an unrelated semantic movement',async()=>{
 const s=state(),row={id:'M003',action:'小乐张开双臂赶到店门口'}
 motionEvidence(s,row)
 assert.equal(s.tasks.size,1)
 const bridge={stageReview:true,completeJson:async req=>req.label.startsWith('00')?{rows:[{index:0,kind:'travel',cue:'赶到店门口'}]}:pass}
 await reviewMotion({state:s,bridge,selection,save:()=>{}})
 const evidence=motionEvidence(s,row)
 assert.deepEqual(physicalBeats(row.action,'',evidence).map(b=>b.kind),['gesture','travel'])
})
