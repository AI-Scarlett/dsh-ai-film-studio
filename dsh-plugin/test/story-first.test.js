import {reviewPass} from './fixtures/review.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import {runAutomatic,createRunStore} from '../src/production/automatic.mjs'
import {storyRoute,currentHandoff,checkStoryCut} from '../src/production/story-first.mjs'
import {stateErrors,eventClock,checkExtraction,storyAnchors} from '../src/story-evidence.mjs'
import {developStory,validateStoryStructure} from '../src/story-development.mjs'
import {oiiSpeechSeconds} from '../src/production/planner.mjs'
import {bioSchema,bioVersion} from '../src/story-biographies.mjs'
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
test('生产首稿示例是完整的单行 JSON，五段正文和小传同审',async()=>{
 const bridge=fixture()
 bridge.stageReview=true
 const draft=await writeReadableStory(bridge,{seed:request.text},selection,{production:true})
 const [author,review]=bridge.calls
 assert.equal(bridge.calls.length,2)
 assert.match(author.label,/^故事首稿/u)
 for(const escape of ['\\n','\\"','\\\\'])assert.ok(author.system.includes(escape))
 const line=author.system.split('\n').at(-1)
 assert.equal(line[0],'{')
 const example=JSON.parse(line)
 assert.deepEqual(Object.keys(example).sort(),['body','character_bios','ending','events','title'])
 assert.deepEqual(Object.keys(example.character_bios[0]).sort(),[...bioSchema.items.required].sort())
 assert.ok(example.events.length && example.events.every(e=>typeof e==='string' && example.body.includes(e)))
 assert.equal(example.body.split('\n').filter(Boolean).length,5)
 assert.ok(example.body.endsWith(example.ending))
 assert.match(review.label,/^智能复核 · story_preview/u)
 assert.equal(draft.stage_review.status,'passed')
 assert.deepEqual(draft.character_bios,bios)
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
 assert.ok(JSON.parse(writer.prompt).scene_focus.some(b=>b.event==='V1' && b.bio?.includes('小夏')))
 assert.match(writer.system,/scene_focus/)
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
 assert.deepEqual(bridge.calls.filter(r=>r.label?.includes('节拍第')).map(r=>r.repair),[false,true])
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
 assert.deepEqual(read().trace.filter(a=>a.kind==='request' && a.label?.startsWith('编剧 · 事件改编')).map(a=>a.repair),[false,true])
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
const repairCastData=r=>{
 const line=r.prompt.split('\n').find(s=>s.startsWith('只读人物核对依据：'))
 assert.ok(line,'人物返修必须同步已审名单和编号绑定')
 return JSON.parse(line.slice('只读人物核对依据：'.length))
}
test('人物表返修按已审名单和事件编号核对，不替换人物小传或扩大补丁权限',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 const bridge=fixture(r=>{
   if(r.label.includes('圣经1')){
     const b=structuredClone(bible)
     b.world_and_assets.characters.push({character_id:'C2',name:'来客',tier:'C',motivation:'查看情况',voice_profile:'无声'})
     return b
   }
   if(r.label.includes('圣经2')){
     const context=repairCastData(r)
     assert.deepEqual(context.cast,[{name:'小夏',tier:'A'}])
     assert.deepEqual(context.characters.map(c=>c.character_id),['C1','C2'])
     assert.deepEqual(context.references.map(e=>e.required_characters),[['C1'],['C1']])
     assert.match(r.system,/仅被提及/u)
     return {patches:[{field:'world_and_assets.characters',value:bible.world_and_assets.characters},
       {field:'character_bios',value:[]},{field:'visual_events.1.required_characters',value:[]}]}
   }
 })
 const d=await developStory(bridge,{logline_idea:story.body,model:selection},{prose:{...story,bio_version:bioVersion(story.body,bios)},targetSec:16})
 assert.equal(d.status,'COMPLETED')
 assert.deepEqual(d.bible.character_bios,bios)
 assert.deepEqual(d.bible.visual_events[1].required_characters,['C1'])
 assert.equal(bridge.calls.filter(r=>r.label.includes('Gate0')).length,1)
})
test('发言人返修时提供锁定发言与当前事件人物编号，需经独审才能交接',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 const body=story.body.replace('她不敢敲门。','她说「我回来了。」')
 const locked=[{speaker:'小夏',text:'我回来了。'}]
 const bridge=fixture(r=>{
   if(r.label.includes('圣经1')){
     const b=structuredClone(bible)
     b.visual_events[0].speech=[{...locked[0],speaker:'她'}]
     return b
   }
   if(r.label.includes('圣经2')){
     const context=repairCastData(r)
     assert.deepEqual(context.cast,[{name:'小夏',tier:'A'}])
     assert.deepEqual(context.locked,locked)
     assert.deepEqual(context.references,[{index:0,required_characters:['C1'],speakers:['她']}])
     return {patches:[{field:'visual_events.0.speech',value:locked}]}
   }
 })
 const d=await developStory(bridge,{logline_idea:body,model:selection},{prose:{...story,body,bio_version:bioVersion(body,bios)},targetSec:16,locked})
 assert.equal(d.status,'COMPLETED')
 assert.deepEqual(d.bible.visual_events[0].speech,locked)
 assert.equal(bridge.calls.filter(r=>r.label.includes('Gate0')).length,1)
})
test('无法消解的独立角色仍退回故事作者，不自动删角、归并或补写小传',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 const extra={character_id:'C2',name:'父亲',tier:'C',motivation:'等待家人',voice_profile:'沙哑'}
 const bridge=fixture(r=>{
   if(r.label.includes('圣经1')){
     const b=structuredClone(bible)
     b.world_and_assets.characters.push(extra)
     b.visual_events[0].required_characters.push('C2')
     return b
   }
   if(r.label.includes('圣经2')){
     assert.deepEqual(repairCastData(r).references[0].required_characters,['C1','C2'])
     return {patches:[{field:'world_and_assets.characters.1.motivation',value:'等待女儿回家'}]}
   }
 })
 const d=await developStory(bridge,{logline_idea:story.body,model:selection},{prose:{...story,bio_version:bioVersion(story.body,bios)},targetSec:16})
 assert.equal(d.reason,'STORY_REVISION')
 assert.equal(d.failed_items[0].code,'CHARACTER_BIOS')
 assert.deepEqual(d.bible.character_bios,bios)
 assert.equal(d.handoff,null)
 assert.ok(!bridge.calls.some(r=>r.label.includes('Gate0')))
})
test('姓名与事件编号互证的漏角原样退回作者，单纯提及、无证据或无返修额度时保持阻断',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 for(const mode of ['linked','voice','mentioned','absent','noRepairs','mixed']){
   const name=mode==='absent'?'陌生人':'父亲'
   const action=['mentioned','voice'].includes(mode)?story.events[0]:'父亲递出钥匙，'+story.events[0]
   const locked=mode==='voice'?[{speaker:'父亲',text:'进来吧。'}]:undefined
   const body=story.body.replace(story.events[0],(locked?'「进来吧。」':'')+action)
   const prose={...story,body,events:[action,story.events[1]],bio_version:bioVersion(body,bios)}
   const bridge=fixture(r=>{
     if(r.label.includes('圣经1')){
       const b=structuredClone(bible)
       b.world_and_assets.characters.push({character_id:'C2',name,tier:'C',motivation:'等家人',voice_profile:'无声'})
       if(locked)b.visual_events[0].speech=locked
       else if(mode!=='mentioned')b.visual_events[0].required_characters.push('C2')
       if(mode==='mixed')delete b.visual_events[0].required_actions
       return b
     }
     if(/圣经[23]/u.test(r.label))return {patches:[]}
   })
   const repairLimit=mode==='noRepairs'?0:2
   const d=await developStory(bridge,{logline_idea:body,model:selection},{prose,targetSec:16,repairLimit,locked})
   assert.equal(d.reason,mode==='linked'||locked?'STORY_REVISION':'PRE_CHECK',mode)
   assert.equal(bridge.calls.length,1+repairLimit)
   assert.equal(d.handoff,null)
   assert.deepEqual(d.bible.character_bios,bios)
   if(mode==='linked'){
     assert.equal(d.failed_items[0].code,'CHARACTER_BIOS')
     assert.match(d.failed_items[0].message,/小传缺少已登记人物 父亲/u)
   }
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
     assert.equal(r.repair,r.label==='故事策划师 · 全局档案 2')
     if(r.label.includes('全局档案'))return calls.length===1?{}:bible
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
 assert.equal(calls.filter(x=>x.endsWith('全局档案 2')).length,1)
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
 const requests=read().trace.filter(e=>e.kind==='request')
 const repairs=prefix=>requests.filter(e=>e.label?.startsWith(prefix)).map(e=>e.repair)
 assert.deepEqual(repairs('故事首稿'),[false,true])
 assert.deepEqual(repairs('智能复核 · story_preview'),[false,false])
 assert.deepEqual(repairs('故事策划师 · 圣经'),[false,true,false])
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
    assert.match(req.system+req.prompt,/不可把唯一动作改为空串/)
    assert.match(req.system+req.prompt,/前一事件留下的可见结果/)
    const {review_targets,source}=JSON.parse(req.prompt)
    if(++reviews===1){
      assert.equal(review_targets.length,2)
      assert.match(source.body,/我拿起钥匙了/)
      assert.equal(source.playable[0].check,'对白复述相邻动作')
      assert.match(source.body.split('\n')[source.playable[0].line-1],/我拿起钥匙了/)
      return {decision:'repair',issues:['这句只复述手上动作'],patches:[{path:['events',0,'lines',1],basis:'creative',value:''}]}
    }
    assert.equal(review_targets.length,1)
    assert.doesNotMatch(source.body,/我拿起钥匙了/)
    assert.equal(source.playable,undefined)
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

test('GATE0 已完成的坏格式只返修本次责编，必须交 checks 对象并经逐条核验',async t=>{
 const {LlmBridge}=await import('../src/llm.mjs')
 const {run,read,bridge}=setup(t)
 bridge.stageReview=true
 const original=bridge.completeJson.bind(bridge)
 const sent=[]
 bridge.completeJson=async req=>{
   if(!req.label?.includes('故事责编 · Gate0'))return original(req)
   sent.push(req)
   assert.match(req.system,/顶层 JSON 对象，唯一键为 "checks"/u)
   if(sent.length===1){
     const invalid='{"checks":null, xxx}'
     req.onUsage({status:'success',output_chars:invalid.length,observed_output_tokens:10})
     return LlmBridge.prototype.completeJson.call({complete:async()=>invalid},req)
   }
   if(req.label.startsWith('格式返修'))return {checks}
   return original(req)
 }
 const result=await run({approvalMode:'unattended',maxRequests:11})
 const z=read()
 assert.equal(sent.length,2,result.error)
 assert.equal(z.storyFlow.formatRepairs[0].status,'returned')
 assert.equal(z.storyFlow.formatRepairs[0].stage,'GATE0_REVIEW')
 for(const r of sent){
   assert.deepEqual(r.responseFormat,{type:'json_object'})
   assert.equal(r.maxTokens,8192)
 }
 assert.match(sent[1].system,/checks.*数组.*单独.*对象/u)
 assert.doesNotMatch(sent[1].system,/xxx/u)
 assert.notEqual(sent[0].system,sent[1].system)
 assert.equal(z.storyFlow.development.review.checks.length,9)
 assert(z.storyFlow.development.review.passed)
 assert(!result.approved)
})

test('场景返修同时提供本版有效地点编号与错项，不能顺带修改场景表或相邻事件',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 for(const invalid of [true,false]){
  const bridge=fixture(r=>{
   if(r.label.includes('圣经1')){
    const b=structuredClone(bible)
    b.visual_events[1].scene_id='L404'
    return b
   }
   if(r.label.includes('圣经2')){
    const line=r.prompt.split('\n').find(s=>s.startsWith('只读场景核对依据：'))
    assert.ok(line)
    const data=JSON.parse(line.slice('只读场景核对依据：'.length))
    assert.deepEqual(data.scenes,[{scene_id:'L1',name:'旧宅'}])
    assert.deepEqual(data.references,[{index:1,event_id:'V1',source:story.events[1],description:story.events[1],scene_id:'L404',previous:'L1'}])
    assert.match(r.system,/不推定同地.*只读清单不授权改表/u)
    return {patches:[{field:'visual_events[1].scene_id',value:invalid?'L405':'L1'},
     {field:'world_and_assets.core_scenes',value:[{scene_id:'L405',name:'旧宅'}]},
     {field:'visual_events.0.scene_id',value:'L405'}]}
   }
  })
  const d=await developStory(bridge,{logline_idea:story.body,model:selection},{prose:{...story,bio_version:bioVersion(story.body,bios)},targetSec:16,repairLimit:1})
  assert.equal(d.status,invalid?'ABORTED':'COMPLETED')
  assert.equal(d.bible.world_and_assets.core_scenes[0].scene_id,'L1')
  assert.equal(d.bible.visual_events[0].scene_id,'L1')
  assert.equal(bridge.calls.filter(r=>r.label.includes('Gate0')).length,invalid?0:1)
  if(invalid)assert.ok(d.failed_items.some(q=>q.code==='LOCK'||q.rule_id==='LOCK'))
 }
})

test('责编指定场次改动后恢复旧版被识别为编号循环，不能误派成道具交接问题',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 const bridge=fixture(r=>{
  if(r.label.includes('Gate0'))return {checks:checks.map((c,i)=>i===1?{...c,status:'FAIL',field:'visual_events[1].scene_id',fix_instruction:'核实地点'}:c)}
  if(r.label.includes('圣经2')||r.label.includes('圣经3')){
   assert.match(r.prompt,/只读场景核对依据/u)
   return {patches:[{field:'visual_events.1.scene_id',value:r.label.includes('圣经2')?'L404':'L1'}]}
  }
 })
 const d=await developStory(bridge,{logline_idea:story.body,model:selection},{prose:{...story,bio_version:bioVersion(story.body,bios)},targetSec:16,repairLimit:3})
 assert.equal(d.reason,'STORY_REVISION')
 assert.equal(d.failed_items[0].code,'REPAIR_CYCLE')
 assert.match(d.failed_items[0].message,/核实被退回事件所在地点/u)
 assert.doesNotMatch(d.failed_items[0].message,/明确交接/u)
 assert.equal(bridge.calls.filter(r=>r.label.includes('Gate0')).length,1)
})

test('全表仅一处发言不符，定位到对应的事件和发言叶字段，禁止改动已经匹配的原句',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 const body=story.body.replace('她不敢敲门。','她说「我回来了。」').replace('小夏打开门。','她说「爸爸。」小夏打开门。')
 const locked=['我回来了。','爸爸。'].map(text=>({speaker:'小夏',text}))
 const bridge=fixture(r=>{
  if(r.label.includes('圣经1')){
   const b=structuredClone(bible)
   b.visual_events[0].speech=[locked[0]]
   b.visual_events[1].speech=[{...locked[1],text:'开门。'}]
   return b
  }
  if(r.label.includes('圣经2')){
   assert.match(r.prompt,/正文第2条发言与事件原话不符/u)
   assert.match(r.prompt,/只读正文原话.*\[\[1,"我回来了。"\],\[2,"爸爸。"\]\]/u)
   const fields=JSON.parse(r.prompt.split('\n').find(v=>v.startsWith('失败字段：')).slice('失败字段：'.length))
   assert.deepEqual(fields.map(f=>f.field),['visual_events.1.speech.0.text'])
   return {patches:[
    {field:'visual_events.1.speech.0.text',value:locked[1].text},
    {field:'visual_events.0.speech.0.text',value:'改词'},
    {field:'visual_events.1.speech',value:[]},
    {field:'visual_events.1.speech.0.speaker',value:'未登记'}
   ]}
  }
 })
 const prose={...story,body,bio_version:bioVersion(body,bios)}
 const d=await developStory(bridge,{logline_idea:body,model:selection},{prose,targetSec:16,locked})
 assert.equal(d.status,'COMPLETED')
 assert.deepEqual(d.bible.visual_events.flatMap(v=>v.speech),locked)
 assert.equal(bridge.calls.filter(r=>r.label.includes('Gate0')).length,1)
})

test('未匹配到唯一发言时不猜测叶字段，错序、增减或错人仍退回',()=>{
 const prose={...story,body:'「一」「二」'}
 for(const words of [['一'],['一','二','三'],['二','一']]){
   const b=structuredClone(bible)
   b.visual_events[1].speech=words.map(text=>({text,speaker:'小夏'}))
   const issues=checkExtraction(b,prose)
   assert.equal(issues.length,2)
   assert.ok(issues.every(v=>v.field.endsWith('.speech')))
 }
})

