import test from 'node:test'
import assert from 'node:assert/strict'
import {parseSource} from '../src/production/source.mjs'
import {buildMaster} from '../src/production/planner.mjs'
import {physicalBeats} from '../src/storyboard/staging.mjs'
import {reviewStage} from '../src/stage-review.mjs'
import {shareLayouts} from '../src/crew/semantic-review.mjs'
import {dialogueLines} from '../src/production/dialogue-lines.mjs'
import {visibleActor} from '../src/production/joint-reader.mjs'

test('screenplay readback and scheduling agree on labels, direction, clocks and locked content',()=>{
 const text=['第1场 | 内 | 楼上 | 晚 | 暖光','【人物】陈静（学生）；林师傅（门卫）','【道具】钥匙（铜）',
  '△ 陈静站在门口。','[音效/SFX] 钟响。','林师傅：[对白] 到点了。 LOCKED','[OS/画外音] 陈静（录音）：回来吧。',
  '陈静：[OS] 再等一等。','[OS/画外音] 凌晨两点：恢复供电。','[OS/画外音] 孙子脆生生的一句「等等我」，随后是风声。',
  '### 独立剪辑 · 00:01.23–00:02.00','* **v0.18.8 删戏测试**：有“原句”。'].join('\n')
 const doc=parseSource(text),turns=doc.dialogues
 assert.deepEqual(turns.map(d=>d.text),['到点了。','回来吧。','再等一等。','凌晨两点：恢复供电。','等等我'])
 assert.deepEqual(turns.map(d=>d.speaker),['林师傅','陈静','陈静','画外音','孙子'])
 assert.deepEqual(turns.map(d=>d.line),[6,7,8,9,10])
 assert.ok(turns.slice(1).every(t=>t.mode==='voice_over'))
 assert.equal(turns[0].locked,true)
 assert.equal(doc.props[0].name,'钥匙')
 assert.equal(doc.scenes[0].name,'楼上')
 assert.equal(doc.events.length,6)
 assert.deepEqual(dialogueLines(text).map(t=>t.text),turns.map(d=>d.text))
 const master=buildMaster(doc)
 assert.equal(master[0].sfx,'钟响。')
 assert.ok(!master.some(s=>/LOCKED|音效|【人物】|【道具】|\[对白\]/u.test(s.action)))
})

test('plain voice-only declarations stay local and do not classify all distant speakers',()=>{
 const d=parseSource('**爸爸**，只出画外音。\n第一场\n爸爸（门外）：等一下。\n女儿（远处）：好。\n妈妈：快走。')
 assert.deepEqual(d.dialogues.map(x=>x.mode),['voice_over','on_screen','on_screen'])
 assert.equal(parseSource('第一场\n爸爸：我来了。').dialogues[0].mode,'on_screen')
})

test('numbered events retain multiple age-labelled speakers and verbatim speech',()=>{
 const d=parseSource('第一场\nS01 门开。71岁母亲：“回来了。”40岁女儿起身：“嗯。”\nS02 71岁母亲画外音：“别急。”')
 assert.deepEqual(d.dialogues.map(x=>[x.speaker,x.text,x.line]),[['71岁母亲','回来了。',2],['40岁女儿','嗯。',2],['71岁母亲','别急。',3]])
 assert.equal(d.dialogues[2].mode,'voice_over')
 assert.equal(d.events[0].dialogueIds.length,2)
})

test('timed narratives preserve action following quoted words and keep clocks out of names',()=>{
 const d=parseSource('# 《等候》｜原创\n16:9，雨天\n1 0-10林秋说“来吧。”老秦点头。\n2 10-20老秦摇头答“不。”\n3 20-30老秦看着林秋，笑说“好。”两人离开。')
 assert.deepEqual(d.dialogues.map(x=>x.speaker),['林秋','老秦','老秦'])
 assert.equal(d.events.length,3)
 assert.match(buildMaster(d).at(-1).action,/两人离开/)
 assert.ok(!d.characters.some(c=>/[0-9]/.test(c.name)))
})

test('motion segmentation keeps a real rise and a distinct pickup, guarding a second actual rise',()=>{
 const t='老人猛地撑地起身，拎起身边的包'
 assert.deepEqual(physicalBeats(t).map(x=>x.verb),['起身'])
 assert.deepEqual(physicalBeats(t,'',[{kind:'prop',cue:'拎起身边的包'}]).map(x=>x.kind),['posture','prop'])
 assert.deepEqual(physicalBeats('老人起身，坐下，再次起身。').map(x=>x.verb),['起身','坐下','起身'])
})

test('visible details resolve only a unique name, never a portrait or VO',()=>{
 const c={name:'小雨',id:'C1'},s={characters:[c]}
 for(const suffix of ['（双手特写）','（反应）'])assert.equal(visibleActor(s,c.name+suffix),c)
 for(const suffix of ['（照片）','（画外音）'])assert.equal(visibleActor(s,c.name+suffix),null)
})

test('layout reuse requires explicit earlier same-scene reference and creates independent copies',()=>{
 const a={shot_id:'A',scene_id:'L1',spatial_lock:{layout:{points:{桌:[0,1]}}}}
 const b={shot_id:'B',scene_id:'L1',spatial_lock:{layout_ref:'A',view:{eye:[0,-2]}}}
 const c={...b,shot_id:'C',scene_id:'L2'}
 const out=shareLayouts([a,b,c])
 assert.deepEqual(out[0].spatial_lock.layout,out[1].spatial_lock.layout)
 out[1].spatial_lock.layout.points.桌[0]=42
 assert.equal(a.spatial_lock.layout.points.桌[0],0)
 assert.equal(out[2].spatial_lock.layout,undefined)
 assert.equal(shareLayouts([b,a])[0].spatial_lock.layout,undefined)
})

