import {reviewPass} from './fixtures/review.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import {runAutomatic,createRunStore} from '../src/production/automatic.mjs'
import {storyRoute,currentHandoff,checkStoryCut} from '../src/production/story-first.mjs'
import {stateErrors,eventClock,checkExtraction} from '../src/story-evidence.mjs'
import {validateStoryStructure} from '../src/story-development.mjs'
import {oiiSpeechSeconds} from '../src/production/planner.mjs'
import {bioVersion} from '../src/story-biographies.mjs'
import {writeReadableStory} from '../src/ai.mjs'

const selection={provider:'offline',model:'test'}
const request={runId:'story-automatic-0001',selection,text:'一把钥匙让父女重归于好。'}
const bios=[{name:'小夏',tier:'A',portrait:'握钥匙时手心出汗',background:'与父亲久未相见',inner:'怕遭拒绝，又怕父亲生病',relationships:'对父亲不敢先开口',choice:'冒着被拒的风险回家',behavior:'听到咳嗽才开门',evidence:'小夏打开门'}]
const story={title:'钥匙',character_bios:bios,body:'小夏站在旧门前，手心里全是汗。\n她不敢敲门。\n门内传来父亲的咳嗽声。\n小夏拿起钥匙。\n小夏打开门。',ending:'小夏打开门。',events:['小夏拿起钥匙','小夏打开门']}
const pass={decision:'pass',issues:[],patches:[]}
const checks=['DRAMA_SLOW_OPENING','DRAMA_TALK_ONLY','DRAMA_NO_FORESHADOW','DRAMA_FLAT_ENDING','AI_BUDGET_EXCEEDED','AI_PHYSICS_PITFALL','AI_MATERIAL_LOGIC_ERR','AI_SAFETY_VIOLATION','AI_ERA_ANACHRONISM'].map((rule_id,i)=>({rule_id,status:'PASS',evidence:i===3?'打开门':'小夏站在旧门前'}))
const bible={
  project_setup:{logline:'小夏回家。'},
  world_and_assets:{characters:[{character_id:'C1',name:'小夏',motivation:'担心父亲',voice_profile:'无声'}],
    core_scenes:[{scene_id:'L1',name:'旧宅'}],core_props:[{prop_id:'P1',name:'钥匙',physical_material:'铜'}]},
  era_env_lock:{exact_era:'1998年夏',region_and_climate:'南方',social_class_env:'工薪',visual_tone:'暖',
    era_tech_rules:{allowed_tech:['电灯'],anachronism_blacklist:['智能手机']},era_dialogue_rules:{register:'口语',forbidden_terms:['直播间']}},
  visual_events:story.events.map((description,i)=>({event_id:'V'+i,description,scene_id:'L1',importance:'core',required_visual_evidence:[description],
    required_actions:[description],required_props:['P1'],required_characters:['C1'],preconditions:{P1:i?'手中':'门边'},end_state:{P1:i?'锁中':'手中'},speech:[]}))}
const structure={episode_outlines:[{episode_no:1,summary:'小夏担心父亲，开门回家'}],beat_sheet:story.events.map((key_event,i)=>({
  beat_id:'B'+i,episode_no:1,key_event,event_ids:['V'+i],involved_scene_id:'L1',involved_prop_ids:['P1'],duration_sec:8,resolution:'回家'}))}
const script={events:story.events.map((action,i)=>({event_id:'V'+i,lines:[action+'。']}))}
function fixture(transform=()=>{}){
 const calls=[]
 return {calls,async completeJson(req){
   calls.push(req)
   const {label='',role_id}=req
   const override=transform(req,calls)
   if(override!==undefined)return structuredClone(override)
   if(label.startsWith('拉片'))return {
     core:{fact:'小夏与父亲和解',quote:'父女重归于好'},
     beats:[{fact:'站在旧门前犹豫',quote:'不敢敲门'},{fact:'最后用钥匙进门',quote:'拿钥匙开门'}]}
   if(label.startsWith('智能复核 · story_preview') && JSON.parse(req.prompt).source.adaptation)
     return {...reviewPass(req),alignment:[{id:'core',quote:'父亲的咳嗽声',why:'父亲就在门后'},
      {id:'B1',quote:'站在旧门前',why:'不敢进门'},{id:'B2',quote:'小夏打开门',why:'最终开门'}]}
   if(label.startsWith('故事首稿'))return structuredClone(story)
   if(label.startsWith('智能复核'))return reviewPass(req)
   if(label.startsWith('故事策划师 · 圣经'))return structuredClone(bible)
   if(label.startsWith('故事责编'))return {checks}
   if(label.startsWith('故事策划师 · 节拍'))return structuredClone(structure)
   if(label.startsWith('编剧 · 事件改编'))return structuredClone(script)
   if(role_id==='00')return {summary:'回家',cast:['小夏'],evidence:[1],shots:[],turns:[]}
   if(role_id==='01')return {scene_blocks:[{scene_block_id:'S1',scene_name:'旧宅',event_ids:['E001','E002','E003'],action_and_dialogue:story.events.map(content=>({type:'action',content}))}]}
   if(role_id==='02')return {overall_score:97,issues:[]}
   throw Error('unexpected '+label)
 }}
}
function setup(t,transform){
 const store=createRunStore(':memory:'),bridge=fixture(transform)
 t.after(()=>store.close())
 const run=(options={},extra={})=>runAutomatic({...request,options:{targetSec:16,approvalMode:'checkpoints',...options},...extra},{store,bridge})
 return {store,bridge,run,read:()=>store.read(request.runId)}
}

