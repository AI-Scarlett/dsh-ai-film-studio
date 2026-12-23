import test from 'node:test'
import assert from 'node:assert/strict'
import {runCrewRole} from '../src/crew/runner.mjs'
import {writerIssues} from '../src/crew/writer-contract.mjs'
import {crewSnapshot} from '../src/production/run-store.mjs'
import {sameGrip,propTerms} from '../src/crew/prop-transfers.mjs'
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

test('a verified change in grasp does not invent storage or move an object back to a prior pose',()=>{
  const source={characters:[{id:'a',name:'小华'},{id:'b',name:'小吴'}],
    props:[{id:'p',name:'5 元人民币纸币'},{id:'other',name:'15 元人民币纸币'}]}
  const aliases=propTerms(source.props).get('p')
  const check=(action,from='小华右手掌心与外套之间',visible_ids=['a'])=>sameGrip(source,[
    {prop_states:[{prop_id:'p',to:'小华向左伸出的右手'}]},
    {visible_ids,action_and_dialogue:[{type:'action',content:action}]},
    {prop_states:[{prop_id:'p',from}]}],0,2,'p',aliases)
  const valid='小华收回右手，将5元纸币夹在右手掌心与外套之间。'
  assert.ok(check(valid))
  for(const invalid of ['15元纸币','纸币','交给小吴的5元纸币','没有把5元纸币']){
    assert.equal(check(valid.replace('5元纸币',invalid)),false)
  }
  assert.equal(check(valid,'小华左手掌心与外套之间'),false)
  assert.equal(check(valid,'小吴右手掌心与外套之间'),false)
  assert.equal(check(valid,undefined,['b']),false)
})

test('changing a proposed action to an equivalent label clears stale edits only and requires recheck',async()=>{
  const f=fixture()
  let step=0
  const {output}=await f.run(p=>{
    if(!step++)return repair()
    if(step===2)return {decision:'repair',issues:['只统一起点'],patches:['kind','reason'].map((key,i)=>({
      path:['edits',0,key],basis:'source',value:i?'由模型重审当前动作':'equivalent'}))}
    assert.equal(p.draft.edits[0].action_index,-1)
    assert.equal(p.draft.edits[0].before,'')
    assert.equal(p.draft.edits[0].after,'')
    assert.deepEqual(p.source.proposed[0].actions,[f.blocks[18].action_and_dialogue[0].content])
    return pass
  })
  assert.equal(step,3)
  assert.equal(output.continuity_proposals[0].kind,'equivalent')
  await assert.rejects(fixture().run(()=>repair({kind:'equivalent'})),{code:'STAGE_REVIEW_BLOCKED'})
})

function bridgeFixture(){
  const f=fixture()
  f.blocks[17].action_and_dialogue[0].content='修钟人把钥匙收好，低头看表。'
  f.blocks[18].prop_states[0].from='木盒里'
  f.blocks[18].action_and_dialogue[0].content=f.project.writer_source.shots[18].action='从木盒里取出钥匙，打开钟楼的锁。'
  return f
}
function restoreBox(p,after='放进木盒里'){
  const k=p.source.editable.findIndex(r=>r.id==='S018')
  assert.ok(k>=0)
  assert.ok(!p.source.editable.some(r=>r.id==='S013'))
  const r=repair({kind:'bridge',reason:'明确已有收纳的落点，保留原镜开锁',action_index:-1,before:'',after:''})
  for(const [field,value] of Object.entries({before:'收好',after,reason:'后镜从木盒取出'}))r.patches.push({path:['middle',k,field],value,basis:'source'})
  return r
}
test('bridge restores a current-batch storage cue and keeps the source pickup, earlier batch and dialogue intact',async()=>{
  const {run,blocks,project,calls}=bridgeFixture()
  const {output}=await run(p=>{
    if(p.errors.length)return restoreBox(p)
    assert.match(JSON.stringify(p.source.proposed[0].between),/钥匙放进木盒里/)
    return pass
  })
  assert.equal(calls.length,2)
  assert.deepEqual(output.data.scene_blocks[11].action_and_dialogue,blocks[11].action_and_dialogue)
  assert.deepEqual(output.data.scene_blocks.at(-1).action_and_dialogue,blocks.at(-1).action_and_dialogue)
  assert.equal(output.data.scene_blocks.at(-1).prop_states[0].from,'木盒里')
  assert.equal(output.continuity_proposals.length,2)
  assert.ok(output.continuity_proposals.every(p=>!p.approved))
  assert.deepEqual(writerIssues(project,output.data),[])
})
test('bridge cannot invent an incompatible location, edit a committed shot or override the source',async()=>{
  for(const after of ['放进皮包里','放进木盒里']){
    const {run,project,blocks,state}=bridgeFixture()
    if(after==='放进木盒里')project.writer_source.shots[17].action=blocks[17].action_and_dialogue[0].content
    await assert.rejects(run(p=>restoreBox(p,after)),{code:'STAGE_REVIEW_BLOCKED'})
    assert.equal(state.checkpoints['01'].draft.scene_blocks.length,17)
  }
})