const selection={model:'sample',provider:'mock'}
const pass={decision:'pass',issues:[],patches:[]}
test('missing compact context restores a pinned draft once and requires a fresh pass',async()=>{
 const reqs=[],stage='crew_screenwriter'
 const bridge={stageReview:true,completeJson:async q=>{
   const r=JSON.parse(q.prompt);reqs.push(r)
   if(reqs.length===1)return {decision:'route',issues:['错词'],tickets:[],patches:[]}
   if(reqs.length===2)return {decision:'clarify',issues:['未提供本批 scene_blocks'],patches:[]}
   if(reqs.length===3)return {decision:'repair',issue_ids:['I1'],issues:['错词'],patches:[{path:['note'],basis:'format',value:'正'}]}
   return pass
 }}
 const x=await reviewStage({stage,bridge,selection,role_id:'01',ticketScope:{ids:['A'],owners:[]},source:'原始',draft:{note:'误'},verifyLastRepair:true})
 assert.equal(reqs[1].draft,undefined)
 assert.equal(reqs[2].draft.note,'误')
 assert.deepEqual(reqs[2].correction.issue_ids,['I1'])
 assert.equal(reqs[2].source,'原始')
 assert.equal(reqs[3].draft.note,'正')
 assert.equal(x.report.contextRestored,true)
 assert.equal(x.report.status,'passed')
})

test('director coordinates are scoped pairs and cannot grant authority or skip revalidation',async()=>{
 for(const [key,value,allowed] of [['eye',[1,2],true],['target',[1,2,3],false],['eye',['a',0],false],['tick',[1,2],false]]){
   const bridge={stageReview:true,completeJson:async q=>{
     const v=JSON.parse(q.prompt)
     if(v.draft.shots[0].spatial_lock.view[key][0]===1)return pass
     return {decision:'repair',issues:['机位'],patches:[{path:['shots',0,'spatial_lock','view',key],basis:'creative',value}]}
   }}
   const result=reviewStage({stage:'crew_director',role_id:'04',selection,bridge,
     draft:{shots:[{shot_id:'A',spatial_lock:{view:{[key]:[0,0]}}}]},allowPatch:()=>true,redesignScope:{key:'shots',ids:['A']}})
   if(allowed)assert.equal((await result).report.attempts,2)
   else await assert.rejects(result,{code:'STAGE_REVIEW_BLOCKED'})
 }
})

import {planClips} from '../src/production/planner.mjs'
import {layoutErrors} from '../src/production/scene-space.mjs'
test('numbered production windows belong to their own lines and cannot hide a gap, overlap or oversized take',()=>{
  const opts={vendor:'seedance25@vercel-gateway',modality:'ref_video'}
  const plan=text=>{
    const d=parseSource(text)
    return planClips(d,buildMaster(d),opts,true,5)
  }
  const rows='1 0-10林秋说“你来啦。”\n2 10–20林秋说“请进。”'
  const p=plan(rows)
  assert.equal(p.totalSec,20)
  assert.deepEqual(p.clips.map(c=>[c.startSec,c.endSec,c.editSec]),[[0,10,10],[10,20,10]])
  for(const span of ['11-20','9-20','10-50','10-10']){
    const q=plan(rows.replace('10–20',span))
    assert.ok(q.issues.some(i=>i.code==='source_timecode' && i.severity==='error'),span)
  }
})
test('only a declared opening at a known point joins the local landmark index',()=>{
  const plan={points:{站台:[0,0],站口:[2,0]},openings:[{place:'站口',kind:'门',operation:'保持开启',passable:true}],landmarks:['站台'],slots:[],furniture:[]}
  const a={scene_id:'L',shot_id:'S1',spatial_lock:{layout:plan}}
  const b={scene_id:'L',shot_id:'S2',spatial_lock:{layout_ref:'S1'}}
  const out=shareLayouts([a,b])
  assert.deepEqual(out[1].spatial_lock.layout.landmarks,['站台','站口'])
  assert.deepEqual(layoutErrors(out[1].spatial_lock.layout),[])
  assert.deepEqual(plan.landmarks,['站台'])
  assert.equal(shareLayouts([a,a,b])[2].spatial_lock.layout,undefined)
  delete plan.points.站口
  assert.ok(layoutErrors(shareLayouts([a])[0].spatial_lock.layout).length)
})
test('repeated description of reaching does not add a second reach, but a new reach counts',()=>{
  assert.deepEqual(physicalBeats('伸出冻得微紫的手，肩部随伸手轻微前移。').map(x=>x.verb),['伸出'])
  assert.equal(physicalBeats('伸出左手，又伸手去够。').length,2)
})
test('separate expression direction from explicit narrative attribution and report missing speakers',()=>{
  const t='第一场\n小秦立刻换上一副轻松的表情：“来了。”'
  assert.equal(parseSource(t).dialogues[0].speaker,'小秦')
  assert.equal(dialogueLines(t)[0].speaker,'小秦')
  assert.match(parseSource(t).dialogues[0].direction,/换上/)
  assert.ok(parseSource('第一场\n[对白] 别走。').issues.some(i=>i.severity==='error' && i.line===2))
})
test('validated independent motion changes require a final review and reversals do not grant a pass',async()=>{
 for(const cycle of [true,false]){
  let n=0
  const review=reviewStage({stage:'motion_evidence',selection,verifyLastRepair:true,
    draft:{rows:Array.from({length:4},()=>({kind:'none',cue:''}))},source:[{},{},{},{}],
    bridge:{stageReview:true,completeJson:async req=>{
      const index=n++
      if(cycle && index===1)return {decision:'repair',issues:['撤销'],patches:[{path:['rows',0,'cue'],value:'',basis:'source'}]}
      if(index===4)return pass
      return {decision:'repair',issues:['摘录'],patches:[{path:['rows',index,'cue'],value:'拿起',basis:'source'}]}
    }}})
  if(cycle)await assert.rejects(review,/结论反复/)
  else assert.equal((await review).report.attempts,5)
 }
})
import {stagePerformance} from '../src/storyboard/staging.mjs'
test('an interrupted task finishes before a reply, independent VO and concurrent work are unchanged',()=>{
 const timing=(join,speaking=true)=>stagePerformance({action:'师傅正给柜子拧螺丝，'+join+'，抬头看她',windowSec:10,
   evidence:[{kind:'precision',cue:'拧螺丝'}],speaking,speaker:'师傅',speechSec:3})
 const cut=timing('闻言动作一顿')
 assert.equal(cut.speech.startSec,cut.timeline[0].endSec)
 assert.equal(timing('闻言动作一顿',false).speech.startSec,0.25)
 assert.equal(timing('同时开口').speech.startSec,0.25)
})

