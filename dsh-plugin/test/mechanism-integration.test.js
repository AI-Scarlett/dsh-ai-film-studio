import test from 'node:test'
import assert from 'node:assert/strict'
import {storyLedger,stateFacts,disputedFacts,characterReview} from '../src/production/story-ledger.mjs'
import {allocationErrors,productionLineage} from '../src/production/lineage.mjs'
import {inheritEdges} from '../src/crew/cut-contract.mjs'
import {extractBatches} from '../src/story-extraction.mjs'
import {travelActor,spatialSequence} from '../src/production/scene-space.mjs'
import {travelSupported} from '../src/crew/semantic-review.mjs'
import {scheduleRoles} from '../src/production/schedule.mjs'
import {continuityBindings} from '../src/production/continuity-bindings.mjs'
import {repairTracker,localScriptContext} from '../src/production/repair-scope.mjs'

const world={characters:[{character_id:'C1',name:'小雨'},{character_id:'C2',name:'小满'}],core_scenes:[{scene_id:'L1',name:'花园'}],core_props:[]}
const events=['小雨递给小满一张纸。','小雨回忆起往事。','她梦见花园。','她醒来。','她回到现实。','次日天晴。']
const body=events.join('')
const rows=events.map((source_quote,i)=>({event_id:'V'+(i+1),source_quote,scene_id:'L1',required_props:[],required_characters:['C1'],preconditions:{P:'前'},end_state:{P:'后'+i}}))
const bible={visual_events:rows,world_and_assets:world}
test('提取真实分组按层携带前态，梦醒复位且跳时不携带状态',async()=>{
 const groups=[]
 const bridge={completeJson:async req=>{
  const p=JSON.parse(req.prompt)
  if(!p.batch)return {project_setup:{logline:'春天'},world_and_assets:world,era_env_lock:{}}
  groups.push([p.time_layer,p.last.P?.at])
  return {visual_events:p.batch.map(r=>rows.find(v=>v.event_id===r.event_id))}
 }}
 const result=await extractBatches({bridge,request:{},input:{},prose:{body,events},report:()=>{},repairLimit:0})
 assert.deepEqual(result.visual_events,rows)
 assert.deepEqual(groups,[['main',undefined],['past@1',undefined],['dream@2',undefined],['past@1','V2'],['main','V1'],['main',undefined]])
})
test('施受事、经历与选择有出处，重复原句和同名者不猜测',()=>{
 const bio={name:'小雨',background:'自幼在花园工作',choice:'递纸',behavior:'转身',inner:'害怕',evidence:events[0]}
 const l=storyLedger({body,character_bios:[bio,{...bio,name:'小满'}]},bible)
 assert.deepEqual(l.rows[0].roles,[['C1','C2']])
 assert.deepEqual(l.characters[0].link.events,['V1'])
 assert.deepEqual(l.characters[0].link.context,['成长','职业'])
 assert.deepEqual(characterReview(l)[0].peers,['小满'])
 assert.equal(l.rows[4].states[0].from,'V1')
 assert.equal(l.rows[5].states[0].from,undefined)
 const other=storyLedger({body:body+events[0]},bible)
 assert.equal(other.rows[0].source,undefined)
 const duplicate=structuredClone(bible)
 duplicate.world_and_assets.characters.push({name:'小雨',character_id:'C3'})
 assert.deepEqual(storyLedger({body},duplicate).rows[0].roles,[])
 const facts=disputedFacts(l,[{change:{id:'D'},error:{transition:{from:3,to:4,key:'P'}}}])
 assert.equal(facts[0].lastInLayer,'V1')
})
test('知识、指令及物理状态分列，位置未明不推断持有人',()=>{
 assert.deepEqual(stateFacts('三人发现氧量下降，要求交还，位置、数量及控制者未载；阀门关闭'),{
  observed:['三人发现氧量下降'],instruction:['要求交还'],unknown:['位置、数量及控制者未载'],asserted:['阀门关闭']})
})
test('同场同轴草稿继承接点，保留原提案，越界或锁定不碰',()=>{
 const shots=['A','B'].map(shot_id=>({shot_id,scene_id:'L1',spatial_lock:{axis_id:'x',cut_type:'match',camera_side:'left',match_in:'开门',match_out:'关门'}}))
 for(const change of [r=>r.scene_id='L2',r=>r.approved=true,r=>r.spatial_lock.axis_id='y',r=>r.spatial_lock.cut_type='jump',r=>r.spatial_lock.camera_side='right']){
  const draft=structuredClone({shots})
  change(draft.shots[1])
  assert.deepEqual(inheritEdges(draft,shots,shots),[])
  assert.equal(draft.shots[1].spatial_lock.match_in,'开门')
 }
 const draft=structuredClone({shots})
 const [record]=inheritEdges(draft,shots,shots)
 assert.equal(record.supplied,'开门')
 assert.equal(draft.shots[1].spatial_lock.match_in,'关门')
 assert.deepEqual(inheritEdges(draft,shots,shots),[])
})
test('轮椅肯定行进必须同一演员且有完整原动作，转轮、想象与运镜无效',()=>{
 const action='小雨坐着轮椅向前行进'
 const p={move_evidence:action,character_id:'C1',world_mark:'乙',screen_side:'auto'}
 const shot={action,character_ids:['C1'],scene_id:'L1',spatial_lock:{positions:[p],layout:{points:{甲:[0,0],乙:[0,1]},furniture:[],slots:[],landmarks:[]},view:{eye:[0,-3],target:[0,0],hfov:90}}}
 const first=structuredClone(shot)
 first.action='小雨不动'
 first.spatial_lock.positions[0].world_mark='甲'
 assert.deepEqual(spatialSequence([first,shot]),[])
 assert.ok(travelSupported(shot,p,world.characters,'小雨',shot))
 assert.ok(!travelSupported(shot,p,world.characters,'小满',shot))
 assert.ok(!travelSupported({...shot,action:'小雨转动轮圈'},p,world.characters,'小雨',shot))
 for(const text of ['小雨转动轮圈','小雨扭头看','小雨想坐着轮椅向前行进','镜头坐着轮椅向前行进','小雨没有坐着轮椅向前行进','她延长雪地线条']){
  assert.equal(travelActor({action:text},text),undefined)
 }
})
test('仅同一已审事件可续用道具，已放下、离画、跨场或歧义都不补',()=>{
 const a={id:'C1',name:'小雨',kind:'character'},p={id:'P1',name:'花瓶',kind:'prop'}
 const common={sceneLine:3,modality:'ref_video',spatial:{sceneId:'L1'}}
 const plan={source:{shots:[],events:[]},assets:[a,p],clips:[
  {...common,id:'S1',eventIds:['E1'],bindings:[a,p],action:'小雨捧着花瓶',visualState:[{id:'P1',visible:true}]},
  {...common,id:'S2',eventIds:['E2'],bindings:[a],mode:'on_screen',action:'小雨开口说话',speaker:'小雨',dialogue:'给你'}]}
 const script={scene_blocks:[{scene_id:'L1',event_ids:['E1','E2'],visible_ids:['C1'],prop_ids:['P1'],prop_states:[{prop_id:'P1',state:'小雨捧着花瓶'}],action_and_dialogue:[{type:'action',content:'小雨捧着花瓶'},{type:'dialogue',speaker:'小雨',line:'给你'}]}]}
 const handoff={world:{core_props:[{prop_id:'P',name:'花瓶'}]},events:[{event_id:'V1',required_actions:['小雨捧着花瓶'],required_props:['P'],speech:[{speaker:'小雨',text:'给你'}],end_state:{P:'小雨捧着花瓶；之后位置未知'}}],links:[{event_id:'V1',source_ids:['E1','E2']}]}
 const run=(p,h)=>continuityBindings(p,{ok:true},script,{},h).get('S2')?.find(r=>r.event==='V1')
 assert.equal(run(plan,handoff)?.id,'P1')
 for(const alter of [(p,h)=>h.events[0].end_state.P='小雨放下花瓶',p=>p.clips[1].sceneLine=4,p=>p.clips[0].visualState[0].visible=false,
  (p,h)=>h.world.core_props.push({prop_id:'P9',name:'花瓶'}),(p,h)=>h.links.push({event_id:'V2',source_ids:['E2']})]){
  const copy=structuredClone([plan,handoff])
  alter(...copy)
  assert.equal(run(...copy),undefined)
 }
 plan.clips[0].action='廊下，小雨捧着花瓶'
 script.scene_blocks[0].action_and_dialogue[0].content=plan.clips[0].action+'。'
 script.scene_blocks[0].prop_states[0].state='小雨捧花瓶；之后的位置及持有人未载。'
 const e=handoff.events[0]
 e.source_quote=handoff.story='廊下，小雨捧着花瓶说：「给你」'
 assert.equal(run(plan,handoff)?.id,'P1')
 e.required_actions.push('小雨放下花瓶')
 assert.equal(run(plan,handoff),undefined)
 e.required_actions.pop()
 e.source_quote=handoff.story='廊下，小雨捧着花瓶，放下后说：「给你」'
 assert.equal(run(plan,handoff),undefined)
 e.source_quote=handoff.story='廊下，小雨捧着花瓶说：「给你」'
 plan.clips[0].action='小雨在廊下捧着花瓶'
 const block=script.scene_blocks[0]
 block.action_and_dialogue[0].content=plan.clips[0].action+'。'
 plan.clips[1].action='小雨语气未明'
 Object.assign(block.action_and_dialogue[1],{speaker:'C1',emotion_cue:'语气未明。'})
 block.prop_states=['P1：小雨捧着花瓶。']
 assert.equal(run(plan,handoff)?.id,'P1')
 for(const states of [['P10：小雨捧着花瓶。'],['P1：小雨捧着花瓶。','P1：小雨放下花瓶。'],['P1：小雨捧着花瓶后放下。']]){
  block.prop_states=states
  assert.equal(run(plan,handoff),undefined)
 }
 block.prop_states=['P1：小雨捧着花瓶。']
 block.action_and_dialogue[1].speaker='C2'
 assert.equal(run(plan,handoff),undefined)
})
test('字幕可挂在实拍镜，后期漏登、重复登记、音轨错序均阻断',()=>{
 const clips=[{id:'S1',startSec:0,endSec:3,eventIds:['E1','E2'],dialogueIds:[],masterId:'M'}]
 const tracks=[{clipId:'S1',masterId:'M',startSec:0,endSec:3,dialogueIds:[]}]
 const timeline=[{clipId:'S1',startSec:0,endSec:3,eventIds:['E1','E2']}]
 const source={events:[{id:'E1'},{id:'E2',post:true}],postTasks:[{eventIds:['E2'],text:'十年后'}]}
 const d={clips,tracks,timeline,source,assets:[]}
 assert.deepEqual(allocationErrors(d),[])
 for(const edit of [v=>v.source.postTasks=[],v=>v.source.postTasks[0].text='',v=>v.source.postTasks[0].eventIds.push('E2'),
  v=>v.source.postTasks[0].eventIds.push('E1'),v=>v.tracks[0].startSec=1,v=>v.timeline[0].clipId='S2',
  v=>v.clips[0].bindings=[{id:'X'}],v=>v.clips[0].eventIds=['E2']]){
  const copy=structuredClone(d)
  edit(copy)
  assert.ok(allocationErrors(copy).length)
 }
})
test('人物、情绪、节拍偏差与修改影响可回查，估时不充当实测',()=>{
 const clip={id:'S1',action:'小雨哭着递纸',durationSec:4,minSec:3,spatial:{sceneId:'L1',people:['C1']},bindings:[{id:'P1'}],eventIds:['E1']}
 const z=productionLineage({storyFlow:{story:{body},development:{bible,structure:{beat_sheet:[{beat_id:'B',key_event:'小雨哭着递纸',event_ids:['V1'],duration_sec:3}]}},script:{links:[{event_id:'V1',source_ids:['E1']}]}},preflight:{shots:[clip],assets:[{id:'P1'}]}})
 assert.deepEqual(z.story.characters[0].shots,['S1'])
 assert.deepEqual(z.uses.P1,['S1'])
 assert.equal(z.beats[0].candidates[0].id,'S1')
 assert.equal(z.beats[0].advisory,true)
 assert.equal(z.beats[0].delta,1)
 assert.equal(z.scenes[0].measured,null)
 assert.equal(z.failures.length,0)
 const failed=productionLineage({storyFlow:{story:{},development:{bible:{visual_events:[null]}}},error:'CLIP_002 move_evidence 缺少'})
 assert.equal(failed.failures[0].field,'move_evidence')
})
test('同一证据的独立补丁调序不可绕过重复检查，跨层引用不丢',()=>{
 const track=repairTracker(),values=['x','y'].map(key=>({path:[key],value:'改'}))
 const call=()=>track('script','01',{},'依据',values,'semantic')
 assert.ok(!call().repeated)
 values.reverse()
 assert.ok(call().repeated)
 const input=[body,rows,{write:['V2'],neighbors:[rows[0]]},world,[{name:'小雨'}],
  [['V3','V4'],['V2','V3']].map(([a,b])=>({previous:{event:a},current:{event:b}})),rows.map(e=>({event_ids:[e.event_id]}))]
 assert.deepEqual(localScriptContext(...input).source_range.map(w=>w.id),['V1','V2','V3','V4'])
 input[0]+=events[0]
 assert.equal(localScriptContext(...input),undefined)
})
test('调度先核全图，恢复优先级不能绕过依赖，重复岗位不能重入',async()=>{
 const seen=[],run=r=>{seen.push(r.id)}
 const roles=[{id:'A',upstream:[]},{id:'B',upstream:[]},{id:'C',upstream:['A']}]
 for(const extra of [{id:'D',upstream:['Q']},{id:'A',upstream:[]},{id:'D',upstream:['D']}]){
  await assert.rejects(scheduleRoles([...roles,extra],run),/依赖/)
  assert.deepEqual(seen,[])
 }
 await scheduleRoles(roles,run,{limit:1,priority:r=>({C:2,B:1,A:0})[r.id]})
 assert.deepEqual(seen,['B','A','C'])
})
test('画面文字、发言和动作分开，重名只保留候选，跨段摘录不误当现场',()=>{
 const body='小雨读到〈小雨给小满奖品〉，小雨说「小雨给小满奖品」。'
 const cast=[...world.characters,{character_id:'C3',name:'小雨'}]
 const b={world_and_assets:{characters:cast},visual_events:[{event_id:'V1',source_quote:body,speech:[{speaker:'小雨',text:'小雨给小满奖品'}]}]}
 const r=storyLedger({body},b).rows[0]
 assert.deepEqual(r.roles,[])
 assert.deepEqual(r.segments.map(s=>s.kind),['narrative','written','narrative','speech','narrative'])
 assert.equal(r.speakers[0].id,undefined)
 assert.deepEqual(r.speakers[0].candidates,['C1','C3'])
 b.world_and_assets=world
 b.visual_events[0].source_quote='小雨给小满奖品〉'
 assert.deepEqual(storyLedger({body},b).rows[0].roles,[])
})
test('修订有版本不等于关单，独审和交付回执同时存在才能标完成',()=>{
 const ticket={pass:1,identities:[{hash:'H',id:'05',key:'S1',field:'lighting'}],targets:{'05':[['S1','光向有变']]}}
 const z={tickets:[ticket,{...ticket,pass:2}],outputs:{'05':{stage_reviewed:true,version:4,generation_status:'completed'}}}
 const check=()=>productionLineage(z).issues.at(-1)
 assert.equal(check().attempts,2)
 assert.equal(check().status,'stage_reviewed')
 z.unattended={passed:true}
 assert.equal(check().status,'verified')
 z.partial={'05':true}
 assert.equal(check().status,'open')
})
test('同一主体本事件才明白的后果不能列为起始状态，引用和异主体不套用',async()=>{
 const {revealBoundaries,prematureResults}=await import('../src/production/story-ledger.mjs')
 const source=['两人签收包裹。','两人这才明白，投递地址已经变更。']
 const before={K1:'两人于此事件才明白投递地址已经变更。'}
 const b={visual_events:source.map((source_quote,i)=>({source_quote,preconditions:i?{}:before}))}
 assert.deepEqual(prematureResults(source.join(''),b).map(e=>e.field),['visual_events.0.preconditions.K1'])
 for(const text of ['两人尚未得知投递地址变更。','两人此前已经了解投递地址。','小秋于此事件才明白投递地址已经变更。']){
  before.K1=text
  assert.deepEqual(prematureResults(source.join(''),b),[])
 }
 assert.deepEqual(revealBoundaries('他说「'+source[1]+'」',source),[])
 assert.deepEqual(revealBoundaries(source.join('')+source[1],source),[])
})
test('只补重交目标的同视角接点，改变视角须另审，保留镜不动',()=>{
 const shots=['S1','S2','S3'].map(shot_id=>({shot_id,scene_id:'A',spatial_lock:{axis_id:'a',camera_side:'left',
  cut_type:'match',match_in:'起幅',match_out:'收幅',view:{eye:[0,-2],target:[0,0],hfov:60}}}))
 const d=structuredClone({shots})
 assert.deepEqual(inheritEdges(d,shots,shots,null,['S3']).map(r=>r.shot),['S3'])
 assert.equal(d.shots[1].spatial_lock.match_in,'起幅')
 d.shots[1].spatial_lock.view.hfov=50
 assert.deepEqual(inheritEdges(d,shots,shots,null,['S2']),[])
})
test('在原机位给出投影可行的发言人入画方案，不隐藏其他人，不移动人物',async()=>{
 const {speakerFraming}=await import('../src/crew/spatial.mjs')
 const lock={axis_id:'a',camera_side:'left',cut_type:'match',view:{eye:[0,-2],target:[0,0],hfov:40},
  positions:[{character_id:'A',world_mark:'door'}],layout:{points:{door:[2,0]}}}
 const before=structuredClone(lock)
 before.view.target=[2,0]
 const old=structuredClone(lock)
 assert.match(speakerFraming(lock,before,'A',['A']),/投影候选.*匹配切/u)
 assert.deepEqual(lock,old)
 lock.positions.push({character_id:'B',world_mark:'other'})
 lock.layout.points.other=[2.1,0]
 assert.equal(speakerFraming(lock,before,'A',['A']),'')
 lock.layout.points.other=[-3,0]
 assert.equal(speakerFraming(lock,before,'A',['A','B']),'')
})
test('时间省略只登记已明确标记的导演提案，原文站位锁和地标仍核实',async()=>{
 const {elapsedBrief}=await import('../src/crew/cut-contract.mjs')
 const source=[{shot_id:'S1',action:'数日后，事情仍未办成'}]
 const proposal=[{shot_id:'S1',action:'导演拟定两人原地不动',spatial_lock:{layout:{points:{窗:[0,1]},landmarks:['窗','门']}}}]
 const result=elapsedBrief(source,proposal)
 assert.match(result,/导演提案，非原文断言/u)
 assert.match(result,/"check_elapsed_hold":true/u)
 proposal[0].spatial_lock.layout.points.摄影机位=[0,2]
 assert.match(elapsedBrief(source,proposal),/"review_camera_points":\["摄影机位"\]/u)
 assert.match(result,/"fixed_landmarks":\["窗"\]/u)
 source[0].spatial_lock={positions:[{}]}
 assert.doesNotMatch(elapsedBrief(source,proposal),/导演提案，非原文断言/u)
 assert.equal(elapsedBrief(source,[...proposal,...proposal]),'')
})
test('跨批走位显示原句、人物及数值位移，但不把坐标差当成动作事实',async()=>{
 const {movementReview}=await import('../src/crew/cut-contract.mjs')
 const shot=(id,mark)=>({shot_id:id,scene_id:'A',spatial_lock:{layout:{points:{甲:[2,3],乙:[3,5]}},positions:[{character_id:'C1',world_mark:mark}]}})
 const batch=[{shot_id:'S2',scene_id:'A',character_ids:['C1','C2'],action:'小满抬头，小雨转动轮圈'}]
 const current=shot('S2','乙'),prior=shot('S1','甲')
 const brief=()=>movementReview(batch,[current],world.characters,[prior])
 assert.match(brief(),/"vector":\[1,2\]/u)
 assert.match(brief(),/"clauses":\["小雨转动轮圈"\]/u)
 assert.doesNotMatch(brief(),/小满抬头/u)
 assert.equal(current.spatial_lock.positions[0].move_evidence,undefined)
 prior.scene_id='B'
 assert.equal(brief(),'')
})
test('引文补证仅标记本版唯一的首次差异，不代写引文或变更判断',async()=>{
 const {storyCheckFeedback}=await import('../src/literary-review.mjs')
 const source='站内播报：请稍候。'
 const units=[{id:'C1',passages:[source]}],plan={columns:{C1:3}}
 const checks=[['C1','站内播报：「请稍候。」','原有结论不变']]
 const feedback=storyCheckFeedback(plan,units,checks).join('')
 assert.match(feedback,/\["C1",6\]/u)
 assert.ok(!feedback.includes(source))
 assert.equal(checks[0][1],'站内播报：「请稍候。」')
 units[0].passages=[source+source]
 assert.doesNotMatch(storyCheckFeedback(plan,units,checks).join(''),/首次不符/u)
})
