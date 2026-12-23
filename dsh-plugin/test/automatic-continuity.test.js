import test from 'node:test'
import assert from 'node:assert/strict'
import {writerIssues,bindWriterFacts,writerHandoff} from '../src/crew/writer-contract.mjs'
import {continuityBindings} from '../src/production/continuity-bindings.mjs'
import {handInsertCast} from '../src/production/automatic.mjs'
import {queueRoutes,meterAttempt} from '../src/production/dispatch.mjs'
import {freshRepairs} from '../src/crew/first-pass.mjs'
import {createRunStore} from '../src/production/run-store.mjs'

test('hands in a detail insert retain only named, visibly corroborated identities',()=>{
  const people=[{id:'A',name:'外婆'},{id:'B',name:'外孙'}]
  const clip={camera:'手部特写，空镜插入',action:'只保留外婆的双手与外孙的手，一同展开信纸。'}
  const read={visible:['外婆','外孙']}
  const run=(shot={},evidence={})=>handInsertCast({...clip,...shot},{...read,...evidence},people)
  assert.deepEqual(run(),['A','B'])
  assert.deepEqual(run({spatial:{offscreenIds:['A']}}),[])
  assert.deepEqual(run({action:'只保留两双手与一张信纸。'}),[])
  assert.deepEqual(run({},{depicted:['外孙']}),[])
  assert.deepEqual(run({},{voiceOnly:['外婆']}),[])
  assert.deepEqual(run({spatial:{lock:{}}}),[])
})