test('auto routes analysis and ideas before planning, preserves finished or edited work and rejects unknown modes',()=>{
 assert.equal(storyRoute(request,{}).mode,'faithful')
 assert.equal(storyRoute({text:'模块一：视频故事类型反推\n第一场\n小夏抬头。'},{}).analysis,true)
 const finished={text:'第一场\n小夏：“等等。”'}
 assert.equal(storyRoute(finished,{}),undefined)
 assert.equal(storyRoute(finished,{storyMode:'faithful'}).locked[0].text,'等等。')
 assert.equal(storyRoute({...request,projectId:'saved'},{}),undefined)
 assert.equal(storyRoute(request,{storyMode:'direct'}),undefined)
 assert.throws(()=>storyRoute({...request,edits:{a:{}}},{storyMode:'original'}))
 assert.throws(()=>storyRoute(request,{storyMode:'invalid'}))
})

test('beats bind real events in order and reject missing, duplicate, made-up or mismatched references',()=>{
 assert.ok(validateStoryStructure(structure,bible).ok)
 for(const change of [s=>s.beat_sheet.shift(),s=>s.beat_sheet.reverse(),s=>s.beat_sheet[0].event_ids=['unknown'],
    s=>delete s.beat_sheet[0].event_ids,s=>s.beat_sheet[1].event_ids.push('V1'),s=>s.beat_sheet[1].involved_prop_ids=[]]){
    const s=structuredClone(structure);change(s)
    assert.ok(validateStoryStructure(s,bible).errors.some(e=>e.code==='EVENT_COVERAGE'))
 }
 const s=structuredClone(structure)
 s.beat_sheet[0].duration_sec=1
 assert.ok(validateStoryStructure(s,bible,{production:true,targetSec:16}).errors.some(e=>e.code==='BEAT_TIME'))
 assert.ok(validateStoryStructure(structure,bible,{production:true,targetSec:15.999}).errors.some(e=>e.code==='BEAT_TIME'))
})
test('prop state survives an unrelated intervening beat and speech timing uses the production clock',()=>{
 const b=structuredClone(bible)
 b.visual_events.splice(1,0,{event_id:'middle',preconditions:{},end_state:{},required_actions:['抬头']})
 assert.deepEqual(stateErrors(b,{production:true}),[])
 b.visual_events[2].preconditions.P1='地上'
 assert.match(stateErrors(b,{production:true})[0].message,/手中/)
 const line={speaker:'小夏',direction:'哭腔',text:'我带了100元……'}
 const clock=eventClock({...b.visual_events[0],speech:[line]})
 assert.equal(clock.speechSec,oiiSpeechSeconds(line))
 assert.ok(clock.minimumSec>=clock.speechSec)
 assert.ok(clock.minimumSec<clock.speechSec+eventClock(b.visual_events[0]).minimumSec)
})
test('review can change event count with prose, while stale event evidence cannot pass',async()=>{
 const bridge=fixture(({label},calls)=>{
   if(!label.includes('复核'))return
   if(calls.length===2)return {decision:'repair',issues:['修正开门动作'],patches:[
     {path:['body'],basis:'creative',value:story.body.replace('拿起','捡起')},
     {path:['events'],basis:'creative',value:['小夏站在旧门前','小夏捡起钥匙','小夏打开门']}]}
 })
 bridge.stageReview=true
 const r=await writeReadableStory(bridge,{seed:request.text},selection,{production:true})
 assert.equal(r.events.length,3)
 assert.equal(r.stage_review.status,'passed')
 const stale=fixture(({label})=>label.startsWith('故事首稿')?{...story,events:['没有出现在正文的剧情']}:undefined)
 stale.stageReview=true
 await assert.rejects(writeReadableStory(stale,{seed:request.text},selection,{production:true}),{code:'STAGE_REVIEW_BLOCKED'})
})
test('real automatic entry delivers reviewed story, bible and script to writer and doctor, preserving the original',async t=>{
 const {run,read,bridge}=setup(t)
 const receipt=await run()
 assert.equal(receipt.status,'paused',receipt.error)
 const s=read(),f=s.storyFlow
 assert.equal(s.text,request.text)
 assert.equal(s.preflight.raw,request.text)
 assert.equal(f.development.review.checks.length,9)
 assert.equal(f.development.bible.is_locked,false)
 assert.deepEqual(f.story.character_bios,bios)
 assert.deepEqual(f.development.bible.character_bios,bios)
 assert.equal(f.development.bible.bio_version,f.story.bio_version)
 const author=bridge.calls.find(r=>r.label.startsWith('故事首稿'))
 assert.match(author.system,/character_bios/)
 const writer=bridge.calls.find(r=>r.label.startsWith('编剧 · 事件改编'))
 assert.deepEqual(JSON.parse(writer.prompt).character_bios,bios)
 assert.equal(JSON.parse(writer.prompt).story,story.body)
 assert.match(writer.system,/潜台词/)
 assert.doesNotMatch(f.script.body,/character_bios|冒着被拒/)
 assert.deepEqual(JSON.parse(bridge.calls.find(r=>r.label.startsWith('故事策划师 · 圣经')).prompt).cast,[{name:'小夏',tier:'A'}])
 assert.equal(f.development.approved,false)
 assert.ok(f.timing.beats.every(b=>b.clipIds.length))
 assert.deepEqual(receipt.summary.story.beats,2)
 for(const id of ['story-intake','story','story-bible','story-script','story-timing'])assert.ok(receipt.artifacts.some(a=>a.id===id))
 for(const role of ['01','02']){
   const req=bridge.calls.find(r=>r.role_id===role)
   assert.ok(req.prompt.includes('"story_handoff"'),role)
   assert.ok(req.prompt.includes('担心父亲'))
   assert.ok(req.prompt.includes('听到咳嗽才开门'))
 }
 assert.equal(f.calls,undefined)
 f.story.body+='篡改'
 assert.throws(()=>currentHandoff(f),/版本/)
})
test('a request cap during Gate 0 resumes without resubmitting the story or prechecked bible',async t=>{
 const {run,read,bridge,store}=setup(t)
 const first=await run({maxRequests:3})
 assert.equal(first.status,'blocked')
 assert.equal(read().preflight,undefined)
 assert.equal(first.usage.requests,3)
 const next=await runAutomatic({action:'resume',runId:request.runId,options:{maxRequests:16}},{store,bridge})
 assert.equal(next.status,'paused',next.error)
 for(const label of ['故事首稿','故事策划师 · 圣经'])assert.equal(bridge.calls.filter(r=>r.label?.includes(label)).length,1)
})
test('hard stop on missing reviewer evidence, no fabricated handoff and no downstream spending',async t=>{
 const {run,read,bridge}=setup(t,req=>req.label?.startsWith('故事责编')?{checks:[]}:undefined)
 const r=await run()
 assert.equal(r.status,'blocked')
 assert.equal(read().storyFlow.development.handoff,null)
 assert.equal(read().preflight,undefined)
 assert.equal(bridge.calls.length,5)
 assert.equal(r.summary.story.gate0,false)
})
test('adaptation keeps source evidence, excludes production notes and preserves rhythm through beat repairs',async t=>{
 const {run,read,bridge}=setup(t,req=>{
   if(req.label?.includes('节拍第1次'))return {...structure,beat_sheet:[structure.beat_sheet[1]]}
 })
 const text='模块一：视频故事类型反推\n核心钩子：小夏不敢敲门，最后拿钥匙开门，父女重归于好。\n情绪曲线：犹豫（00:00–00:12）→释怀（00:12–00:20）\n'+'独有细节'.repeat(30)+'\n模块三：前期素材准备\n不应提交的旧镜头资料'
 const result=await run({storyMode:'original'},{text})
 assert.equal(result.status,'paused',result.error)
 assert.ok(bridge.calls.every(r=>!r.prompt.includes('不应提交')))
 const author=bridge.calls.find(r=>r.label.startsWith('故事首稿'))
 assert.doesNotMatch(author.prompt,/独有细节/)
 assert.match(author.prompt,/不敢敲门/)
 assert.match(bridge.calls.find(r=>r.label.includes('story_preview')).prompt,/独有细节/)
 assert.deepEqual(read().storyFlow.method.items[1].targetSec,[0,9.6])
 assert.equal(read().storyFlow.story.stage_review.alignment.length,3)
 const writer=bridge.calls.find(r=>r.label.startsWith('编剧 · 事件改编'))
 assert.deepEqual(JSON.parse(writer.prompt).rhythm[2],{id:'B2',targetSec:[9.6,16],quote:'小夏打开门'})
 assert.match(bridge.calls.find(r=>r.label?.includes('节拍第2次')).prompt,/未覆盖事件/)
 assert.ok(read().storyFlow.development.structure_check.ok)
 const flow=read().storyFlow
 flow.method.items[1].fact='替换原钩子'
 assert.throws(()=>currentHandoff(flow),/原作/)
})
test('automatic analysis resumes after extraction without losing the source or recharging for it',async t=>{
 const {run,bridge,store,read}=setup(t)
 const text='拉片结论\n父女重归于好，小夏不敢敲门，最后拿钥匙开门。'
 const stop=await run({maxRequests:1},{text})
 assert.equal(stop.status,'blocked')
 assert.equal(read().storyFlow.mode,'original')
 const result=await runAutomatic({action:'resume',runId:request.runId,options:{maxRequests:20}},{store,bridge})
 assert.equal(result.status,'paused',result.error)
 assert.equal(bridge.calls.filter(r=>r.label.startsWith('拉片')).length,1)
 assert.equal(read().storyFlow.story.adaptation.items[0].quote,'父女重归于好')
})
test('a generic approval cannot send a source adaptation to the story bible',async t=>{
 const {run,bridge,read}=setup(t,r=>r.label.includes('story_preview')?pass:undefined)
 const result=await run({storyMode:'original'},{text:'父女重归于好，小夏不敢敲门，最后拿钥匙开门。'})
 assert.equal(result.status,'blocked')
 assert.equal(read().storyFlow.story,undefined)
 assert.ok(!bridge.calls.some(r=>r.label.includes('圣经')))
})
test('excessive script time returns to the writer, without replaying an approved story or silently changing locked dialogue',async t=>{
 const {run,read,bridge}=setup(t,req=>{
   if(req.label==='编剧 · 事件改编 1')return {events:[{event_id:'V0',lines:[story.events[0],'小夏：“'+('慢慢说。'.repeat(24))+'”']},script.events[1]]}
 })
 const r=await run()
 assert.equal(r.status,'paused',r.error)
 assert.ok(read().storyFlow.scriptRepairs[0].errors[0].includes('超过目标'))
 assert.equal(bridge.calls.filter(a=>a.label?.startsWith('故事首稿')).length,1)
 assert.equal(bridge.calls.filter(a=>a.label?.startsWith('编剧 · 事件改编')).length,2)
 const locked=setup(t)
 const stop=await locked.run({targetSec:1,storyMode:'faithful'},{text:'第一场\n小夏：“我有一件事情要告诉你。”'})
 assert.equal(stop.status,'blocked')
 assert.match(stop.error,/锁定原话/)
 assert.equal(locked.bridge.calls.length,0)
})

