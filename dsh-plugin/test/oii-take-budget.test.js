import test from 'node:test'
import assert from 'node:assert/strict'
import {auditDelivery,parsePack} from '../src/production/audit.mjs'
import {planProduction} from '../src/production/plan.mjs'
import {buildMaster,planClips,oiiSpeechSeconds} from '../src/production/planner.mjs'
import {buildCrewContext,buildCrewPrompt,ROLES} from '../src/crew/roles.mjs'

const options={vendor:'seedance25@vercel-gateway',modality:'ref_video'}
const text=[
  '角色 A：小女孩','角色 B：店长','场景1A：旧书店（内部视角）：光线温暖。',
  '镜头 01','时间：时长 2s｜开始 00:00.000｜结束 00:02.000',
  '画面描述：切回店长特写。他放下手里的书，目光停在窗外。','场景：旧书店','角色：店长','景别：特写',
  '台词对白：店长（哽咽）：“这本书你还记得吗？”',
  '镜头 02','时间：时长 6s｜开始 00:02.000｜结束 00:08.000',
  '画面描述：女孩低下头。镜头推近至面部极特写，她轻轻点头。','场景：旧书店','角色：小女孩',
  '景别：中近景（MCU）切入 贴地极特写（ECU）','运镜方法：固定镜头（凝视）','台词对白：无',
].join('\n')

test('the listener reacts only after the offscreen question in a split reverse shot',()=>{
  const source={oii:true,dialogues:[{id:'D1',speaker:'阿姨',text:'可以。',mode:'on_screen'},
    {id:'D2',speaker:'小林',text:'真的吗？',mode:'voice_over',direction:'画外音'}],
    shots:[{id:'S1',eventIds:['E1'],refs:[],oii:{},camera:'近景',action:'阿姨微笑，听完追问后，笑容收住。'}],
    events:[{id:'E1',shotId:'S1',dialogueIds:['D1','D2']}]}
  const parts=buildMaster(source)[0].parts
  assert.deepEqual(parts.map(p=>p.action),['阿姨微笑','听完追问后，笑容收住'])
  const shots=parts.map((p,i)=>({shot_id:'V'+i,source_shot_id:'S1',dialogue_ids:p.dialogueIds,action:p.action}))
  const project={auto_draft:true,shots,crew_batch:{shot_ids:['V1']}}
  const outputs={'01':{version:1,data:{scene_blocks:[{scene_block_id:'S1',action_and_dialogue:[
    {type:'action',content:'收住笑容',after_dialogue_id:'D2'}]}]}}}
  const context=buildCrewContext(ROLES[3],project,{outputs})
  assert.equal(context.context.shots[0].after_speech[0].after_dialogue_id,'D2')
  assert.match(buildCrewPrompt(ROLES[3],{project,outputs,context}),/发言触发/u)
  project.crew_batch.shot_ids=['V0']
  assert.equal(buildCrewContext(ROLES[3],project,{outputs}).context.shots[0].after_speech,undefined)
})

test('source-timed takes preserve action and editorial evidence without treating incoming cuts as commands',async()=>{
  const plan=await planProduction({text,options})
  const [a,b]=plan.clips
  assert.equal(plan.totalSec,8);assert.equal(plan.generationSec,10)
  assert.equal(a.durationSec,4);assert.equal(a.clocks.spokenSec,2.667)
  assert.match(a.prompt,/店长特写.*放下手里的书/);assert.doesNotMatch(a.prompt,/切回/)
  assert.match(b.prompt,/连续推近至贴地极特写/);assert.match(b.prompt,/轻轻点头/)
  assert.doesNotMatch(b.prompt,/切入/)
  assert.match(plan.markdown,/原镜剪辑参考（非镜内指令）：切回店长特写/)
  assert.match(plan.markdown,/原镜剪辑参考（非镜内指令）：中近景（MCU）切入/)
  assert.match(plan.source.shots[0].oii.action,/^切回/)
  assert.ok(!plan.issues.some(i=>i.code==='in_shot_cut'))
  const hard=await planProduction({text:text.replace('镜头推近至面部极特写，',''),options})
  assert.ok(hard.issues.some(i=>i.code==='in_shot_cut'))
})

