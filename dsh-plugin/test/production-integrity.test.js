import {reviewPass} from './fixtures/review.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {profileFixture} from './story-profiles.test.js'
import {auditGate} from '../src/audit-status.mjs'
import {parseDurationRange,validateStoryStructure} from '../src/story-development.mjs'
import {compareTurns,productionInputs,anchorMatches,protectedSpeechErrors} from '../src/source-contract.mjs'
import {writeStorySynopsis,writeCompleteStory,scoreScreenplay} from '../src/ai.mjs'
import {prepareMaterials} from '../src/preparation.mjs'
import {generateStory} from '../src/story-batches.mjs'
import {validShotIR} from './fixtures/shot-ir.mjs'
import {auditProductionArtifact,detectDeterministicFindings} from '../src/production-constraints.mjs'
import {auditDelivery} from '../src/production/audit.mjs'
import {planProduction} from '../src/production/plan.mjs'
import {jointRead} from '../src/production/joint-reader.mjs'
import {runCrewRole} from '../src/crew/runner.mjs'
import {crewSnapshot} from '../src/production/run-store.mjs'
import {reviewDelivery,DIMENSIONS} from '../src/exporters/quality.mjs'

const selection={provider:'fixture',model:'local'},current=()=>selection
const pass={decision:'pass',patches:[],issues:[]}
const fail=code=>Object.assign(new Error(code),{code})

test('mixed units, timecodes and episode constraints',()=>{
  for(const [text,min,max] of [['1分30秒',90,90],['01:30',90,90],['1-2分钟',60,120],['每集50-70 秒',50,70],['1分30秒到2分',90,120]]){
    assert.deepEqual(parseDurationRange(text),{minSec:min,maxSec:max,label:text})
  }
  assert.throws(()=>parseDurationRange('01:77'))
  const result=validateStoryStructure({beat_sheet:[{beat_id:'B1',episode_no:99}],episode_outlines:[]},{project_setup:{budget_lock:{episodes:1}}})
  assert.equal(result.ok,false)
})

test('dialogue order, split turns, speaker, voice and location are checked against the source',()=>{
  const body='第一场\n甲：车到了。\n乙：车到了。\n甲（画外音）：再见。'
  const pieces=['甲：车','甲：到了。','乙：车到了。','甲（画外音）：再见。'].map((dialogue,id)=>({id,dialogue}))
  const compare=shots=>compareTurns({screenplay:{body},shots})
  assert.deepEqual(compare(pieces).matches[0].shots,[0,1])
  assert.equal(compare(pieces).matches.length,3)
  assert.equal(compare([{dialogue:'丙：车到了。'}]).missing.length,3)
  assert.equal(compare(pieces.slice(0,2)).missing.length,2)
  assert.equal(compare([...pieces.slice(0,3),{dialogue:'甲：再见。'}]).missing.length,1)
  assert.equal(compare([...pieces,{dialogue:'甲：再见。',id:9}]).extra.length,1)
  assert.equal(anchorMatches(body,{script_anchor:'捏造的车票'}),false)
  assert.equal(anchorMatches(body,{script_anchor:'。'}),false)
  assert.equal(anchorMatches('【时间点】T01｜车站\n下车。\n【时间点】T02｜港口\n下船。',{script_anchor:'下船。',timeline_id:'T01'}),false)
  assert.equal(compareTurns({screenplay:{body:'甲：来。乙：走。'},shots:[{dialogue:'甲：来。乙：走。'}]}).matches.length,2)
  assert.equal(protectedSpeechErrors('临走说：“再见。”','没有告别',{requirement:'保留原句'}).length,1)
})

test('only known names and identifiers establish a shot identity',()=>{
  const input={asset_bible:{characters:[{name:'甲'}]},knownAssets:{props:[{id:'P1',name:'箱'}]},visual_events:[{id:'E1'}]}
  const ids=productionInputs(input,{characters:[{name:'甲',id:'C1'},{name:'乙',id:'C2'}],items:[{name:'伞',id:'P1'}]})
  assert.deepEqual(ids.knownAssets.characters,[{id:'C1',name:'甲'}])
  assert.equal(ids.asset_conflicts.length,1)
  assert.equal(ids.visual_events.length,1)
})