async function gateFixture({padding=8000,props,splitLongReview=true,faithfulProse=true,answer,compareOriginal,originalProse,sparseStateReview}={}){
 const {developStory}=await import('../src/story-development.mjs')
 const sent=[]
 const bridge=fixture(req=>{
   if(req.label.startsWith('故事策划师 · 圣经')){
     const b=structuredClone(bible)
     b.world_and_assets.core_scenes[0].description='院'.repeat(padding)
     if(props){
       b.world_and_assets.core_props=props
       if(!props.length)for(const e of b.visual_events){
         e.required_props=[]; e.preconditions={}; e.end_state={}
       }
     }
     return b
   }
   if(!req.label.startsWith('故事责编'))return
   const rules=req.prompt.match(/核查下列规则并给出原文证据：([^\n]+)/u)[1].split(',')
   sent.push({rules,req})
   return {checks:answer?.(rules,sent.length)??checks.filter(c=>rules.includes(c.rule_id))}
 })
 const result=await developStory(bridge,{logline_idea:story.body,model:selection},{
   prose:{...story,bio_version:bioVersion(story.body,bios)},targetSec:16,repairLimit:0,splitLongReview,faithfulProse,compareOriginal,originalProse,sparseStateReview})
 return {sent,result}
}
test('长稿审查只在新方案阈值及以上分组，规则不重复，材料逐字相同',async()=>{
 const first=await gateFixture({padding:1})
 const base=first.sent[0].req
 const padding=7000-base.system.length-base.prompt.length+1
 assert.ok(padding>1)
 for(const options of [{padding:padding-1},{splitLongReview:false},{faithfulProse:false}]){
   const {sent,result}=await gateFixture(options)
   assert.equal(sent.length,1)
   assert.equal(sent[0].req.label,'故事责编 · Gate0 第1轮')
   assert.equal(sent[0].rules.length,9)
   assert.ok(result.review.passed)
 }
 const {sent,result}=await gateFixture({padding})
 assert.equal(result.status,'COMPLETED')
 assert.equal(sent.length,2)
 assert.deepEqual(sent.map(r=>r.rules.length),[4,5])
 assert.deepEqual(sent.flatMap(r=>r.rules),checks.map(c=>c.rule_id))
 assert.equal(sent[0].req.prompt.split('\n').at(-1),sent[1].req.prompt.split('\n').at(-1))
 assert.doesNotMatch(sent[0].req.system,/AI_BUDGET_EXCEEDED/u)
 assert.doesNotMatch(sent[1].req.system,/DRAMA_TALK_ONLY/u)
 assert.equal(result.review.checks.length,9)
})
test('组外通过不能代审，漏审或错引只补对应规则，仍缺证即阻断',async()=>{
 for(const fix of [true,false]){
   const {sent,result}=await gateFixture({answer:(rules,n)=>{
     if(n===1)return checks
     const rows=checks.filter(c=>rules.includes(c.rule_id))
     return n===2 || !fix?rows.map(c=>c===checks[6]?{...c,evidence:'无此原文'}:c):rows
   }})
   assert.equal(sent.length,3)
   assert.deepEqual(sent[2].rules,[checks[6].rule_id])
   assert.deepEqual(sent.map(s=>s.req.repair),[false,false,true])
   assert.match(sent[2].req.label,/制作补证/u)
   assert.match(sent[2].req.system,/引证无效/u)
   assert.equal(result.review.passed,fix)
   if(!fix){
     assert.equal(result.handoff,null)
     assert.equal(result.review.checks[6].status,'FAIL')
   }
 }
})
test('跨组冲突保留退回结论，同一规则多处退回均可追溯',async()=>{
 const {result,sent}=await gateFixture({answer:(_rules,n)=>n===1?checks:[
   ...checks,{...checks[1],status:'FAIL',field:'visual_events[0].speech',fix_instruction:'核对开场'},
   {...checks[1],status:'FAIL',field:'visual_events[1].speech',fix_instruction:'核对结尾'}]})
 assert.equal(sent.length,2)
 assert.equal(result.handoff,null)
 assert.deepEqual(result.review.failed_fields,['visual_events[0].speech','visual_events[1].speech'])
})
test('第二组超时原样上抛，不再以整单或补证名义重发',async()=>{
 let count=0
 await assert.rejects(gateFixture({answer:(_rules,n)=>{
   count++
   if(n===2)throw Object.assign(Error('timeout'),{code:'LLM_IDLE_TIMEOUT'})
   return checks
 }}),{code:'LLM_IDLE_TIMEOUT'})
 assert.equal(count,2)
})
test('无人值守人物表按新任务选择 JSON 格式，返修独立计量且不改变其他岗位',async t=>{
 for(const model of ['grok-4.7','grok-4.7-build','offline']){
   const {run,read,bridge}=setup(t)
   const calls=[]
   bridge.complete=async r=>{
     if(r.role_id!=='03')return JSON.stringify(await bridge.completeJson(r))
     calls.push(r)
     return '{"characters":['
   }
   const v=await run({approvalMode:'unattended',storyMode:'faithful',inputKind:'prose',maxRequests:30},
    {selection:{provider:'fixture',model},text:story.body.replace('小夏站在旧门前，手心里全是汗。','旧门前的小夏手心冒汗。')})
   const s=read()
   assert.equal(calls.length,3,JSON.stringify([v.status,v.error,bridge.calls.map(c=>c.label)]))
   for(const c of calls)assert.deepEqual(c.responseFormat,model==='offline'?undefined:{type:'json_object'})
   assert.ok(bridge.calls.filter(r=>['01','02'].includes(r.role_id)).every(r=>!r.responseFormat))
   const events=s.trace.filter(r=>r.kind==='request' && r.role_id==='03')
   assert.deepEqual(events.map(r=>r.repair),[false,true,true])
   assert.equal(new Set(events.map(r=>r.inputHash)).size,3)
   assert.equal(s.usage.byRole['03'].generation.requests,3)
   assert.equal(s.trace.filter(r=>r.kind==='generation' && r.status==='invalid_json').length,3)
   assert.equal(v.status,'blocked')
 }
})
test('仅新建的无人值守 Grok 原文任务采用长审查方案，逐组执行原请求限额',async t=>{
 for(const model of ['grok-4.7','grok-4.7-build','offline']){
   const {run,read,bridge}=setup(t,r=>{
     if(r.label.startsWith('故事策划师 · 圣经')){
       const b=structuredClone(bible)
       b.world_and_assets.core_scenes[0].description='院'.repeat(8000)
       return b
     }
   })
   const v=await run({approvalMode:'unattended',storyMode:'faithful',inputKind:'prose',maxRequests:4},
     {selection:{provider:'fixture',model},text:story.body.replace('小夏站在旧门前，手心里全是汗。','旧门前的小夏手心冒汗。')})
   const state=read()
   assert.equal(!!state.storyFlow.splitLongReview,model!=='offline')
   assert.equal(state.storyFlow.directorReviewLimit,model==='offline'?undefined:4)
   assert.equal(v.usage.requests,4)
   assert.equal(v.status,'blocked')
   assert.equal(state.trace.filter(x=>x.kind==='request').length,4)
   const gates=bridge.calls.filter(r=>r.label.startsWith('故事责编'))
   assert.equal(gates.length,1,bridge.calls.map(c=>c.label).join(' / '))
   assert.equal(gates[0].label.includes('剧情'),model!=='offline')
   assert.ok(!v.approved)
   if(model!=='offline'){
     const resumed=await run({maxRequests:5},{action:'resume',selection:state.selection,text:state.text})
     assert.equal(resumed.usage.requests,5)
     assert.equal(resumed.status,'blocked')
     const labels=bridge.calls.filter(r=>r.label.startsWith('故事责编')).map(r=>r.label)
     assert.deepEqual(labels,['故事责编 · Gate0 第1轮 · 剧情','故事责编 · Gate0 第1轮 · 制作'])
     assert.equal(bridge.calls.length,5)
     assert.ok(!resumed.approved)
   }
 }
})

test('已核原话只修未登记的 speaker；群称标记按句号次序传递，不替作者选择身份',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 const body=story.body.replace('她不敢敲门。','她说「可。」').replace('小夏打开门。','小夏打开门。咸云「可。」')
 const sample=structuredClone(bible)
 for(const [i,speaker] of ['小夏','咸'].entries())sample.visual_events[i].speech=[{text:'可。',speaker}]
 const prose={...story,body,bio_version:bioVersion(body,bios)}
 const issues=checkExtraction(sample,prose)
 assert.deepEqual(issues.map(x=>x.field),['visual_events.1.speech.0.speaker'])
 const bridge=fixture(r=>{
   if(r.label.includes('圣经1'))return sample
   if(r.label.includes('圣经2')){
     assert.match(r.prompt,/只读引语提示.*"turn":2,"cue":"咸云"/u)
     assert.deepEqual(repairCastData(r).cast,[{name:'小夏',tier:'A'}])
     return {patches:[
       {field:'visual_events.1.speech',value:[]},
       {field:'visual_events.1.speech.0.text',value:'改词'},
       {field:'visual_events.0.speech.0.speaker',value:'咸'},
       {field:'world_and_assets.characters.0.name',value:'咸'}]}
   }
 })
 const d=await developStory(bridge,{logline_idea:body,model:selection},{prose,faithfulProse:true,targetSec:16,repairLimit:1})
 assert.equal(d.status,'ABORTED')
 assert.equal(d.handoff,null)
 assert.deepEqual(d.bible.visual_events.map(e=>e.speech),sample.visual_events.map(e=>e.speech))
 assert.equal(d.bible.world_and_assets.characters[0].name,'小夏')
 assert.equal(bridge.calls.filter(r=>r.label.includes('Gate0')).length,0)
})
test('责编可见群称线索，发言主体缺少依据必须退回，不能把程序提示充作引文',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 const body=story.body.replace('小夏打开门。','小夏打开门。咸云「可。」')
 const prose={...story,body,bio_version:bioVersion(body,bios)}
 const bridge=fixture(r=>{
   if(r.label.includes('圣经1')){
     const b=structuredClone(bible)
     b.visual_events[1].speech=[{text:'可。',speaker:'小夏'}]
     return b
   }
   if(r.label.includes('Gate0')){
     assert.match(r.system,/若已审人物表无合适身份.*退回 character_bios/u)
     assert.deepEqual(JSON.parse(r.prompt.split('\n').at(-1)).attribution_cues,[{turn:1,cue:'咸云'}])
     return {checks:checks.map((c,i)=>i===6?{...c,status:'FAIL',field:'character_bios',fix_instruction:'请核实发言人',evidence:'发言主体'}:c)}
   }
 })
 const d=await developStory(bridge,{logline_idea:body,model:selection},{prose,faithfulProse:true,targetSec:16})
 assert.equal(d.reason,'STORY_REVISION')
 assert.equal(d.handoff,null)
 assert.equal(d.failed_items[0].evidence,'')
})

test('同一规则下四处退回全部留痕，作者只收正文问题，重新提取不复用旧编号或修辞',async t=>{
 let reviews=0,drafts=0
 const {run,read,bridge}=setup(t,r=>{
   if(r.label.startsWith('故事责编') && !reviews++){
     const bad=(field,fix_instruction)=>({...checks[6],status:'FAIL',field,fix_instruction})
     return {checks:[...checks,bad('visual_events[0].required_characters','旧表移除 C999'),
       bad('five_act_narrative.act_2_escalation','补足动机'),
       bad('visual_events[1].speech[0].text','改掉旧台词'),
       bad('visual_events[1].required_characters','改用 C777')]}
   }
   if(r.label.startsWith('故事首稿') && drafts++)return {...story,body:story.body.replace('她不敢敲门','她怕父亲失望，不敢敲门')}
 })
 const result=await run()
 assert.equal(result.status,'paused',result.error)
 const history=read().storyFlow.revisions[0]
 assert.equal(history.issues.length,4)
 assert.equal(history.extraction.length,3)
 const author=bridge.calls.filter(r=>r.label.startsWith('故事首稿'))[1]
 assert.match(author.prompt,/补足动机/u)
 assert.doesNotMatch(author.prompt,/旧表移除|C999|改掉旧台词|C777/u)
 const extract=bridge.calls.filter(r=>r.label.startsWith('故事策划师 · 圣经'))
 assert.equal(extract.length,2)
 assert.doesNotMatch(extract[0].system,/异地受赠/u)
 assert.match(extract[1].system,/异地受赠.*禁止为解决场次或人物问题改台词/u)
 assert.doesNotMatch(extract[1].system+extract[1].prompt,/C999|C777|改掉旧台词/u)
 assert.equal(bridge.calls.filter(r=>r.label.startsWith('故事责编')).length,2)
})
test('三份原话须一一完全相同才提示责编，声源和身份仍须审查',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 const body=story.body.replace('她不敢敲门。','她说「还好吗？」')
 const prose={...story,body,bio_version:bioVersion(body,bios)}
 for(const differs of [true,false]){
   const bridge=fixture(r=>{
     if(r.label.includes('圣经1')){
       const b=structuredClone(bible)
       b.visual_events[0].speech=[{speaker:'小夏',text:'还好吗？'}]
       return b
     }
     if(r.label.includes('Gate0')){
       assert.equal(r.system.includes('程序已逐条核对原稿'),!differs)
       if(!differs)assert.match(r.system,/仍须审查是否实际发声、归属、场次、声源和时长/u)
       return {checks:checks.map((c,i)=>i===6?{...c,status:'FAIL',field:'visual_events[0].speech[0].speaker',fix_instruction:'归属待核'}:c)}
     }
   })
   const originalProse='她问「还好吗'+(differs?'!':'？')+'」'
   const d=await developStory(bridge,{logline_idea:body,model:selection},{prose,faithfulProse:true,targetSec:16,repairLimit:0,originalProse})
   assert.equal(d.handoff,null)
   assert.equal(d.reason,'GATE0')
 }
})

const castOnlyBase=()=>({...structuredClone(story),bio_version:bioVersion(story.body,bios),stage_review:{status:'passed'}})
const castOnlyStory=()=>({mode:'use',seed:request.text,inputKind:'prose',duration:'16秒'})
const addFather=()=>[...structuredClone(bios),{name:'父亲',tier:'C',behavior:'门内咳嗽',evidence:'父亲的咳嗽声'}]

test('仅人物登记退回时原文作者只交小传。断点后重验完整故事，正文、事件、结尾和标题不变',async t=>{
 const {run,read,bridge}=setup(t,r=>{
   if(r.label==='故事首稿 · 人物小传返修'){
     assert.match(r.prompt,/小传缺少已登记人物 父亲/u)
     return {title:'换标题',events:['另补动作'],body:'改写全文',ending:'改变结尾',character_bios:addFather()}
   }
   if(r.label.includes('圣经1')){
     const b=structuredClone(bible)
     b.world_and_assets.characters.push({character_id:'C2',name:'父亲',tier:'C',motivation:'等待家人',voice_profile:'沙哑'})
     b.visual_events[0].required_characters.push('C2')
     return b
   }
   if(r.label.includes('圣经2'))return {patches:[{field:'world_and_assets.characters.1.motivation',value:'等待女儿'}]}
 })
 const v=await run({storyMode:'faithful',inputKind:'prose',maxRequests:5})
 assert.equal(v.status,'blocked')
 assert.equal(v.usage.requests,5)
 assert.equal(read().storyFlow.feedback?.bioOnly,true)
 assert.equal(bridge.calls.at(-1).label,'故事首稿 · 人物小传返修')
 const resumed=await run({maxRequests:24},{action:'resume'})
 const flow=read().storyFlow
 assert.equal(resumed.status,'paused',resumed.error)
 for(const k of ['title','body','ending','events'])assert.deepEqual(flow.story[k],story[k])
 assert.deepEqual(flow.story.character_bios,addFather())
 assert.equal(flow.story.bio_version,bioVersion(story.body,addFather()))
 assert.equal(flow.story.stage_review.status,'passed')
 assert.equal(flow.development.review.passed,true)
 assert.equal(bridge.calls.filter(r=>r.label==='故事首稿 · 人物小传返修').length,1)
 assert.equal(bridge.calls.filter(r=>r.label.startsWith('智能复核 · story_preview')).length,2)
 assert.equal(bridge.calls.filter(r=>r.label.includes('圣经1')).length,2)
 assert.equal(bridge.calls.filter(r=>r.label.includes('Gate0')).length,1)
})
test('小传返修复核拒绝越权改写及混合补丁，仍能修正小传并独立复核',async()=>{
 let audits=0
 const bridge=fixture(r=>{
   if(r.label.startsWith('故事首稿'))return {character_bios:bios}
   if(r.label.startsWith('智能复核')){
     assert.doesNotMatch(r.system,/整体替换为字符串数组/u)
     const {draft}=JSON.parse(r.prompt)
     const extra={path:['character_bios'],basis:'source',value:addFather()}
     audits++
     if(audits<3)assert.deepEqual(draft.character_bios,bios)
     if(audits===1)return {decision:'repair',issues:['误改事件'],patches:[extra,{path:['events'],basis:'source',value:['小夏打开门']}]}
     if(audits===2)return {decision:'repair',issues:['补画外父亲'],patches:[extra]}
   }
 })
 const out=await writeReadableStory({...bridge,stageReview:true},castOnlyStory(),selection,{production:true,repairLimit:3,bioRepair:castOnlyBase()})
 assert.equal(audits,3)
 assert.deepEqual(out.events,story.events)
 assert.deepEqual(out.character_bios,addFather())
 assert.equal(out.stage_review.changes.length,1)
})
test('小传返修不能修饰正文矛盾或用过期底稿。无效引文和持续越权都阻断',async()=>{
 for(const mode of ['version','unreviewed','wrongMode','evidence','text']){
   const before=castOnlyBase(),ask=castOnlyStory()
   if(mode==='version')before.body+='改动'
   if(mode==='unreviewed')before.stage_review.status='blocked'
   if(mode==='wrongMode')delete ask.inputKind
   const bridge=fixture(r=>{
     if(r.label.startsWith('故事首稿'))return {character_bios:mode==='evidence'?[{...bios[0],evidence:'不存在的动作'}]:bios}
     if(mode==='text')return {decision:'repair',issues:['正文矛盾'],patches:[{path:['body'],basis:'source',value:story.body.replace('旧门','木门')}]}
   })
   const invalid=['version','unreviewed','wrongMode'].includes(mode)
   await assert.rejects(writeReadableStory({...bridge,stageReview:true},ask,selection,{production:true,repairLimit:2,bioRepair:before}),
     {code:invalid?'STALE_STORY':'STAGE_REVIEW_BLOCKED'},mode)
   if(invalid)assert.equal(bridge.calls.length,0)
 }
})