test('only the matching project brief can enter draft development, preserving the project world and existing work',()=>{
 const project={project_id:'p',brief:request.text,world_defaults:{exact_era:'1998年夏'}}
 const linked={...request,projectId:'p'}
 const flow=storyRoute(linked,{},project)
 assert.equal(flow.mode,'faithful')
 assert.equal(flow.world.exact_era,'1998年夏')
 for(const changes of [{project_id:'q'},{brief:'另一版'},{screenplays:[{}]},{story_development:{status:'COMPLETED'}},{shots:[{}]}])
   assert.equal(storyRoute(linked,{},{...project,...changes}),undefined)
 assert.throws(()=>storyRoute(linked,{storyMode:'original'},project))
 assert.equal(storyRoute({text:'拉片结论\n先抑后扬，结局回收。'},{}).mode,'original')
 assert.equal(storyRoute({text:'拉片结论\n第一场\n小夏：“等等。”'},{}).mode,'faithful')
})
test('Gate 0 verifies each excerpt, rejects invented citations and gives contradictions priority',async t=>{
 for(const variant of ['array','invented','conflict']){
   const rows=checks.map(c=>({...c,evidence:['不存在的引文',variant==='invented'?'虚构':c.evidence]}))
   if(variant==='conflict')rows.push({...checks[1],status:'FAIL',fix_instruction:'情节不通'})
   const {run,read}=setup(t,r=>r.label?.startsWith('故事责编')?{checks:rows}:undefined)
   const result=await run()
   assert.equal(result.summary.story.gate0,variant==='array',result.error)
   if(variant==='array')assert.equal(read().storyFlow.development.review.checks[3].evidence,'打开门')
   else assert.equal(read().storyFlow.script,undefined)
 }
})
test('unchanged repair never re-rolls an existing Gate 0 rejection, coupled state repairs can proceed',async t=>{
 for(const fix of [false,true]){
   const {run,read,bridge}=setup(t,r=>{
     if(r.label==='故事责编 · Gate0 第1轮')return {checks:checks.map((c,i)=>i===5?
       {...c,status:'FAIL',field:'visual_events[1].required_actions',fix_instruction:'钥匙最后应该留在哪里'}:c)}
     if(r.label?.startsWith('故事策划师 · 圣经') && !r.label.endsWith('1'))return {patches:fix?[
       {field:'visual_events.1.required_actions',value:['小夏开门后取回钥匙']},
       {field:'visual_events.1.end_state',value:{P1:'手中'}},
       {field:'project_setup.logline',value:'越权改写'}]:[]}
   })
   const result=await run({maxRepairPasses:2})
   assert.equal(result.summary.story.gate0,fix,result.error)
   assert.equal(bridge.calls.filter(r=>r.label?.startsWith('故事责编')).length,fix?2:1)
   assert.equal(read().storyFlow.development.bible.project_setup.logline,bible.project_setup.logline)
   if(fix)assert.equal(read().storyFlow.development.bible.visual_events[1].end_state.P1,'手中')
   else assert.equal(read().storyFlow.development.handoff,null)
 }
})
test('story-level correction reopens the prose with exact feedback and verifies it before another extraction',async t=>{
 let reviews=0,drafts=0
 const {run,read,bridge}=setup(t,r=>{
   if(r.label?.startsWith('故事责编') && !reviews++)return {checks:checks.map((c,i)=>i===0?
     {...c,status:'FAIL',field:'five_act_narrative.act_1_setup',fix_instruction:'补足动机'}:c)}
   if(r.label?.startsWith('故事首稿') && drafts++)return {...story,body:story.body.replace('她不敢敲门','她怕父亲失望，不敢敲门')}
 })
 const result=await run()
 assert.equal(result.status,'paused',result.error)
 assert.equal(result.summary.story.storyRevisions,1)
 assert.equal(read().storyFlow.revisions[0].story.body,story.body)
 assert.match(bridge.calls.filter(r=>r.label?.startsWith('故事首稿'))[1].prompt,/补足动机/)
 assert.equal(bridge.calls.filter(r=>r.label?.startsWith('智能复核 · story_preview')).length,2)
 assert.match(read().storyFlow.development.bible.five_act_narrative.act_2_escalation,/父亲失望/)
})
test('extraction allows same-speaker sentence splits, excluding screen text and disallowing lost words or unregistered voices',()=>{
 const b=structuredClone(bible)
 const prose={...story,body:'小夏说「爸爸。开门。」门上写着〈平安〉。'}
 b.visual_events[0].speech=['爸爸。','开门。'].map(text=>({speaker:'小夏',text}))
 assert.deepEqual(checkExtraction(b,prose),[])
 b.visual_events[0].speech[1].speaker='未知'
 assert.match(checkExtraction(b,prose)[0].message,/未登记/)
 b.visual_events[0].speech.pop()
 assert.ok(checkExtraction(b,prose).length)
})
test('a shot spanning two beats consumes edit time once, separately from model generation time',()=>{
 const flow={development:{structure},targetSec:16,script:{links:[{beat_id:'B0',source_ids:['a']},{beat_id:'B1',source_ids:['b']}]}}
 assert.deepEqual(checkStoryCut(flow,{totalSec:9.5,clips:[{id:'clip',eventIds:['a','b'],durationSec:12,editSec:9.5,minSec:7}]}),[])
 assert.deepEqual(flow.timing.beats.map(b=>b.editSec),[9.5,0])
 assert.deepEqual(flow.timing.beats[1].sharedClipIds,['clip'])
 assert.equal(flow.timing.otherSec,0)
})