test('bridge can restore a missing retrieval only from a verbatim source action after evidenced storage',async()=>{
  const {run,project,blocks}=bridgeFixture()
  const final=blocks.at(-1)
  final.prop_states[0].from='手持钥匙'
  final.action_and_dialogue[0].content='右手握住钥匙，打开钟楼的锁。'
  const {output}=await run(p=>{
    if(!p.errors.length)return pass
    const r=restoreBox(p)
    for(const patch of r.patches){
      if(patch.path[0]==='edits' && patch.path[2]==='before')patch.value='右手握住钥匙'
      if(patch.path[0]==='edits' && patch.path[2]==='after')patch.value='从木盒里取出钥匙'
      if(patch.path[2]==='action_index')patch.value=0
    }
    return r
  })
  const end=output.data.scene_blocks.at(-1)
  assert.equal(end.prop_states[0].from,'木盒里')
  assert.equal(end.action_and_dialogue[0].content,'【衔接提案】'+project.writer_source.shots.at(-1).action)
  assert.equal(final.prop_states[0].from,'手持钥匙')
  assert.deepEqual(writerIssues(project,output.data),[])
})

test('a previous unapproved storage proposal is revised on a copy only, with the original pickup and locked dialogue',async()=>{
  for(const fail of [true,false]){
    const {run,blocks,state,project}=fixture()
    blocks[13].action_and_dialogue[0].content='修钟人把钥匙放在桌上，低头看表。'
    blocks[18].action_and_dialogue[0].content=project.writer_source.shots[18].action='从木盒内取出钥匙，打开钟楼的锁。'
    const before=structuredClone(blocks)
    const job=run(p=>{
      if(!p.errors.length)return fail?{decision:'clarify',issues:['仍有疑问']}:pass
      const k=p.source.editable.findIndex(e=>e.id==='S014')
      assert.ok(k>=0)
      assert.ok(!p.source.editable.some(e=>e.id==='S013'))
      assert.equal(state.checkpoints['01'].draft.scene_blocks[13].action_and_dialogue[0].content,before[13].action_and_dialogue[0].content)
      const r=repair({kind:'bridge',reason:'与后镜取用吻合',action_index:-1,before:'',after:''})
      for(const [field,value] of Object.entries({before:'放在桌上',after:'放进木盒内',reason:'后镜从木盒取出'}))r.patches.push({path:['middle',k,field],value,basis:'source'})
      return r
    })
    if(fail){
      await assert.rejects(job,{code:'STAGE_NEEDS_CONFIRMATION'})
      assert.equal(state.history.length,0)
      assert.equal(state.checkpoints['01'].draft.scene_blocks[13].action_and_dialogue[0].content,before[13].action_and_dialogue[0].content)
    }else{
      const {output}=await job
      assert.match(output.data.scene_blocks[13].action_and_dialogue[0].content,/放进木盒内/)
      assert.deepEqual(output.data.scene_blocks.at(-1).action_and_dialogue,before.at(-1).action_and_dialogue)
      assert.deepEqual(writerIssues(project,output.data),[])
      assert.ok(state.trace.some(e=>e.kind==='writer_backtrack'&&e.shot_ids.includes('S014')))
    }
    assert.deepEqual(blocks,before)
  }
})