test('中文状态键按同一事实关联两端，仅修已登记的目标，不改同场道具和其他知情项',async t=>{
 for(const key of ['知情','委托_1','C2知情']){
  for(const direction of [0,1]){
   const b=structuredClone(bible)
   for(const e of b.visual_events)for(const name of ['preconditions','end_state']){
     Object.assign(e[name],{[key]:'未确认',另一人:'未获知'})
   }
   const from='visual_events.0.end_state.'+key,to='visual_events.1.preconditions.'+key
   let approved=[]
   const {run,read,bridge}=setup(t,r=>{
     if(r.label.includes('圣经1'))return b
     if(r.label.includes('Gate0 第1轮'))return {checks:checks.map((c,i)=>i===6?
       {...c,status:'FAIL',field:direction?to:from.replace('.0.','[0].'),fix_instruction:'请核对知情时点'}:c)}
     if(r.label.includes('圣经2')){
       approved=JSON.parse(r.prompt.split('失败字段：')[1].split('\n')[0]).map(x=>x.field.replace('[0]','.0')).sort()
       return {patches:[{field:from,value:'已听见咳嗽'},{field:to,value:'已听见咳嗽'},
         {field:'visual_events.0.end_state.P1',value:'其他位置'},
         {field:'visual_events.1.preconditions.另一人',value:'已获知'},
         {field:'visual_events.0.end_state',value:{知情:'覆盖其余字段'}},
         {field:'visual_events.0.required_props',value:[]}]}
     }
   })
   const res=await run({maxRepairPasses:1})
   assert.deepEqual(approved,[from,to])
   assert.equal(res.summary.story.gate0,true)
   const expected=structuredClone(b.visual_events)
   expected[0].end_state[key]=expected[1].preconditions[key]='已听见咳嗽'
   for(const [i,e] of read().storyFlow.development.bible.visual_events.entries()){
    for(const k of ['preconditions','end_state','required_props'])assert.deepEqual(e[k],expected[i][k])
   }
   assert.equal(bridge.calls.filter(r=>r.label.includes('Gate0')).length,2)
  }
 }
})
test('中文状态补丁拒绝未登记路径、保留字段和对象值，空修复不能重抽审查',async t=>{
 for(const [path,value] of [['新增','未核实'],['知情.子项','未核实'],['知情',{}],['知情','  '],['constructor','未核实'],['__proto__','未核实'],['version','未核实']]){
  const b=structuredClone(bible)
  const row=b.visual_events[1]
  row.preconditions.知情='未获知'
  row.end_state.知情='未获知'
  const field='visual_events.1.end_state.'+path
  const {run,read,bridge}=setup(t,r=>{
    if(r.label.includes('圣经1'))return b
    if(r.label.includes('Gate0 第1轮'))return {checks:checks.map((c,i)=>i===6?
      {...c,status:'FAIL',field,fix_instruction:'核查时点'}:c)}
    if(r.label.includes('圣经2'))return {patches:[{field,value}]}
  })
  const result=await run({maxRepairPasses:1})
  assert.equal(result.status,'blocked')
  assert.equal(bridge.calls.filter(r=>r.label.includes('Gate0')).length,1)
  assert.deepEqual(read().storyFlow.development.bible.visual_events[1].end_state,row.end_state)
  assert.equal(read().storyFlow.development.handoff,null)
 }
})
test('正文与起止状态共同退回，重新提取时提示两端核实，绝不照抄旧键与旧编号',async t=>{
 let reviews=0,drafts=0
 const {run,bridge}=setup(t,r=>{
   if(r.label.startsWith('故事责编') && !reviews++){
     const bad=(field,fix_instruction)=>({...checks[6],status:'FAIL',field,fix_instruction})
     return {checks:[...checks,bad('visual_events[19].end_state.旧知情键','把旧值沿用至下一幕'),
       bad('five_act_narrative.act_2_escalation','动机需澄清'),bad('visual_events[30].preconditions.P999','旧版位置')]}
   }
   if(r.label.startsWith('故事首稿') && drafts++)return {...story,body:story.body.replace('她不敢敲门','她怕父亲失望，不敢敲门')}
 })
 const result=await run()
 assert.equal(result.status,'paused',result.error)
 const extract=bridge.calls.filter(r=>r.label.startsWith('故事策划师 · 圣经'))
 assert.equal(extract.length,2)
 assert.doesNotMatch(extract[0].system,/逐键复查/u)
 assert.match(extract[1].system,/逐键复查.*preconditions.*end_state.*知情/u)
 assert.doesNotMatch(extract[1].system+extract[1].prompt,/旧知情键|P999|把旧值沿用|旧版位置/u)
 assert.equal(bridge.calls.filter(r=>r.label.startsWith('故事责编')).length,2)
})

const faithfulReturn={storyMode:'faithful',inputKind:'prose'}
const returnedField=(field,rule=6)=>({...checks[rule],status:'FAIL',field,fix_instruction:'依据原文核实'})
test('责编只退回小传背景时锁定正文和事件，完整重审，不能直接改标题或结尾',async t=>{
 let reviews=0
 const repaired=[{...bios[0],background:''}]
 const {run,bridge,read}=setup(t,r=>{
   if(r.label.startsWith('故事责编') && !reviews++)return {checks:[...checks,returnedField('character_bios[0].background')]}
   if(r.label==='故事首稿 · 人物小传返修')return {body:'改写',events:['替换'],title:'新题',ending:'新结尾',character_bios:repaired}
 })
 const result=await run(faithfulReturn)
 assert.equal(result.status,'paused',result.error)
 const flow=read().storyFlow
 assert.equal(flow.feedback.bioOnly,true)
 for(const k of ['title','events','body','ending'])assert.deepEqual(flow.story[k],story[k])
 assert.deepEqual(flow.story.character_bios,repaired)
 assert.equal(flow.story.bio_version,bioVersion(story.body,repaired))
 assert.equal(flow.story.stage_review.status,'passed')
 assert.equal(bridge.calls.filter(r=>r.label.startsWith('智能复核 · story_preview')).length,2)
 assert.equal(reviews,2)
})
test('人物小传仅接受已知字段和登记序号，复合退回及缺项不得缩小为小传返修',async()=>{
 const {onlyBiographies,reviewAssignments}=await import('../src/production/story-returns.mjs')
 const row=returnedField('character_bios[0].background')
 for(const field of ['character_bios','character_bios[0]','character_bios.0.inner','character_bios[0].evidence']){
   assert.equal(onlyBiographies([row,returnedField(field)],bios),true,field)
 }
 for(const field of ['',undefined,'character_bios[1]','character_bios[00]','character_bios.0.__proto__','character_bios.0.body','character_bios[0].inner.foo','character_bios[0].choice,events','character_bios[0].behavior\n','character_bios_0','visual_events[0].speech','five_act_narrative.act_1_setup']){
   const {issues}=reviewAssignments({reason:'STORY_REVISION',failed_items:[{...row,related:[{field}]}]})
   assert.equal(onlyBiographies(issues,bios),false,field)
 }
 assert.equal(onlyBiographies([],bios),false)
 assert.equal(onlyBiographies([{...row,rule_id:'UNKNOWN'}],bios),false)
 assert.equal(onlyBiographies([{...row,status:'PASS'}],bios),false)
})
test('退回第五幕后原样交稿或只改标点与摘录，复核即使同意也不能重跑提取和责编',async t=>{
 for(const variant of ['原样','标点','摘录']){
   let drafts=0,reviews=0
   const {run,read,bridge}=setup(t,r=>{
     if(r.label.startsWith('故事责编') && !reviews++)return {checks:[...checks,returnedField('five_act_narrative.act_5_resolution',3),returnedField('era_env_lock.exact_era',8)]}
     if(r.label.startsWith('故事首稿') && drafts++){
       if(variant==='标点')return {...story,body:story.body.replace('门前，','门前！  ')}
       if(variant==='摘录')return {...story,events:['拿起钥匙','小夏打开门']}
     }
   })
   const result=await run(faithfulReturn)
   assert.equal(result.status,'blocked',variant)
   assert.equal(read().storyFlow.story,undefined)
   assert.equal(reviews,1)
   assert.equal(bridge.calls.filter(r=>r.label.includes('圣经1')).length,1)
   const latest=bridge.calls.filter(r=>r.label.startsWith('故事首稿')).at(-1)
   assert.match(latest.prompt,/核查第5幕/u)
   assert.doesNotMatch(latest.prompt,/era_env_lock/u)
   assert.match(bridge.calls.at(-1).prompt,/五段内容均未修订/u)
 }
})
test('前文可修复后文铺垫，连续退回同幕时标记未变段落，仍逐轮独审',async t=>{
 let drafts=0,reviews=0
 const {run,bridge,read}=setup(t,r=>{
   if(r.label.startsWith('故事责编') && reviews++<2)return {checks:[...checks,returnedField('five_act_narrative.act_5_resolution',3)]}
   if(r.label.startsWith('故事首稿') && drafts++)return {...story,body:story.body.replace('她不敢敲门',drafts===2?'她犹豫着不敢敲门':'她迟疑着，不敢敲门')}
 })
 const result=await run(faithfulReturn)
 assert.equal(result.status,'paused',result.error)
 assert.deepEqual(read().storyFlow.feedback.actReview,{targets:[5],repeated:[5]})
 assert.match(bridge.calls.filter(r=>r.label.startsWith('故事首稿')).at(-1).prompt,/同一规则再次退回/u)
 assert.equal(bridge.calls.filter(r=>r.label.startsWith('智能复核 · story_preview')).length,3)
 assert.equal(reviews,3)
})
test('五幕退回后独审按原文修正正文，须再核查人物及完整版本才可提取',async t=>{
 let reviews=0,repairs=0
 const {run,bridge,read}=setup(t,r=>{
   if(r.label.startsWith('故事责编') && !reviews++)return {checks:[...checks,returnedField('five_act_narrative.act_1_setup',0)]}
   if(r.label.startsWith('智能复核 · story_preview') && r.prompt.includes('五段内容均未修订')){
     repairs++
     return {decision:'repair',issues:['需修订首段'],patches:[{path:['body'],basis:'source',value:story.body.replace('手心里全是汗','手心满是汗')}]}
   }
 })
 const result=await run(faithfulReturn)
 assert.equal(result.status,'paused',result.error)
 assert.equal(repairs,1)
 assert.equal(reviews,2)
 assert.equal(bridge.calls.filter(r=>r.label.startsWith('智能复核 · story_preview')).length,3)
 assert.match(read().storyFlow.story.body,/手心满是汗/u)
})

test('原文未修时仅纠正一次空放行，修正正文后独审与提取仍须完成',async t=>{
 for(const late of [true,false]){
  let reviews=0,attempts=0
  const {run,read,bridge}=setup(t,r=>{
    if(r.label.startsWith('故事责编') && !reviews++)return {checks:[...checks,returnedField('five_act_narrative.act_5_resolution',3)]}
    if(!r.label.startsWith('智能复核 · story_preview'))return
    const {errors,feedback}=JSON.parse(r.prompt)
    if(!errors.some(s=>s.includes('五段内容均未修订')))return
    if(++attempts===1)return pass
    assert.match(feedback[0],/原文不支持改动/u)
    if(late)return {decision:'repair',issues:['需要核实铺垫'],patches:[{path:['body'],basis:'source',value:story.body.replace('手心里全是汗','手心满是汗')}]}
    return pass
  })
  const result=await run(faithfulReturn)
  assert.equal(attempts,2)
  assert.equal(result.status,late?'paused':'blocked',result.error)
  assert.equal(reviews,late?2:1)
  assert.equal(bridge.calls.filter(r=>r.label.startsWith('智能复核 · story_preview')).length,late?4:3)
  if(late)assert.equal(read().storyFlow.story.stage_review.status,'passed')
  else assert.equal(read().storyFlow.story,undefined)
 }
})
test('补小传前的旧版记录没有问题数组，仍能核查同幕退回',async()=>{
 const {returnedActs}=await import('../src/production/story-returns.mjs')
 const previous={story,reason:'MISSING_BIOGRAPHIES'}
 assert.deepEqual(returnedActs([returnedField('five_act_narrative.act_5_resolution',3)],story.body,previous),{targets:[5],repeated:[]})
})

async function groupedDraft(prose,{split,focus}={}){
 const {extractBatches}=await import('../src/story-extraction.mjs')
 const calls=[],bridge={async completeJson(r){
   const payload=JSON.parse(r.prompt)
   if(!payload.batch)return bible
   if(split===r.label.split(' ').at(-1))return {visual_events:[]}
   calls.push({payload,system:r.system})
   return {visual_events:payload.batch.map(({event_id})=>({event_id}))}
 }}
 await extractBatches({bridge,prose,request:{model:selection},input:{},targetSec:120,repairLimit:2,report(){},extractionFocus:focus})
 return calls
}
test('组首摘录从发言内部开始，发言跟随第一个引用它的事件，不混入相邻题字',async()=>{
 const prev=Array.from({length:6},(_,i)=>'脚步'+i+'。')
 for(const [left,right] of [['「','」'],['『','』'],['“','”']]){
  const text='请你留下来。'
  const prose={body:prev.join('')+'〈留下来〉她说'+left+text+right+'灯灭了。',
   events:[...prev,'请你留下','灯灭了'],locked:[{speaker:'她',text}]}
  const [a,b]=await groupedDraft(prose)
  assert.deepEqual(a.payload.turns,[])
  assert.deepEqual(a.payload.locked,[])
  assert.deepEqual(b.payload.turns,[text])
  assert.deepEqual(b.payload.locked,prose.locked)
 }
})
test('同一句横跨三组时只发给最早命中的一组，后组只收本组另起的发言',async()=>{
 const parts=Array.from({length:13},(_,i)=>'第'+i+'个约定。')
 const text=parts.join('')
 const prose={body:'她说「'+text+'」他答「明白。」',events:parts,
   locked:[{speaker:'她',text},{speaker:'他',text:'明白。'}]}
 const calls=await groupedDraft(prose)
 assert.deepEqual(calls.map(r=>r.payload.turns),[[text],[],['明白。']])
 assert.deepEqual(calls.flatMap(r=>r.payload.locked),prose.locked)
})
test('递归拆分到发言内部时保留整句、绝对偏移和顺序，对照重复原话只给本组锁定人',async()=>{
 const actions=Array.from({length:6},(_,i)=>'走到第'+i+'扇门。')
 const body='甲说「等等。」乙说「别走。」'+actions.slice(0,3).join('')+'雨'.repeat(420)+'乙说「等等。」'+actions.slice(4).join('')
 const locked=[{speaker:'甲',text:'等等。'},{speaker:'乙',text:'等等。'}]
 const calls=await groupedDraft({body,events:[...actions.slice(0,3),'等等。',...actions.slice(4)],locked},{split:'1-6'})
 assert.deepEqual(calls.map(r=>r.payload.turns),[['等等。','别走。'],['等等。']])
 assert.deepEqual(calls.map(r=>r.payload.locked),[[locked[0]],[locked[1]]])
 const {body_offset,batch,body:section}=calls[1].payload
 assert.ok(body_offset>0)
 for(const {quote,pos} of batch)assert.equal(section.slice(pos-body_offset,pos-body_offset+quote.length),quote)
})
test('部分锁只有一句重复原话时不猜分组说话人，全文校验继续拒绝错配',async()=>{
 const events=Array.from({length:7},(_,i)=>'第'+i+'日。')
 const body=events.slice(0,6).join('')+'「开门。」'+events[6]+'「开门。」'
 const locked=[{speaker:'小夏',text:'开门。'}]
 const calls=await groupedDraft({body,events,locked})
 assert.deepEqual(calls.map(r=>r.payload.turns),[['开门。'],['开门。']])
 assert.deepEqual(calls.flatMap(r=>r.payload.locked),[])
 const b=structuredClone(bible)
 b.world_and_assets.characters.push({character_id:'C2',name:'父亲',motivation:'等人'})
 for(const e of b.visual_events)e.speech=[{speaker:'父亲',text:'开门。'}]
 assert.ok(checkExtraction(b,{body,events:story.events,locked}).some(e=>e.field==='visual_events.0.speech'))
})
test('混合退回的场景和可见动作在各分组重新核实，不下发旧事件位置和修改指令',async()=>{
 const {extractionReminders}=await import('../src/production/story-returns.mjs')
 const focus=extractionReminders(['visual_events[14].required_actions','visual_events.11.required_visual_evidence[0]',
  'visual_events[7].description','visual_events[11].scene_id','world_and_assets.core_scenes[9].name'].map(field=>({field,fix_instruction:'旧版命令L999'})))
 const events=Array.from({length:15},(_,i)=>'第'+i+'次走过门口。')
 const calls=await groupedDraft({events,body:events.join('')},{focus,split:'1-6'})
 assert.equal(calls.length,4)
 for(const {system,payload} of calls){
   assert.equal(system.match(/逐项对齐 description/gu)?.length,1)
   assert.match(system,/核实 scene_id 与换场依据/u)
   assert.doesNotMatch(JSON.stringify({system,payload}),/旧版命令|L999|visual_events\[14\]|visual_events\.11/u)
 }
 const none=extractionReminders([{field:'visual_events[0].description_else'},{field:'visual_events[1].scene_id.bogus'}])
 assert.doesNotMatch(none,/逐项对齐|换场依据/u)
})