const change=()=>{
 const b=structuredClone(bible)
 b.visual_events[1].preconditions.P1='小夏手中'
 return b
}
const proposed={id:'T1',kind:'equivalent',quote:'小夏拿起钥匙',reason:'同一持有人保管'}
const verified={id:'T1',status:'PASS',quote:'小夏打开门',reason:'持有人未变'}
test('automatic continuity needs two grounded reads followed by Gate 0, survives a budget stop and reaches the writer',async t=>{
 const {run,store,read,bridge}=setup(t,r=>{
   if(r.label?.includes('圣经1'))return {...change(),state_transitions:[{id:'forged'}]}
   if(r.label?.includes('状态判读')){
     const [task]=JSON.parse(r.prompt).changes
     assert.equal(task.previous.after,'手中')
     assert.equal(task.current.before,'小夏手中')
     assert.equal(task.current.after,'锁中')
     return {rows:[proposed]}
   }
   if(r.label?.includes('状态复核'))return {rows:[verified]}
 })
 const stop=await run({maxRequests:4})
 assert.equal(stop.status,'blocked')
 assert.equal(read().storyFlow.stamp,undefined)
 const next=await runAutomatic({action:'resume',runId:request.runId,options:{maxRequests:20}},{store,bridge})
 assert.equal(next.status,'paused',next.error)
 assert.equal(next.summary.story.stateTransitions,1)
 const d=read().storyFlow.development
 assert.equal(d.bible.is_locked,false)
 assert.equal(d.bible.state_transitions[0].review.quote,verified.quote)
 assert.equal(d.bible.visual_events[1].preconditions.P1,'小夏手中')
 for(const label of ['状态判读','状态复核','Gate0'])assert.equal(bridge.calls.filter(c=>c.label?.includes(label)).length,1)
 assert.equal(JSON.parse(bridge.calls.find(c=>c.label?.startsWith('编剧 · 事件改编')).prompt).state_transitions[0].id,'T1')
 assert.equal(stateErrors(d.bible,{production:true}).length,1)
})
test('missing, conflicting, duplicate and invented evidence cannot authorize a transition or become a Gate 0 citation',async t=>{
 for(const kind of ['missing','conflict','duplicate','invented','badReview','selfCite']){
   const {run,read,bridge}=setup(t,r=>{
     if(r.label?.includes('圣经1'))return change()
     if(r.label?.includes('状态判读'))return {rows:kind==='missing'?[]:kind==='duplicate'?[proposed,proposed]:
       [{...proposed,...(kind==='invented'?{quote:'没有这句'}:kind==='conflict'?{kind:'conflict'}:{})}]}
     if(r.label?.includes('状态复核'))return {rows:[{...verified,status:kind==='badReview'?'FAIL':'PASS'}]}
     if(r.label?.includes('Gate0'))return {checks:checks.map((c,i)=>i===1?{...c,evidence:verified.reason}:c)}
   })
   const result=await run({maxRepairPasses:0})
   assert.equal(result.status,'blocked',kind)
   assert.equal(read().storyFlow.development.handoff,null)
   assert.equal(bridge.calls.some(r=>r.label?.includes('Gate0')),kind==='selfCite')
   assert.ok(!bridge.calls.some(c=>c.label?.includes('节拍')))
 }
})
test('one rule can report multiple targeted defects and cycling patches return to the author without a third verdict',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 const gate=checks.map((c,i)=>i===6?{...c,status:'FAIL',field:'project_setup.logline',fix_instruction:'核对动机'}:c)
 gate.push({...gate[6],field:'world_and_assets.characters.0.motivation',fix_instruction:'补动机'})
 const bridge=fixture(r=>{
   if(r.label.includes('Gate0'))return {checks:gate}
   if(/圣经[23]/u.test(r.label)){
     assert.match(r.prompt,/补动机/u)
     return {patches:[{field:'project_setup.logline',value:r.label.endsWith('2')?'另一版':bible.project_setup.logline}]}
   }
 })
 const d=await developStory(bridge,{logline_idea:story.body,model:selection},{prose:{...story,bio_version:bioVersion(story.body,bios)},targetSec:16,repairLimit:4})
 assert.equal(d.failed_items[0].code,'REPAIR_CYCLE')
 assert.equal(d.reason,'STORY_REVISION')
 assert.equal(bridge.calls.filter(r=>r.label.includes('Gate0')).length,2)
})
test('structural defects are repaired before classifying a real transition and the grounded rejection informs the writer',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 const bridge=fixture(r=>{
   if(r.label.includes('圣经1')){
     const b=change();delete b.visual_events[0].required_actions
     return b
   }
   if(r.label.includes('圣经2')){
     assert.doesNotMatch(r.prompt,/起点与/u)
     return {patches:[{field:'visual_events.0.required_actions',value:['小夏拿起钥匙']}]}
   }
   if(r.label.includes('状态判读'))return {rows:[proposed]}
   if(r.label.includes('状态复核'))return {rows:[{...verified,status:'FAIL',reason:'请核实持有人'}]}
   if(r.label.includes('圣经3')){
     assert.match(r.prompt,/请核实持有人/u)
     return {patches:[{field:'visual_events.1.preconditions.P1',value:'手中'}]}
   }
 })
 const d=await developStory(bridge,{logline_idea:story.body,model:selection},{prose:{...story,bio_version:bioVersion(story.body,bios)},targetSec:16,repairLimit:3})
 assert.equal(d.status,'COMPLETED')
 assert.equal(bridge.calls.filter(c=>c.label.includes('状态判读')).length,1)
})
test('registered people cannot exchange locked words during extraction',()=>{
 const b=structuredClone(bible)
 b.world_and_assets.characters.push({name:'父亲',motivation:'担心女儿'})
 b.visual_events[0].speech=[{speaker:'父亲',text:'等等。'}]
 const p={...story,body:story.body+'「等等。」',locked:[{speaker:'小夏',text:'等等。'}]}
 assert.match(checkExtraction(b,p)[0].message,/属于 小夏/)
 b.visual_events[0].speech[0].speaker='小夏'
 assert.deepEqual(checkExtraction(b,p),[])
})
test('long extraction checks contiguous groups, complete spoken coverage, split checkpoints and terminal failures',async()=>{
 const {extractBatches,needsBatches}=await import('../src/story-extraction.mjs')
 const events=Array.from({length:12},(_,i)=>'第'+i+'次走过门口。')
 const prose={events,body:events.map((e,i)=>e+'「原话'+i+'」').join('')}
 const base={prose,request:{model:selection},input:{},targetSec:120,report(){},repairLimit:2}
 assert.ok(needsBatches(prose))
 const calls=[],turns=[],split=new Set()
 const bridge={
   hasPartition:key=>split.has(JSON.stringify(key)),markPartition:key=>split.add(JSON.stringify(key)),
   async completeJson(r){
     calls.push(r.label)
     if(r.label.includes('全局档案'))return bible
     const data=JSON.parse(r.prompt)
     if(r.label.endsWith(' 1-6'))throw Object.assign(Error('bad reply'),{code:'LLM_BAD_JSON'})
     turns.push(...data.turns)
     if(r.label.endsWith(' 7-12'))assert.equal(data.last.P1.at,'V6')
     return {visual_events:data.batch.map(({event_id})=>({event_id,end_state:{P1:'手中'}}))}
   }}
 const d=await extractBatches({...base,bridge})
 assert.equal(d.visual_events.length,12)
 assert.deepEqual(turns,events.map((_,i)=>'原话'+i))
 await extractBatches({...base,bridge})
 assert.equal(calls.filter(x=>x.endsWith(' 1-6')).length,1)
 for(const code of ['AUTH','LLM_ABORTED','REQUEST_BUDGET','LLM_TIMEOUT']){
   let attempts=0
   await assert.rejects(extractBatches({...base,bridge:{async completeJson(){
     if(!attempts++)return bible
     throw Object.assign(Error(code),{code,recoveryStop:true})
   }}}),{code})
   assert.equal(attempts,2)
 }
 await assert.rejects(extractBatches({...base,bridge:{async completeJson(r){
   return r.label.includes('全局档案')?bible:{visual_events:[{event_id:'wrong'}]}
 }}}),/编号或数量/)
})