function story(){
  const props=[{id:'P001',name:'铜框旧照片'}]
  const shots=['他手拿旧照片。','他把旧照片放到窗台上。','他把窗台上的旧照片取起收妥，具体位置待核。','他从随身收纳处取出旧照片。']
    .map((action,i)=>({id:'S00'+(i+1),line:i+1,action,oii:{scene:'店',sceneId:'L',castIds:[],propIds:i===0||i===3?['P001']:[]}}))
  const project={writer_source:{oii:true,props,shots,dialogues:[]}}
  const scene_blocks=shots.map(({id,action,oii},i)=>({scene_block_id:id,scene_id:'L',scene_name:'店',visible_ids:[],voice_only_ids:[],prop_ids:oii.propIds,
    action_and_dialogue:[{type:'action',content:action}],beat_result:'看到照片一角',prop_states:oii.propIds.map(prop_id=>({prop_id,from:i===0?'桌面':'随身收纳处',to:'右手持照片'}))}))
  return {project,data:{scene_blocks},blocks:scene_blocks}
}
test('offscreen storage is derived from two actions, not a visible reference, and binds only a supported retrieval',()=>{
  const {project,data,blocks}=story()
  assert.deepEqual(writerIssues(project,data),[])
  const result=bindWriterFacts(project,data)
  assert.deepEqual(result.offscreen_moves.map(m=>[m.line,m.kind,m.approved]),[[2,'placed',false],[3,'stored',false]])
  assert.deepEqual(result.scene_blocks[2].prop_ids,[])
  assert.ok(result.writer_pending.length)
  assert.equal(writerHandoff(blocks.slice(0,3),project.writer_source.props).offscreen_moves.length,2)
  blocks[3].prop_states[0].from='右手持照片'
  assert.match(writerIssues(project,data).join(''),/S003/)
  blocks[3].prop_states[0].from='随身收纳处'
  blocks[3].action_and_dialogue[0].content='他一直拿着旧照片。'
  assert.match(writerIssues(project,data).join(''),/S003/)
})
test('denials, quoted dialogue, shared suffixes, depicted action and forged ledger cannot authorize storage',()=>{
  for(const content of ['他没有收起旧照片。','他想着“收起旧照片”。','旧照片中的人收起信件。','他只是提起往事。','他打算收起旧照片。','桌上另有旧照片。']){
    const {project,data,blocks}=story()
    blocks[2].action_and_dialogue[0].content=content
    data.offscreen_moves=[{prop_id:'P001',kind:'stored'}]
    assert.ok(writerIssues(project,data).length,content)
  }
  const {project,data}=story()
  project.writer_source.props.push({id:'P002',name:'木框旧照片'})
  assert.ok(writerIssues(project,data).length)
})
function fixture(){
  const actor={id:'C001',name:'阿林',kind:'character'},prop={id:'P001',name:'木盒',kind:'prop'}
  const assets=[actor,prop,{id:'C002',name:'阿圆',kind:'character'}],state={id:prop.id,holderId:actor.id,visible:true}
  const f={id:'S002',line:7,text:'阿林在树下，阿圆挥手。'}
  const c={id:'c',modality:'ref_video',eventIds:['E2'],bindings:[],spatial:{sceneId:'L'},sourceShotId:f.id}
  const plan={assets,source:{shots:[f]},clips:[{...c,id:'p',sourceShotId:'S001',visualState:[state]},c],timeline:[{states:[state]},{states:[{...state,visible:false}]}]}
  const read={line:7,visible:['阿林','阿圆']}
  const a={type:'action',content:'阿林提稳木盒走近。'}
  const script={scene_blocks:[{event_ids:['E2'],prop_ids:['P001'],scene_block_id:'E2',action_and_dialogue:[a]}]}
  const run=(edits={})=>continuityBindings(plan,{ok:true,shots:[read]},script,edits).get('c')?.map(r=>r.id) || []
  return {c,read,a,run}
}
test('a quantified handover before a unique spoken turn binds only that take',()=>{
  const people=['阿林','小华'].map((name,i)=>({id:'A'+i,name,kind:'character'}))
  const prop={id:'P',name:'车票',kind:'prop',quantity:2,unit:'张'}
  const c={id:'c',modality:'ref_video',eventIds:['E2'],bindings:people,sceneLine:1,actionLine:5,
    dialogue:'嗯。',dialogueIds:['D2'],speaker:'小华',action:'阿林牵住小华',mode:'on_screen'}
  const plan={assets:[...people,prop],source:{shots:[]},clips:[
    {id:'p',sceneLine:1,visualState:[{id:'P',visible:true}]},c],timeline:[{},{states:[prop]}]}
  const turn={line:5,mode:c.mode,text:c.dialogue,speaker:c.speaker}
  const block={event_ids:['E1','E2'],prop_ids:['P'],visible_ids:['A0','A1'],
    prop_states:[{prop_id:'P',from:'小华手中',to:'阿林包里',action:'小华将2张车票交到阿林掌心，阿林收好。'}],
    action_and_dialogue:[{type:'action',content:'小华将2张车票交到阿林掌心才松手。阿林将2张车票放入包里。'},{type:'dialogue',line:c.dialogue}]}
  const run=(turns=[turn])=>continuityBindings(plan,{ok:true,turns},{scene_blocks:[block]}).get('c')||[]
  assert.deepEqual(run().map(r=>[r.id,r.visibleQuantity]),[['P',2]])
  assert.equal(run([turn,turn]).length,0)
  assert.equal(run([{...turn,mode:'voice_over'}]).length,0)
  prop.quantity=1
  assert.equal(run().length,0)
  prop.quantity=2
  c.spatial={offscreenIds:['A0']}
  assert.equal(run().length,0)
})