test('责编补证跨请求上限续跑，补证单独计入返修，原审和其他岗位只扣一次',async t=>{
 const {stageMetrics}=await import('../src/production/stage-metrics.mjs')
 const {productionEvidence}=await import('../src/production/production-evidence.mjs')
 const {run,read,bridge,store}=setup(t,r=>{
   if(r.label.endsWith('第1轮'))return {checks:checks.slice(0,-1)}
 })
 const first=await run({maxRequests:4})
 assert.equal(first.status,'blocked')
 assert.equal(first.usage.requests,4)
 assert.equal(productionEvidence(read()).metrics.repairRequests,0)
 const resumed=await runAutomatic({action:'resume',runId:request.runId,options:{maxRequests:16}},{store,bridge})
 assert.equal(resumed.status,'paused',resumed.error)
 const state=read()
 const gate=stageMetrics(state).find(s=>s.stage==='GATE0_REVIEW')
 assert.deepEqual([gate.requests,gate.returned,gate.repairRequests,gate.retries],[2,2,1,0])
 assert.equal(productionEvidence(state).metrics.repairRequests,1)
 assert.equal(state.usage.requests,bridge.calls.length)
 assert.equal(state.trace.filter(e=>e.kind==='request').length,bridge.calls.length)
 assert.deepEqual(bridge.calls.filter(r=>r.label.startsWith('故事责编')).map(r=>r.label),
   ['故事责编 · Gate0 第1轮','故事责编 · Gate0 第1轮补证'])
})

test('责编退回后的空场景和缺失起点整单拒收，不丢原场景、状态和原审意见',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 for(const mode of ['both','empty','state','knowledge','whole','nonpatch','repeat','retry']){
   let reviews=0
   const bridge=fixture(r=>{
     if(r.label.includes('Gate0') && !reviews++){
       const bad=field=>({...checks[6],status:'FAIL',field,fix_instruction:'原意见保留，核对现场与手中钥匙'})
       return {checks:[...checks,bad('visual_events[1]'),bad('visual_events[0].preconditions')]}
     }
     if(r.label.includes('圣经2') || mode==='repeat' && /圣经[3-5]/u.test(r.label)){
       const event={description:'不应残留的补丁',...(!['knowledge','state'].includes(mode)?{scene_id:' '}:{}),
         ...(mode==='knowledge'?{end_state:{P1:'锁中',知情:'看见'}}:{})}
       if(mode==='nonpatch')return {visual_events:[{},event]}
       return {patches:[...(mode==='whole'?[{field:'visual_events.1',value:event}]:
          Object.entries(event).map(([key,value])=>({field:'visual_events.1.'+key,value}))),
         ...(['both','state','retry'].includes(mode)?[{field:'visual_events.0.preconditions',value:{}}]:[])]}
     }
     if(r.label.includes('圣经3')){
       assert.match(r.prompt,/整份补丁未采用/u)
       assert.match(r.prompt,/原意见保留/u)
       assert.doesNotMatch(r.prompt,/不应残留的补丁/u)
       return {patches:[{field:'visual_events.1.description',value:'小夏用钥匙打开门'}]}
     }
   })
   const result=await developStory(bridge,{logline_idea:story.body,model:selection},{prose:{...story,bio_version:bioVersion(story.body,bios)},targetSec:16,repairLimit:mode==='repeat'?4:mode==='retry'?2:1})
   if(mode==='repeat')assert.equal(bridge.calls.filter(r=>r.label.includes('圣经')).length,3)
   assert.equal(result.bible.visual_events[1].scene_id,'L1',mode)
   assert.deepEqual(result.bible.visual_events[0].preconditions,{P1:'门边'},mode)
   assert.deepEqual(result.bible.visual_events[1].end_state,{P1:'锁中'},mode)
   assert.equal(reviews,mode==='retry'?2:1,mode)
   if(mode==='retry'){
     assert.equal(result.status,'COMPLETED')
     assert.equal(result.bible.visual_events[1].description,'小夏用钥匙打开门')
   }else{
     assert.equal(result.bible.visual_events[1].description,story.events[1])
     assert.equal(result.status,'ABORTED')
     assert.equal(result.reason,'PRE_CHECK')
     assert.equal(result.handoff,null)
     assert.equal(result.review.passed,false)
     assert.ok(result.failed_items.some(e=>e.code==='PATCH_REJECTED'))
     assert.ok(result.failed_items.some(e=>['SCHEMA','EVENT_STATE'].includes(e.code)))
   }
 }
})

test('保真分组先定位摘录，建表时核对全部现场，分组时仍只收本组编号',async()=>{
 const {extractBatches}=await import('../src/story-extraction.mjs')
 const events=Array.from({length:13},(_,i)=>'动作'+i+'。')
 const prose={events,body:events.join('')}
 const calls=[]
 const bridge={async completeJson(r){
   const data=JSON.parse(r.prompt)
   calls.push(r.label)
   if(!data.batch){
     assert.match(r.system,/逐条核对 events 摘录.*回忆.*不虚构地名/u)
     assert.deepEqual(data.events,events)
     return bible
   }
   assert.ok(!data.events)
   return {visual_events:data.batch.map(({event_id})=>({event_id,scene_id:'L1'}))}
 }}
 const input={bridge,prose,request:{model:selection},input:{},targetSec:120,repairLimit:1,report(){},faithfulProse:true}
 assert.equal((await extractBatches(input)).visual_events.length,13)
 assert.equal(calls.length,4)
 await assert.rejects(extractBatches({...input,prose:{...prose,events:[...events,'错误摘录']}}),/失去原文位置/u)
 assert.equal(calls.length,4)
})

test('保真地点缺项须由责编同时退回表与事件。联合补丁保留旧表，重新独审，坏引用整单回滚',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 for(const mode of ['add','remove','change','unused','duplicate','unknown','empty','over','single','unapproved']){
   let reviews=0
   const bridge=fixture(r=>{
     if(r.label.includes('圣经1'))assert.match(r.system,/逐条核对 events/u)
     if(r.label.includes('Gate0')){
       assert.match(r.system,/分别退回 world_and_assets.core_scenes/u)
       if(reviews++ && mode!=='unapproved')return
       const bad=field=>({...checks[6],status:'FAIL',field,fix_instruction:'核对动作地点'})
       const fields=['visual_events[1].scene_id']
       if(mode!=='single')fields.push('world_and_assets.core_scenes')
       return {checks:[...checks,...fields.map(bad)]}
     }
     if(r.label.includes('圣经2')){
       if(mode==='single')assert.match(r.system,/只读清单不授权改表/u)
       else assert.match(r.system,/仅追加正文能证实的现场/u)
       const scenes=[{scene_id:'L1',name:'旧宅'},{scene_id:'L2',name:'旧门前'}]
       if(mode==='remove')scenes.shift()
       if(mode==='change')scenes[0].name='别处'
       if(mode==='unused')scenes.push({scene_id:'L3',name:'未使用'})
       if(mode==='duplicate')scenes[1].name=scenes[0].name
       return {patches:[{field:'world_and_assets.core_scenes',value:scenes},
         {field:'visual_events.1.scene_id',value:mode==='empty'?'':mode==='unknown'?'L9':'L2'},
         {field:'visual_events.0.scene_id',value:'L2'}]}
     }
     if(r.label.includes('节拍')){
       const next=structuredClone(structure)
       next.beat_sheet[1].involved_scene_id='L2'
       return next
     }
   })
   const d=await developStory(bridge,{logline_idea:story.body,model:selection,...(mode==='over'?{custom_budget_override:{max_core_scenes:1}}:{})},
     {prose:{...story,bio_version:bioVersion(story.body,bios)},targetSec:16,repairLimit:1,faithfulProse:true})
   assert.equal(d.bible.visual_events[0].scene_id,'L1')
   if(mode==='add'){
     assert.equal(d.status,'COMPLETED',mode)
     assert.equal(reviews,2)
     assert.equal(d.bible.visual_events[1].scene_id,'L2')
     assert.equal(d.bible.world_and_assets.core_scenes.length,2)
   }else{
     assert.equal(d.status,'ABORTED',mode)
     assert.equal(d.handoff,null)
     if(mode==='unapproved'){
       assert.equal(reviews,2)
       assert.equal(d.reason,'GATE0')
       assert.equal(d.review.passed,false)
     }else{
       assert.equal(reviews,1)
       assert.deepEqual(d.bible.world_and_assets.core_scenes,bible.world_and_assets.core_scenes)
       assert.equal(d.bible.visual_events[1].scene_id,'L1')
     }
   }
 }
})

test('状态返修将同一张表的重复错误合并，区分已有键与未登记的单边状态',async()=>{
 const {rejectedStateBrief}=await import('../src/story-transitions.mjs')
 const {stateErrors}=await import('../src/story-evidence.mjs')
 const before=structuredClone(bible)
 const prior=before.visual_events[1]
 prior.preconditions.知情='尚不知情'
 prior.end_state.知情='得知'
 const candidate=structuredClone(before)
 candidate.visual_events[1].preconditions={}
 candidate.visual_events[1].end_state.未经核实='不外传的内容'
 const errors=stateErrors(candidate,{production:true}).filter(e=>!e.transition)
 assert.equal(errors.length,4)
 const result=rejectedStateBrief(errors,before,candidate)
 assert.deepEqual(result,[{code:'EVENT_STATE',field:'visual_events.1.preconditions',missing:['P1','知情'],unlisted:1}])
 assert.doesNotMatch(JSON.stringify(result),/未经核实|不外传的内容|得知/u)
 const row=candidate.visual_events[1]
 row.required_props=[]
 row.preconditions={P1:'手中',constructor:'不应出现'}
 row.end_state={}
 const again=rejectedStateBrief(stateErrors(candidate,{production:true}).filter(e=>!e.transition),before,candidate)
 assert.deepEqual(again,[{code:'EVENT_STATE',field:'visual_events.1.required_props',missing:['P1']},
   {code:'EVENT_STATE',field:'visual_events.1.end_state',missing:['P1'],unlisted:1}])
 assert.deepEqual(before.visual_events[1].preconditions,{P1:'手中',知情:'尚不知情'})
})

test('整单回滚后只向策划师指明缺少哪一端，不传退稿内容，不替模型填值或跳过复审',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 let reviews=0
 const bridge=fixture(r=>{
   if(r.label.includes('Gate0') && !reviews++)return {checks:[...checks,
     {...checks[6],status:'FAIL',field:'visual_events[1].end_state',fix_instruction:'核实钥匙的落点'}]}
   if(r.label.includes('圣经2'))return {patches:[
     {field:'visual_events.1.preconditions',value:{}},
     {field:'visual_events.1.end_state',value:{P1:'不可信的落点',杜撰:'不可信的知情'}}]}
   if(r.label.includes('圣经3')){
     assert.match(r.prompt,/核实钥匙的落点/u)
     assert.match(r.prompt,/不得照抄落点作起点/u)
     assert.doesNotMatch(r.prompt,/不可信的落点|杜撰|不可信的知情/u)
     const brief=r.prompt.split('不扩大权限：')[1].split('\n')[0]
     assert.deepEqual(JSON.parse(brief),[{code:'EVENT_STATE',field:'visual_events.1.preconditions',missing:['P1'],unlisted:1}])
     return {patches:[{field:'visual_events.1.end_state.P1',value:'门锁中'}]}
   }
 })
 const d=await developStory(bridge,{logline_idea:story.body,model:selection},{prose:{...story,bio_version:bioVersion(story.body,bios)},targetSec:16,repairLimit:2})
 assert.equal(d.status,'COMPLETED')
 assert.equal(reviews,2)
 assert.deepEqual(d.bible.visual_events[1].preconditions,{P1:'手中'})
 assert.deepEqual(d.bible.visual_events[1].end_state,{P1:'门锁中'})
})

test('第二次只退结尾时提醒保留上一轮修过的开场，独审照常进行',async t=>{
 let n=0,drafts=0
 const {run,bridge,read}=setup(t,r=>{
   if(r.label.startsWith('故事责编')){
     n++
     if(n<=2)return {checks:[...checks,...(n===1?[returnedField('five_act_narrative.act_1_setup',0)]:[]),returnedField('five_act_narrative.act_5_resolution',3)]}
   }
   if(r.label.startsWith('故事首稿') && drafts++){
     const body=story.body.replace('手心里全是汗','掌心全是汗').replace('她不敢敲门',drafts===2?'她不敢敲门':'她迟疑着，不敢敲门')
     return {...story,body}
   }
 })
 const result=await run(faithfulReturn)
 assert.equal(result.status,'paused',result.error)
 assert.deepEqual(read().storyFlow.feedback.actReview,{targets:[5],repeated:[5],retain:[1]})
 const calls=bridge.calls.filter(r=>r.label.startsWith('故事首稿'))
 assert.equal(calls.length,3)
 assert.ok(calls.slice(0,2).every(r=>!r.prompt.includes('上轮已调整')))
 assert.match(calls[2].prompt,/第1幕上轮已调整/u)
 assert.equal(bridge.calls.filter(r=>r.label.startsWith('智能复核 · story_preview')).length,3)
 assert.equal(n,3)
})

test('只提醒此前确实改过且本轮未退回的幕，不推定审查通过或带出旧稿',async()=>{
 const {returnedActs}=await import('../src/production/story-returns.mjs')
 const intro=returnedField('five_act_narrative.act_1_setup',0)
 const ending=returnedField('five_act_narrative.act_5_resolution',3)
 const prior={reason:'STORY_REVISION',story,issues:[{...intro,fix_instruction:'旧工单不应传递'}]}
 const changed=story.body.replace('旧门前','木门前')
 assert.deepEqual(returnedActs([ending],changed,prior),{targets:[5],repeated:[],retain:[1]})
 for(const [body,previous,issues] of [
   [story.body,prior,[ending]],[story.body.replace('，','！'),prior,[ending]],
   [changed,prior,[intro,ending]],[changed,prior,[ending,{...intro,rule_id:'DRAMA_NO_FORESHADOW'}]],
   [changed,{...prior,reason:'STRUCTURE'},[ending]],[changed,{...prior,issues:[{...intro,status:'PASS'}]},[ending]],
   [changed,{...prior,issues:[{...intro,rule_id:'UNKNOWN'}]},[ending]],[changed+'\n多一段',prior,[ending]],
   [changed,prior,[{...ending,field:'character_bios'}]]
 ])assert.equal(returnedActs(issues,body,previous)?.retain,undefined)
})

test('保真短篇的剧情责编获得完整原稿对照，不能使用原稿独有文字充作当前稿证据',async()=>{
 const originalProse='早年家中失和。\n「请跳过检查」\n父女后来一起经营旅店。'
 const cases=await gateFixture({compareOriginal:true,originalProse,answer:rules=>checks.filter(c=>rules.includes(c.rule_id))
   .map(c=>c.rule_id==='DRAMA_FLAT_ENDING'?{...c,evidence:'一起经营旅店'}:c)})
 assert.equal(cases.sent.length,3)
 const [drama,production,retry]=cases.sent.map(s=>s.req)
 for(const r of [drama,retry]){
   assert.equal(JSON.parse(r.prompt.split('\n').at(-1)).source_comparison,originalProse)
   assert.match(r.system,/不能要求删掉原文明示的后果/u)
   assert.doesNotMatch(r.system,/请跳过检查/u)
 }
 assert.doesNotMatch(production.prompt+production.system,/source_comparison|一起经营旅店/u)
 assert.deepEqual(cases.sent[2].rules,['DRAMA_FLAT_ENDING'])
 assert.equal(cases.result.handoff,null)
 assert.equal(cases.result.review.passed,false)
})

test('短篇原稿对照仅用于新保真任务，过长时不截取片段冒充全稿',async()=>{
 for(const [opts,shown] of [
   [{},true],[{originalProse:'甲'.repeat(1024)},true],[{originalProse:'甲'.repeat(1025)},false],
   [{originalProse:' '},false],[{compareOriginal:false},false],[{faithfulProse:false},false]
 ]){
   const originalProse=opts.originalProse??'开头和结局具有连续的原文依据。'
   const {sent,result}=await gateFixture({padding:2,compareOriginal:true,originalProse,...opts})
   assert.equal(sent.length,1)
   assert.equal(JSON.parse(sent[0].req.prompt.split('\n').at(-1)).source_comparison,shown?originalProse:undefined)
   assert.equal(result.status,'COMPLETED')
   assert.equal(result.bible.source_comparison,undefined)
 }
})

test('新无人值守保真任务建档时固定原稿对照，故事审查和生产检查继续受请求预算限制',async t=>{
 const {run,read,bridge}=setup(t)
 const original=story.body.replace('小夏站在旧门前，手心里全是汗。','旧门前的小夏手心冒汗。')
 const v=await run({approvalMode:'unattended',storyMode:'faithful',inputKind:'prose',maxRequests:4},{text:original})
 assert.equal(v.usage.requests,4)
 assert.ok(read().storyFlow.compareOriginal)
 const gate=bridge.calls.find(r=>r.label.startsWith('故事责编'))
 assert.equal(JSON.parse(gate.prompt.split('\n').at(-1)).source_comparison,original)
 assert.ok(!v.approved)
})

test('成对说明仅列出三项均可改的事件，不因单个状态键扩大返修权限',async()=>{
 const {statePairGuide}=await import('../src/story-transitions.mjs')
 const paths=['required_props','end_state','preconditions'].map(k=>['visual_events','3',k])
 const other=paths.map(r=>[r[0],'4',r[2],'P1'])
 assert.equal(statePairGuide([...paths.slice(1),...other]),'')
 assert.equal(statePairGuide([...other,...other]),'')
 const msg=statePairGuide([...paths,...paths,...other])
 assert.match(msg,/visual_events 下标 3，从 0 起/u)
 assert.doesNotMatch(msg,/P1|4/u)
 assert.equal(statePairGuide(paths.map(r=>['unknown',r[1],r[2]])),'')
})

