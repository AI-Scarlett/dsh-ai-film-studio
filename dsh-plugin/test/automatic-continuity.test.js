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
  assert.equal(parse('顾青说：“原来是送早饭的。”。环境音：门边一声“笃”；落入铁盆。'),'原来是送早饭的。')
  assert.equal(parse('环境音：门边一声“开门”。'),'开门')
  assert.equal(parse('环境音：有人模仿一声“笃”。'),'笃')
  assert.equal(parse('环境音：门边一声“笃”；甲说“等下”。'),'等下')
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

function aliasSet(){
 const actors=[{id:'C001',kind:'character',name:'周老'},{id:'C002',kind:'character',name:'李师傅'}]
 const text='周老看见来客坐在屋檐下'
 const frame={id:'E004',text:text+'。',line:9,sceneLine:8,locationId:'L1',dialogueIds:[]}
 const source={characters:actors,events:[frame],shots:[],dialogues:[]}
 const clip={id:'A',sceneLine:8,eventIds:['E004'],actionLine:9,action:text,modality:'ref_video',mode:'none',refs:[],bindings:[actors[0]],spatial:{sceneId:'L1'}}
 const block={scene_block_id:'S',scene_id:'L1',event_ids:['E004'],visible_ids:['C001','C002'],characters:['C001','C002'],voice_only_ids:[],
   action_and_dialogue:[{type:'action',content:'周老看见来客坐在屋檐下。'}],
   visible_as:[{event_id:'E004',character_id:'C002',as:'来客'}]}
 const visual={event_id:'V2',required_characters:['P1','P2'],description:'周老见来客坐在屋檐下。'}
 const handoff={world:{characters:actors.map((x,i)=>({name:x.name,character_id:'P'+(i+1)}))},events:[visual],links:[{event_id:'V2',from:9,to:9,source_ids:['E004']}]}
 const plan={source,assets:actors,clips:[clip]}
 const project={writer_source:source,writer_clips:[clip],story_handoff:handoff,auto_draft:true}
 const reading={ok:true,shots:[],turns:[]}
 const run=(edits={})=>continuityBindings(plan,reading,{scene_blocks:[block]},edits,handoff)
 return {actors,source,clip,frame,block,visual,handoff,reading,project,plan,run}
}
test('实名揭晓前的称谓由编剧逐条确认，单一缺角、已审视觉事件、场次和源行必须一致',async()=>{
 const {writerBrief}=await import('../src/crew/writer-contract.mjs')
 const a=aliasSet()
 const before=structuredClone(a.project)
 const prompt=writerBrief(a.project)
 assert.match(prompt,/visible_as.*本行.*复核/u)
 assert.doesNotMatch(writerBrief(a.project,['E001']),/visible_as/u)
 const got=a.run().get('A')
 assert.equal(got.length,1)
 assert.equal(got[0].id,'C002')
 assert.equal(got[0].event,'V2')
 assert.equal(got[0].line,9)
 assert.deepEqual(a.project,before)
 assert.equal(a.run({A:{camera:'中景'}}).size,0)
})
test('缺少逐行称谓证据、画外、点名提及、同名、冲突、相邻片或已锁定时不得补出镜',()=>{
 for(const change of [
  a=>delete a.block.visible_as,a=>a.block.visible_as.push({...a.block.visible_as[0]}),
  a=>a.block.visible_as[0].event_id='E003',a=>a.block.visible_as[0].as='周老',a=>a.block.visible_as[0].as='屋檐下',
  a=>a.block.visible_as[0].character_id='C001',a=>a.block.visible_as[0].as='陌生人',
  a=>a.visual.required_characters=['P1'],a=>a.visual.description='没有称谓',
  a=>a.handoff.links[0].to=8,a=>a.handoff.links.push(a.handoff.links[0]),
  a=>a.actors.push({...a.actors[1],id:'C003'}),a=>a.actors[0].aliases=['来客'],
  a=>a.block.visible_ids=['C001'],a=>a.block.voice_only_ids=['C002'],a=>a.block.scene_id='L2',
  a=>a.block.action_and_dialogue[0].content='周老独坐。',a=>a.block.action_and_dialogue[0].type='dialogue',
  a=>a.clip.spatial.lock=true,a=>a.clip.spatial.offscreenIds=['C002'],a=>a.clip.camera='局部特写',
  a=>a.clip.refs=['C001'],a=>a.clip.mode='voice_over',a=>a.clip.action='来客站立',
  a=>a.plan.clips.push({...a.clip,id:'B'}),a=>a.reading.shots.push({line:9,visible:['周老']}),
  a=>a.source.oii=true,a=>a.source.events[0].post=true,
  a=>{a.clip.action='周老提起来客坐在屋檐下';a.frame.text=a.clip.action+'。'},
  a=>{a.clip.action='周老看见画中来客坐在屋檐下';a.frame.text=a.clip.action+'。'}
 ]){
   const a=aliasSet()
   change(a)
   assert.equal(a.run().size,0,String(change))
 }
})
test('称谓逐句核对，客房、否定、想象、同场另一个动作和跨块重复均不算当前动作证据',async()=>{
 const {writerBrief}=await import('../src/crew/writer-contract.mjs')
 for(const [name,text] of [
   ['客','周老开门进入客房'],['客','旅客登上船'],['客','周老在客厅坐下'],['一人','门外一人也没有'],
   ['来客','周老没看见来客坐在屋檐下'],['来客','周老回忆来客坐在屋檐下'],['客','客的手帕掉落'],
   ['那人','若那人坐在屋檐下'],['来客','周老看见来客坐在屋檐下，另一位来客登船'],
   ['来客','周老看见来客坐在屋檐下，那人站在一旁']
 ]){
   const a=aliasSet()
   a.frame.text=a.clip.action=a.visual.description=a.block.action_and_dialogue[0].content=text
   a.block.visible_as[0].as=name
   assert.equal(a.run().size,0,text)
   assert.doesNotMatch(writerBrief(a.project),/visible_as/u,text)
 }
 for(const change of [
   a=>a.block.action_and_dialogue[0].content='来客登船。',
   a=>a.block.action_and_dialogue[0].content='想象中，周老看见来客坐在屋檐下。',
   a=>a.visual.description='周老谈论来客坐在屋檐下。',
   a=>a.block.action_and_dialogue.push(a.block.action_and_dialogue[0]),
   a=>a.actors.push({name:'王老',kind:'character',id:'C002'}),
   a=>a.handoff.links[0].source_ids.push('E004'),
   a=>a.block.visible_ids.push('C002'),
   a=>a.handoff.links[0].from='9',
   a=>a.block.visible_as.push({event_id:'E005',as:'来客',character_id:'C001'})
 ]){
    const a=aliasSet()
    change(a)
    assert.equal(a.run().size,0,String(change))
 }
 const a=aliasSet()
 a.block.action_and_dialogue[0].content+='随后屋中传来声音，发言人未明。'
 assert.equal(a.run().size,1)
 const other={...a.block,event_ids:['E005'],scene_block_id:'S2'}
 assert.equal(continuityBindings(a.plan,a.reading,{scene_blocks:[a.block,other]},{},a.handoff).size,0)
})

