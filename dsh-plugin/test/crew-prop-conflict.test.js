import test from 'node:test'
import assert from 'node:assert/strict'
import {runCrewRole} from '../src/crew/runner.mjs'
import {writerIssues} from '../src/crew/writer-contract.mjs'
import {crewSnapshot} from '../src/production/run-store.mjs'
const model={provider:'mock',model:'clock'}
const pass={decision:'pass',issues:[],patches:[]}
const repair=(info={})=>({decision:'repair',issues:['钥匙已经取出'],patches:Object.entries({kind:'source_conflict',reason:'同把钥匙在手，保留开锁目的',action_index:0,before:'从木盒取出钥匙',after:'举起手中钥匙',...info}).map(([k,value])=>({path:['edits',0,k],value,basis:'creative'}))})
function fixture(){
  const blocks=[],shots=[],source={oii:true,characters:[{id:'C1',name:'修钟人'}],props:[{id:'P1',name:'钥匙'}],scenes:[{id:'L1',name:'钟楼'}],shots,dialogues:[{id:'D1',speaker:'修钟人',characterId:'C1',text:'准点了。'}]}
  for(let i=1;i<=19;i++){
    const id='S'+String(i).padStart(3,'0'),props=[12,19].includes(i)?['P1']:[]
    const content=i===12?'从木盒取出钥匙，握在右手。':i===19?'从木盒取出钥匙，打开钟楼的锁。':'修钟人观察时针。'
    shots.push({id,eventIds:['E'+i],dialogueIds:i===19?['D1']:[],action:content,oii:{sceneId:'L1',scene:'钟楼',castIds:['C1'],propIds:props}})
    blocks.push({scene_block_id:id,scene_id:'L1',scene_name:'钟楼',characters:['C1'],visible_ids:['C1'],voice_only_ids:[],prop_ids:props,beat_result:i===19?'钟楼的锁打开':'观察时针',prop_states:props.map(prop_id=>({prop_id,from:'木盒内',to:i===12?'右手持钥匙':'锁孔中'})),action_and_dialogue:[{type:'action',content},...i===19?[{type:'dialogue',speaker:'修钟人',line:'准点了。'}]:[]]})
  }
  const state={history:[],outputs:{},trace:[],checkpoints:{},partial:{}},store=crewSnapshot(state,()=>{}),project={project_id:'clocktower',auto_draft:true,storyboard_settings:{},shots:[],screenplays:[{version:1,body:shots.map(r=>r.action).join('\n')}],writer_source:source,writer_clips:[]}
  const calls=[],bridge={stageReview:true,complete:async({prompt})=>{
    const ids=prompt.match(/本批只交 ([^，]+)/u)[1].split('、');calls.push(ids)
    return JSON.stringify({scene_blocks:blocks.filter(b=>ids.includes(b.scene_block_id))})
  }}
  const run=callback=>{
    bridge.completeJson=async req=>{
      assert.deepEqual(req.selection,model)
      const p=JSON.parse(req.prompt)
      return p.stage==='crew_prop_conflict'?callback(p):pass
    }
    return runCrewRole({bridge,store,project,roleId:'01',model,autoDraft:true,skip_upstream_reason:'test'})
  }
  return {project,blocks,run,state,calls}
}
test('clock repair: history at S012 and lock at S019 feed minimal action proposal, hard recheck, metering and assembly',async()=>{
  const {run,project,blocks,state,calls}=fixture(),original=structuredClone(project)
  const {output}=await run(({source,errors})=>{
    assert.equal(source.links[0].previous.id,'S012');assert.match(source.links[0].current.original,/从木盒/)
    if(errors.length)return repair()
    assert.match(source.proposed[0].actions[0],/举起手中钥匙/);return pass
  })
  assert.deepEqual(project,original);assert.equal(calls.length,2);assert.equal(output.status,'DRAFT')
  assert.equal(output.continuity_proposals[0].approved,false);assert.equal(output.assembly_review.status,'passed')
  const last=output.data.scene_blocks.at(-1)
  assert.equal(last.action_and_dialogue[0].content,'【衔接提案】举起手中钥匙，打开钟楼的锁。')
  assert.deepEqual(last.action_and_dialogue[1],blocks.at(-1).action_and_dialogue[1]);assert.deepEqual(last.prop_states,[{prop_id:'P1',from:'右手持钥匙',to:'锁孔中'}])
  assert.deepEqual(writerIssues(project,output.data),[]);assert.equal(state.trace.filter(e=>e.kind==='audit'&&e.shot_ids.includes('S019')).length,2)
})
test('invalid action or dialogue edit cannot rewrite facts or drop valid checkpoint; resume retries only failed batch',async()=>{
  const {run,state,calls}=fixture()
  await assert.rejects(run(()=>repair({after:'修改台词：天黑了。'})),{code:'STAGE_REVIEW_BLOCKED'})
  assert.equal(state.history.length,0);assert.ok(state.checkpoints['01'].draft.scene_blocks.length>=12)
  const first=calls[0];await run(({errors})=>errors.length?repair():pass)
  assert.equal(calls.length,3);assert.notDeepEqual(calls.at(-1),first);assert.equal(state.history.length,1)
})
test('critical source conflict requests clarification and preserves the prior batch; a blind pass cannot bypass physics',async()=>{
  const {run,state}=fixture()
  await assert.rejects(run(()=>({decision:'clarify',issues:['开锁动作是误导还是事实？'],patches:[]})),{code:'STAGE_NEEDS_CONFIRMATION'})
  await assert.rejects(run(()=>pass),{code:'STAGE_REVIEW_BLOCKED'})
  assert.ok(state.checkpoints['01']);assert.equal(state.history.length,0)
})