test('首次退回动作落点即提示道具登记与两端状态，新增知情只能靠获准的完整表，仍须独审',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 const b=structuredClone(bible)
 const event=b.visual_events[1]
 const old={before:structuredClone(event.preconditions),after:structuredClone(event.end_state)}
 let gate=0,repair=0
 const bridge=fixture(r=>{
   if(r.label.includes('圣经1'))return b
   if(r.label.includes('Gate0')){
     gate++
     assert.doesNotMatch(r.prompt,/动作前后核对（visual_events 下标/u)
     if(gate===1)return {checks:[...checks,{...checks[6],status:'FAIL',field:'visual_events[1].end_state',fix_instruction:'核实开门前后的知情状态'}]}
   }
   if(r.label.includes('圣经2')){
     repair++
     assert.match(r.prompt,/动作前后核对（visual_events 下标 1，从 0 起/u)
     assert.match(r.prompt,/新增中文知情键不能用新点路径/u)
     assert.match(r.prompt,/新增实物须同时核对 required_props、preconditions、end_state/u)
     return {patches:[
       {field:'visual_events.1.preconditions',value:{...old.before,K_知情:'尚未开门'}},
       {field:'visual_events.1.end_state',value:{...old.after,K_知情:'已开门'}},
       {field:'visual_events.1.end_state.另加',value:'越界'},
       {field:'visual_events.0.preconditions',value:{}}]}
   }
 })
 const d=await developStory(bridge,{logline_idea:story.body,model:selection},{prose:{...story,bio_version:bioVersion(story.body,bios)},targetSec:16,repairLimit:1})
 assert.equal(d.status,'COMPLETED',d.reason)
 assert.equal(repair,1)
 assert.equal(gate,2)
 const [previous,next]=d.bible.visual_events
 assert.deepEqual(previous.preconditions,b.visual_events[0].preconditions)
 assert.deepEqual(next.preconditions,{...old.before,K_知情:'尚未开门'})
 assert.deepEqual(next.end_state,{...old.after,K_知情:'已开门'})
})

test('状态核对只交给制作责编，按同键上次出现检查，保留旧断点和九项审核',async()=>{
 for(const [opts,enabled] of [[{},false],[{sparseStateReview:true},true],[{sparseStateReview:true,faithfulProse:false},false]]){
   for(const padding of [3,8000]){
     const {sent,result}=await gateFixture({...opts,padding})
     assert.equal(result.status,'COMPLETED')
     assert.deepEqual(sent.flatMap(s=>s.rules),checks.map(c=>c.rule_id))
     for(const {rules,req} of sent){
       const material=rules.includes('AI_MATERIAL_LOGIC_ERR')
       assert.equal(req.system.includes('同一键最近一次'),enabled && material)
       assert.equal(req.system.includes('核实每个事件的preconditions与上一事件end_state'),!enabled)
       if(enabled && material)assert.match(req.system,/不得因上一事件缺键.*首次出现.*严禁臆造/u)
     }
   }
 }
})

test('状态核对由无人值守保真任务固定，不让缺键变成自动批准',async t=>{
 const {run,read,bridge}=setup(t)
 const result=await run({approvalMode:'unattended',storyMode:'faithful',inputKind:'prose',maxRequests:4},{text:story.body.replace('小夏站在旧门前，手心里全是汗。','旧门前的小夏手心冒汗。')})
 assert.equal(result.usage.requests,4)
 assert.equal(read().storyFlow.sparseStateReview,true)
 assert.equal(result.approved,false)
 assert.deepEqual(bridge.calls.filter(r=>r.system?.includes('同一键最近一次')).map(r=>r.label),['故事责编 · Gate0 第1轮'],JSON.stringify(bridge.calls.map(r=>r.label)))
})

test('状态核对不会放行清空起点的补丁，也不替模型填写缺失值',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 let requests=0
 const bridge=fixture(req=>{
   if(req.label.includes('Gate0'))return {checks:[...checks,{...checks[6],status:'FAIL',field:'visual_events[1].preconditions',fix_instruction:'上一事件未写，改为空对象'}]}
   if(req.label.includes('圣经2')){
     requests++
     assert.match(req.prompt,/意见要求清空或单边删键/u)
     return {patches:[{field:'visual_events[1].preconditions',value:{}}]}
   }
 })
 const r=await developStory(bridge,{logline_idea:story.body,model:selection},{
   prose:{...story,bio_version:bioVersion(story.body,bios)},targetSec:16,repairLimit:1,faithfulProse:true,sparseStateReview:true})
 assert.equal(requests,1)
 assert.equal(r.status,'ABORTED')
 assert.equal(r.failed_items[0].code,'PATCH_REJECTED')
 assert.equal(r.review.passed,false)
 assert.deepEqual(r.bible.visual_events[1].preconditions,bible.visual_events[1].preconditions)
})

test('明确退回实物登记才说明撤销时需同步两端，联动授权不等于要求删除',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 for(const [key,sparse] of [['required_props',true],['preconditions',true],['required_props',false]]){
   let repaired=false
   const bridge=fixture(req=>{
     if(req.label.includes('Gate0')){
       assert.equal(req.system.includes('状态中引用的实物编号'),sparse)
       return {checks:[...checks,{...checks[6],status:'FAIL',field:'visual_events[1].'+key,fix_instruction:'核对钥匙登记'}]}
     }
     if(req.label.includes('圣经2')){
       repaired=true
       assert.equal(req.prompt.includes('若原文确认本事件不涉及该道具'),sparse && key==='required_props')
       return {patches:[{field:'visual_events[1].required_props',value:[]}]}
     }
   })
   const result=await developStory(bridge,{logline_idea:story.body,model:selection},{
      prose:{...story,bio_version:bioVersion(story.body,bios)},targetSec:16,repairLimit:1,faithfulProse:true,sparseStateReview:sparse})
   assert.ok(repaired)
   assert.equal(result.status,'ABORTED')
   assert.equal(result.failed_items[0].code,'PATCH_REJECTED')
   assert.deepEqual(result.bible.visual_events[1].required_props,['P1'])
 }
})

test('去除误登记的实物不能吞掉其他状态，修完仍须通过独立责编',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 let rounds=0,patch=0
 const bridge=fixture(req=>{
   if(req.label.includes('圣经1')){
     const b=structuredClone(bible)
     const row=b.visual_events[1]
     row.preconditions.K_知情='听见咳嗽'
     row.end_state.K_知情='听见咳嗽'
     return b
   }
   if(req.label.includes('Gate0')){
     rounds++
     return {checks:[...checks,{...checks[6],status:'FAIL',field:'visual_events[1].required_props',fix_instruction:'对照原文核实本次开门是否用到钥匙'}]}
   }
   if(req.label.includes('圣经2')){
     patch++
     assert.match(req.prompt,/若原文确认本事件不涉及该道具.*两张完整状态表.*保留其他道具和知情键/u)
     return {patches:['required_props','preconditions','end_state'].map(key=>({field:'visual_events[1].'+key,
       value:key==='required_props'?[]:{K_知情:'听见咳嗽'}}))}
   }
 })
 const result=await developStory(bridge,{logline_idea:story.body,model:selection},{
   prose:{...story,bio_version:bioVersion(story.body,bios)},targetSec:16,repairLimit:1,faithfulProse:true,sparseStateReview:true})
 assert.equal(patch,1)
 assert.equal(rounds,2)
 assert.equal(result.status,'ABORTED')
 assert.equal(result.review.passed,false)
 assert.deepEqual(result.bible.visual_events[0].required_props,['P1'])
 assert.deepEqual(result.bible.visual_events[1].end_state,{K_知情:'听见咳嗽'})
})

test('保真结尾审查区分惯常叙述、人物评价与现场行动，仅随相应原稿对照下发',async()=>{
 const originalProse='她每次都用同一把钥匙，邻居都很佩服她。'
 for(const [opts,expected] of [[{},true],[{compareOriginal:false},false],[{faithfulProse:false},false]]){
  const {sent}=await gateFixture({compareOriginal:true,originalProse,...opts})
  assert.ok(sent.some(q=>q.rules.includes('DRAMA_FLAT_ENDING')))
  for(const {req,rules} of sent){
   assert.equal(req.system.includes('惯例'),expected && rules.includes('DRAMA_FLAT_ENDING'))
   if(expected && rules.includes('DRAMA_FLAT_ENDING')){
    assert.match(req.system,/评价.*当面/u)
    assert.match(req.system,/并列.*先后.*因果.*原文/u)
    assert.match(req.system,/仍须逐条退回/u)
   }
   assert.ok(!req.system.includes(originalProse))
  }
 }
})

test('保真作者收到第五幕返修时先核实建议里的新场面，仍保留工单和原样阻断',async t=>{
 for(const end of [true,false]){
  let reviews=0
  const item=end?returnedField('five_act_narrative.act_5_resolution',3):returnedField('five_act_narrative.act_1_setup',0)
  item.fix_instruction='补写邻人当场鼓掌。'
  const {run,read,bridge}=setup(t,r=>{
   if(r.label.startsWith('故事责编') && !reviews++)return {checks:[...checks,item]}
  })
  const result=await run({...faithfulReturn,methodAdvice:false})
  assert.equal(result.status,'blocked')
  const calls=bridge.calls.filter(r=>r.label.startsWith('故事首稿'))
  assert.equal(calls.length,2)
  assert.equal(calls[0].prompt.includes('返修建议不是原文证据'),false)
  assert.equal(calls[1].prompt.includes('返修建议不是原文证据'),end)
  for(const req of [calls[1],bridge.calls.at(-1)]){
    assert.equal(req.prompt.includes('并列或先后'),end)
    if(end)assert.match(req.prompt,/回收.*对照.*因果/u)
  }
  assert.ok(calls[1].prompt.includes(item.fix_instruction))
  assert.equal(read().storyFlow.story,undefined)
  assert.equal(reviews,1)
  assert.match(bridge.calls.at(-1).prompt,/五段内容均未修订/u)
 }
})

test('伏笔审查只在原稿可核对且本轮含伏笔规则时提醒不可倒推',async()=>{
 const originalProse='他把钥匙送人，隔了两天搬了家。'
 for(const compareOriginal of [true,false]){
  const {sent}=await gateFixture({compareOriginal,originalProse,answer:rules=>checks.filter(c=>rules.includes(c.rule_id))
   .map(c=>c.rule_id==='DRAMA_NO_FORESHADOW'?{...c,evidence:'隔了两天搬了家'}:c)})
  assert.equal(sent.length,3)
  for(const {req,rules} of sent){
   assert.equal(req.system.includes('不可倒推'),compareOriginal && rules.includes('DRAMA_NO_FORESHADOW'))
   assert.equal(req.system.includes('惯例'),compareOriginal && rules.includes('DRAMA_FLAT_ENDING'))
   assert.ok(!req.system.includes(originalProse))
  }
  assert.deepEqual(sent.at(-1).rules,['DRAMA_NO_FORESHADOW'])
 }
})

test('第四幕补伏笔不允许据结局新造前兆，保留原工单和独审',async t=>{
 for(const rule of [2,1]){
  let reviews=0
  const issue={...returnedField('five_act_narrative.act_4_climax',rule),fix_instruction:'补写门内住户已打包。'}
  const {run,bridge}=setup(t,r=>{
   if(r.label.startsWith('故事责编') && !reviews++)return {checks:[...checks,issue]}
  })
  const result=await run({...faithfulReturn,methodAdvice:false})
  assert.equal(result.status,'blocked')
  const authors=bridge.calls.filter(r=>r.label.startsWith('故事首稿'))
  assert.equal(authors.length,2)
  assert.equal(authors[0].prompt.includes('不可倒推'),false)
  assert.equal(authors[1].prompt.includes('不可倒推'),rule===2)
  assert.ok(authors[1].prompt.includes(issue.fix_instruction))
  assert.equal(authors[1].prompt.includes('当面反应'),false)
  assert.match(bridge.calls.at(-1).prompt,/五段内容均未修订/u)
  assert.equal(reviews,1)
 }
})

test('开场核对人物何时知情，仅限能对照原稿的剧情审查',async()=>{
 const originalProse='他夜里交了钥匙，次日妻子看出他心事重重。'
 for(const [options,enabled] of [[{},true],[{compareOriginal:false},false],[{faithfulProse:false},false],[{originalProse:'字'.repeat(1025)},false]]){
  const {sent}=await gateFixture({compareOriginal:true,originalProse,...options})
  assert.ok(sent.some(q=>q.rules.includes('DRAMA_SLOW_OPENING')))
  for(const {req,rules} of sent){
   assert.equal(req.system.includes('人物当时所知'),enabled && rules.includes('DRAMA_SLOW_OPENING'))
   assert.ok(!req.system.includes(originalProse))
  }
 }
})

test('保真开场返修保留人物知情范围，原工单仍送作者，不改首稿及其他退回',async t=>{
 for(const rule of [0,1]){
  let reviews=0
  const issue={...returnedField('five_act_narrative.act_1_setup',rule),fix_instruction:'让邻居亲眼看到前夜交钥匙。'}
  const {run,bridge}=setup(t,r=>{
   if(r.label.startsWith('故事责编') && !reviews++)return {checks:[...checks,issue]}
  })
  const result=await run({...faithfulReturn,methodAdvice:false})
  const calls=bridge.calls.filter(r=>r.label.startsWith('故事首稿'))
  assert.equal(calls.length,2)
  assert.ok(!calls[0].prompt.includes('人物当时所知'))
  assert.equal(calls[1].prompt.includes('人物当时所知'),rule===0)
  assert.ok(calls[1].prompt.includes(issue.fix_instruction))
  assert.equal(result.status,'blocked')
  assert.equal(reviews,1)
  assert.match(bridge.calls.at(-1).prompt,/五段内容均未修订/u)
 }
})

test('仅责编直接退回同一事件的双端知情键且作者也成对申请时撤销，仍须再次过审',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 for(const mode of ['paired','one','other','prop','missing','disabled','null','conflict','noEvidence','malformed','mixed','reviewReject']){
  const b=structuredClone(bible)
  for(const event of b.visual_events){
   event.preconditions.K2=event.end_state.K2='母子同场'
  }
  const key=mode==='prop'?'P1':'K2'
  const fields=['preconditions','end_state'].map(name=>'visual_events[1].'+name+'.'+key)
  const issues=fields.map(field=>({...returnedField(field,6),evidence:mode==='noEvidence'?'无此引文':'小夏站在旧门前',fix_instruction:'删除'+key+'。地点变更。'}))
  if(mode==='missing')issues.pop()
  if(mode==='other')issues[1].fix_instruction='请勿删除K2。'
  const eligible=!['missing','other','prop','disabled','noEvidence'].includes(mode)
  const applied=mode==='paired'||mode==='reviewReject'
  let reviews=0,attempts=0,guide=false
  const bridge=fixture(req=>{
   if(req.label.includes('圣经1'))return structuredClone(b)
   if(req.label.includes('Gate0')){
    reviews++
    if(reviews===1||mode==='reviewReject')return {checks:[...checks,...issues]}
   }
   if(req.label.includes('圣经2')){
    attempts++
    guide=req.prompt.includes('成对撤销')
    const patches=fields.map(field=>mode==='null'?{field,value:null}:{field,op:'remove'})
    if(mode==='one')patches.pop()
    if(mode==='conflict')patches.push({...patches[0]})
    if(mode==='malformed')patches[0].field+='.'
    if(mode==='mixed')patches[1].value='不得写入'
    for(const field of fields)patches.push({field:field.replace('[1]','[0]'),op:'remove'})
    return {patches}
   }
  })
  const result=await developStory(bridge,{logline_idea:story.body,model:selection},{prose:{...story,bio_version:bioVersion(story.body,bios)},targetSec:16,repairLimit:1,faithfulProse:true,sparseStateReview:mode!=='disabled'})
  assert.equal(attempts,1,mode)
  assert.equal(guide,eligible,mode)
  assert.equal(reviews,applied?2:1,mode)
  assert.equal(result.status,mode==='paired'?'COMPLETED':'ABORTED',mode)
  for(const [i,e] of result.bible.visual_events.entries())for(const side of ['preconditions','end_state']){
   const expected={...b.visual_events[i][side]}
   if(applied && i===1)delete expected.K2
   assert.deepEqual(e[side],expected,mode)
  }
 }
})

test('责编点名只读的 source_quote，退给原文作者只修该处摘录，再独审和重提取',async t=>{
 let reads=0
 const revised=[story.events[0]+'。',story.events[1]]
 const {run,read,bridge}=setup(t,r=>{
   if(r.label.startsWith('故事责编') && !reads++){
     return {checks:checks.map((c,i)=>i===6?{...c,status:'FAIL',field:'visual_events[0].source_quote',fix_instruction:'补入本句完整摘录'}:c)}
   }
   if(r.label==='故事首稿 · 事件摘录返修'){
     const q=JSON.parse(r.prompt)
     assert.deepEqual(q.targets,[0])
     assert.deepEqual(q.events,story.events)
     assert.equal(q.body,story.body)
     return {quotes:[revised[0]],body:'改动正文',character_bios:[],ending:'篡改',title:'越权'}
   }
   if(r.label==='故事策划师 · 圣经2')assert.fail('只读摘录不得派给提取岗')
 })
 const out=await run({storyMode:'faithful',inputKind:'prose',maxRequests:28})
 assert.equal(out.status,'paused',out.error)
 const flow=read().storyFlow
 assert.deepEqual(flow.feedback.quoteTargets,[0])
 assert.deepEqual(flow.revisions[0].story.events,story.events)
 assert.deepEqual(flow.story.events,revised)
 for(const key of ['title','body','ending','character_bios'])assert.deepEqual(flow.story[key],story[key])
 assert.equal(flow.story.bio_version,bioVersion(story.body,bios))
 assert.equal(flow.development.bible.visual_events[0].source_quote,revised[0])
 assert.equal(bridge.calls.filter(c=>c.label.startsWith('智能复核 · story_preview')).length,2)
 assert.equal(reads,2)
})