import {writerIssues} from '../src/crew/writer-contract.mjs'
test('negated swallowing instructions have no timed action, a real swallow still does',()=>{
 assert.deepEqual(physicalBeats('避免边说边吞咽，不额外吞咽。'),[])
 assert.equal(physicalBeats('她吞咽，随后开口。').length,1)
})
test('a reaction may cite an earlier block, never a future utterance',()=>{
 const project={writer_source:{events:[{id:'E1'},{id:'E2'}],dialogues:[{eventId:'E1',id:'D1',speaker:'妈妈',text:'到了'}]}}
 const action={type:'action',content:'举起手',after_dialogue_id:'D1'}
 const block=(id,list)=>({scene_block_id:id,event_ids:[id],scene_name:'站台',action_and_dialogue:list})
 const data={scene_blocks:[block('E1',[{type:'dialogue',line:'到了',speaker:'妈妈'},action]),block('E2',[action])]}
 assert.deepEqual(writerIssues(project,data),[])
 data.scene_blocks[0].action_and_dialogue.reverse()
 assert.match(writerIssues(project,data).join(),/反应早于/)
})

import {planAssets} from '../src/production/assets.mjs'
import {doorEvidence} from '../src/crew/spatial.mjs'
import {referenceErrors} from '../src/crew/reference-coverage.mjs'
test('a static slit of light is not a door operation, a second explicit operation survives',()=>{
 assert.doesNotMatch(doorEvidence('门缝漏进极淡的冷暖混合微光；镜内无开门动作'),/门缝|开门/u)
 assert.match(doorEvidence('门缝漏进微光，又敲门'),/敲门/u)
 assert.match(doorEvidence('门缝由窄变宽'),/门缝/u)
})
test('a reference only resolves to a known, preceding, same-scene layout, cloned on read',()=>{
 const first={scene_id:'X',shot_id:'A',spatial_lock:{layout:{points:{门:[1,1]}}}}
 const next={scene_id:'X',shot_id:'B',spatial_lock:{layout_ref:'A'}}
 const [row]=shareLayouts([next],first)
 assert.deepEqual(row.spatial_lock.layout,first.spatial_lock.layout)
 row.spatial_lock.layout.points.门[0]=3
 assert.equal(first.spatial_lock.layout.points.门[0],1)
 assert.equal(shareLayouts([next],{...first,scene_id:'Y'})[0].spatial_lock.layout,undefined)
})
test('a jointly held object retains a unique visible pair only inside one split event',()=>{
 const source={characters:[{id:'C1',name:'老方'},{id:'C2',name:'小秦'}],props:[],scenes:[],events:[],dialogues:[]}
 const bindings=(overrides={},action='老方递出，小秦托住')=>{
   const base={modality:'multi_ref',eventIds:['E'],masterId:'M',refs:[],dialogueIds:[]}
   return planAssets(source,[{...base,id:'A',action,cutPlan:{part:1}},
    {...base,id:'B',action:'最后两人共同托住',cutPlan:{part:2},...overrides}]).bindings.B.map(a=>a.id)
 }
 assert.deepEqual(bindings(),['C1','C2'])
 assert.deepEqual(bindings({eventIds:['E2']}),[])
 assert.deepEqual(bindings({},'老方递出'),[])
 assert.deepEqual(bindings({spatial:{offscreenIds:['C2']}}),[])
 assert.deepEqual(bindings({action:'没有两人共同托住'}),[])
 assert.equal(physicalBeats('不增加交接或放置动作。').length,0)
 assert.equal(physicalBeats('不增加交接，但随后两人交接。').length,1)
})
test('two repeated frame manifests are rejected with the offending number of tasks',()=>{
 const task={shot_id:'A',reference_slots:[{asset_id:'C1'}]}
 const result=referenceErrors('10',[{shot_id:'A',ai_mode:'multi_ref',refs:['C1']}],{image_tasks:[task,task]}, {})
 assert.match(result.join(),/重复.*2 行/)
})
test('a no-op after a repair cannot silently approve, and a separate fresh pass can close the issue',async()=>{
 for(const final of [false,true]){
  let n=0
  const request=reviewStage({stage:'crew_scene_designer',verifyLastRepair:true,selection,draft:{note:'旧'},source:'新',
   bridge:{stageReview:true,completeJson:async req=>{
    n++
    if(n===4 && final){assert.match(req.prompt,/逐项相同/);return pass}
    return {decision:'repair',issues:['改字段'],patches:[{path:['note'],value:'新',basis:'source'}]}
   }}})
  if(final)assert.equal((await request).report.changes.length,1)
  else await assert.rejects(request,{code:'STAGE_REVIEW_BLOCKED'})
 }
})

import {castLanguageErrors,boundCast} from '../src/production/cast-language.mjs'
import {resolveReviewOwner,invalidateForRepair} from '../src/production/dispatch.mjs'
import {sceneCarry} from '../src/crew/runner.mjs'
test('cast hints are source-only and leave dialogue, unknown identities and multiple subjects alone',()=>{
 const child={id:'C1',name:'小雨',profile:'倔强男孩，7–8岁'},source={characters:[child]}
 const c={bindings:[{kind:'character',id:'V1',parentId:'C1'},{kind:'scene',id:'L1'}]}
 assert.deepEqual(boundCast(c,source),[child])
 const wrong='Xiaoyu extends her hand.'
 assert.equal(castLanguageErrors(c,wrong,source).length,1)
 for(const text of ['His hand. “She came.”','He runs. "Her car."','He turns towards his mother and her dog.'])
   assert.deepEqual(castLanguageErrors(c,text,source),[])
 for(const profile of ['男孩的妈妈','小女孩','', '男孩与女孩'])assert.deepEqual(castLanguageErrors(c,wrong,{characters:[{...child,profile}]}),[])
 assert.equal(castLanguageErrors(c,'He runs.',{characters:[{...child,profile:'小女孩'}]}).length,1)
 assert.deepEqual(castLanguageErrors(c,wrong,{characters:[child,{id:'C2'}]}),[])
})