test('first readable story uses just prose and a review and enforces the user constraints',async()=>{
  const labels=[]
  const story={title:'末班车',character_bios:[{name:'女儿',tier:'A',portrait:'背包藏药',inner:'想走又不放心',relationships:'惦记父亲',choice:'放弃坐车',behavior:'下车送药',evidence:'她冲下车'},{name:'父亲',tier:'C',behavior:'收药',evidence:'把药递给父亲'}],body:'末班车快开了。她本来打算一走了之，却发现父亲的药还在自己的包里。她冲下车，把药递给父亲。车开走了。',ending:'车开走了。',events:['下车送药']}
  const bridge={current,stageReview:true,completeJson:async req=>{
    labels.push(req.label)
    assert.match(req.prompt,/保留父亲/)
    return req.label.startsWith('智能复核')?reviewPass(req):story
  }}
  const request={readableStory:true,seed:'末班车',requirement:'保留父亲',duration:'60秒'}
  const draft=await writeStorySynopsis(bridge,request)
  assert.equal(labels.length,2)
  assert.equal(draft.synopsis,story.body)
  assert.equal(draft.asset_bible,undefined)
  assert.equal(draft.approved,false)
  story.ending=''
  await assert.rejects(writeStorySynopsis(bridge,request),{code:'STAGE_REVIEW_BLOCKED'})
  await assert.rejects(writeCompleteStory({current,stageReview:true,completeJson:async req=>req.label.startsWith('智能复核')?pass:{body:'林夏'}},{synopsis:'归家'}),{code:'STAGE_REVIEW_BLOCKED'})
})

test('a blocked draft never starts a paid downstream operation even with preview requested',async()=>{
  let called=0
  await assert.rejects(prepareMaterials({bridge:{current,completeJson:async()=>{called++}},request:{stage:'breakdown',input:{stage:'screenplay',body:'第一场',status:'blocked'},previewBlocked:true}}),/上游未通过/)
  assert.equal(called,0)
})

test('uncertain timeout does not resubmit, batch recovery skips committed text, world and profiles',async()=>{
  let calls=0
  const call={prompt:'写故事',selection}
  await assert.rejects(generateStory({completeJson:async()=>{calls++;throw Object.assign(fail('LLM_TIMEOUT'),{details:{retryable:false,output_chars:300,billed:true}})}},call,'归家'),{code:'LLM_TIMEOUT'})
  assert.equal(calls,1)
  const db=new Map(),store={loadCheckpoint:id=>db.get(id),saveCheckpoint:({checkpointId,document})=>db.set(checkpointId,structuredClone(document))}
  const labels=[]
  let interrupt=true
  const bridge={completeJson:async req=>{
    labels.push(req.label)
    if(!req.label)throw fail('LLM_OUTPUT_LIMIT')
    if(req.label.includes('正文与时间线'))return {body:'林夏走了。',ending:'走了。',timeline:[{id:'T01'}],characters:['林夏'],scenes:['车站'],props:[]}
    if(req.label.includes('世界设定'))return {world:{era:'1999'}}
    if(req.label.includes('characters'))return {characters:[{name:'林夏'}]}
    if(interrupt)throw fail('BUDGET_EXCEEDED')
    return {scenes:[{name:'车站'}]}
  }}
  const run=()=>generateStory(bridge,call,'归家',{store,projectId:'p1'})
  await assert.rejects(run(),{code:'BUDGET_EXCEEDED'})
  interrupt=false
  const result=await run()
  assert.equal(result.asset_bible.scenes.length,1)
  assert.equal(labels.length,6)
  assert.equal([...db.values()][0],null)
})

test('only failed scoring models run again and an explicit refresh reruns all',async()=>{
  const db=new Map(),calls=[]
  const bridge={current,completeJson:async({selection})=>{
    calls.push(selection.model)
    if(selection.model==='other' && calls.length===2)throw fail('LLM_TIMEOUT')
    return {score:85}
  }}
  const req={body:'第一场\n下车。',models:[selection,{...selection,model:'other'}],scoreStore:{cachedScore:k=>db.get(k),cacheScore:(k,v)=>db.set(k,v)}}
  assert.equal((await scoreScreenplay(bridge,req)).results[1].ok,false)
  assert.equal((await scoreScreenplay(bridge,req)).results[1].ok,true)
  assert.equal((await scoreScreenplay(bridge,req)).cached,true)
  assert.deepEqual(calls,['local','other','other'])
  await scoreScreenplay(bridge,{...req,forceRefresh:true})
  assert.equal(calls.length,5)
})