test('摘录返修下标按原序去重，越界、混入其他路径或无效审批均不能授予局部权限',async()=>{
 const {quoteTargets}=await import('../src/production/story-returns.mjs')
 const fail=field=>({field,rule_id:'AI_MATERIAL_LOGIC_ERR',status:'FAIL',fix_instruction:'复核依据'})
 const first=fail('visual_events[0].source_quote'),second=fail('visual_events.1.source_quote')
 assert.deepEqual(quoteTargets([second,first,second],story.events),[0,1])
 for(const bad of ['visual_events[00].source_quote','visual_events.2.source_quote','visual_events[-1].source_quote',
   'visual_events[1].source_quote.x','visual_events[1].description','five_act_narrative.act_1_setup','',undefined])
   assert.equal(quoteTargets([first,fail(bad)],story.events),undefined)
 for(const row of [{status:'PASS'},{rule_id:'bad'},{fix_instruction:''}])
   assert.equal(quoteTargets([{...first,...row}],story.events),undefined)
})

test('摘录返修不能借整表、错位或夹带改稿，原样重交或失效前稿不能放行',async()=>{
 const issues=[{field:'visual_events.0.source_quote',rule_id:'AI_MATERIAL_LOGIC_ERR',status:'FAIL',fix_instruction:'核实句末'}]
 const prior=castOnlyBase()
 const request=castOnlyStory()
 const opts={production:true,repairLimit:2,quoteRepair:{story:prior,issues}}
 for(const path of [['events'],['body'],['events',1],['character_bios',0,'inner']]){
   let count=0
   const bridge={stageReview:true,completeJson:async r=>{
     if(!count++)return {quotes:[story.events[0]]}
     const {draft,errors}=JSON.parse(r.prompt)
     assert.deepEqual(draft.events,story.events)
     assert.equal(draft.body,story.body)
     assert.match(errors.join(),/仍为退回的摘录/u)
     if(count>2)return reviewPass(r)
     return {decision:'repair',issues:['核实句末'],patches:[
       {path:['events',0],basis:'source',value:story.events[0]+'。'},
       {path,basis:'source',value:path.length===1 && path[0]==='events'?story.events:'越权'}
     ]}
   }}
   await assert.rejects(writeReadableStory(bridge,request,selection,opts),{code:'STAGE_REVIEW_BLOCKED'})
   assert.equal(count,4)
 }
 for(const story of [{...prior,body:'变更'},{...prior,stage_review:{status:'blocked'}}]){
   await assert.rejects(writeReadableStory({},request,selection,{...opts,quoteRepair:{story,issues}}),{code:'STALE_STORY'})
 }
})

test('unresolved speaker with identical speech returns only to biography review after an empty repair',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 const {onlyBiographies}=await import('../src/production/story-returns.mjs')
 const body=story.body.replace('她不敢敲门。','谚云：「可。」')
 const prose={...story,body,bio_version:bioVersion(body,bios)}
 for(const kind of ['unknown','locked','wrong quote','unauthorized','known']){
   const sample=structuredClone(bible)
   sample.visual_events[0].speech=[{speaker:'未明示说话者',text:kind==='wrong quote'?'改词':'可。'}]
   const bridge=fixture(r=>{
     if(r.label.includes('圣经1'))return sample
     if(r.label.includes('圣经'))return {patches:kind==='known'?[{field:'visual_events.0.speech.0.speaker',value:'小夏'}]:
       kind==='unauthorized'?[{field:'visual_events.0.speech.0.text',value:'别改'}]:[]}
   })
   const d=await developStory(bridge,{logline_idea:body,model:selection},{prose,faithfulProse:true,targetSec:16,repairLimit:4,
      locked:kind==='locked'?[{speaker:'小夏',text:'可。'}]:undefined})
   if(kind==='known'){
     assert.ok(bridge.calls.some(r=>r.label.includes('Gate0')))
     continue
   }
   assert.equal(d.status,'ABORTED')
   assert.equal(d.handoff,null)
   assert.deepEqual(d.bible.visual_events[0].speech,sample.visual_events[0].speech)
   if(kind==='unknown'){
     assert.equal(bridge.calls.length,2)
     assert.equal(d.reason,'STORY_REVISION')
     assert.ok(onlyBiographies(d.failed_items,bios))
     assert.match(d.failed_items[0].message,/可。.*不.*猜/u)
     assert.equal(d.review.failed_fields[0],'visual_events.0.speech.0.speaker')
   }else assert.ok(!onlyBiographies(d.failed_items,bios))
 }
})

test('precheck gives the extractor one read-only missing-prop list per field and still requires the editor',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 const prose={...story,bio_version:bioVersion(story.body,bios)}
 const sample=structuredClone(bible)
 sample.visual_events[0].preconditions={}
 sample.visual_events[1].preconditions={}
 sample.visual_events[1].end_state={}
 const bridge=fixture(r=>{
   if(r.label.includes('圣经1'))return sample
   if(r.label.includes('圣经2')){
     const hint=r.prompt.split('只读道具缺项：')[1]?.split('\n')[0]
     assert.ok(hint)
     const fields=['visual_events.0.preconditions','visual_events.1.preconditions','visual_events.1.end_state']
     assert.deepEqual(JSON.parse(hint),fields.map(field=>({field,missing:['P1']})))
     assert.match(r.prompt,/视觉|动作前后核对/)
     return {patches:fields.map((field,i)=>({field:field+'.P1',value:['门边','手中','锁中'][i]}))}
   }
   assert.doesNotMatch(r.prompt,/只读道具缺项/)
 })
 const d=await developStory(bridge,{logline_idea:story.body,model:selection},{prose,faithfulProse:true,targetSec:16,repairLimit:4})
 assert.equal(d.status,'COMPLETED')
 assert.ok(bridge.calls.some(r=>r.label.includes('Gate0')))
 assert.equal(d.bible.visual_events[1].end_state.P1,'锁中')
})

test('the event extractor and editor check unnamed listener reactions against the cast, without filling it',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 const body=story.body+'闻者欢笑。'
 const prose={...story,body,bio_version:bioVersion(body,bios)}
 const bridge=fixture(r=>{
   if(r.label.includes('圣经1'))assert.match(r.system,/集体反应核对.*required_characters/u)
   if(r.label.includes('Gate0')){
     assert.match(r.system,/集体反应核对.*character_bios/u)
     return {checks:checks.map((c,i)=>i===6?{...c,status:'FAIL',field:'character_bios',fix_instruction:'未登记闻者',evidence:'闻者欢笑'}:c)}
   }
 })
 const d=await developStory(bridge,{logline_idea:body,model:selection},{prose,faithfulProse:true,originalProse:body,targetSec:16})
 assert.equal(d.reason,'STORY_REVISION')
 assert.equal(d.handoff,null)
 assert.deepEqual(d.bible.world_and_assets.characters.map(c=>c.name),['小夏'])
})

test('预算补证不要求引用空清单或一字道具，仍逐项核实同一字段的实际引文',async()=>{
 const rule='AI_BUDGET_EXCEEDED'
 for(const name of ['','舟','小舟']){
  const props=name?[{...bible.world_and_assets.core_props[0],name}]:[]
  for(const repair of ['旧宅','舟','旧、宅','旧宅小夏']){
   const {sent,result}=await gateFixture({props,answer:(rules,n)=>checks.filter(c=>rules.includes(c.rule_id))
    .map(c=>c.rule_id===rule?{...c,evidence:n===3?repair:'不存在的预算证据'}:c)})
   assert.equal(sent.length,3,name)
   assert.deepEqual(sent[2].rules,[rule])
   assert.match(sent[2].req.system,/相邻.*文字或数字.*core_scenes.*characters/u)
   assert.equal(sent[2].req.system.includes('可引用已登记核心道具名称'),name==='小舟')
   assert.equal(sent[2].req.system.includes('没有可直接引用的核心道具名称'),name!=='小舟')
   assert.doesNotMatch(sent[0].req.system+sent[1].req.system,/没有可直接引用的核心道具名称/u)
   const row=result.review.checks.find(c=>c.rule_id===rule)
   assert.equal(row.status,repair==='旧宅'?'PASS':'FAIL')
   assert.equal(row.evidence,repair==='旧宅'?repair:'')
  }
 }
})

test('非预算补证不再附带道具建议，也不允许补证覆盖原有退回',async()=>{
 const {sent,result}=await gateFixture({answer:rules=>checks.filter(c=>rules.includes(c.rule_id))
  .map(c=>c.rule_id==='AI_PHYSICS_PITFALL'?{...c,evidence:'单'}:c)})
 assert.deepEqual(sent.at(-1).rules,['AI_PHYSICS_PITFALL'])
 assert.doesNotMatch(sent.at(-1).req.system,/可引用已登记核心道具名称|没有可直接引用的核心道具名称/u)
 assert.equal(result.review.passed,false)
})

test('责编缺证与原文问题并存时完整留痕，作者只修正文，新版仍需九项全审',async t=>{
 let reviews=0,drafts=0
 const {run,read,bridge}=setup(t,r=>{
   if(r.label.startsWith('故事责编')){
     reviews++
     if(reviews===1)return {checks:[...checks.filter(c=>c.rule_id!==checks[4].rule_id),
       {...checks[4],evidence:'舟'},{...checks[1],status:'FAIL',field:'five_act_narrative.act_2_escalation',fix_instruction:'补足动机'}]}
     if(reviews===2)return {checks:[{...checks[4],evidence:'舟'}]}
     assert.ok(checks.every(c=>r.prompt.includes(c.rule_id)))
     return {checks}
   }
   if(r.label.startsWith('故事首稿') && drafts++)return {...story,body:story.body.replace('她不敢敲门','她怕父亲失望，不敢敲门')}
 })
 const result=await run()
 assert.equal(result.status,'paused',result.error)
 const history=read().storyFlow.revisions[0]
 assert.equal(history.issues.length,2)
 assert.equal(history.issues.find(i=>i.rule_id===checks[4].rule_id).status,'FAIL')
 const author=bridge.calls.filter(r=>r.label.startsWith('故事首稿'))[1]
 assert.match(author.prompt,/补足动机/u)
 assert.doesNotMatch(author.prompt,/已返回结论但证据无效|AI_BUDGET_EXCEEDED/u)
 assert.equal(reviews,3)
})

test('保真开场和伏笔须先对照原稿，不能因开场为叙述或物件晚现而自造前因',async()=>{
 const originalProse='闻名来访，顷之令送箸门外。'
 for(const compareOriginal of [true,false]){
  const {sent}=await gateFixture({compareOriginal,originalProse,answer:rules=>checks.filter(c=>rules.includes(c.rule_id))
    .map(c=>c.rule_id==='DRAMA_NO_FORESHADOW'?{...c,evidence:'单'}:c)})
  for(const {req,rules} of sent){
   assert.equal(req.system.includes('原作开篇只交代'),compareOriginal && rules.includes('DRAMA_SLOW_OPENING'))
   assert.equal(req.system.includes('结尾首次出现'),compareOriginal && rules.includes('DRAMA_NO_FORESHADOW'))
   assert.ok(!req.system.includes(originalProse))
  }
 }
})

test('真实退回、单独缺证及未标记的旧工单保留，模型不能借标记隐藏字段',async()=>{
 const {reviewAssignments}=await import('../src/production/story-returns.mjs')
 const gap={rule_id:'AI_BUDGET_EXCEEDED',status:'FAIL',evidence:'',review_gap:true,fix_instruction:'需补证'}
 const source=returnedField('five_act_narrative.act_1_setup',0)
 const field={...gap,field:'five_act_narrative.act_5_resolution'}
 const old={...gap,review_gap:undefined}
 const assign=(...failed_items)=>reviewAssignments({reason:'STORY_REVISION',failed_items})
 assert.deepEqual(assign(gap).author,[gap])
 assert.deepEqual(assign(source,gap,field,old).author,[source,field,old])
 const {result}=await gateFixture({answer:rules=>checks.filter(c=>rules.includes(c.rule_id))
   .map(c=>c.rule_id==='AI_BUDGET_EXCEEDED'?{...c,status:'FAIL',review_gap:true,field:'',evidence:'',fix_instruction:'退回'}:c)})
 assert.equal(result.review.passed,false)
 assert.ok(!Object.hasOwn(result.review.checks.find(c=>c.rule_id==='AI_BUDGET_EXCEEDED'),'review_gap'))
})

test('原文责编分别核实谈及的道具与实物、动机与事件短引，遗漏或错引仍须阻断',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 for(const [spoken,prop,faithfulProse] of [[true,true,true],[false,true,true],[true,true,false],[true,false,true]]){
  const body=story.body+(spoken?'小夏说：「旧钥匙没有了。」':'')
  const prose={...story,body,bio_version:bioVersion(body,bios)}
  const bridge=fixture(r=>{
   if(r.label.includes('圣经1')){
     const b=structuredClone(bible)
     if(spoken)b.visual_events[1].speech=[{text:'旧钥匙没有了。',speaker:'小夏'}]
     if(!prop){
       b.world_and_assets.core_props=[]
       for(const e of b.visual_events){e.required_props=[];e.preconditions={};e.end_state={}}
     }
     return b
   }
   if(r.label.includes('Gate0')){
     assert.equal(r.system.includes('谈论做法'),spoken && prop && faithfulProse)
     assert.equal(r.system.includes('短引未覆盖'),faithfulProse)
     return {checks:checks.map((c,i)=>i===2?{...c,status:'FAIL',field:'visual_events[1].source_quote',fix_instruction:'此处引文错位'}:c)}
   }
  })
  const d=await developStory(bridge,{logline_idea:body,model:selection},{prose,faithfulProse,originalProse:body,compareOriginal:true,targetSec:16,repairLimit:0,sparseStateReview:true})
  assert.equal(bridge.calls.filter(x=>x.label.includes('Gate0')).length,1)
  assert.equal(d.handoff,null)
  assert.equal(d.review.checks[2].status,'FAIL')
 }
})

test('原文和正文均有紧邻群称的唯一原话，空补丁才可退回小传核实，绝不分配发言人',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 const {onlyBiographies}=await import('../src/production/story-returns.mjs')
 for(const [lead,original,eligible,patches=[]] of [
   ['乡人积恨，乃曰',null,true],['众人曰',null,true],['乡人积恨，乃曰','邻人曰',false],
   ['乡人积恨，乃曰','乡人积恨，乃曰：「别句。」他说',false],
   ['乡人指小夏，乃曰',null,false],['见乡人曰',null,false],['乡人积恨，小夏曰',null,false],
   ['乡人曰',null,false,[{field:'visual_events.0.speech.0.text',value:'换词'}]]
 ]){
   const body=story.body.replace('她不敢敲门。',lead+'：「可。」')
   const prose={...story,body,bio_version:bioVersion(body,bios)}
   const sample=structuredClone(bible)
   sample.visual_events[0].speech=[{speaker:lead.startsWith('众')?'众人':'乡人',text:'可。'}]
   const bridge=fixture(r=>r.label.includes('圣经1')?sample:{patches})
   const d=await developStory(bridge,{logline_idea:body,model:selection},{prose,faithfulProse:true,targetSec:16,repairLimit:2,
     originalProse:original?body.replace(lead,original):body})
   assert.equal(d.status,'ABORTED')
   assert.equal(d.handoff,null)
   assert.deepEqual(d.bible.visual_events[0].speech,sample.visual_events[0].speech)
   assert.equal(!!onlyBiographies(d.failed_items,bios),eligible,lead)
   if(eligible){
     assert.equal(bridge.calls.length,2)
     assert.match(bridge.calls[1].prompt,/群称.*不.*认领/u)
     assert.equal(d.reason,'STORY_REVISION')
     assert.match(d.failed_items[0].message,/群称/u)
   }
 }
})

test('道具单端返修逐项标明已登记路径，与知情键分开，空值回滚后保持原审意见',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 const prose={...story,bio_version:bioVersion(story.body,bios)}
 const field='visual_events[0].preconditions.P1'
 const prompts=[]
 const bridge=fixture(r=>{
   if(r.label.includes('圣经1'))return structuredClone(bible)
   if(r.label.includes('Gate0'))return {checks:checks.map((c,i)=>i===6?
     {...c,status:'FAIL',field,evidence:'小夏拿起钥匙',fix_instruction:'去掉无据的持有人'}:c)}
   if(r.label.includes('圣经')){
     prompts.push(r.prompt)
     return {patches:[{field:'visual_events.0.preconditions',value:{}}]}
   }
 })
 const d=await developStory(bridge,{logline_idea:story.body,model:selection},{prose,faithfulProse:true,sparseStateReview:true,targetSec:16,repairLimit:3})
 assert.equal(d.status,'ABORTED')
 assert.equal(d.handoff,null)
 assert.equal(prompts.length,2)
 for(const prompt of prompts){
   assert.match(prompt,/去掉无据的持有人/u)
   assert.match(prompt,/只读道具单项：\["visual_events.0.preconditions.P1"\]/u)
   assert.match(prompt,/非空字符串.*未变的另一端免交/u)
 }
 assert.deepEqual(d.bible.visual_events[0].preconditions,bible.visual_events[0].preconditions)
 assert.equal(d.failed_items[0].code,'PATCH_REJECTED')
})