test('beat arithmetic preserves performance floors, gives a receipt and saves a model retry, never fixes other defects',async t=>{
 const {redistributeBeatTime}=await import('../src/story-evidence.mjs')
 const over=structuredClone(structure)
 over.beat_sheet[0].duration_sec=.2
 over.beat_sheet[1].duration_sec=20
 const {run,bridge,read}=setup(t,r=>r.label?.includes('节拍')?over:undefined)
 const result=await run()
 assert.equal(result.status,'paused',result.error)
 const d=read().storyFlow.development
 assert.equal(bridge.calls.filter(r=>r.label?.includes('节拍')).length,1)
 assert.equal(d.structure_check.timing.allocatedSec,16)
 assert.equal(d.structure_check.adjustments[0].proposedSec,.2)
 assert.ok(d.structure_check.adjustments.every(r=>r.allocatedSec>=r.minimumSec))
 for(const mutate of [s=>s.beat_sheet[0].event_ids=['V9'],s=>s.beat_sheet[1].duration_sec=0,s=>delete s.beat_sheet[1].duration_sec]){
   const bad=structuredClone(over);mutate(bad)
   assert.equal(redistributeBeatTime(bad,validateStoryStructure(bad,bible,{production:true,targetSec:16})),undefined)
 }
 assert.equal(redistributeBeatTime(over,validateStoryStructure(over,bible,{production:true,targetSec:1})),undefined)
})