test('同场放置、指示性发言、原位回看由已审剧本三行共同印证，补挂不推断持有人',async()=>{
  const {bindPlacedResult}=await import('../src/production/continuity-bindings.mjs')
  const props=[{id:'P1',name:'星星贴纸'},{id:'P2',name:'书包'},{id:'P3',name:'水杯'}]
  const shots=['小安把星星贴纸留在书包侧面','小安开口说话','小林看着书包上的星星'].map((action,i)=>({
    action,id:'S'+i,modality:'ref_video',sceneLine:1,spatial:{sceneId:'L'},eventIds:['E'+i],
    bindings:i===0?props:i===1?[]:[props[1]]}))
  Object.assign(shots[1],{mode:'on_screen',speaker:'小安',dialogue:'这个留给你。'})
  const block={scene_id:'L',scene_block_id:'B',event_ids:['E0','E1','E2'],prop_ids:['P1','P2','P3'],
    action_and_dialogue:shots.map(r=>r.dialogue?{type:'dialogue',speaker:r.speaker,line:r.dialogue}:{type:'action',content:r.action+'。'})}
  const run=(edit=()=>{})=>{
    const [clips,b,assets]=structuredClone([shots,block,props]),r=new Map(),edits={}
    edit(clips,b,assets,edits)
    bindPlacedResult({clips},{scene_blocks:[b]},edits,assets,r)
    return [...r].map(([k,v])=>[k,v.map(x=>[x.id,x.holder])])
  }
  assert.deepEqual(run(),[['S1',[['P1',undefined],['P2',undefined]]],['S2',[['P1',undefined]]]])
  for(const edit of [s=>s[1].spatial.offscreenIds=['P1'],s=>s[1].spatial.lock={},s=>s[2].sceneLine=2,
    s=>s[1].mode='voice_over',s=>s[1].action='小安打开书包',(_,b)=>b.action_and_dialogue.reverse(),
    (_,b)=>b.prop_ids.pop()&&b.prop_ids.pop(),(_,b,p)=>p.push({id:'P4',name:'星星卡片'}),
    (_,b,p,e)=>e.S0={edited:true}])assert.deepEqual(run(edit),[])
})