test('before leaving the room only the known holder can retrieve a placed prop, even when a camera setup has a different id',async()=>{
  for(const invalid of [false,true]){
    const {run,blocks,project,state}=fixture()
    const s=project.writer_source
    s.scenes=[{id:'L1',name:'钟楼（正面）'},{id:'L2',name:'钟楼（侧面）'},{id:'L3',name:'户外'}]
    for(const i of [14,16,17,18]){
      s.shots[i].oii.sceneId=blocks[i].scene_id=i===14?'L2':'L3'
    }
    blocks[13].action_and_dialogue[0].content='修钟人把钥匙放稳在桌上，低头看表。'
    blocks[18].action_and_dialogue[0].content=s.shots[18].action='用手里的钥匙开锁。'
    let round=0
    const job=run(p=>{
      if(!p.errors.length)return pass
      const {beforeCut,choices}=p.source.pickups[0]
      assert.equal(beforeCut,'S016')
      assert.ok(choices.includes('修钟人从桌上取回钥匙'))
      if(!round++)return {decision:'route',issues:['前批未取回钥匙'],tickets:[{owner:'04',message:'前批未取回钥匙',code:'continuity',shot_ids:['S014']}],patches:[]}
      const answer=repair({kind:'pickup',action_index:-1,before:'',after:''})
      answer.issues=['I1：重新核实跨场取回动作']
      for(const [field,value] of Object.entries({action:invalid?'陌生人从桌上取回钥匙':'修钟人从桌上取回钥匙',reason:'同一地点离场前取回'}))
        answer.patches.push({basis:'creative',path:['retrievals',0,field],value})
      return answer
    })
    if(invalid){
      await assert.rejects(job,{code:'STAGE_REVIEW_BLOCKED'})
      assert.equal(state.history.length,0)
      assert.equal(state.checkpoints['01'].draft.scene_blocks[15].action_and_dialogue.length,1)
    }else{
      const {output}=await job
      assert.equal(output.stage_reviewed,true)
      assert.deepEqual(writerIssues(project,output.data),[])
      assert.equal(output.data.scene_blocks[18].prop_states[0].from,'手中')
      assert.match(output.data.scene_blocks[15].action_and_dialogue.at(-1).content,/修钟人从桌上取回钥匙/)
      assert.ok(output.continuity_proposals.every(p=>p.approved===false))
    }
  }
})

test('a stored object retains exactly one proposal marker after a scoped edit',async()=>{
  const {run,blocks}=bridgeFixture()
  blocks[17].action_and_dialogue[0].content='【衔接提案】修钟人把钥匙收好，低头看表。'
  const {output}=await run(p=>p.errors.length?restoreBox(p):pass)
  assert.equal(output.data.scene_blocks[17].action_and_dialogue[0].content,'【衔接提案】修钟人把钥匙放进木盒里，低头看表。')
})

test('a repeated object name in its container is not another object, and custody is checked against the source',async()=>{
  const {offscreenMoves,matchesMove,propTerms}=await import('../src/crew/prop-transfers.mjs')
  const action=content=>({type:'action',content})
  const src={props:[{id:'P1',name:'单反相机'}],characters:[{id:'A',name:'摄影师'},{id:'B',name:'助理'}],
    shots:[{id:'S1',action:'摄影师背着相机包。'},{id:'S2',action:'助理背着双肩包。'}]}
  const store={scene_block_id:'S2',action_and_dialogue:[action('摄影师腾出手。双手将相机连同肩带放进随身的相机包，放稳后松手。')]}
  const from='摄影师随身的相机包内（承接S2衔接提案）'
  const [move]=offscreenMoves([store],src)
  assert.equal(move?.to,'随身的相机包')
  const matches=(m,text,f=from)=>matchesMove(m,f,{action_and_dialogue:[action(text)]},propTerms(src.props).get('P1'))
  assert.ok(matches(move,'摄影师从随身的相机包里取出单反相机'))
  assert.ok(matches(move,'摄影师迅速从包里掏出单反相机'))
  for(const text of ['摄影师从双肩包里取出相机','助理从包里掏出相机','摄影师从包里拿出相机包','摄影师没有从包里取出相机','摄影师举起单反相机','摄影师从相机包外取出相机']){
    assert.equal(matches(move,text),false,text)
  }
  for(const bad of ['助理随身的相机包内','摄影师左侧的相机包内','摄影师随身的相机包外']){
    assert.equal(matches(move,'摄影师从随身的相机包里取出相机',bad),false)
  }
  src.shots.push({id:'S3',action:'摄影师拎着另一只背包。'})
  const [ambiguous]=offscreenMoves([store],src)
  assert.equal(matches(ambiguous,'摄影师从包里掏出相机'),false)
  assert.deepEqual(offscreenMoves([{action_and_dialogue:[action('摄影师收好相机包。')]}],src),[])
})