test('状态补丁只接收短语，事件局部补丁保留编号、场景、动作和台词',async t=>{
 const {run,read}=setup(t,req=>{
   if(req.label.includes('圣经1'))return change()
   if(req.label.includes('状态判读'))return {rows:[{...proposed,kind:'conflict'}]}
   if(req.label.includes('圣经2'))return {patches:[{field:'visual_events.1.preconditions',value:{P1:{categoryOnly:true,previousQuote:'拿起钥匙'}}}]}
   if(req.label.includes('圣经3'))return {patches:[{field:'visual_events.1.preconditions.P1',value:'手中'}]}
   if(req.label.includes('Gate0 第3轮'))return {checks:checks.map((c,i)=>i===1?{...c,status:'FAIL',field:'visual_events[1]',fix_instruction:'开门后收好钥匙'}:c)}
   if(req.label.includes('圣经4'))return {patches:[{field:'visual_events.1',value:{event_id:'fake',end_state:{P1:'开门后钥匙在手中'}}}]}
 })
 const result=await run({maxRepairPasses:4})
 assert.equal(result.status,'paused',result.error)
 const event=read().storyFlow.development.bible.visual_events[1]
 assert.equal(event.event_id,'V1')
 assert.equal(event.end_state.P1,'开门后钥匙在手中')
 assert.deepEqual(event.required_actions,bible.visual_events[1].required_actions)
 assert.equal(event.scene_id,'L1')
 assert.deepEqual(event.speech,[])
})