test('新生成的关键帧进独审前校验逐槽用途，保留旧稿回读兼容',()=>{
 const shot={shot_id:'X',ai_mode:'ref_video',refs:['L','P'],visual_specs:[{id:'L',kind:'scene'},{id:'P',kind:'prop'}]}
 const slots=[{asset_id:'L',purpose:'scene'},{asset_id:'P',purpose:'prop'}]
 const data={image_tasks:[{shot_id:'X',task_type:'I2V_KEYFRAME',reference_slots:slots}]}
 const check=requirePurpose=>referenceErrors('10',[shot],data,{},{requirePurpose})
 assert.deepEqual(check(true),[])
 for(const v of ['voice','unknown',undefined]){
   slots[1].purpose=v
   assert.match(check(true).join(''),/X reference_slots 第 2 项.*purpose/)
   assert.deepEqual(check(false),[])
 }
})

test('已审的原位确认跨观察镜结束提物，重新拿起、别处放置、手动状态和锁定不得推定',async()=>{
 const {bindPlacedResult}=await import('../src/production/continuity-bindings.mjs')
 const props=[{id:'P',name:'星星贴纸'},{id:'B',name:'书包'}]
 const run=(edit=()=>{})=>{
   const clips=['小安轻轻把星星贴纸放在书包侧面','小林看向小安的手','小安把星星贴纸留在书包侧面','小安开口说话','小林看着书包上的星星'].map((action,i)=>({
     action,id:'s'+i,modality:'ref_video',sceneLine:1,spatial:{sceneId:'L'},eventIds:['E'+i],
     visualState:i===0||i===2?[{id:'P',visible:true,holderId:'A',holder:'小安'}]:[],bindings:i===0||i===2?props:i===4?[props[1]]:[]}))
   Object.assign(clips[3],{mode:'on_screen',speaker:'小安',dialogue:'这个留给你。'})
   const assets=[{kind:'character',id:'A',name:'小安'}],edits={},r=new Map()
   edit(clips,assets,edits)
   const block={scene_id:'L',scene_block_id:'B',event_ids:clips.flatMap(c=>c.eventIds),prop_ids:['P','B'],
     action_and_dialogue:clips.map(c=>c.dialogue?{type:'dialogue',speaker:c.speaker,line:c.dialogue}:{type:'action',content:c.action+'。'})}
   bindPlacedResult({clips,assets},{scene_blocks:[block]},edits,props,r)
   return r.get('s0')?.[0]
 }
 assert.equal(run().release,true)
 assert.equal(run().holder,'A')
 for(const edit of [s=>s[1].action='小林看向小安，小安重新拿起贴纸',s=>s[0].action='小安把星星贴纸放在书包内',
   s=>s[1].spatial.lock={},s=>s[0].propStates=[{id:'P',holder:'A'}],s=>s[0].visualState[0].holderId='B',
   s=>s[0].visualState[0].quantity=2,(_,a)=>a.push({kind:'character',id:'B',name:'小安'}),(_,a,e)=>e.s0={edited:true}])
    assert.equal(run(edit),undefined)
})