test('full long-board coverage and no pass after a failed batch',async()=>{
  const text=Array.from({length:24},(_,i)=>validShotIR({shot_id:'S'+i}))
  const original=await auditProductionArtifact({bridge:{current,completeJson:async()=>({findings:[]})},selection,stage:'breakdown',text})
  assert.equal(original.status,'blocked')
  assert.equal(original.model_checked,true)
  assert.ok(original.findings.some(f=>f.category==='state_transition'))
  for(const shot of text)shot.start_state=shot.end_state
  let checkpoint
  const checkpointStore={loadCheckpoint:()=>checkpoint,saveCheckpoint:({document})=>{checkpoint=structuredClone(document)}}
  for(const stop of [false,true]){
    let calls=0
    const bridge={current,completeJson:async()=>{calls++;if(stop && calls===2)throw fail('LLM_TIMEOUT');return {findings:[]}}}
    const result=await auditProductionArtifact({bridge,selection,stage:'breakdown',text,checkpointStore})
    assert.ok(calls>=2)
    assert.equal(result.batches.at(-1).end,JSON.stringify(text,null,2).length)
    assert.equal(result.status,stop?'partial':'passed')
    if(stop){
      const prior=calls
      const resumed=await auditProductionArtifact({bridge,selection,stage:'breakdown',text,checkpointStore})
      assert.equal(resumed.status,'passed')
      assert.equal(calls-prior,1)
      assert.equal(checkpoint,null)
    }
  }
})

test('equivalent states and declared cuts pass, reverse action does not',async()=>{
  const count=(s,t)=>detectDeterministicFindings({stage:'breakdown',text:JSON.stringify({shots:[{scene_id:'A',end_state:{position:'门口',hand:'空手'}},{scene_id:s,start_state:t,discontinuity_reason:s==='B'?'十年后':'',independent_start:s==='B'}]})}).filter(r=>r.category==='state_transition').length
  assert.equal(count('A',{hand:'空手',position:'门口'}),0)
  assert.equal(count('B',{position:'站台',hand:'提箱'}),0)
  assert.ok(count('A',{position:'站台',hand:'提箱'})>0)
  const r=await planProduction({text:'第一场 站台\n小禾打开了车门。',options:{}})
  const changed=r.clips.map(c=>({...c,action:'关上车门',prompt:c.prompt.replaceAll('打开','关上')}))
  const a=auditDelivery(r.source,changed,r.options)
  assert.equal(a.ok,false)
  assert.equal(a.coverage.events.verified,false)
})

test('intent review sees adjacent cuts and the previous shot in the same scene, punctuation is insufficient',async()=>{
  const shots=['A','B','A'].map((scene_id,i)=>validShotIR({scene_id,shot_id:'S'+i,end_state:{origin:'S'+i}}))
  const prompts=shots.map(({shot_id})=>({shot_id,compiled_prompt:'她放下了皮箱。',structured_review:{passed:true},delivery_kind:'prompt_text'}))
  const inputs={}
  const bridge={current,completeJson:async req=>{
    const data=JSON.parse(req.prompt);inputs[data.shot_id]=data
    const fields='identity action direction hands props start_state end_state physics camera performance environment timeline sound continuity'.split(' ')
    return {shot_id:data.shot_id,checks:Object.fromEntries(fields.map(k=>[k,{passed:true,evidence:'。'}])),scores:Object.fromEntries(Object.keys(DIMENSIONS).map(k=>[k,0])),event_reviews:[]}
  }}
  const result=await reviewDelivery({project_id:'test',shots},prompts,{bridge})
  assert.equal(inputs.S2.previous_end.origin,'S1')
  assert.equal(inputs.S2.scene_previous_end.origin,'S0')
  assert.notEqual(result.status,'passed')
})