test('同一交接两次有引文的否决自动退回正文，修订稿必须重新独审和过圣经',async t=>{
 let drafts=0
 const {run,read,bridge}=setup(t,r=>{
   if(r.label.startsWith('故事首稿') && ++drafts>1)return {...story,body:story.body.replace('她不敢敲门','她不敢敲门，低头看着门边的钥匙')}
   if(r.label.includes('圣经1') && drafts===1)return change()
   if(r.label.includes('圣经2'))return {patches:[{field:'visual_events.1.preconditions.P1',value:'待核对的另一处'}]}
   if(r.label.includes('状态判读'))return {rows:[{...proposed,kind:'conflict',reason:'没有交代物件如何交接'}]}
 })
 const result=await run({maxRepairPasses:4})
 assert.equal(result.status,'paused',result.error)
 assert.equal(read().storyFlow.revisions.length,1)
 assert.equal(read().storyFlow.revisions[0].issues[0].code,'STORY_LINK')
 assert.equal(bridge.calls.filter(r=>r.label.startsWith('智能复核 · story_preview')).length,2)
 assert.match(bridge.calls.filter(r=>r.label.startsWith('故事首稿'))[1].prompt,/没有交代物件如何交接/)
 assert.equal(read().storyFlow.development.review.passed,true)
})