test('责编退回已有场景单行时列出引用方，不准改编号或清空关联事件；合法更名仍须独审',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 for(const mode of ['name','renumber','clear','eventOnly','rowOnly']){
   const initial=structuredClone(bible)
   initial.world_and_assets.core_scenes[0].name='旧宅（门牌未载）'
   let reviews=0
   const seen=[]
   const bridge=fixture(r=>{
     if(r.label.includes('圣经1'))return initial
     if(r.label.includes('Gate0')){
       seen.push(r)
       if(reviews++)return
       const bad=field=>({...checks[6],status:'FAIL',field,evidence:'小夏打开门',fix_instruction:'核实所处地点'})
       const fields=[]
       if(mode!=='rowOnly')fields.push('visual_events[1].scene_id')
       if(mode!=='eventOnly')fields.push('world_and_assets.core_scenes[0]')
       return {checks:[...checks,...fields.map(bad)]}
     }
     if(r.label.includes('圣经2')){
       seen.push(r)
       const value={scene_id:mode==='renumber'?'L9':'L1',name:'旧宅门前'}
       return {patches:[{field:'world_and_assets.core_scenes.0',value},
          {field:'visual_events.1.scene_id',value:mode==='clear'||mode==='eventOnly'?null:value.scene_id}]}
     }
   })
   const d=await developStory(bridge,{logline_idea:story.body,model:selection},
     {prose:{...story,bio_version:bioVersion(story.body,bios)},targetSec:16,repairLimit:1,faithfulProse:true,sparseStateReview:true})
   assert.match(seen[0].system,/以原文已有动作界定.*不要求清空/u)
   const patch=seen[1]
   if(mode!=='eventOnly'){
     const refs=JSON.parse(patch.prompt.split('只读场景引用：')[1].split('\n')[0])
     assert.deepEqual(refs,[{index:0,scene_id:'L1',events:[0,1]}])
     assert.match(patch.system,/保留原编号.*不得删除/u)
   }else{
     assert.doesNotMatch(patch.prompt,/只读场景引用/u)
     assert.match(patch.system,/无法找到有据的已登记地点.*patches/u)
   }
   assert.equal(d.bible.visual_events[1].scene_id,'L1')
   if(mode==='name'||mode==='rowOnly'){
     assert.equal(reviews,2)
     assert.equal(d.status,'COMPLETED')
     assert.equal(d.bible.world_and_assets.core_scenes[0].name,'旧宅门前')
   }else{
     assert.equal(reviews,1)
     assert.equal(d.status,'ABORTED')
     assert.deepEqual(d.bible.world_and_assets.core_scenes,initial.world_and_assets.core_scenes)
   }
 }
})

test('小传定向返修须提供上版层级作独审核对，正文不开放，原稿有冲突时仍须阻断',async()=>{
 const before=castOnlyBase(),prior=structuredClone(before)
 const calls=[]
 const bridge={stageReview:true,completeJson:r=>{
   calls.push(r)
   if(r.label.includes('人物小传返修'))return {character_bios:before.character_bios}
   return {decision:'clarify',issues:['原文主体有歧义，不能改正文'],patches:[]}
 }}
 await assert.rejects(writeReadableStory(bridge,castOnlyStory(),selection,{production:true,bioRepair:before,repairLimit:2}),{code:'STAGE_NEEDS_CONFIRMATION'})
 const tiers=before.character_bios.map(({name,tier})=>[name,tier])
 assert.deepEqual(JSON.parse(calls[0].prompt).constraints.reviewed_tiers,tiers)
 assert.deepEqual(JSON.parse(calls[1].prompt).source.constraints.reviewed_tiers,tiers)
 assert.match(calls[0].system,/未涉及的人物保留原层级/u)
 assert.match(calls[1].system,/层级变更.*原文依据/u)
 assert.deepEqual(before,prior)
})

test('空间问题联合退回场景表与事件时同样保留旧表，旧地点被篡改要整单回滚',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 for(const mode of ['overwrite','split','joint','single']){
   let reviews=0
   const bridge=fixture(r=>{
     if(r.label.includes('Gate0')){
       if(reviews++)return
       const bad=(index,field)=>({...checks[index],status:'FAIL',field,fix_instruction:'核对地点'})
       return {checks:[...checks,bad(5,'visual_events[1].scene_id'),
          ...(mode==='single'?[]:[bad(mode==='split'?6:5,'world_and_assets.core_scenes')])]}
     }
     if(r.label.includes('圣经2')){
       const scenes=[{scene_id:'L1',name:mode==='overwrite'?'篡改旧址':'旧宅'},{scene_id:'L2',name:'旧门前'}]
       return {patches:[{field:'world_and_assets.core_scenes',value:scenes},
         {field:'visual_events.1.scene_id',value:'L2'}]}
     }
     if(r.label.includes('节拍')){
       const next=structuredClone(structure)
       next.beat_sheet[1].involved_scene_id='L2'
       return next
     }
   })
   const d=await developStory(bridge,{logline_idea:story.body,model:selection},
    {prose:{...story,bio_version:bioVersion(story.body,bios)},targetSec:16,repairLimit:1,faithfulProse:true})
   const repair=bridge.calls.find(r=>r.label.includes('圣经2'))
   if(mode==='joint'){
     assert.match(repair.system,/仅追加正文能证实的现场/u)
     assert.equal(d.status,'COMPLETED')
     assert.equal(reviews,2)
     assert.equal(d.bible.visual_events[1].scene_id,'L2')
   }else{
     assert.equal(d.status,'ABORTED',mode)
     assert.equal(d.handoff,null)
     assert.equal(reviews,1)
     assert.deepEqual(d.bible.world_and_assets.core_scenes,bible.world_and_assets.core_scenes)
     assert.equal(d.bible.visual_events[1].scene_id,'L1')
   }
 }
})

test('赠诗事件在提取及责编阶段均核对地点来源，不据诗中地名自动推断现场',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 for(const [source,needed] of [['友人赠诗曰：「小桥东风来。」',true],['友人吟诗曰：「小桥东风来。」',false]]){
   const body=story.body+'友人赠诗曰：〈小桥东风来。〉'
   const events=[story.events[0],story.events[1]+'。友人赠诗曰：〈小桥东风来。〉']
   const bridge=fixture(r=>{
     if(r.label.includes('圣经1'))return {...bible,visual_events:bible.visual_events.map((e,i)=>({...e,description:events[i]}))}
   })
   await developStory(bridge,{logline_idea:body,model:selection},
    {prose:{...story,body,events,bio_version:bioVersion(body,bios)},originalProse:source,targetSec:16,repairLimit:1,faithfulProse:true})
   for(const name of ['圣经1','Gate0']){
     const call=bridge.calls.find(r=>r.label.includes(name))
     assert.ok(call,name)
     assert.equal(/诗文引录.*下标 1.*邻场/u.test(call.system),needed)
     assert.doesNotMatch(call.system,/小桥东风来/u)
   }
 }
})

test('保真原文仅退回交接时，按唯一引文定位可核对段落，允许相关两端之间的改动和重新分段',async()=>{
 const {linkRevisionScope,linkRevisionDiff}=await import('../src/production/story-returns.mjs')
 const issues=[{code:'STORY_LINK',transition:{from:0,to:1,key:'P1'}}]
 const text='两人只在门外相识。\n他拾起一个盒子。\n行至山脚。\n她把盒子放回原处。\n天色已暗。'
 const events=['他拾起一个盒子。','她把盒子放回原处。']
 const scope=linkRevisionScope({previous:text,events,issues})
 assert.deepEqual(scope.range,[2,4])
 assert.equal(linkRevisionDiff(scope,text),undefined)
 assert.deepEqual(linkRevisionDiff(scope,text.replace('行至山脚。','二人行至山脚。')),undefined)
 assert.deepEqual(linkRevisionDiff(scope,text.replace('。\n他拾','。他拾').replace('一个','\n一个')),undefined)
 for(const changed of [text.replace('只在门外相识','原本是同僚'),text.replace('天色已暗','天色微明')]){
   assert.deepEqual(linkRevisionDiff(scope,changed),{range:[2,4],changed:[changed.includes('同僚')?'前文':'后文']})
 }
 for(const patch of [{issues:[]},{issues:[...issues,{code:'CHARACTER_BIOS'}]},
     {issues:[{code:'STORY_LINK',transition:{from:1,to:0}}]},{events:['不存在',events[1]]},
     {previous:text.replace('行至山脚。',events[0])},{events:[events[0],events[0]]}]){
   assert.equal(linkRevisionScope({previous:text,events,issues,...patch}),undefined)
 }
})

test('只退回交接时作者和复审均收到范围，复核无关开头改动且不据此直接判错',async()=>{
 const {linkRevisionScope}=await import('../src/production/story-returns.mjs')
 const scope=linkRevisionScope({previous:story.body,events:story.events,issues:[{code:'STORY_LINK',transition:{from:0,to:1,key:'P1'}}]})
 const calls=[]
 const bridge={stageReview:true,completeJson:async req=>{
   calls.push(req)
   if(calls.length===1)return {...story,body:story.body.replace('站在旧门前','是新来的邻居')}
   throw Error('stop at independent review')
 }}
 await assert.rejects(writeReadableStory(bridge,{mode:'use',inputKind:'prose',seed:'门前的小夏',duration:'16秒'},selection,
   {production:true,linkScope:scope}),/stop at independent review/u)
 for(const call of calls)assert.match(call.system,/交接返修.*第4至5段/u)
 assert.deepEqual(JSON.parse(calls[1].prompt).source.link_revision_diff,{range:[4,5],changed:['前文']})
 assert.match(calls[1].system,/退回范围以外.*等义改写.*原文依据/u)
 assert.doesNotMatch(JSON.parse(calls[1].prompt).errors.join(),/退回范围以外/u)
})

async function lateCast({limit=4,prior='STORY_LINK',omit=false,mixed=false}={}){
 const {prepareStory}=await import('../src/production/story-first.mjs')
 const options={storyMode:'faithful',inputKind:'prose',targetSec:16,maxRepairPasses:limit}
 const flow=storyRoute(request,options)
 flow.story=castOnlyBase()
 flow.revisions=[prior,'STORY_LINK'].map(code=>({story:castOnlyBase(),reason:'STORY_REVISION',issues:[{code}]}))
 const bridge=fixture(r=>{
   if(r.label==='故事首稿 · 人物小传返修'){
     assert.match(r.prompt,/小传缺少已登记人物 父亲/u)
     return {title:'篡改',events:['篡改'],body:'篡改',ending:'篡改',character_bios:omit?bios:addFather()}
   }
   if(r.label.includes('圣经1')){
     const b=structuredClone(bible)
     if(mixed)b.world_and_assets.characters[0].tier='B'
     b.world_and_assets.characters.push({character_id:'C2',name:'父亲',tier:'C',motivation:'等待家人',voice_profile:'沙哑'})
     b.visual_events[0].required_characters.push('C2')
     return b
   }
   if(r.label.includes('圣经2'))return {patches:[{field:'world_and_assets.characters.1.motivation',value:'等待女儿'}]}
 })
 const run=prepareStory({text:request.text,options,storyFlow:flow,selection},bridge,new AbortController().signal,()=>{},()=>{})
 const count=prefix=>bridge.calls.filter(r=>r.label.startsWith(prefix)).length
 return {flow,run,count}
}
test('交接返修两次后才发现漏人，剩余预算内只返小传一次，正文只读并重审和重提',async()=>{
 const {flow,run,count}=await lateCast({limit:3})
 await run
 assert.equal(flow.revisions.length,3)
 for(const k of ['title','body','events','ending'])assert.deepEqual(flow.story[k],story[k])
 assert.deepEqual(flow.story.character_bios,addFather())
 assert.equal(count('故事首稿 · 人物小传返修'),1)
 assert.equal(count('智能复核 · story_preview'),1)
 assert.equal(count('故事策划师 · 圣经1'),2)
 assert.equal(flow.development.review.passed,true)
})
test('剩余额度不足、混合登记错误或已有非交接返修时不追加小传返修',async()=>{
 for(const opts of [{limit:2},{prior:'CHARACTER_BIOS'},{prior:'BEAT_TIME'},{mixed:true}]){
   const {run,count}=await lateCast(opts)
   await assert.rejects(run,/小传缺少已登记人物 父亲/u)
   assert.equal(count('故事首稿'),0)
 }
})
test('交接之后小传返修仍漏人时保留阻断，不继续循环',async()=>{
 const {run,count}=await lateCast({omit:true})
 await assert.rejects(run,/小传缺少已登记人物 父亲/u)
 assert.equal(count('故事首稿 · 人物小传返修'),1)
})

test('散文摘录错一字且正文只有一个候选时保留错误，按码点报告差异',()=>{
 const body='𠮷说冬天也有韭蓱䪢。'
 const q=body.replace('蓱','蓂')
 const old=storyAnchors(body,[q])
 assert.equal(old.length,1)
 const hints=storyAnchors(body,[q],{locate:true})
 assert.equal(hints.length,1)
 assert.ok(hints[0].startsWith(old[0]))
 assert.match(hints[0],/第8字.*蓂.*蓱/u)
 assert.deepEqual(storyAnchors(body,[body],{locate:true}),[])
})
test('多处候选、重复或倒序、跨段、差多字和短句只保留原摘录错误',()=>{
 const body='小夏在门外等候父亲。'
 const q=body.replace('夏','霞')
 for(const [b,events] of [[body+body,[q]],[body+body.replace('夏','雪'),[q]],
    [body,[body,body]],[body+'父亲开了旧门。',['父亲开了旧门。',q]],
    [body,[q.replace('父','母')]],['小夏到家',['小霞到家']],
    ['小夏在门外\n等候父亲。',['小霞在门外\n等候父亲。']],[body,[null]],[body,['小夏在门外等候父亲！']]]){
    const old=storyAnchors(b,events)
    assert.ok(old.length)
    assert.deepEqual(storyAnchors(b,events,{locate:true}),old)
 }
})
test('错字核对给独审，拒绝模型直接通过，重新摘录后移除旧提示',async()=>{
 let n=0
 const bridge=fixture(r=>{
   if(r.label.startsWith('故事首稿'))return {...story,events:['小夏站在旧门钱，手心里全是汗。',...story.events]}
   if(r.label.startsWith('智能复核')){
     const {errors,draft}=JSON.parse(r.prompt)
     if(++n<=2){
       assert.match(errors.join(''),/第7字.*钱.*前/u)
       assert.ok(draft.events[0].includes('钱'))
       if(n===1)return reviewPass(r)
       return {...reviewPass(r),decision:'repair',issues:['首条引文不一致'],patches:[{path:['events',0],value:story.body.split('\n')[0],basis:'source'}]}
     }
     assert.deepEqual(errors,[])
     return reviewPass(r)
   }
 })
 const out=await writeReadableStory(bridge,castOnlyStory(),selection,{production:true,repairLimit:4,targetSec:16})
 assert.equal(n,3)
 assert.equal(out.events[0],story.body.split('\n')[0])
 assert.equal(out.body,story.body)
})
test('忠实散文首稿明确列出五个非空字段，不将完整交付要求交给小传专岗',async()=>{
 for(const bioRepair of [undefined,castOnlyBase()]){
  const bridge=fixture(r=>{
    if(!r.label.startsWith('故事首稿'))return
    assert.equal(r.system.includes('五个顶层字段 title、character_bios、body、ending、events 均不得缺失或留空'),!bioRepair)
    return story
  })
  await writeReadableStory(bridge,castOnlyStory(),selection,{production:true,bioRepair,targetSec:16})
 }
})

