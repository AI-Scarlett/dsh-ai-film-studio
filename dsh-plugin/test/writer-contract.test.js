import test from 'node:test'
import assert from 'node:assert/strict'
import {writerIssues,writerBrief,bindWriterFacts} from '../src/crew/writer-contract.mjs'
import {runCrewRole} from '../src/crew/runner.mjs'
import {crewSnapshot} from '../src/production/run-store.mjs'
import {planAudio,voiceWindows} from '../src/production/audio.mjs'
import {sceneNotes} from '../src/crew/first-pass.mjs'

function fixture(count=2){
 const source={oii:true,characters:[{id:'C1',name:'顾言'}],scenes:[{id:'L1',name:'站台'}],props:[{id:'P1',name:'票'}],dialogues:[{id:'D1',characterId:'C1',speaker:'顾言',text:'到了。',mode:'voice_over'}],shots:[]}
 const data={scene_blocks:[]}
 for(let i=0;i<count;i++){
  const id='S'+(i+1), event='E'+(i+1)
  source.shots.push({id,eventIds:[event],dialogueIds:i?[]:['D1'],startSec:i,endSec:i+1,oii:{sceneId:'L1',castIds:i?['C1']:[],propIds:['P1']}})
  data.scene_blocks.push({scene_block_id:id,scene_id:'L1',scene_name:'站台',characters:['顾言'],visible_ids:i?['C1']:[],voice_only_ids:i?[]:['C1'],prop_ids:['P1'],beat_result:'车门已开',prop_states:[{prop_id:'P1',from:'右手',to:'右手'}],action_and_dialogue:[...i?[]:[{type:'dialogue',speaker:'顾言（画外音）',line:'到了。'}],{type:'action',content:'车门打开',after_dialogue_id:'D1'}]})
 }
 return {project:{project_id:'test',storyboard_settings:{},shots:[],screenplays:[{version:1,body:'站台。顾言（画外音）：“到了。”'}],writer_source:source,writer_clips:[{sourceShotId:'S1',dialogueIds:['D1'],dialogue:'到了。',clocks:{spokenSec:1.2},editSec:1}]},data}
}

test('writer contract rejects drift in each dimension and binds only verified source indices',()=>{
 const {project,data}=fixture();assert.deepEqual(writerIssues(project,data),[])
 const bound=bindWriterFacts(project,data);assert.equal(bound.scene_blocks[0].timing_review.length,1)
 assert.equal(bound.scene_blocks[1].end_sec,2);assert.deepEqual(bound.scene_blocks[1].event_ids,['E2'])
 assert.match(sceneNotes(bound,[{shot_id:'x',source_shot_id:'S2'}]).x,/P1：右手→右手/)
 for(const change of [b=>b.scene_id='L2',b=>b.visible_ids=['C1'],b=>b.characters.push('照片中的陌生人'),b=>b.action_and_dialogue.reverse(),b=>b.action_and_dialogue[0].speaker='顾言',b=>b.start_sec=9,b=>b.event_ids=['E2'],b=>b.prop_states[0].to='地上',b=>b.beat_result='']){
  const copy=structuredClone(data);change(copy.scene_blocks[0]);assert.ok(writerIssues(project,copy).length,change.toString())
 }
 project.writer_source.credentials='secret';assert.ok(!writerBrief(project).includes('secret'))
})

test('writer verifies event ownership even for a screenplay with no shot times',()=>{
 const {project,data}=fixture();const s=project.writer_source;s.oii=false;s.events=[{id:'E1'},{id:'E2'}];s.dialogues[0].eventId='E1'
 data.scene_blocks.forEach((b,i)=>b.event_ids=['E'+(i+1)])
 assert.deepEqual(writerIssues(project,data),[]);data.scene_blocks.pop();assert.match(writerIssues(project,data).join(),/无声动作/)
})

async function run(n,reply){
 const {project,data}=fixture(n);const state={history:[],outputs:{},trace:[],checkpoints:{},partial:{}}
 const calls=[];const bridge={complete:async({prompt})=>{calls.push(prompt);return JSON.stringify(reply(prompt,structuredClone(data),calls.length))}}
 const {output}=await runCrewRole({bridge,project,store:crewSnapshot(state,()=>{}),roleId:'01',model:{provider:'fixture',model:'offline'},autoDraft:true,skip_upstream_reason:'offline'})
 return {calls,output,state}
}

test('writer re-requests only the bad scene and refuses overwrite of the accepted opener',async()=>{
 const {calls,output}=await run(2,(prompt,data,n)=>{
  if(n===1)data.scene_blocks[1].scene_id='bad'
  if(n===2)data.scene_blocks[0].beat_result='非法更改'
  if(n===3)data.scene_blocks.shift()
  return data
 });assert.equal(calls.length,3);assert.match(calls[1],/S2：场景应为 L1/);assert.equal(output.generation_status,'completed');assert.equal(output.data.scene_blocks[0].beat_result,'车门已开')
 const bad=await run(2,(_,data)=>{data.scene_blocks.pop();return data});assert.equal(bad.calls.length,3);assert.equal(bad.state.history.length,0);assert.equal(bad.output.generation_status,'partial')
})