test('持有人变化须有原稿与交付记录，不能用于改机位、改锁稿或覆盖返工任务',async()=>{
 const {holderBase,reviewPlacedResult}=await import('../src/production/input-reuse.mjs')
 const {sourceKey}=await import('../src/crew/workflow.mjs')
 const role={id:'04',upstream:[]}
 const shot={shot_id:'X',visual_state:[{id:'P',name:'钥匙',holder:'小安',holderId:'C'}]}
 const previous=[{id:'X',visualState:shot.visual_state}]
 const project={shots:[{...shot,visual_state:[{...shot.visual_state[0],holder:null,holderId:null}]}]}
 const prior={project_id:'t',model:'pool/selected',source_key:sourceKey({shots:[shot]},role),auto_draft:true,mode:'draft',
   stage_reviewed:true,status:'DRAFT',generation_status:'completed',audit_status:'passed',review_policy:'v'}
 const s={outputs:{'04':prior},runId:'t',engine:'v',selection:{provider:'pool',model:'selected'},approvalMode:'automatic',partial:{},checkpoints:{},trace:[]}
 const get=()=>holderBase(s,project,role,previous)
 const proof=get()
 assert.deepEqual(proof.changed,['X'])
 const bridge={stageReview:true,completeJson:()=>assert.fail('缺少已审交付记录，不得发送')}
 assert.equal(await reviewPlacedResult(s,project,role,proof,bridge),undefined)
 project.shots[0].camera='换机位'
 assert.equal(get(),undefined)
 delete project.shots[0].camera
 prior.human_decision={action:'lock'}
 assert.equal(get(),undefined)
})

test('挂图校验限缩到真实报错行，缺镜、锁稿或跨岗问题不拼接候选',async()=>{
 const {referenceRedo}=await import('../src/crew/reference-coverage.mjs')
 const ids=['CLIP_005','CLIP_006','CLIP_007']
 const data={status:'REVIEW',image_tasks:ids.map(shot_id=>({shot_id,task_type:'I2V_KEYFRAME',
    reference_slots:[{asset_id:'P',purpose:shot_id===ids[2]?'prop；状态未出现':'prop'}]}))}
 const batch=ids.map(shot_id=>({shot_id,ai_mode:'ref_video',refs:['P']}))
 const issues=referenceErrors('10',batch,data,{},{requirePurpose:true})
 const picked=referenceRedo('10',ids,data,issues)
 assert.deepEqual(picked.ids,[ids[2]])
 assert.equal(picked.previous,data)
 assert.equal(referenceRedo('10',ids,data,[...issues,'CLIP_006 缺少时窗']),undefined)
 assert.equal(referenceRedo('10',ids,data,[...issues,'CLIP_008 reference_slots 未授权']),undefined)
 assert.equal(referenceRedo('10',ids,{...data,locked:true},issues),undefined)
 assert.equal(referenceRedo('10',ids,{...data,image_tasks:data.image_tasks.slice(1)},issues),undefined)
 const all=ids.map(id=>id+' asset_refs 顺序错误')
 assert.equal(referenceRedo('11',ids,{shots:data.image_tasks},all),undefined)
 assert.deepEqual(referenceRedo('11',ids,{shots:data.image_tasks},all.slice(1)).ids,ids.slice(1))
})