test('a continued grip may span clauses but cannot change subject, hand off or override a lock',()=>{
  const actor={id:'A',name:'阿林',kind:'character'},prop={id:'P',name:'木盒',kind:'prop'}
  const state={id:'P',holderId:'A',visible:true}
  const c={id:'c',modality:'ref_video',eventIds:['E2'],bindings:[actor],sourceShotId:'S02',spatial:{sceneId:'L'}}
  const next={...c,id:'n',visualState:[state],bindings:[actor,prop]}
  const plan={assets:[actor,prop,{id:'B',name:'阿圆',kind:'character'}],source:{shots:[{id:'S02',line:7}]},
    clips:[{...c,id:'p',sourceShotId:'S01',spatial:{sceneId:'other'},visualState:[state]},c,next],
    timeline:[{}, {states:[{...state,visible:false}]},{}]}
  const run=content=>continuityBindings(plan,{ok:true,shots:[{line:7,visible:['阿林']}]},
    {scene_blocks:[{event_ids:['E2'],prop_ids:['P'],action_and_dialogue:[{type:'action',content}]}]}).get('c')||[]
  const line='【衔接提案】阿林收回右手，双手将木盒护到胸前。'
  assert.deepEqual(run(line).map(r=>r.id),['P'])
  assert.equal(run('阿林收回右手，阿圆将木盒护到胸前。').length,0)
  assert.equal(run('阿林收回右手，准备将木盒护到胸前。').length,0)
  next.spatial={lock:{}}
  assert.equal(run(line).length,0)
})

test('pre-plan reconciliation requires local positive action, same holder, read evidence, visibility and no locks',()=>{
  const {c,read,a,run}=fixture()
  assert.deepEqual(run(),['C001','P001'])
  assert.deepEqual(run({c:{}}),[])
  c.spatial.lock={reference_ids:[]};assert.deepEqual(run(),[]);delete c.spatial.lock
  c.camera='手部特写';assert.deepEqual(run(),[]);delete c.camera
  c.spatial.offscreenIds=['C001'];assert.deepEqual(run(),[]);delete c.spatial.offscreenIds
  read.depicted=['阿林'];assert.deepEqual(run(),[]);delete read.depicted
  read.voiceOnly=['阿林'];assert.deepEqual(run(),[]);delete read.voiceOnly
  for(const t of ['阿林没有拿木盒。','阿林在画外提稳木盒。','阿林看向阿圆，阿圆提起木盒。','阿林想起“提稳木盒”。']){
    a.content=t;assert.ok(!run().includes('P001'),t)
  }
  a.type='dialogue';a.content='阿林提稳木盒。';assert.deepEqual(run(),[])
})
test('unwritable routes are atomic; target, code, assets and effective evidence identify repeated tickets',()=>{
  const project={shots:[{shot_id:'c',event_ids:['E']}]},block={scene_block_id:'B',event_ids:['E'],beat_result:'停下'}
  const outputs={'01':{generation_status:'completed',data:{scene_blocks:[block]}},'02':{generation_status:'completed'}}
  const ticket={owner:'01',code:'continuity',message:'核对P001的接手次序',shot_ids:['c']}
  for(const code of ['missing_asset','coverage','asset','missing_field','continuity']){
    const m=new Map(),keys=[]
    assert.equal(queueRoutes(m,'04',[ticket,{owner:'02',message:'refs 漏 P001',code,shot_ids:['c']}],project,outputs,keys),false)
    assert.equal(m.size,0);assert.deepEqual(keys,[])
  }
  function collect(t){
    const m=new Map(),keys=[]
    assert.ok(queueRoutes(m,'04',[t],project,outputs,keys))
    return {m,keys}
  }
  const {m,keys}=collect(ticket),prior=[{targets:{'01':[...m.get('01')]},identities:keys}]
  function count(message){
    const {m,keys}=collect({...ticket,message})
    return freshRepairs(m,prior,keys).fresh.size
  }
  outputs['01'].version=3
  assert.equal(count('接手 P001 的顺序不清'),0)
  assert.equal(count('接手 P002 的顺序不清'),1)
  block.beat_result='交给店主'
  assert.equal(count(ticket.message),1)
})
test('lightweight live metering is absorbed exactly once with input/output and cap alerts',()=>{
  const store=createRunStore(':memory:'),id='automated-meter-01',lease=store.claim(id)
  try{
    const s={trace:[],usage:{requests:0,failed:0,inputChars:0,outputChars:0,observedTokens:0,observedCostUsd:null}}
    lease.save(s)
    const m=meterAttempt(s.usage,{role_id:'01',maxTokens:8192},'complete')
    lease.saveMeter(s.usage)
    assert.equal(store.read(id).usage.requests,1)
    m.record({token_count_status:'observed',tokens_used:10350,observed_input_tokens:100,observed_output_tokens:10250})
    const event={kind:'request',usage:m.delta}
    lease.saveMeter(s.usage,event)
    const live=store.read(id)
    assert.equal(live.usage.observedOutputTokens,10250)
    assert.equal(live.usage.observedInputTokens,100)
    assert.equal(live.usage.outputLimitExceeded,1)
    assert.equal(live.usage.excessOutputTokens,2058)
    assert.equal(live.usage.byRole['01'].generation.excessOutputTokens,2058)
    assert.equal(live.trace[0].usage.maxOutputTokens,8192)
    assert.equal(live.usage.observedCostUsd,null)
    lease.save(live)
    assert.equal(store.read(id).trace.length,1)
    assert.equal(store.read(id).usage.observedTokens,10350)
  }finally{lease.release();store.close()}
})