test('long scene lists batch below the output limit; state is carried and published only once',async()=>{
 const {calls,output,state}=await run(38,(prompt,data)=>{
  const ids=prompt.match(/本批只交 ([^，]+)/u)[1].split('、');return {scene_blocks:data.scene_blocks.filter(b=>ids.includes(b.scene_block_id))}
 });assert.equal(calls.length,3);assert.match(calls[1],/上批末尾及道具状态：.*车门已开.*右手/);assert.equal(output.data.scene_blocks.length,38);assert.equal(state.history.length,1)
})

test('resuming a failed writer batch reuses only validated blocks from the same inputs',async()=>{
 const {project,data}=fixture(38),state={history:[],outputs:{},trace:[],checkpoints:{},partial:{}}
 const store=crewSnapshot(state,()=>{}),starts=[]
 let interrupt=true
 const bridge={complete:async({prompt})=>{
  const ids=prompt.match(/本批只交 ([^，]+)/u)[1].split('、');starts.push(ids[0])
  if(interrupt && ids[0]==='S18')throw new Error('fixture interruption')
  return JSON.stringify({scene_blocks:data.scene_blocks.filter(b=>ids.includes(b.scene_block_id))})
 }}
 const execute=()=>runCrewRole({bridge,project,store,roleId:'01',model:{provider:'fixture',model:'offline'},autoDraft:true,skip_upstream_reason:'offline'})
 assert.equal((await execute()).output.generation_status,'partial');assert.equal(state.history.length,0)
 interrupt=false
 assert.equal((await execute()).output.data.scene_blocks.length,38)
 assert.deepEqual(starts,['S1','S18','S18','S35']);assert.equal(state.checkpoints['01'],undefined)
})

test('explicit music ranges are not equalized; offscreen dub proposals never move native or visible speech',()=>{
 const clips=[0,1,2].map(i=>({id:String(i),startSec:i,endSec:i+1,editSec:1,spatial:{sceneId:'L'},clocks:{spokenSec:1.4}}))
 const result=planAudio({musicBrief:'00:00–00:01：起 → 00:02–00:03：停'},clips)
 assert.deepEqual(result.musicTimeline.map(m=>[m.startSec,m.endSec]),[[0,1],[2,3]])
 for(const [route,mode,ok] of [['post','voice_over',true],['native','voice_over',false],['post','on_screen',false]]){
  const tracks=structuredClone(result.tracks);Object.assign(tracks[1],{dialogue:'测试',sourceMode:mode,speechRoute:route});voiceWindows(clips,tracks)
  assert.equal(!!tracks[1].speechReview.proposal,ok);assert.equal(tracks[1].endSec,2)
  if(ok)assert.equal(tracks[1].speechReview.proposal.endSec,2.4)
 }
})

test('annotated cast entry is normalized only for a uniquely evidenced actor, without resubmitting the other shots',async()=>{
 const {project,data}=fixture(19),state={history:[],outputs:{},trace:[],checkpoints:{},partial:{}}
 const first=data.scene_blocks[0]
 first.characters=['顾言（手部入画、画外音）']
 first.visible_ids=project.writer_source.shots[0].oii.castIds=['C1']
 const calls=[]
 const bridge={stageReview:true,complete:async({prompt})=>{
   const ids=prompt.match(/本批只交 ([^，]+)/u)[1].split('、');calls.push(ids)
   return JSON.stringify({scene_blocks:data.scene_blocks.filter(b=>ids.includes(b.scene_block_id))})
 },completeJson:async()=>({decision:'pass',issues:[],patches:[]})}
 const {output}=await runCrewRole({bridge,project,store:crewSnapshot(state,()=>{}),roleId:'01',model:{provider:'fixture',model:'offline'},autoDraft:true,skip_upstream_reason:'test'})
 assert.equal(calls.length,2)
 assert.deepEqual(output.data.scene_blocks[0].characters,['C1'])
 assert.deepEqual(output.data.scene_blocks[0].action_and_dialogue,first.action_and_dialogue)
 assert.ok(output.stage_reviewed)
 assert.equal(first.characters[0],'顾言（手部入画、画外音）')
})

test('one invalid roster is repaired in an isolated request before the complete batch is reviewed',async()=>{
 for(const forged of [false,true]){
  const {project,data}=fixture(3),state={history:[],outputs:{},trace:[],checkpoints:{},partial:{}}
  data.scene_blocks[1].characters=['未登记人物']
  let generations=0,requests=0,reviewed=0
  const bridge={stageReview:true,complete:async()=>{generations++;return JSON.stringify(data)},completeJson:async req=>{
    const p=JSON.parse(req.prompt)
    if(p.stage==='crew_writer_roster'){
      requests++
      assert.equal(req.repair,true)
      assert.deepEqual(p.rows.map(r=>r.id),['S2'])
      assert.ok(!req.prompt.includes('车门打开'))
      assert.equal(req.maxTokens,1024)
      return {rows:[{id:'S2',characters:['C1'],...(forged?{beat_result:'越权'}:{})}]}
    }
    assert.equal(p.stage,'crew_screenwriter')
    assert.equal(p.draft.scene_blocks.length,3)
    assert.deepEqual(p.draft.scene_blocks[1].characters,['C1'])
    reviewed++
    return {decision:'pass',issues:[],patches:[]}
  }}
  const {output}=await runCrewRole({bridge,project,store:crewSnapshot(state,()=>{}),roleId:'01',model:{provider:'fixture',model:'offline'},autoDraft:true,skip_upstream_reason:'test'})
  assert.equal(generations,1)
  assert.equal(requests,forged?2:1)
  assert.equal(reviewed,forged?0:1)
  assert.equal(state.history.length,forged?0:1)
  if(!forged){
   assert.ok(output.stage_reviewed)
   assert.deepEqual(output.data.scene_blocks[1].action_and_dialogue,data.scene_blocks[1].action_and_dialogue)
  }
 }
})