test('adjacent component reference requires a unique held item, the same scene note and actual pickup from the source container',async()=>{
  const {offscreenMoves,matchesMove,propTerms}=await import('../src/crew/prop-transfers.mjs')
  const src={characters:[{name:'摄影师'}],props:[{id:'camera',name:'单反相机'},{id:'key',name:'钥匙'}],
    shots:[{action:'摄影师背着相机包。'}]}
  const block=content=>({scene_block_id:'S02',action_and_dialogue:[{type:'action',content}]})
  const moves=text=>offscreenMoves([block(text)],src)
  const [move]=moves('摄影师托起垂在身侧的单反相机，将机身放稳在随身相机包里，再松开手。')
  assert.equal(move.kind,'stored')
  const terms=propTerms(src.props).get('camera')
  const from='摄影师随身相机包内（承接S02收纳提案）'
  const next=block('摄影师从随身相机包里掏出单反相机。')
  assert.equal(matchesMove(move,from,next,terms,'摄影师从包里取出单反相机。'),true)
  assert.equal(matchesMove(move,from,next,terms,'摄影师从旅行箱里取出单反相机。'),false)
  assert.equal(matchesMove(move,from.replace('S02','S03'),next,terms),false)
  for(const context of ['','摄影师没有托起单反相机，','摄影师托起钥匙，','摄影师托起钥匙和单反相机，','摄影师托起单反相机。']){
    assert.equal(moves(context+'将机身放稳在随身相机包里。').length,0,context)
  }
})

test('reflexive storage is scoped to the same actor and a generic source bag needs unique evidence',async()=>{
  const {offscreenMoves,matchesMove,propTerms}=await import('../src/crew/prop-transfers.mjs')
  const src={characters:[{name:'摄影师'},{name:'助理'}],props:[{id:'camera',name:'单反相机'}],
    shots:[{action:'摄影师背着相机包。'},{action:'助理背着双肩包。'},{action:'摄影师迅速从包里掏出单反相机。'}]}
  const block=content=>({scene_block_id:'S02',action_and_dialogue:[{type:'action',content}]})
  const terms=propTerms(src.props).get('camera')
  const anchor='摄影师的相机包内（衔接提案）'
  const next='摄影师迅速从自己的相机包里掏出单反相机。'
  const store=where=>offscreenMoves([block('【衔接提案】摄影师腾出手；双手托稳单反相机，将机身放入'+where+'。')],src)[0]
  const testMove=(m,action=next,from=anchor,source=src.shots[2].action)=>matchesMove(m,from,block(action),terms,source)
  for(const where of ['自己的相机包','摄影师的相机包内','随身的相机包里']){
    const move=store(where)
    assert.equal(move.to,where)
    assert.equal(testMove(move),true,where)
    assert.equal(testMove(move,next,'摄影师的相机包'),true,where)
    assert.equal(testMove(move,'助理从自己的相机包里取出单反相机。'),false)
    assert.equal(testMove(move,'摄影师让助理从自己的相机包里取出单反相机。'),false)
    assert.equal(testMove(move,'摄影师从助理的相机包里取出单反相机。'),false)
    assert.equal(testMove(move,'从自己的相机包里取出单反相机。'),false)
    assert.equal(testMove(move,next,'摄影师的相机包内（承接S01衔接提案）'),false)
    assert.equal(testMove(move,next,'摄影师的相机包内（助理的衔接提案）'),false)
    assert.equal(testMove(move,next,anchor,'助理从包里掏出单反相机。'),false)
  }
  assert.equal(testMove(store('助理的相机包')),false)
  const [ambiguous]=offscreenMoves([block('摄影师与助理把单反相机放入自己的相机包。')],src)
  assert.equal(testMove(ambiguous,next,'自己的相机包内',next),false)
  src.shots.push({action:'摄影师背着相机包，又拎起另一个包。'})
  assert.equal(testMove(store('自己的相机包')),false)
  src.shots.length=0
  assert.equal(testMove(store('自己的相机包'),next,anchor,'摄影师从包里掏出单反相机。'),false)
})