test('independent reading drains workers and resumes only unfinished parts',async()=>{
  let active=0,peak=0,interrupt=true
  const calls=[],checkpoint={},text=Array(4).fill('走'.repeat(7000)).join('\n')
  const bridge={completeJson:async({prompt})=>{
    const line=JSON.parse(prompt).lines[0][0]
    calls.push(line);peak=Math.max(peak,++active)
    await new Promise(resolve=>setImmediate(resolve));active--
    if(interrupt && line===1)throw fail('BUDGET_EXCEEDED')
    return {summary:'行走',cast:[],shots:[],turns:[],evidence:[line]}
  }}
  const run=()=>jointRead({text,source:{dialogues:[],shots:[],characters:[]},bridge,selection,checkpoint,concurrency:2})
  await assert.rejects(run(),{code:'BUDGET_EXCEEDED'})
  assert.equal(active,0);interrupt=false
  assert.equal((await run()).ok,true)
  assert.equal(peak,2)
  assert.deepEqual(calls.sort(),[1,1,2,3,4])
})

test('ordinary long screenplay resumes after successful events and reviews the complete assembly',async()=>{
  const events=Array.from({length:19},(_,i)=>({id:'E'+(i+1),text:'原文动作'+(i+1),dialogueIds:[],scriptScene:1}))
  const source={oii:false,events,dialogues:[],shots:[],characters:[],scenes:[],props:[]}
  const project={project_id:'events',auto_draft:true,storyboard_settings:{},shots:[],screenplays:[{version:1,body:events.map(e=>e.text).join('\n')}],writer_source:source,writer_clips:[]}
  const store=crewSnapshot({history:[],outputs:{},trace:[],checkpoints:{},partial:{}},()=>{})
  const calls=[]
  const bridge={stageReview:true,complete:async({prompt})=>{
    const ids=prompt.match(/本批只交 ([^，]+)/u)[1].split('、')
    calls.push(ids)
    if(calls.length===2)throw fail('BUDGET_EXCEEDED')
    return JSON.stringify({scene_blocks:ids.map(id=>({scene_block_id:id,event_ids:[id],scene_name:'站台',action_and_dialogue:[{type:'action',content:'小禾走到车门前。'}]}))})
  },completeJson:async()=>pass}
  const run=()=>runCrewRole({bridge,project,store,roleId:'01',model:selection,autoDraft:true,skip_upstream_reason:'test'})
  await assert.rejects(run(),{code:'BUDGET_EXCEEDED'})
  const {output}=await run()
  assert.equal(output.data.scene_blocks.length,19)
  assert.equal(output.assembly_review.attempts,1)
  assert.deepEqual(calls.map(ids=>ids.length),[17,2,2])
})


test('confirmed story text survives archive-only work even if the model writes replacement prose',async()=>{
  const body='林夏在候车室等车。她提起皮箱，登上列车。'
  const bible=profileFixture()
  bible.timeline=[{id:'T01',date:'1998-06-03',scene:'候车室',characters:['林夏'],props:['皮箱']}]
  const labels=[]
  const bridge={current,stageReview:true,completeJson:async req=>{
    labels.push(req.label)
    if(req.label.startsWith('智能复核'))return reviewPass(req)
    assert.equal(JSON.parse(req.prompt).body,body)
    return {body:'模型改写了结局。',character_bios:[{name:'林夏',tier:'B',choice:'赶车',behavior:'提箱登车',evidence:'她提起皮箱'}],asset_bible:bible}
  }}
  const result=await writeCompleteStory(bridge,{synopsis:body,preserve_story:true,require_asset_bible:true})
  assert.equal(result.body,body)
  assert.equal(labels.length,2)
  assert.match(labels[0],/从正文提取/)
})

test('audit state cannot conceal a blocker or reuse approval for a changed version',()=>{
  for(const status of ['blocked','partial','not_run','needs_review','passed_with_warnings','passed']){
    assert.equal(auditGate({status}).may_proceed,status.startsWith('passed'))
    assert.equal(auditGate({status,findings:[{severity:'blocker'}],errors:['未完成']}).status,'blocked')
  }
  const reviewed={status:'needs_review',fingerprint:'v1',human_approval:{at:'2026',reason:'已核',fingerprint:'v1'}}
  assert.equal(auditGate(reviewed).may_proceed,true)
  assert.equal(auditGate({...reviewed,fingerprint:'v2'}).may_proceed,false)
})