test('构图道具已进入10清单，11只去除逐字重复的末尾；错序、越权、锁定和缺项仍拦截',async()=>{
 const {collapseFramingEcho,videoSlotBrief,referenceErrors}=await import('../src/crew/reference-coverage.mjs')
 const shot_id='CLIP_002',refs=['L001','P002','P003'],framing_refs=refs.slice(1)
 const shot={shot_id,ai_mode:'ref_video',refs,framing_refs}
 const image={stage_reviewed:true,data:{image_tasks:[{shot_id,task_type:'I2V_KEYFRAME',reference_slots:refs.map(asset_id=>({asset_id,purpose:'prop'}))}]}}
 const echo=[...refs,...framing_refs]
 const data={shots:[{shot_id,asset_refs:echo,action_sequence:{落点:'原文'}}]}
 const original=structuredClone(data)
 assert.ok(videoSlotBrief([shot],image).includes(JSON.stringify(refs)))
 const repair=(d,img=image,ids=[shot_id])=>collapseFramingEcho(d,[shot],img,ids)
 assert.equal(repair(data).length,1)
 assert.deepEqual(data.shots[0],{...original.shots[0],asset_refs:refs})
 assert.deepEqual(referenceErrors('11',[shot],data,{'10':image}),[])
 assert.equal(repair(data).length,0)
 for(const asset_refs of [refs.slice(1),[...echo,'P005'],[...refs,'P003','P002'],[...refs,'P002']]){
   const bad={shots:[{shot_id,asset_refs}]}
   assert.equal(repair(bad).length,0)
   assert.equal(referenceErrors('11',[shot],bad,{'10':image}).length,1)
 }
 assert.equal(repair({...original,locked:true}).length,0)
 assert.equal(repair({shots:[{...original.shots[0],approved:true}]}).length,0)
 assert.equal(repair(original,{...image,stage_reviewed:false}).length,0)
 assert.equal(repair(original,image,[]).length,0)
 assert.deepEqual(original.shots[0].asset_refs,echo)
})

test('明确光向的正文保留摄影引文，退修按两个实际引用核查，场景异议不跨岗',async()=>{
 const {lightPositionLabel}=await import('../src/production/shot-master.mjs')
 const {resolveReviewOwner}=await import('../src/production/dispatch.mjs')
 const key_light='画外西南侧主光，朝北机位中投影位于画面左侧',shadow_detail='阴影投向画面右侧'
 const shot_id='CLIP_001',c={shot_id,lighting:{key_light},shadow_detail}
 const lock={view:{eye:[0,-3],target:[0,0]}}
 assert.match(lightPositionLabel(c,lock),/灯位/)
 assert.equal(lightPositionLabel(c,{...lock,mirrored:true}),'')
 assert.equal(lightPositionLabel({...c,shadow_detail:'阴影投向画面左侧'},lock),'')
 assert.equal(lightPositionLabel({...c,lighting:{key_light:key_light.replace('左','右')}},lock),'')
 const t={owner:'08',shot_ids:[shot_id],code:'camera',message:'compiled_prompt “阴影投向画面右侧”与“朝北机位中投影位于画面左侧”矛盾'}
 const out={'05':{stage_reviewed:true,generation_status:'completed',data:{shot_camera_specs:[c]}},'11':{data:{shots:[{shot_id}]}}}
 const route=(msg=t.message,final=key_light+'；'+shadow_detail)=>resolveReviewOwner({...t,message:msg},{final_segments:[{shot_id,compiled_prompt:final}]},out).owner
 assert.equal(route(),'05')
 assert.equal(route(t.message,key_light),'08')
 assert.equal(route(t.message+'，场景主档有误'),'08')
 assert.equal(route(t.message.replace('左','右')),'08')
 out['08']={data:{light_source:key_light}}
 assert.equal(route(),'08')
})