test('only the specifically cited machine translation routes from camera to prompt',()=>{
 const shot_id='S1',compiled_prompt='Focus on her extended hand.'
 const p={final_segments:[{shot_id,compiled_prompt}]}
 const records={'05':{data:{shot_camera_specs:[{shot_id}]}},'11':{generation_status:'completed',data:{shots:[{shot_id}]}}}
 const t={owner:'05',code:'prompt',shot_ids:[shot_id],message:'compiled_prompt 的 “her extended hand” 代词与原稿不符'}
 const saved={S1:{source:'translation',accepted:true,text:compiled_prompt}}
 assert.equal(resolveReviewOwner(t,p,records,saved).owner,'11')
 assert.equal(resolveReviewOwner({...t,message:t.message+'，机位不对'},p,records,saved).owner,'05')
 assert.equal(resolveReviewOwner(t,p,records).owner,'05')
 records['05'].data.shot_camera_specs[0].focus_target='her extended hand'
 assert.equal(resolveReviewOwner(t,p,records,saved).owner,'05')
 const state={progress:[],outputs:records,passedStops:[],polish:{...saved,S2:saved.S1,S3:saved.S1},priorPolish:{...saved},edits:{S2:{prompt:'人工'}}}
 invalidateForRepair(state,new Map([['11',new Map([['S1','错误'],['S2','复核']])]]))
 assert.deepEqual(Object.keys(state.polish),['S2','S3'])
 assert.deepEqual(state.priorPolish,{})
})

test('retakes can use later geometry but never inherit a future position or held object',()=>{
 const rows=['A','B','C','D'].map((shot_id,i)=>({shot_id,scene_id:'L',spatial_lock:{layout:{x:0},positions:[i],asymmetry:i>1?['持帽']:[]}}))
 const order=new Map(rows.map((r,i)=>[r.shot_id,i]))
 assert.deepEqual(sceneCarry([rows[0]],rows,order),[{scene_id:'L',layout:{x:0}}])
 assert.deepEqual(sceneCarry([rows[2]],[...rows].reverse(),order),[{scene_id:'L',layout:{x:0},positions:[1],asymmetry:[]}])
 assert.deepEqual(sceneCarry([rows[3]],rows,order)[0].asymmetry,['持帽'])
})

test('a named exchange state describes the same handoff, a second transfer remains independent',()=>{
 const line='他两手递出蓝色铁饭盒，林夏左手托住；止于林夏左手刚托住饭盒、老周仍持盒的交接过程。'
 const evidence=[{kind:'exchange',cue:'林夏左手托住'}]
 assert.equal(physicalBeats(line,'',evidence).length,2)
 assert.equal(physicalBeats(line+'随后两人再次交接。','',evidence).length,3)
})

import {batchScope} from '../src/crew/workflow.mjs'
import {buildCrewPrompt,ROLES} from '../src/crew/roles.mjs'
test('a batch at the quiet end of a cut beat sees the first cut owning the line, without inheriting its dialogue',()=>{
 const shots=['A','B','C'].map((shot_id,i)=>({shot_id,beat_id:i===2?'F':'E',dialogue_ids:i===1?[]:['D'+i],dialogue:'原句'+i}))
 const beats=[{beat_id:'E',shot_ids:['A','B'],dialogue_ids:['D0']},{beat_id:'F',shot_ids:['C'],dialogue_ids:['D2']}]
 const {project}=batchScope({auto_draft:true,shots,analysis_reports:[{beats}]},{},[shots[1]])
 assert.deepEqual(project.split_lines,[{shot_id:'A',dialogue_ids:['D0']},{shot_id:'B',dialogue_ids:[]}])
 const context={integrity:{status:'complete'},context:{shots:project.shots,beats:project.analysis_reports[0].beats}}
 for(const review of [true,false]){
   const prompt=buildCrewPrompt(ROLES.find(r=>r.id==='04'),{project,context,review})
   assert.match(prompt,/分片发言归属.*\["A",\["D0"\]\],\["B",\[\]\]/u)
 }
})

import {productionTables} from '../src/production/production-tables.mjs'
import {appendCoverageReview} from '../src/production/coverage-appendix.mjs'
import {precheckDelivery} from '../src/production/delivery-precheck.mjs'
import {createHash} from 'node:crypto'
test('a repeated floor plan is accepted only if identical to the earlier same-scene plan',()=>{
 const a={shot_id:'A',scene_id:'L1',spatial_lock:{layout:{points:{门:[0,1]}}}}
 const b=structuredClone(a)
 b.shot_id='B'
 b.spatial_lock.layout_ref='A'
 assert.equal(shareLayouts([a,b])[1].spatial_lock.layout_ref,undefined)
 b.spatial_lock.layout.points.门[1]=2
 assert.equal(shareLayouts([a,b])[1].spatial_lock.layout_ref,'A')
})