test('roundtrip restores voice direction from original dialogue, keeps real overflow and rejects too-short takes',async()=>{
  for(const audioMode of ['native_sync','post']){
    const plan=await planProduction({text,options:{...options,audioMode}})
    const back=parsePack(plan.markdown)
    const issues=auditDelivery(plan.source,back,{strictDuration:true}).issues
    assert.ok(!issues.some(i=>i.code==='dialogue_too_long'))
    const warnings=issues.filter(i=>i.code==='speech_window')
    assert.equal(warnings.length,1);assert.equal(warnings[0].severity,'error')
    assert.match(warnings[0].message,/2\.667/)
    back[0].durationSec=3
    assert.ok(auditDelivery(plan.source,back).issues.some(i=>i.code==='dialogue_too_long'))
  }
  assert.equal(oiiSpeechSeconds({speaker:'小女孩',text:'一二三四五六七八'}),2.667)
})

test('same-shot allocation reuses spare take handles without reducing speech or motion below their floors',()=>{
  const source={oii:true,shots:[{id:'S1',startSec:0,endSec:14}],dialogues:[{id:'a',speaker:'小女孩',text:'一二三四五六七八九'},{id:'b',speaker:'小女孩',text:'一二三四五六七八九一二三四五六'}]}
  const master=[{id:'M1',eventIds:[],sourceShotId:'S1',action:'抬头',dialogueIds:['a','b']}]
  const p=planClips(source,master,options)
  assert.equal(p.generationSec,14);assert.equal(p.clips[0].endSec,p.clips[1].startSec)
  assert.equal(p.clips[1].endSec,14)
  for(const c of p.clips){
    assert.ok(c.durationSec>=c.minSec && c.durationSec>=c.editSec)
    assert.ok(c.editSec>=Math.max(c.clocks.spokenSec,c.clocks.actionSec,c.clocks.cameraSec))
  }
  source.shots[0].endSec=8
  master[0].action='推近'
  assert.deepEqual(planClips(source,master,options).clips.map(c=>c.editSec),[3,5])
})

test('automatic time adjustment separates editable cuts from original timecodes and fixed vendor takes',async()=>{
 const {writerFacts,writerBrief}=await import('../src/crew/writer-contract.mjs')
 const before=await planProduction({text,options})
 const auto=await planProduction({text,options},{adaptive:true})
 assert.deepEqual(auto.source.shots,before.source.shots)
 assert.equal(before.clips[0].editSec,2)
 assert.equal(auto.clips[0].priorCut.editSec,2)
 assert.equal(auto.clips[0].endSec,auto.clips[1].startSec)
 assert.equal(auto.clips.at(-1).endSec,auto.totalSec)
 assert.deepEqual(auto.clips.map(c=>c.durationSec),before.clips.map(c=>c.durationSec))
 assert.deepEqual(auto.clips.map(c=>c.dialogue),before.clips.map(c=>c.dialogue))
 assert.ok(auto.clips.every(c=>c.editSec>=c.minSec && c.editSec<=c.durationSec))
 assert.ok(!auto.clips.some(c=>c.audio.speechReview))
 const project={writer_source:auto.source,writer_clips:auto.clips}
 const first=writerFacts(project).beats[0]
 assert.deepEqual(first.time,[0,2]);assert.deepEqual(first.edit,[0,auto.clips[0].endSec])
 assert.match(writerBrief(project),/原稿时码/)
 for(const extra of [{lockedDuration:true},{mode:'timed'},{preserveSourceTiming:true},{durationBudget:'5s'},{locks:{shotDuration:true}}]){
   const locked=await planProduction({text,options:{...options,...extra}},{adaptive:true})
   assert.ok(!locked.clips.some(c=>c.priorCut))
 }
})