import {offscreenMoves,matchesMove} from '../src/crew/prop-transfers.mjs'
import {draftProject} from '../src/production/automatic.mjs'
import {parsePack} from '../src/production/audit.mjs'
import {joinProps} from '../src/crew/prop-windows.mjs'

test('offscreen pickup keeps the identified holder, hand and matching note, not a contradictory or unknown claim',()=>{
  const source={characters:[{name:'店主',aliases:['老吴']},{name:'小夏'}],props:[{id:'P',name:'旧相机'}]}
  const [move]=offscreenMoves([{scene_block_id:'S02',action_and_dialogue:[
    {type:'action',content:'店主扶稳挎包，右手从包里取出旧相机，握稳。'}]}],source)
  for(const from of ['手中','手中（承接S02店主右手取出动作）','手中（承接S02店主右手从包里取出旧相机并握稳的动作提案）','店主右手中（承接S02取出动作提案）','老吴的右手中'])assert.ok(matchesMove(move,from),from)
  for(const from of ['小夏右手中','店主左手中','店主的包里','尚未取出','店主右手中（承接S03）','手中（承接S020取出动作）','手中（承接S02小夏右手取出）','店主手中（承接S02改用左手）','店主手中（承接S02交给小夏）'])assert.equal(matchesMove(move,from),false,from)
})