test('missing biographies are repaired by the story reviewer in place and rechecked before handoff',async()=>{
 const bridge=fixture(({label,prompt},calls)=>{
   if(label.startsWith('故事首稿'))return {...story,character_bios:undefined}
   if(calls.length===2){
     assert.match(JSON.parse(prompt).errors.join(''),/人物小传/u)
     return {decision:'repair',issues:['小传缺失'],patches:[{path:['character_bios'],basis:'creative',value:bios}]}
   }
 })
 bridge.stageReview=true
 const r=await writeReadableStory(bridge,{seed:request.text},selection,{production:true})
 assert.equal(r.bio_version,bioVersion(story.body,bios))
 assert.equal(bridge.calls.length,3)
 assert.equal(bridge.calls.filter(r=>r.label.startsWith('故事首稿')).length,1)
})

test('a provider task survives stop, is looked up by original id, and is never billed as a second generation',async t=>{
 const {run,read,bridge}=setup(t,({label})=>{
   if(label.startsWith('故事首稿'))throw Object.assign(Error('sensitive'),{status:503,details:{prediction_id:'private-42'}})
 })
 const first=await run()
 assert.equal(first.status,'blocked')
 assert.doesNotMatch(JSON.stringify(first),/private-42|sensitive/u)
 const count=bridge.calls.length
 assert.equal(Object.keys(read().pendingTasks).length,1)
 const resume=()=>run({},{action:'resume'})
 assert.equal((await resume()).status,'blocked')
 assert.equal(bridge.calls.length,count)
 bridge.lookupTask=async ({id})=>({id,status:'processing'})
 assert.equal((await resume()).status,'blocked')
 assert.equal(bridge.calls.length,count)
 bridge.lookupTask=async ({id})=>{
   assert.equal(id,'private-42')
   return {id,status:'succeeded',result:story}
 }
 const last=await resume()
 assert.equal(last.status,'paused',last.error)
 assert.equal(bridge.calls.filter(r=>r.label.startsWith('故事首稿')).length,1)
 assert.equal(last.usage.requests,bridge.calls.length)
 assert.equal(read().trace.filter(r=>r.kind==='task_result').length,1)
})

test('independent editor cuts only a redundant unlocked turn, recomputes coverage and keeps the story handoff intact',async t=>{
  let reviews=0
  const {run,read}=setup(t,req=>{
    if(req.label==='编剧 · 事件改编 1')return {events:[{event_id:'V0',lines:[story.events[0]+'。','小夏：“我拿起钥匙了。”']},script.events[1]]}
    if(!req.label.startsWith('智能复核 · script_value'))return
    const {review_targets,source}=JSON.parse(req.prompt)
    if(++reviews===1){
      assert.equal(review_targets.length,2)
      assert.match(source.body,/我拿起钥匙了/)
      return {decision:'repair',issues:['这句只复述手上动作'],patches:[{path:['events',0,'lines',1],basis:'creative',value:''}]}
    }
    assert.equal(review_targets.length,1)
    assert.doesNotMatch(source.body,/我拿起钥匙了/)
    return reviewPass(req)
  })
  const result=await run()
  assert.equal(result.status,'paused',result.error)
  const f=read().storyFlow
  assert.equal(reviews,2)
  assert.deepEqual(f.script.rows,script.events)
  assert.deepEqual(f.script.links.map(e=>e.event_id),['V0','V1'])
  assert.equal(f.script.stage_review.changes.length,1)
  assert.equal(f.script.stage_review.checks.length,1)
  assert.equal(f.story.body,story.body)
  const report=result.artifacts.find(a=>a.id==='craft-md').data
  assert.match(report,/故事人物与选择/)
  assert.match(report,/剧本初稿逐场逐句/)
  assert.doesNotMatch(f.script.body,/逐场逐句|删戏测试/)
})