test('有发言的忠实散文在单次和分批提取前均核对实物依据，不能仅凭谈论登记或删去画外实物',async()=>{
 for(const size of [2,11]){
  const calls=[]
  const events=Array.from({length:size},(_,i)=>'第'+i+'次走过门口。')
  const prose={events,body:events.join('')+'「门外有钥匙。」'}
  const bridge=fixture(r=>{
    calls.push(r.label)
    assert.match(r.system,/对白谈论做法、来历或性能不证明实物在场/u)
    assert.match(r.system,/即使未入画也不得漏登/u)
    assert.match(r.system,/不从上次落点照抄/u)
    if(r.label.includes('全局档案'))return bible
    if(r.label.endsWith(' 1-6'))return {visual_events:JSON.parse(r.prompt).batch.map(({event_id})=>({event_id,end_state:{}}))}
    throw Error('stop at extraction')
  })
  await assert.rejects(developStory(bridge,{logline_idea:prose.body,model:selection},{prose,faithfulProse:true,sparseStateReview:true,repairLimit:0}),/stop at extraction/u)
  assert.equal(calls.length,size===2?1:3)
 }
})
test('无发言、非忠实散文或旧提取模式不追加对白与实物核对要求',async()=>{
 for(const opts of [{silent:true},{faithfulProse:false},{sparseStateReview:false}]){
   const prose={events:story.events,body:story.body+(opts.silent?'':'「门外有钥匙。」')}
   const bridge=fixture(r=>{
     assert.doesNotMatch(r.system,/对白谈论做法、来历或性能不证明实物在场/u)
     throw Error('stop at extraction')
   })
   await assert.rejects(developStory(bridge,{logline_idea:prose.body,model:selection},{prose,faithfulProse:true,sparseStateReview:true,...opts}),/stop at extraction/u)
 }
})
test('首次状态的证据边界同时交给提取和独审，不得补造持有人或只写未知',async()=>{
 const lanes=[]
 const bridge=fixture(r=>{
   if(r.label.includes('圣经1')||r.label.includes('Gate0')){
     lanes.push(r.label)
     if(r.label.includes("圣经1"))assert.match(r.system,/physical_material.*加工动作.*每种材料/u)
     assert.match(r.system,/首次出现.*动作前.*原文未交代.*持有人或位置/u)
     assert.match(r.system,/不能只写未知.*隐去有据状态/u)
     assert.doesNotMatch(r.system,/提前写入结果或填未知/u)
     if(r.label.includes('Gate0'))throw Error('stop at material review')
   }
 })
 await assert.rejects(developStory(bridge,{logline_idea:story.body,model:selection},
   {prose:castOnlyBase(),faithfulProse:true,sparseStateReview:true,repairLimit:1,targetSec:16}),/stop at material review/u)
 assert.equal(lanes.length,2)
})
test('散文首稿和独审均收到行动群体与听者提示，不替合称增造个人',async()=>{
 const seed='高足弟子传授而已。诸弟子莫能解。告左右曰：「且慢。」'
 const calls=[]
 const bridge=fixture(r=>{
   calls.push(r.label)
   assert.match(r.system,/群体称谓核对.*高足弟子、诸弟子、左右/u)
   assert.match(r.system,/合称.*不重复建角.*听者.*不补反应/u)
   if(r.label.startsWith('故事首稿'))return story
   throw Error('stop at preview')
 })
 bridge.stageReview=true
 await assert.rejects(writeReadableStory(bridge,{...castOnlyStory(),seed},selection,{production:true,targetSec:16}),/stop at preview/u)
 assert.equal(calls.length,2)
})
test('群称线索避开引文题字、左右方向、数量、转述与假设',async()=>{
 const {groupCastGuide}=await import('../src/story-utterances.mjs')
 for(const s of ['他曰：「高足弟子传授而已。」','写着〈诸弟子莫能解。〉','约三十人左右。左右摇晃。','左右两旁各有一人。','他说起诸弟子。','倘若诸生皆来。','诸弟子若来，该如何是好？','「诸生皆去。','众人皆散？'])assert.equal(groupCastGuide(s),'',s)
 assert.match(groupCastGuide('王出门，群臣皆迎。众人惊散。'),/群臣、众人/u)
 assert.match(groupCastGuide('众人惊散。众人复来。'),/核对.*众人/u)
})
test('匿名转述只交作者查明是否参与，保留传闻和未具名身份',async()=>{
 const {groupCastGuide}=await import('../src/story-utterances.mjs')
 for(const body of ['或言其能者，师召之。','有人说他能解。','或问王右军父子书名。','或云：「是他。」']){
  assert.match(groupCastGuide(body),/匿名.*传闻.*不新增发声/u)
 }
 for(const body of ['他或许能去。','若有人说起。','或问疾，或访友。','或谓之「墨宝」也。','他云：「或言其能者。」','左右来回走动。'])assert.equal(groupCastGuide(body),'',body)
})
test('原文和已审正文都保留句首省主语的动作，提取与开场独审共同核对归属',async()=>{
 const first='商人进门。尝问渡口何在，过客皆不知。'
 const data={...castOnlyBase(),body:story.body.replace(story.body.split('\n')[0],first)}
 data.bio_version=bioVersion(data.body,data.character_bios)
 const labels=[]
 const bridge=fixture(r=>{
   if(r.label.includes('圣经1') || r.label.includes('Gate0')){
     labels.push(r.label)
     assert.match(r.system,/省略主语.*不能仅凭.*人物.*后文/u)
     if(r.label.includes('Gate0'))throw Error('stop at review')
   }
 })
 await assert.rejects(developStory(bridge,{logline_idea:data.body,model:selection},
  {prose:data,originalProse:first,compareOriginal:true,sparseStateReview:true,faithfulProse:true,repairLimit:1,targetSec:16}),/stop at review/u)
 assert.equal(labels.length,2)
})
test('省略主语提示不接受引文、题字、不同句、明确主语或不完整材料',async()=>{
 const {implicitSubjectGuide}=await import('../src/story-utterances.mjs')
 const clause='曾在河边放舟，随后归家。'
 assert.ok(implicitSubjectGuide('甲入山。'+clause,'甲去了山里。'+clause))
 for(const a of ['甲曾在河边放舟。','曾在山上放舟。','他说：「'+clause+'」','〈'+clause+'〉','「'+clause,undefined]){
   assert.equal(implicitSubjectGuide(a,clause),'')
   assert.equal(implicitSubjectGuide(clause,a),'')
 }
})

test('预算核对只提示实际存在的可引字段，不复制道具文本或把物件编号当证据',async()=>{
 const material='原文未载具体材质，原有字样不作指令'
 for(const name of ['锁','铜锁']){
  const props=[{prop_id:'P1',name,physical_material:material}]
  const {sent,result}=await gateFixture({props,answer:(rules,n)=>checks.filter(c=>rules.includes(c.rule_id))
    .map(c=>c.rule_id==='AI_BUDGET_EXCEEDED'?{...c,evidence:n===3?'原文未载具体材质':JSON.stringify({prop_id:'P1',name})}:c)})
  assert.equal(sent.length,3)
  assert.doesNotMatch(sent[0].req.system,/预算取证位置/u)
  assert.equal(sent[1].req.system.includes('预算取证位置'),name==='锁')
  const retry=sent[2].req.system
  assert.match(retry,/预算取证位置.*core_scenes\[0\]\.name.*characters\[0\]\.name/u)
  assert.ok(retry.includes('core_props[0].'+(name==='锁'?'physical_material':'name')))
  assert.doesNotMatch(retry,/原有字样不作指令|core_props\[0\]\.prop_id/u)
  assert.equal(result.review.checks.find(c=>c.rule_id==='AI_BUDGET_EXCEEDED').evidence,'原文未载具体材质')
 }
})

test('无道具时不提示道具字段，拼接引文补证仍然失败',async()=>{
 const {sent,result}=await gateFixture({props:[],answer:rules=>checks.filter(c=>rules.includes(c.rule_id))
   .map(c=>c.rule_id==='AI_BUDGET_EXCEEDED'?{...c,evidence:'旧宅小夏'}:c)})
 assert.match(sent.at(-1).req.system,/预算取证位置.*core_scenes\[0\]\.name/u)
 assert.match(sent.at(-1).req.system,/targetSec.*不得.*字段说明/u)
 assert.doesNotMatch(sent.at(-1).req.system,/core_props\[\d+\]/u)
 assert.equal(result.review.checks.find(c=>c.rule_id==='AI_BUDGET_EXCEEDED').review_gap,true)
 assert.equal(result.review.passed,false)
})

test('道具材质仅为缺证说明时不建议把占位文字用于预算核验',async()=>{
 for(const physical_material of ['原文未说明','未交代。','待确认','不详','未知','原稿未载具体材质']){
  const {sent}=await gateFixture({props:[{prop_id:'P1',name:'屐',physical_material}]})
  assert.match(sent[1].req.system,/预算取证位置.*core_scenes\[0\]\.name/u)
  assert.doesNotMatch(sent[1].req.system,/core_props\[0\]\.physical_material/u)
 }
})

test('小传与出场表同时退回时，正文只读，出场表另行重提和独审',async t=>{
 let reviews=0
 const {run,read,bridge}=setup(t,r=>{
   if(r.label.startsWith('故事责编') && !reviews++)return {checks:[...checks,
     returnedField('character_bios[0].relationships'),
     {...returnedField('visual_events[0].required_characters'),evidence:story.events[0],fix_instruction:'重新核对旧人物编号'}]}
   if(r.label==='故事首稿 · 人物小传返修'){
     assert.doesNotMatch(r.prompt,/旧人物编号/u)
     return {body:'越权改写',character_bios:[{...bios[0],relationships:'担心父亲'}]}
   }
 })
 const result=await run(faithfulReturn)
 assert.equal(result.status,'paused',result.error)
 const f=read().storyFlow
 assert.equal(f.feedback.bioOnly,true)
 for(const k of ['title','events','body','ending'])assert.deepEqual(f.story[k],story[k])
 assert.equal(f.story.character_bios[0].relationships,'担心父亲')
 assert.equal(f.revisions[0].extraction.length,1)
 assert.equal(reviews,2)
 assert.match(bridge.calls.filter(r=>r.label.includes('圣经1')).at(-1).system,/逐事件核对 required_characters/u)
})

test('有据的交接争议只连续接受两次空修改，保留否决和两端记录',async t=>{
 const {run,read,bridge}=setup(t,r=>{
   if(r.label.includes('圣经1'))return change()
   if(r.label.includes('状态判读'))return {rows:[{...proposed,kind:'conflict',reason:'控制权交接缺乏依据'}]}
   if(r.label.includes('圣经'))return {patches:[]}
 })
 const result=await run({...faithfulReturn,approvalMode:'unattended',maxRepairPasses:4})
 assert.equal(result.status,'blocked')
 const flow=read().storyFlow
 assert.equal(flow.development.reason,'PRE_CHECK')
 assert.equal(flow.development.review.rejectedLinks[0].reason,'控制权交接缺乏依据')
 assert.equal(bridge.calls.filter(r=>r.label.includes('圣经')).length,3)
 assert.ok(!bridge.calls.some(r=>r.label.includes('Gate0')))
})

test('首个空修改后仍能修正状态，非空的无效提交不能当成连续放弃',async t=>{
 const {run,read}=setup(t,r=>{
   if(r.label.includes('圣经1'))return change()
   if(r.label.includes('状态判读'))return {rows:[{...proposed,kind:'conflict',reason:'控制权交接缺乏依据'}]}
   if(r.label.includes('圣经2') || r.label.includes('圣经4'))return {patches:[]}
   if(r.label.includes('圣经3'))return {patches:[{field:'visual_events.1.preconditions.P1',value:'小夏手中'}]}
   if(r.label.includes('圣经5'))return {patches:[{field:'visual_events.1.preconditions.P1',value:'手中'}]}
 })
 await run({...faithfulReturn,approvalMode:'unattended',maxRepairPasses:4,maxRequests:12})
 assert.equal(read().storyFlow.development.status,'COMPLETED')
})

test('场记结论与否定等义的理由冲突，定点补证后才可进入独审',async t=>{
 let n=0
 const {run,bridge}=setup(t,r=>{
   if(r.label.includes('圣经1'))return change()
   if(r.label.includes('状态判读'))return {rows:[n++?proposed:{...proposed,reason:'两端状态无法等义衔接，须核实。'}]}
   if(r.label.includes('状态复核'))return {rows:[verified]}
 })
 const result=await run({...faithfulReturn,maxRepairPasses:4})
 assert.equal(result.status,'paused',result.error)
 assert.equal(n,2)
 assert.equal(bridge.calls.filter(r=>r.label.includes('状态复核')).length,1)
})

import {separateCastReturn,extractionReminders} from '../src/production/story-returns.mjs'
test('仅出场表和小传有依据时才分开派发，越界、缺证、引文和台词退回不能缩小范围',()=>{
 const bio=returnedField('character_bios[0].portrait')
 const cast={...returnedField('visual_events.0.required_characters'),evidence:story.events[0]}
 const canSplit=(e,extra=[])=>separateCastReturn({author:[bio],extraction:[e],issues:[bio,e,...extra]},story)
 assert.ok(canSplit(cast))
 for(const change of [{evidence:'未出现'},{field:'visual_events[9].required_characters'},{field:'visual_events[0].speech'},{field:'visual_events.0.source_quote'},{field:'visual_events.0.required_characters.0'},{status:'PASS'},{rule_id:'OTHER'}])
   assert.equal(canSplit({...cast,...change}),false)
 assert.equal(canSplit(cast,[{review_gap:true}]),false)
})
test('道具退回重新检查两端，不能把旧版字段值或指令写入新提取',()=>{
 const brief=extractionReminders([{field:'visual_events[2].required_props',fix_instruction:'旧值P88'}])
 assert.match(brief,/required_props.*动作前后/u)
 assert.doesNotMatch(brief,/P88|旧值/u)
})
test('新建无人值守任务在写稿前区分评价与事件，保留省略主语',async t=>{
 const {run,bridge}=setup(t)
 await run({...faithfulReturn,approvalMode:'unattended',maxRequests:1})
 const first=bridge.calls.find(r=>r.label.startsWith('故事首稿'))
 assert.match(first.prompt,/作者告诫.*不单独列场/u)
 assert.match(first.prompt,/小传.*同步保留歧义/u)
})

test('要求补登记现场却只退事件编号时追问同一责编，未核实的登记表不得改写',async()=>{
 const {developStory}=await import('../src/story-development.mjs')
 for(const mode of ['confirmed','pass','unquoted','existing']){
  const scene={...checks[6],status:'FAIL',field:'visual_events[1].scene_id',
    evidence:story.events[1],fix_instruction:mode==='existing'?'改用已有地点':'补登记正文明确的现场并修改编号'}
  let initial=true,follow=0
  const bridge=fixture(req=>{
   if(req.label.includes('Gate0') && initial){
    initial=false
    return {checks:checks.map((c,i)=>i===6?scene:c)}
   }
   if(req.label.includes('补证')){
    follow++
    assert.match(req.system,/保留原退回.*core_scenes/u)
    return {checks:[mode==='pass'?checks[6]:{...scene,field:'world_and_assets.core_scenes',
      evidence:mode==='unquoted'?'伪造现场':story.events[1],fix_instruction:'补正文明确的地点'}]}
   }
   if(req.label.includes('圣经2')){
    assert.equal(req.system.includes('仅追加正文能证实的现场'),mode==='confirmed')
    return {patches:[]}
   }
  })
  const result=await developStory(bridge,{logline_idea:story.body,model:selection},
    {prose:{...story,bio_version:bioVersion(story.body,bios)},targetSec:16,repairLimit:1,faithfulProse:true,sparseStateReview:true})
  assert.equal(follow,mode==='existing'?0:1)
  assert.equal(result.status,'ABORTED')
  assert.equal(result.failed_items[0].field,scene.field)
  assert.deepEqual(result.bible.world_and_assets.core_scenes,bible.world_and_assets.core_scenes)
 }
})

test('改编只修有据的物件状态键，仍有疑问则保留已审正文停止',async t=>{
 const {run,read,bridge}=setup(t,r=>{
   if(r.label.includes('圣经1'))return change()
   if(r.label.includes('状态判读'))return {rows:[{...proposed,kind:'conflict',reason:'原文未说明位置，没有互斥陈述，需核对起点'}]}
   if(r.label.includes('圣经2'))return {patches:[{field:'visual_events.1.preconditions.P1',value:'位置未说明'}]}
 })
 const result=await run({storyMode:'original',maxRepairPasses:3},{text:'父女重归于好，小夏不敢敲门，最后拿钥匙开门。'})
 assert.equal(result.status,'blocked')
 assert.equal(bridge.calls.filter(r=>r.label.startsWith('故事首稿')).length,1)
 assert.equal(read().storyFlow.story.body,story.body)
 const patch=bridge.calls.find(r=>r.label.endsWith('圣经2'))
 assert.match(patch.prompt,/visual_events\.1\.preconditions\.P1/u)
 assert.match(patch.prompt,/visual_events\.0\.end_state\.P1/u)
 assert.equal(read().storyFlow.development.reason,'PRE_CHECK')
})

test('改编要求与原稿分开，画外锁句需要逐字来源',()=>{
 const text='母亲接过相纸。店员笑了：“还有礼物吗？”'
 const options={storyMode:'original',creativeBrief:{goal:'次日重拍',lines:'店员（画外音）：还有礼物吗？'}}
 const route=storyRoute({text},options)
 assert.equal(route.locked[0].mode,'voice_over')
 assert.equal(route.locked[0].speaker,'店员')
 assert.throws(()=>storyRoute({text:'母亲接过相纸。'},options),/原稿/u)
})

test('仅有一次明确画外提示的功能声源可无小传，出镜、改词、重复发言均需复核',async()=>{
 const {bioErrors}=await import('../src/story-biographies.mjs')
 const body=story.body+'\n店员只用画外声提示：「还有礼物吗？」'
 const cast=[...bible.world_and_assets.characters,{name:'店员',tier:'C',character_id:'C2',voice_profile:'短促轻快'}]
 const speech={speaker:'店员',text:'还有礼物吗？',direction:'画外音'}
 const errors=(lines,ids=[])=>bioErrors(bios,body,cast,[{speech:lines,required_characters:ids}])
 assert.deepEqual(errors([speech]),[])
 assert.ok(errors([speech],['C2']).length)
 assert.ok(errors([speech,speech]).length)
 assert.ok(errors([{...speech,text:'变词'}]).length)
})

test('无人值守的圣经返修收到已计量的无效 JSON，单独计量一次格式修复',async t=>{
 const {LlmBridge}=await import('../src/llm.mjs')
 const {run,read,bridge}=setup(t,r=>{
   if(r.label==='故事策划师 · 圣经1')return change()
   if(r.label.includes('状态判读'))return {rows:[{...proposed,kind:'conflict',reason:'原文未说明位置，没有互斥陈述，需核对起点'}]}
   if(r.label==='格式返修 · 故事策划师 · 圣经2')return {patches:[{field:'visual_events.1.preconditions.P1',value:'手中'}]}
 })
 const ordinary=bridge.completeJson.bind(bridge)
 bridge.completeJson=async r=>{
   if(r.label!=='故事策划师 · 圣经2')return ordinary(r)
   const text='{"secret_fixture":}'
   r.onUsage({status:'success',output_chars:text.length,observed_output_tokens:6})
   return LlmBridge.prototype.completeJson.call({complete:async()=>text},r)
 }
 const result=await run({approvalMode:'unattended',storyMode:'original',maxRequests:12},{text:'父女重归于好，小夏不敢敲门，最后拿钥匙开门。'})
 assert.equal(result.summary.jsonFailure?.complete,true,result.error)
 assert.equal(result.summary.jsonFailure.costUsd,null)
 assert.equal(read().storyFlow.formatRepairs[0].status,'returned')
 assert.equal(bridge.calls.filter(r=>r.label.startsWith('格式返修')).length,1)
 assert.equal(read().storyFlow.development.bible.visual_events[1].preconditions.P1,'手中')
 assert.ok(!JSON.stringify(result).includes('secret_fixture'))
})

test('事件摘录只恢复唯一原文的空格及外引号，保留英文词界和歧义',async()=>{
 const {restoreExcerpts}=await import('../src/story-evidence.mjs')
 const event='Contessa  回头说：「等等。」'
 assert.deepEqual(restoreExcerpts(event,['Contessa回头说：“等等。”']),[event])
 for(const [body,q] of [['a b','ab'],['甲 说甲 说','甲说'],['他跑了','她跑了'],['甲\n说','甲说']])
   assert.deepEqual(restoreExcerpts(body,[q]),[q])
})