test('short grips propagate through successive same-scene clips and explicit release clears custody evidence',()=>{
  const actor={kind:'character',id:'A',name:'小夏'},shoe={id:'S',kind:'prop',name:'白鞋'},bike={id:'B',kind:'prop',name:'自行车'}
  const states=['S','B'].map(id=>({id,holderId:'A',visible:false}))
  const frame={id:'s',line:6,text:'小夏在门口。'}
  const clips=['p','q','r'].map(id=>({id,bindings:[actor],modality:'ref_video',eventIds:[id],spatial:{sceneId:'L'},sourceShotId:'s',visualState:id==='p'?states.map(v=>({...v,visible:true})):[]}))
  const plan={assets:[actor,shoe,bike],source:{shots:[frame]},clips,timeline:clips.map(()=>({states}))}
  const script={scene_blocks:['小夏提着鞋起身。小夏扶住车把，将自行车在门边支稳，确认车身停稳后依次松开双手。','小夏站在门口，仍提着那双白鞋。'].map((content,i)=>({prop_ids:['B','S'],event_ids:[clips[i+1].id],action_and_dialogue:[{type:'action',content}]}))}
  const run=()=>continuityBindings(plan,{ok:true,shots:[{line:6,visible:['小夏']}]},script)
  assert.deepEqual(run().get('q').map(r=>[r.id,r.release]),[['S',false],['B',true]])
  assert.deepEqual(run().get('r').map(r=>r.id),['S'])
  plan.assets.push({id:'C',kind:'character',name:'阿圆'})
  script.scene_blocks[1].action_and_dialogue[0].content='小夏望向阿圆，仍提着那双白鞋。'
  assert.equal(run().has('r'),false)
  plan.assets.push({id:'D',kind:'prop',name:'黑鞋'})
  assert.deepEqual(run().get('q').map(r=>r.id),['B'])
  script.scene_blocks[0].action_and_dialogue[0].content='小夏扶住车把，将自行车支稳，但没有松开双手。'
  assert.equal(run().size,0)
  const block=script.scene_blocks[0]
  block.event_ids=['q','q2']
  Object.assign(clips[1],{dialogue:'走吧',dialogueIds:['D1']})
  const action=block.action_and_dialogue[0]
  block.action_and_dialogue=[{type:'dialogue',line:'走吧'},action,{type:'dialogue',line:'吃饭了'}]
  const update=t=>{
    action.content='小夏左手扶车把、右手稳住车座，将自行车就近靠稳在门旁，确认车身不再倾动，'+t+'。'
    return run().get('q')?.some(r=>r.id==='B' && r.release) || false
  }
  assert.equal(update('先撤右手，再松左手'),false)
  action.after_dialogue_id='D1'
  for(const t of ['先撤右手，再松左手','先松左手、再撤右手','松开双手'])assert.ok(update(t),t)
  for(const t of ['先撤右手，再松右手','只松开左手','未松开双手','阿圆松开双手'])assert.equal(update(t),false,t)
})

test('the complete source camera sequence is director evidence only, preserving explicit clip cameras',()=>{
  const source={shots:[{id:'s',camera:'先特写手，再拍窗外'}],events:[],scenes:[],characters:[],props:[],dialogues:[]}
  const clips=['p','q'].map(id=>({id,sourceShotId:'s',eventIds:[],dialogueIds:[],bindings:[]}))
  clips[0].camera='特写手'
  const project=draftProject({source,clips,master:[],tracks:[]},{options:{},text:''})
  assert.equal(project.shots[0].camera,'特写手')
  assert.equal(project.shots[1].camera,'')
  assert.deepEqual(project.shots[1].source_camera_note,{sequence:source.shots[0].camera,part:2,total:2})
  assert.equal(draftProject({source,clips:[clips[1]],master:[],tracks:[]},{options:{},text:''}).shots[0].camera,source.shots[0].camera)
})

test('audio cue quotes do not become dialogue while extra spoken lines are still counted',()=>{
  const parse=text=>parsePack('### 镜头 x\n```text\noverall_soundscape: '+text+'\n```')[0].dialogue
  assert.equal(parse('小夏画内发声：“回家了。”。环境音：落桶声避开“回家”字头。'),'回家了。')
  assert.equal(parse('小夏画内发声：“回家了。”。环境音：另一个人大喊“走吧！”'),'回家了。走吧！')
  assert.equal(parse('小夏画内发声：“环境音：别走。”'),'环境音：别走。')
})

test('prop windows refuse to overwrite earlier sheets or to smuggle states from neighbouring shots',()=>{
  const first=joinProps(null,{costumes:[],props:[{prop_id:'P',name:'铜灯',state_timeline:[{shot_id:'one'}]}]},['one'])
  for(const next of [{name:'新灯'},{name:''},{state_timeline:[{shot_id:'one'}]},{state_timeline:[{shot_id:'two'},{shot_id:'two'}]}]){
    assert.throws(()=>joinProps(first,{props:[{prop_id:'P',...next}],costumes:[]},['two']),{code:'PROP_WINDOW_INVALID'})
  }
  assert.equal(first.props[0].name,'铜灯')
  assert.equal(first.props[0].state_timeline.length,1)
})