test('native export tables and independent asset evidence survive readback without disguising text props as attached files',()=>{
 const light={light_source:'北窗侧光',color_temperature:'4500K',lighting_contrast:'低反差',light_quality:'柔光',shadow_detail:'阴影向后',lighting_purpose:'突出轮廓'}
 const camera={...light,shot_size:'中景',focal_length:'50mm',aperture:'f/4',camera_height:'眼平',camera_angle:'平视',composition:'居中',framing_must_include:['空盒'],focus_target:'空盒',depth_of_field:'浅景深',camera_motion:{primary:'固定'}}
 const director={spatial_lock:{positions:[{character_id:'C1',world_mark:'窗下',facing:'朝右'}],match_in:'拿起',match_out:'托住'},prop_handoff:'单手托盒'}
 const tables=productionTables({clips:[{sourceKind:'crew',id:'CLIP_001',shotIR:{director,camera},bindings:[{id:'C1'}]}],
   roleEvidence:[{costumes:[{costume_id:'coat',character_id:'C1',description:'旧外套'}]}],
   propRecords:[{prop_id:'P1',state_timeline:[{shot_id:'CLIP_001',holder:'C1',position:'手掌'}]}],assets:[{kind:'scene',id:'L001',sceneLight:light}]})
 const fence='\x60\x60\x60'
 const text=['## 一、素材资产提示词','### 场景','#### 屋内（主资产 · 实际挂图） \x60L001\x60','- **固定挂图名**　@SCENE_L001_屋内','- **中文**：屋内','- **英文**：Indoor view',
  '### 道具','#### 空盒（主资产 · 未直接挂图） \x60P1\x60','- **中文**：纸盒','- **英文**：Paper box',
  '## 二、视频生成提示词','### 镜头 1｜开场','- 时长：4 秒 ｜ 镜号：CLIP_001',fence+'text','@SCENE_L001_屋内 他用一只手托住空盒。',fence,'## 审计与修复',...tables,
  '### 事件台账 · 分配 1/1','- E1 ｜ L3 → CLIP_001',''].join('\n')
 const review={markdownHash:createHash('sha256').update(text).digest('hex'),passed:true,missing:[],result:{
  events:[{id:'E1',ids:['L001','P1'],evidence:'手托纸盒'}],
  assets:[{id:'L001',shot:'CLIP_001',quote:'@SCENE_L001_屋内',basis:'场景',use:'direct'},
   {id:'P1',shot:'CLIP_001',quote:'他用一只手托住空盒',basis:'一次性',use:'single_prop'}],
  coverage_qc:{passed:true,missing_entities:[]}}}
 const read=txt=>precheckDelivery(txt,{full:true})
 const before=read(text)
 assert.match(text,/服装与道具逐镜核对依据/)
 assert.equal(before.specChecks.shotRows,1)
 const voice=productionTables({assets:[],source:{dialogues:[{id:'D1',characterId:'C2',speaker:'姐姐',text:'早上好。',mode:'voice_over'}]},
  clips:[{sourceKind:'crew',id:'CLIP_001',mode:'voice_over',audio:{speechRoute:'native'},speaker:'姐姐',dialogue:'早上好。',dialogueIds:['D1']}]})
 assert.ok(voice.includes('### 原声画外音依据'))
 const withVoice=text+'\n'+voice.join('\n')
 assert.equal(read(withVoice).specChecks.shotRows,1)
 assert.ok(!read(withVoice).warnings.some(w=>w.includes('摄影表重复登记')))
 const duplicate=withVoice.replace(/^\| CLIP_001 .*50mm.*$/mu,'$&\n$&')
 assert.ok(read(duplicate).warnings.some(w=>w.includes('摄影表重复登记')))
 const noCamera=read(withVoice.replace(/^### 逐镜摄影与状态继承[\s\S]*?(?=^### 服装与道具)/mu,''))
 assert.equal(noCamera.specChecks.shotRows,0)
 assert.ok(noCamera.warnings.some(w=>w.includes('缺少对应的逐镜摄影')))
 assert.deepEqual(before.specChecks.unused,['P1'])
 assert.ok(before.warnings.some(w=>w.includes('coverage_qc')))
 const done=appendCoverageReview(text,review)
 const after=read(done)
 assert.deepEqual(after.warnings,[])
 const {shotRows,assets,bilingual,lightingRows,referenced,textOnly}=after.specChecks
 assert.deepEqual([shotRows,assets,bilingual,lightingRows,referenced,textOnly],[1,2,2,1,1,['P1']])
 assert.ok(read(done.replace('50mm','')).warnings.some(w=>w.includes('focal_length')))
 assert.ok(read(done.replace('50mm','35mm')).warnings.some(w=>w.includes('导出稿已变化')))
 assert.throws(()=>appendCoverageReview(text+'1',review))
 for(const change of [v=>v.result.events.pop(),v=>v.result.assets[1].quote='无对应引文的错误凭据',v=>v.result.coverage_qc.missing_entities.push('抱盒人'),v=>v.result.assets[0].use='single_prop',v=>v.result.assets[1].shot='CLIP_002']){
   const v=structuredClone(review);change(v)
   const failed=read(appendCoverageReview(text,v))
   assert.ok(failed.warnings.some(w=>w.includes('独立场记回溯无效')))
   assert.deepEqual(failed.specChecks.unused,['P1'])
 }
})

test('stop refers to an existing operation even with extra cues and an explicit restart is counted',()=>{
 const cues=[{kind:'precision',cue:'拧螺丝'}]
 const beats=text=>physicalBeats(text,'',cues).map(b=>b.verb)
 assert.deepEqual(beats('停下拧螺丝、举起扳手并转头。'),['举起','转头'])
 assert.deepEqual(beats('他停止拧螺丝，随后重新拧螺丝。'),['拧螺丝'])
})

test('only an explicitly continued transfer and a held pose at the cut avoid double counting',()=>{
 const line='双手把饭盒递向女儿，双手继续稳稳递出饭盒，女儿托住，交接动作落稳。'
 assert.equal(physicalBeats(line).length,1)
 assert.equal(physicalBeats('递向女儿，继续递出另一个饭盒。').length,2)
 assert.equal(physicalBeats('从前镜接住饭盒的姿势起幅。').length,0)
 assert.equal(physicalBeats('从前镜切来，接住饭盒。').length,1)
})

import {stagingDefects} from '../src/storyboard/staging.mjs'
test('an inverted actor time range is never treated as a short valid cue',()=>{
 const stage={windowSec:10,camera:{primary:'static'}}
 const errors=time=>stagingDefects(stage,{microTimeline:[{time,action:'保持注视'}]})
 assert.match(errors('2.25-2.10')[0],/倒置/u)
 assert.deepEqual(errors('1.25–2.093'),[])
})

import {firstCameras,lightContinuity} from '../src/production/lighting.mjs'
test('a continuity note does not mint a relight or excuse changed temperature',()=>{
 const shots=['A','B'].map(shot_id=>({shot_id,scene_id:'L'}))
 const a={shot_id:'A',color_temperature:'3200K'},b={...a,shot_id:'B',lighting_change:'延续前镜站台灯的方向和色温，反打不翻转光源。'}
 assert.deepEqual(firstCameras(shots,[a,b]).get('L').variants,[])
 assert.equal(lightContinuity(shots,[a,{...b,color_temperature:'6500K'}]).length,1)
 assert.equal(firstCameras(shots,[a,{...b,lighting_change:'延续前镜方向，但按亮台灯'}]).get('L').variants.length,1)
})

test('an explicit reverse OTS in a two-person exchange binds the previous visible speaker only with same-scene evidence',()=>{
 const source={characters:[{id:'C1',name:'老方'},{id:'C2',name:'小秦'}],props:[],scenes:[{id:'L1',name:'车站'}],events:[],dialogues:[]}
 function testCut(other={}){
   const base={modality:'multi_ref',mode:'on_screen',refs:[],dialogueIds:[],sceneLine:9}
   const clips=[{...base,id:'A',speaker:'老方',action:'老方开口',spatial:{sceneId:'L1'}},
     {...base,id:'B',speaker:'小秦',camera:'反打 OTS',action:'小秦抬头回答',spatial:{sceneId:'L1'},...other}]
   return planAssets(source,clips).bindings.B.some(b=>b.id==='C1')
 }
 assert.ok(testCut())
 for(const other of [{camera:'反打'},{mode:'voice_over'},{sceneLine:22},{spatial:{sceneId:'L1',offscreenIds:['C1']}},{refs:['C2']}]){
   assert.equal(testCut(other),false)
 }
})

test('已登记动作后的短答词保留完整台词时长，同时答和画外音独立计时',()=>{
 const replies=(action,opts={})=>stagePerformance({action,windowSec:10,speaking:true,speechSec:1.843,
   evidence:['他摇头','护住包'].map(cue=>({cue,kind:'gesture'})),...opts}).speech
 assert.deepEqual(replies('他摇头护住包答'),{startSec:2.25,endSec:4.093})
 assert.equal(replies('他摇头护住包，随后回答').startSec,2.25)
 assert.equal(replies('他摇头护住包，同时答').startSec,0.25)
 assert.equal(replies('他摇头护住包答',{speaking:false,voiceCue:true}).startSec,0)
})

import {sceneSpaceErrors} from '../src/production/scene-space.mjs'
test('场景计数对“辆”等量词执行相同的总数检查，不能将十一辆认作一辆',()=>{
 const check=prompt=>sceneSpaceErrors({image_prompts:{prompt:prompt+'，朝北'},spatial_topology_locked:{layout:{
   furniture:[{name:'电动车',count:1,facing:'朝北'}],points:{},slots:[],landmarks:[]}}}).filter(t=>t.includes('总数'))
 for(const n of ['总数1辆','一辆','1 辆'])assert.deepEqual(check(n+'电动车'),[])
 for(const n of ['11辆','十一辆','两辆',''])assert.ok(check(n+'电动车').length)
 assert.ok(check('总数1辆电动车，另有两辆电动车').some(t=>t.includes('不符')))
})

import {spatialSequence} from '../src/production/scene-space.mjs'
test('双手分持不同物品按镜核对，不把第二条登记误作第一件物品换手',()=>{
 const hat={owner:'林秋',part:'手',side:'right',feature:'右手拿帽子',absent:'左手无帽子'}
 const box={owner:'林秋',part:'手',side:'left',feature:'左手托住蓝色铁饭盒',absent:'右手无饭盒'}
 const row=(items,action='')=>({scene_id:'L',action,spatial_lock:{asymmetry:items,positions:[{character_id:'林秋'}]}})
 const check=(...rows)=>spatialSequence(rows).filter(e=>/单侧状态改变|缺少前镜/.test(e.message))
 const before=row([hat]),both=row([hat,box],'林秋左手托住饭盒，右手仍拿帽子')
 assert.deepEqual(check(before,both,row([box,hat])),[])
 for(const act of ['林秋左手托住相机','林秋左手未托住饭盒','老周左手托住饭盒','林秋右手托住饭盒']){
   assert.ok(check(before,row([box,hat],act)).length)
 }
 assert.ok(check(both,before).length)
 assert.ok(check(before,row([{...hat,side:'left'}])).length)
 assert.deepEqual(check(before,row([{...hat,side:'left',change_evidence:'换手'}],'林秋换手拿帽子')),[])
})

import {spatialFindings,shoulderActor} from '../src/crew/spatial.mjs'
test('反打过肩不能在导演岗把前景肩部整人标为画外，普通反打不强制',()=>{
 const shot={shot_id:'A',scene_id:'L',camera:'反打 OTS',dialogue_character_id:'B',dialogue_mode:'on_screen',character_ids:['A','B'],refs:['A','B']}
 const check=(screen_side,refs=['A','B'],base=shot)=>spatialFindings('04',{shots:[{...shot,spatial_lock:{
   reference_ids:refs,positions:[{character_id:'A',screen_side},{character_id:'B',screen_side:'center'}]}}]},[base]).some(x=>x.code==='shoulder_visibility')
 assert.equal(shoulderActor(shot),'A')
 assert.ok(check('offscreen'))
 assert.ok(check('left',['B']))
 assert.equal(check('left'),false)
 assert.equal(check('offscreen',['B'],{...shot,camera:'反打'}),false)
 assert.equal(shoulderActor({...shot,character_ids:['A','B','C']}),undefined)
})

import {framingHint} from '../src/crew/spatial.mjs'
import {projectPoint} from '../src/production/scene-space.mjs'
test('双人构图建议经投影核验，原坐标保留，双人画外不允许声称同框',()=>{
 const check=(a,b,eye,target,hfov,over)=>{
   const lock={positions:['A','B'].map(name=>({character_id:name,world_mark:name,screen_side:'auto'})),layout:{points:{A:a,B:b}},view:{eye,target,hfov}}
   const before=structuredClone(lock)
   const hint=framingHint(lock,'A','B',over)
   assert.deepEqual(lock,before)
   const next={...lock.view,...JSON.parse(hint.match(/\{.*?\}/u)[0])}
   for(const p of [a,b])assert.notEqual(projectPoint(p,next).side,'offscreen')
   if(over)assert.ok(projectPoint(a,next).depth<projectPoint(b,next).depth)
   const conflict=(camera,notes={})=>{
     const s={...notes,shot_id:'A',scene_id:'L',spatial_task:true,camera,spatial_lock:lock}
     return spatialFindings('04',{shots:[s]},[s]).some(f=>f.code==='pair_visibility')
   }
   if(!over){
     assert.ok(conflict('保持二人同框'))
     assert.ok(!conflict('不要求二人同框'))
     assert.ok(conflict('固定',{info_change:'两人仍在同框中'}))
     assert.ok(conflict('固定',{edit_cue:'同侧双人构图'}))
     for(const edit_cue of ['避免双人构图','上一镜双人构图，本镜空镜','不采用双人构图','不再同框']){
       assert.ok(!conflict('固定',{edit_cue}))
     }
   }
 }
 check([0,0],[3,0],[.6,1.2],[3,0],55,true)
 check([-1,0],[3,0],[1,-4],[1,1],46,false)
 check([0,2],[0,-2],[4,0],[0,0],42,false)
 assert.equal(framingHint({},'A','B'), '')
})

import {retakeLayout} from '../src/crew/runner.mjs'
test('同批重做取回实际保留镜的布局与轴线，禁止倒灌未来人物状态或跨场复用',()=>{
 const rows=['A','B','C'].map((shot_id,i)=>({shot_id,scene_id:i===2?'L2':'L',spatial_lock:{
   axis_id:'AX',camera_side:'A',layout:{points:{棚:[i,1]}},positions:[i],asymmetry:['帽'+i]}}))
 const f=retakeLayout(rows,rows,['B'])[0]
 assert.equal(f.anchor,'A')
 assert.deepEqual(f.layout,rows[0].spatial_lock.layout)
 assert.deepEqual(f.positions,[0])
 assert.equal(f.axis_id,'AX')
 assert.deepEqual(retakeLayout(rows,rows,['A']),[{scene_id:'L',anchor:'B',layout:rows[1].spatial_lock.layout}])
 assert.deepEqual(retakeLayout(rows,rows,['A','B']),[])
})

import {continuityLinks} from '../src/production/production-tables.mjs'
test('服装档案通过唯一角色回溯，道具按逐镜状态登记，不捏造挂图或换装',()=>{
 const costume={character_id:'C',costume_id:'coat',description:'旧外套'}
 const state={shot_id:'A',holder:'C',position:'手掌',condition:'可见'}
 const input={roleEvidence:[{costumes:[costume]}],propRecords:[{prop_id:'coin',state_timeline:[state]}],clips:[
   {sourceKind:'crew',id:'A',bindings:[{id:'C'}],shotIR:{video:{action_sequence:{起势:'攥住',落点:'摊掌'}}}},
   {sourceKind:'crew',id:'B',bindings:[]}]}
 assert.deepEqual(continuityLinks(input),[['A','coat','服装档案随角色核对','C','旧外套','攥住','摊掌'],['A','coin','道具登记，未直接挂图','C','手掌、可见','攥住','摊掌']])
 input.roleEvidence[0].costumes.push({...costume,costume_id:'coat2'})
 state.visible=false
 assert.equal(continuityLinks(input).length,1)
 assert.equal(continuityLinks(input)[0][2],'画外登记')
})

test('清单式倒装量词只认明确数量，不认地标坐标、编号或冲突数量',()=>{
 const check=prompt=>sceneSpaceErrors({image_prompts:{prompt:'场景清单；'+prompt+'，朝北'},spatial_topology_locked:{layout:{
   furniture:[{name:'公交车',count:1,facing:'朝北'}],points:{},slots:[],landmarks:[]}}}).filter(t=>t.includes('总数'))
 for(const s of ['公交车1辆','公交车共一辆','公交车：1 辆','公交车总数为一辆'])assert.deepEqual(check(s),[])
 for(const s of ['公交车1号','公交车[1,1]','公交车11辆','公交车1辆，公交车2辆','公交车1辆，2辆公交车'])assert.ok(check(s).length)
})

import {cameraConflicts} from '../src/production/scene-space.mjs'
test('光从人物画面右上侧斜照不代表人物在画右，真实错位仍须拦截',()=>{
 const lock={positions:[{character_id:'甲',world_mark:'站位'}],layout:{points:{站位:[0,0]}},view:{eye:[0,-4],target:[0,0],hfov:55}}
 const check=s=>cameraConflicts(s,lock,()=> '老方')
 assert.deepEqual(check('路灯从老方画面右上侧斜照，冷光从左侧补光。老方在画中。'),[])
 assert.deepEqual(check('天光自老方画面左上方照入。'),[])
 assert.equal(check('灯从老方画面右上侧斜照，老方在画右。').length,1)
 assert.equal(check('路灯照亮站台，老方画面右侧站定。').length,1)
 assert.equal(check('画右有老方。').length,1)
})

import {simultaneousTracks} from '../src/stage-review.mjs'
test('同步轨证据使用同一人的真实下标与时间，不跨角色拼接或接受倒置段',()=>{
 const row=(character_id,times)=>({character_id,shot_id:'S1',micro_timeline:times.map(time=>({time}))})
 const rows=[row('C1',['0.25–1.25秒']),row('C2',['0.25-5.5秒','1-0秒']),row('C3',['0-0.25s','0.25—1.25秒','0.250s至6.904s'])]
 assert.deepEqual(simultaneousTracks(rows),[[2,'S1','C3',1,2,0.25,1.25,6.904]])
 assert.deepEqual(simultaneousTracks([row('C',['2-1','2-3'])]),[])
})

test('导演复核按修改后的视角核实自动画外站位，不把遮挡、手填值或邻镜当作投影',async()=>{
 const shot=shot_id=>({shot_id,spatial_lock:{layout:{points:{踏板:[-1,0],站台:[3,0],窗边:[-6,0]}},
  view:{eye:[1,-4],target:[1,0],hfov:90,hidden:{踏板:'遮挡'}},
  positions:[{character_id:'A',world_mark:'踏板',screen_side:'auto'},{character_id:'B',world_mark:'站台',screen_side:'auto'},
   {character_id:'C',world_mark:'窗边',screen_side:'offscreen'}]}})
 const seen=[]
 const bridge={stageReview:true,completeJson:async q=>{
   const v=JSON.parse(q.prompt)
   seen.push(v)
   if(seen.length===1)return {decision:'repair',issues:['调整机位'],patches:[
    {path:['shots',0,'spatial_lock','view','target'],value:[-1,0],basis:'creative'},
    {path:['shots',0,'spatial_lock','view','hfov'],value:36,basis:'creative'}]}
   return pass
 }}
 const a=shot('X'),b=shot('Y')
 b.spatial_lock.view.hfov=20
 const review=await reviewStage({stage:'crew_director',role_id:'04',selection,bridge,draft:{shots:[a,b]},
   allowPatch:()=>true,redesignScope:{key:'shots',ids:['X','Y']},verifyLastRepair:true})
 assert.equal(seen.length,2)
 assert.ok(seen[1].feedback.at(-1).endsWith('[["X","B","站台",[3,0]]]'))
 assert.equal(review.draft.shots[0].spatial_lock.positions[1].screen_side,'auto')
 assert.deepEqual(review.draft.shots[1],b)
})

test('摘下后继续持有同一物件，允许省去已完成的描述，不能改手、改数量或倒推摘下动作',()=>{
 const item={owner:'小齐',part:'手',side:'right',feature:'右手持摘下的深蓝司机帽',absent:'左手没有帽子'}
 const row=a=>({scene_id:'L',spatial_lock:{asymmetry:[a],positions:[{character_id:a.owner}]}})
 const errors=(a,b)=>spatialSequence([row(a),row(b)]).filter(e=>e.message.includes('单侧状态改变'))
 const held={...item,feature:'右手持深蓝司机帽'}
 assert.deepEqual(errors(item,held),[])
 assert.deepEqual(errors({...item,feature:'右手持刚取下的深蓝司机帽'},held),[])
 assert.ok(errors(held,item).length)
 for(const change of [{side:'left'},{feature:'左手持深蓝司机帽'},{feature:'右手持两顶深蓝司机帽'},{feature:'右手持浅蓝司机帽'},{absent:'左手没有钥匙'}]){
   assert.ok(errors(item,{...held,...change}).length)
 }
 assert.ok(errors({...item,feature:'右手持未摘下的深蓝司机帽'},held).length)
})

test('“无”后附同场延续说明不生成假变体，仍核对真实换光和色温变化',()=>{
 const shots=['A','B'].map(shot_id=>({shot_id,scene_id:'L'}))
 const a={shot_id:'A',color_temperature:'5500K',lighting_change:'无；维持冬日自然光'}
 const b={...a,shot_id:'B',lighting_change:'无；同场延续冬日自然光，反打不改变主光方向'}
 const variants=x=>firstCameras(shots,[a,x]).get('L').variants.map(r=>r.shot_id)
 assert.deepEqual(variants(b),[])
 assert.deepEqual(variants({...b,lighting_change:'无，维持原有光线'}),[])
 assert.deepEqual(variants({...b,lighting_change:'无；同场延续自然光，但按亮台灯'}),['B'])
 assert.deepEqual(variants({...b,color_temperature:'3200K'}),['B'])
 assert.equal(lightContinuity(shots,[a,{...b,color_temperature:'3200K'}]).length,1)
})

test('机位与人物信息混派时保留两项工作，程序可证的缺失机位只交导演补',async()=>{
 const messages=['CLIP_005 的 spatial_lock 缺少 camera_anchor 与 camera_facing','CLIP_005 核实人物是否出镜']
 const defects=['anchor','facing'].map(k=>'CLIP_005 spatial_lock.camera_'+k+'：字段缺失')
 const ids=['CLIP_005']
 async function check(errors,issues=messages){
   const bridge={stageReview:true,completeJson:async()=>({decision:'route',patches:[],issues,tickets:issues.map((message,i)=>({message,owner:'01',code:i?'handoff':'missing_field',shot_ids:ids}))})}
   let report
   await assert.rejects(reviewStage({stage:'crew_director',role_id:'04',selection,bridge,draft:{shots:[{shot_id:ids[0]}]},
     validate:()=>errors,redesignScope:{key:'shots',ids},ticketScope:{ids,owners:['01']}}),e=>{
       report=e.report
       return e.code==='STAGE_REVIEW_BLOCKED'
     })
   return report
 }
 const report=await check(defects)
 assert.deepEqual(report.tickets.map(t=>[t.owner,t.message]),[['01',messages[1]]])
 assert.deepEqual(report.localRepairs.map(t=>[t.owner,t.message,t.shot_ids]),[['04',messages[0],ids]])
 assert.equal((await check(defects.slice(1))).tickets.length,2)
 assert.equal((await check(defects,['原稿'+messages[0],messages[1]])).tickets.length,2)
 assert.deepEqual((await check(defects,messages.slice(0,1))).redesign.ids,ids)
})

test('只有服装档案时仍逐镜导出11全镜接点，拒绝错镜或缺失的动作',()=>{
 const clip=(id,video)=>({sourceKind:'crew',id,bindings:[{id:'C'}],shotIR:{video}})
 const start='望窗',end='皱眉'
 const clips=[clip('A',{shot_id:'A',action_sequence:{start,end}}),
   clip('B',{shot_id:'B',action_sequence:{起势:end,落点:'舒眉'}}),
   clip('C',{shot_id:'A',action_sequence:{start,end}}),clip('D',{})]
 const data={clips,roleEvidence:[{costumes:[{character_id:'C',costume_id:'制服',description:'棉制服'}]}]}
 assert.deepEqual(continuityLinks(data).map(r=>[r[0],...r.slice(4)]),[
   ['A','棉制服',start,end],['B','棉制服',end,'舒眉'],['C','棉制服','',''],['D','棉制服','','']])
})

test('目光跟随上个动作不重复计起身，第二人起身和再次起身必须保留',()=>{
 const beats=text=>physicalBeats(text).map(x=>x.verb)
 const a='母亲鞠躬后缓慢直起身，女儿坐稳看着她，'
 assert.deepEqual(beats(a+'随她起身将目光移回她的脸。'),['鞠躬','起身'])
 for(const b of ['女儿也起身看她','随她起身，再将目光移回她的脸','随她起身并走上台','女儿跟着起身']){
   assert.equal(beats(a+b).filter(x=>x==='起身').length,2)
 }
})

import {seatedPairBrief} from '../src/crew/spatial.mjs'
test('双人同坐的候选机位由正面拍到双方，坐者本人左右与投影相反，侧耳视角按佩戴者镜像',()=>{
 for(const side of ['左','右']){
   const tip=seatedPairBrief('甲坐在乙身边。乙'+side+'耳戴着耳机。')
   const v=JSON.parse(tip.match(/view=(\{.*?\})/u)[1])
   assert.equal(Math.sign(v.eye[0]),side==='左'?-1:1)
   assert.ok(v.eye[1]>0)
   assert.equal(projectPoint([-0.5,0],v).side,'right')
   assert.equal(projectPoint([0.5,0],v).side,'left')
 }
 const lean=seatedPairBrief('甲坐在乙身边，乙右耳戴着耳机。甲凑近了些。')
 assert.match(lean,/保留原座 world_mark.*positions.*move_evidence/)
 assert.match(lean,/北侧朝南.*面向北/)
 assert.match(seatedPairBrief('两人坐在床边，甲坐在他右边'),/床北缘/)
 assert.equal(seatedPairBrief('二人隔桌对坐'),'')
 assert.equal(seatedPairBrief('两人站在窗口'),'')
})