test('dense timed events split for output headroom without changing the boundaries for existing shot checkpoints',async()=>{
 const {writerSpans}=await import('../src/crew/writer-contract.mjs')
 const timed=Array.from({length:16},(_,i)=>({shotId:'S'+i,text:'说'.repeat(100),dialogueIds:['D'+i]}))
 assert.deepEqual(writerSpans(timed,true,8192),[[0,12],[12,16]])
 assert.deepEqual(writerSpans(timed,false,8192),[[0,16]])
 assert.deepEqual(writerSpans(timed.map(({shotId,...r})=>r),true,8192),[[0,16]])
 assert.deepEqual(writerSpans(timed.slice(0,2),true,1000),[[0,1],[1,2]])
})

test('原镜实名编号仍有效，名单中同名歧义不得当作已登记角色',()=>{
  const {project,data}=fixture()
  project.writer_source.characters.push({id:'C2',name:'庄莉',aliases:['阿言']})
  project.writer_source.characters[0].aliases=['阿言']
  assert.deepEqual(writerIssues(project,data),[])
  data.scene_blocks[1].characters.push('阿言')
  assert.ok(writerIssues(project,data).some(m=>m.includes('未登记角色')))
})

test('编剧实名与画内外冲突可在原预算内重交一次，持续冲突不能送审',async()=>{
 const {project,data}=fixture(1),state={history:[],outputs:{},trace:[],checkpoints:{},partial:{}}
 project.writer_source.oii=false
 project.writer_source.events=[{id:"E1",action:"顾言开门。",dialogueIds:[]}]
 project.story_handoff={world:{characters:[{character_id:'A1',name:'顾言'}]}}
 data.scene_blocks[0].voice_only_ids=[]
 const calls=[]
 const bridge={stageReview:true,complete:async req=>{
   calls.push(req)
   return JSON.stringify(data)
 },completeJson:async()=>assert.fail('冲突未解不得送审')}
 const run=()=>runCrewRole({bridge,project,store:crewSnapshot(state,()=>{}),roleId:'01',model:{provider:'fixture',model:'offline'},autoDraft:true,skip_upstream_reason:'test'})
 const {output}=await run()
 assert.match(output.parse_error,/实名与画内外登记冲突/u)
 assert.equal(output.error_code,'WRITER_CONTRACT')
 assert.equal(output.generation_status,'partial')
 assert.equal(state.history.length,0)
 assert.equal(calls.length,2)
 assert.equal(calls[1].repair,true)
 assert.match(calls[1].prompt,/S1 实名与画内外登记冲突.*visible_ids.*voice_only_ids/u)
 assert.deepEqual(data.scene_blocks[0].characters,['顾言'])
})

test('编剧首交在送审前退回时，首次独审的名单异议仍可用剩余一次重交且必须重审',async()=>{
 const {project,data}=fixture(2),state={history:[],outputs:{},trace:[],checkpoints:{},partial:{}}
 const sent=[],reviews=[]
 const bridge={stageReview:true,complete:async r=>{
  const draft=structuredClone(data)
  sent.push(r)
  if(sent.length===1)draft.scene_blocks[0].scene_id='L404'
  return JSON.stringify(draft)
 },completeJson:async r=>{
  reviews.push([sent.length,r.system])
  if(sent.length===3)return {decision:'pass',issues:[],patches:[]}
  return {decision:'repair',issues:['S1 人物名单需核对出镜依据'],patches:[
    {path:['scene_blocks',0,'beat_result'],basis:'source',value:'不可单独采用'},
    {path:['scene_blocks',0,'visible_ids'],basis:'source',value:['C1']}]}
 }}
 const {output}=await runCrewRole({bridge,project,store:crewSnapshot(state,()=>{}),roleId:'01',
  model:{provider:'fixture',model:'offline'},autoDraft:true,skip_upstream_reason:'test'})
 assert.equal(sent.length,3,output.parse_error)
 assert.equal(sent[2].repair,true)
 assert.match(sent[2].prompt,/人物名单需核对出镜依据/u)
 assert.equal(reviews.at(-1)[0],3)
 assert.ok(output.stage_reviewed)
 assert.equal(output.data.scene_blocks[0].beat_result,data.scene_blocks[0].beat_result)
 assert.deepEqual(output.data.scene_blocks[0].visible_ids,[])
})