test('independent shot repair budgets allow new work alongside already exhausted and duplicate shots',()=>{
  const project={shots:['a','b','c'].map(shot_id=>({shot_id}))}
  const outputs={'04':{generation_status:'completed',data:{shots:project.shots.map(s=>({...s}))}}}
  function propose(shot_ids){
    const tasks=new Map(),identities=[]
    assert.ok(queueRoutes(tasks,'05',[{owner:'04',code:'camera',message:'遮挡冲突',shot_ids}],project,outputs,identities))
    return {tasks,identities,targets:{'04':[...tasks.get('04')]}}
  }
  const first=propose(['a','b'])
  outputs['04'].data.shots[0].camera='右后侧'
  const second=propose(['a'])
  outputs['04'].data.shots[0].camera='左前侧'
  const {tasks,identities}=propose(['a','b','c'])
  const {fresh,skipped}=freshRepairs(tasks,[first,second],identities)
  assert.deepEqual([...fresh.get('04').keys()],['c'])
  assert.deepEqual(skipped.map(s=>[s.key,s.limit]),[['a',true],['b',false]])
})

import {referenceErrors,shotVisualState} from '../src/crew/reference-coverage.mjs'
test('both reference lists missing a visible prop are caught, but composites, hidden props and t2v are respected',()=>{
  const shot={shot_id:'S',ai_mode:'ref_video',visual_specs:[{id:'B',parentId:'P'}, {id:'L',componentIds:['B']}],visual_state:[{id:'P',visible:true}]}
  const upstream={'09':{data:{props:[{prop_id:'P',state_timeline:[{shot_id:'S',holder:null}]}]}}}
  const images={image_tasks:[{shot_id:'S',reference_slots:['C']}]}
  assert.match(referenceErrors('10',[shot],images,upstream).join(''),/S.*P/)
  images.image_tasks[0].reference_slots.push({asset_id:'L'})
  assert.deepEqual(referenceErrors('10',[shot],images,upstream),[])
  upstream['10']={data:images}
  assert.match(referenceErrors('11',[shot],{shots:[{shot_id:'S',asset_refs:['C']}]},upstream).join(''),/asset_refs.*L/)
  for(const alt of [{ai_mode:'t2v'},{visual_state:[{id:'P',visible:false}]},{visual_specs:[]}]){
    assert.deepEqual(referenceErrors('10',[{...shot,...alt}],{},upstream),[])
  }
})

test('a tighter cut can hide a held prop only with matching direction and prop evidence',()=>{
  const shot={shot_id:'S',ai_mode:'ref_video',visual_specs:[{id:'P'}],visual_state:[{id:'P',visible:true,quantity:3}]}
  const director={shot_id:'S',visual_state:[{id:'P',visible:false,holderId:'C',holder:'店主'}],spatial_lock:{reference_ids:['C'],positions:[{character_id:'C'}]}}
  const record={shot_id:'S',position:'低位左掌承托，随镜头切至平视紧近景而出画。',holder:'C'}
  const props=[{prop_id:'P',state_timeline:[record]}]
  const original=structuredClone([shot,director,props])
  const check=(row=director,p=props)=>referenceErrors('10',[shot],{image_tasks:[{shot_id:'S',reference_slots:['C']}]},{'04':{data:{shots:[row]}},'09':{data:{props:p}}})
  assert.deepEqual(check(),[])
  assert.deepEqual(shotVisualState(shot,director,props),[{id:'P',quantity:3,visible:false,visibleQuantity:0,holderId:'C',holder:'店主'}])
  assert.deepEqual([shot,director,props],original)
  for(const alt of [{visible:true},{position:'现场低位'},{holder:'other'},{position:'没有随景别切换出画'},{position:'不在画外'},{position:'随景别切换出画，随后再入画'}]){
    assert.match(check(director,[{prop_id:'P',state_timeline:[{...record,...alt}]}]).join(''),/缺少.*P/)
  }
  for(const change of [{shot_id:'prev'},{visual_state:[]},{spatial_lock:{reference_ids:['P']}},{visual_state:[...director.visual_state,...director.visual_state]}]){
    assert.match(check({...director,...change}).join(''),/缺少.*P/)
  }
})

test('only the adjacent part can supply explicit offscreen carry evidence and local evidence wins',()=>{
  const shot={shot_id:'next',visual_state:[{id:'P',visible:true,quantity:2}]}
  const director={shot_id:'next',visual_state:[{id:'P',visible:false,holderId:'C'}],spatial_lock:{reference_ids:['C'],positions:[{character_id:'C'}]}}
  const state={shot_id:'prev',holder:'C',condition:'后续紧近景中双手和道具仅随构图出画，仍低位拢护。'}
  const resolve=(prev,rows=[state])=>shotVisualState(shot,director,[{prop_id:'P',state_timeline:rows}],prev)[0]
  assert.equal(resolve('prev').visible,false)
  assert.equal(resolve('prev').quantity,2)
  assert.equal(resolve('prev').holderId,'C')
  assert.equal(resolve('other').visible,true)
  assert.equal(resolve(undefined).visible,true)
  assert.equal(resolve('prev',[{...state,condition:'手持道具。'}]).visible,true)
  assert.equal(resolve('prev',[state,{shot_id:'next',visible:true}]).visible,true)
})

test('an abbreviated visible prop needs source words, a unique scene ledger and no lock',async()=>{
 const {planProduction}=await import('../src/production/plan.mjs')
 const plan=await planProduction({text:'《清晨》\n角色1：老人\n道具1：竹扫帚\n道具2：塑料扫帚\n第1场\n场景：街口\n老人拄着扫帚走进巷子。',options:{modality:'ref_video'}},{adaptive:true})
 const clip=plan.clips[0]
 const block={scene_block_id:'E001',event_ids:clip.eventIds,prop_ids:['P001'],prop_states:[{prop_id:'P001',state:'老人用竹扫帚借力起身。'}]}
 const get=(changes={},edits={})=>continuityBindings(plan,{ok:true},{scene_blocks:[{...block,...changes}]},edits)
 assert.deepEqual(get().get(clip.id).map(r=>r.id),['P001'])
 for(const patch of [{event_ids:['None']},{prop_states:[]},{prop_ids:['P001','P002']},{prop_states:[{prop_id:'P001',state:'老人手持竹杖。'}]}])assert.equal(get(patch).size,0)
 assert.equal(get({},{[clip.id]:{}}).size,0)
 clip.action='老人没有碰扫帚。'
 assert.equal(get().size,0)
})

test('an empty keyframe still binds later entrants and respects composite direction and slot order',()=>{
 const shot={shot_id:'X',ai_mode:'ref_video',refs:['L','V'],visual_specs:[{id:'L'},{id:'V',parentId:'C',componentIds:['P']}]}
 const director={shot_id:'X',spatial_lock:{reference_ids:['L','C','P'],positions:[{character_id:'C',screen_side:'right'},{character_id:'B',screen_side:'offscreen'}]}}
 const check=(slots,s=shot)=>referenceErrors('10',[s],{image_tasks:[{shot_id:'X',task_type:'I2V_KEYFRAME',reference_slots:slots,prompt:'起幅无人，老人尚未入画'}]},{'04':{data:{shots:[director]}}})
 assert.match(check(['L']).join(''),/X.*C.*P.*起幅/u)
 assert.deepEqual(check(['L','V']),[])
 assert.match(check(['V','L']).join(''),/顺序/u)
 assert.match(check(['L','V','V']).join(''),/重复/u)
 director.spatial_lock.reference_ids=['V']
 assert.match(check(['L','C','P']).join(''),/缺导演指定参考 V/u)
 assert.deepEqual(check([],{...shot,ai_mode:'t2v'}),[])
})
