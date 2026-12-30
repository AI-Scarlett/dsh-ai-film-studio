import {continuityBindings} from '../src/production/continuity-bindings.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'

function fixture(a='小林拿起果核，送入口中',b='咬破后吐出'){
  const actor={id:'C1',kind:'character',name:'小林'},scene={id:'L1',kind:'scene'}
  const e={id:'E2',line:6,text:a+b+'。',sceneLine:3,locationId:'L1'}
  const clips=[a,b].map((action,i)=>({id:'K'+i,mode:'none',modality:'ref_video',masterId:'M1',eventIds:['E2'],
    cutPlan:{part:i+1,total:2},sceneLine:3,actionLine:6,action,spatial:{sceneId:'L1',people:i?[]:['C1']},
    staging:{timeline:[{kind:'mouth'}]},bindings:i?[scene]:[actor,scene]}))
  const block={scene_id:'L1',scene_block_id:'B1',event_ids:['E1','E2'],visible_ids:['C1'],characters:['C1'],voice_only_ids:[],
    action_and_dialogue:[{type:'action',content:e.text}]}
  const plan={source:{shots:[],events:[e]},clips,assets:[actor,scene]}
  const reading={ok:true},edits={},script={scene_blocks:[block]}
  const handoff={links:[{event_id:'V',source_ids:['E2'],from:6,to:6}],events:[{event_id:'V',required_characters:['A'],speech:[]}],world:{characters:[{character_id:'A',name:'小林'}]}}
  const run=()=>continuityBindings(plan,reading,script,edits,handoff)
  return {plan,reading,script,edits,handoff,actor,e,block,first:clips[0],next:clips[1],run}
}

test('同一动作拆开后由原句、编剧与事件共同确认唯一行动者，只续接该人',()=>{
  for(const action of ['咬破后吐出','啮破即吐出','嚼碎后咽下','随即吐出']){
    const f=fixture(undefined,action)
    const before=JSON.stringify(f)
    assert.deepEqual([...f.run().keys()],['K1'])
    assert.deepEqual(f.run().get('K1').map(c=>c.id),['C1'])
    assert.equal(JSON.stringify(f),before)
  }
})

test('拆镜不把前镜人物带到别的事件、受限镜头、画外或未审核的动作',()=>{
  for(const mutate of [
    f=>f.first.masterId='M2',f=>f.next.eventIds=['E3'],f=>f.next.actionLine++,f=>f.first.sceneLine++,
    f=>f.next.cutPlan.part=3,f=>f.first.spatial.lock=true,f=>f.edits.K1={},f=>f.edits.K0={},
    f=>f.next.refs=['C2'],f=>f.next.camera='空镜',f=>f.next.spatial.offscreenIds=['C1'],
    f=>f.first.spatial.people.push('C2'),f=>f.next.mode='voice_over',f=>f.first.dialogue='好',
    f=>f.block.visible_ids.push('C2'),f=>f.block.voice_only_ids.push('C1'),f=>f.block.action_and_dialogue=[],
    f=>f.e.text='动作不一致',f=>f.reading.ok=false,f=>f.handoff.events[0].required_characters=['B'],
    f=>f.handoff.links=[],f=>f.handoff.world.characters.push({name:'小林',character_id:'B'}),
    f=>f.next.staging.timeline=[],f=>f.first.staging.timeline=[],f=>f.next.action='吐出',
    f=>f.first.spatial.offscreenIds=['C1'],f=>f.first.bindings=[],f=>f.script.scene_blocks.push(f.block)
  ]){
    const f=fixture()
    mutate(f)
    assert.equal(f.run().size,0,String(mutate))
  }
})

test('不由人物同场或道具同名推断动作，不续接假设、否定和主语切换',()=>{
  for(const a of ['小林假如放入口中','小林未放入口中','小林看向桌面','小林把果子送到别人嘴里','小林和老王放入口中','小林把果子送到狗口中'])
    assert.equal(fixture(a).run().size,0)
  for(const b of ['没有吐出','他吐出','吐出后离场','风吹过','小明吐出','假装吐出','咬破后没有吐出'])
    assert.equal(fixture(undefined,b).run().size,0)
})

test('导演审查与工单纠正均提示岗位权限，不改写错误派单或降低严重性',async()=>{
  const {reviewStage}=await import('../src/stage-review.mjs')
  const {canRepair}=await import('../src/crew/first-pass.mjs')
  const shot_id='CLIP_006',message='CLIP_006 的 character_ids 缺少动作主体'
  const ticket={owner:'02',code:'coverage',message,shot_ids:[shot_id]}
  const systems=[]
  const bridge={stageReview:true,completeJson:async req=>{
    systems.push(req.system)
    return {decision:'route',issues:[message],tickets:[ticket],patches:systems.length===1?[{}]:[],issue_ids:['I1']}
  }}
  await assert.rejects(reviewStage({bridge,stage:'crew_director',role_id:'04',selection:{provider:'fixture',model:'offline'},
    ticketScope:{owners:['01','02','03'],ids:[shot_id]},draft:{shots:[{shot_id}]}}),error=>{
      assert.equal(error.code,'STAGE_REVIEW_BLOCKED')
      assert.equal(error.report.tickets[0].owner,'02')
      assert.equal(error.report.tickets[0].severity,'error')
      assert.equal(canRepair(ticket.owner,ticket.code,message),false)
      return true
    })
  assert.equal(systems.length,2)
  for(const s of systems)assert.match(s,/02 只修审稿意见.*character_ids.*阻断/u)
})

test('同一行拆成抵达与劳作休息两镜，场景行不充当第二个动作，须有唯一行动者和两段已核实的动作',()=>{
  function arrival(){
    const f=fixture('小林走进林场','捡柴，疲倦坐下休息')
    f.block.scene_name='林场'
    f.plan.source.events.unshift({id:'E1',line:5,sceneLine:3,locationId:'L1',text:'场景：林场',dialogueIds:[]})
    for(const c of f.plan.clips)c.eventIds=['E1','E2']
    f.first.staging.timeline=[{kind:'travel',cue:'走进林场'}]
    f.next.staging.timeline=[{kind:'precision',cue:'捡柴'},{kind:'posture',cue:'坐下'}]
    return f
  }
  const a=arrival(),before=JSON.stringify(a)
  assert.deepEqual(a.run().get('K1')?.map(v=>v.id),['C1'])
  assert.equal(JSON.stringify(a),before)
  for(const change of [
    f=>f.plan.source.events[0].text='小林出发',f=>f.block.scene_name='山口',f=>f.plan.source.events[0].text='场景：山顶', f=>f.plan.source.events[0].locationId='L2',
    f=>f.plan.source.events[0].dialogueIds=['D1'],f=>f.block.event_ids=['E1'],f=>f.first.eventIds.reverse(),
    f=>f.next.staging.timeline.pop(),f=>f.next.staging.timeline[1].cue='躺下',f=>f.first.staging.timeline=[],
    f=>f.block.visible_ids.push('C2'),f=>f.handoff.events[0].required_characters=['B'],f=>f.next.spatial.lock=true,
    f=>f.next.bindings.push(f.actor),f=>f.next.dialogue='好',f=>f.reading.shots=[{line:6}],f=>f.edits.K1={},
    f=>f.script.scene_blocks.push({...f.block,event_ids:['E2']}),
    ...['没有捡柴，疲倦坐下休息','捡柴，孩子坐下休息','捡柴，似乎坐下休息','捡柴，准备坐下休息','捡柴，疲倦坐下休息，狗跑过'].map(text=>f=>{
      f.next.action=text
      f.e.text=f.block.action_and_dialogue[0].content=f.first.action+text+'。'
    })
  ]){
    const f=arrival()
    change(f)
    assert.equal(f.run().size,0,String(change))
  }
})

function carryPair(){
  const f=fixture('小林扶起老王','带他离开车站')
  const other={id:'C2',kind:'character',name:'老王'}
  f.e.text=f.first.action+'，'+f.next.action+'。'
  f.block.action_and_dialogue[0].content=f.e.text
  f.plan.assets.push(other)
  f.first.bindings.push(other)
  f.first.spatial.people.push('C2')
  f.block.characters.push('C2')
  f.block.visible_ids.push('C2')
  f.handoff.world.characters.push({character_id:'B',name:'老王'})
  Object.assign(f.handoff.events[0],{required_characters:['A','B'],required_actions:['小林扶起老王','小林带老王离开']})
  return f
}

test('同句分镜携人离开，前镜两人、剧本及视觉事件均一致时才续接双方',()=>{
  const f=carryPair(),before=JSON.stringify(f)
  assert.deepEqual(f.run().get('K1')?.map(r=>r.id),['C1','C2'])
  assert.equal(JSON.stringify(f),before)
  for(const mutate of [
    f=>f.block.visible_ids.pop(),f=>f.block.voice_only_ids.push('C2'),
    f=>f.first.spatial.people.pop(),f=>f.first.spatial.offscreenIds=['C2'],
    f=>f.edits.K0={},f=>f.next.spatial.lock=true,f=>f.next.camera='空镜',
    f=>f.block.action_and_dialogue[0].content='小林扶起老王，独自离开车站。',
    f=>f.handoff.events[0].required_actions=['小林没带老王离开'],
    f=>f.handoff.events[0].required_actions=['老王带小林离开'],
    f=>f.handoff.events[0].required_characters=['A','C'],
    f=>f.handoff.links[0].to=5,f=>f.handoff.world.characters.pop(),
    f=>f.plan.assets.push({id:'C3',name:'老王',kind:'character'}),
    f=>f.first.bindings.pop(),f=>f.handoff.events[0].speech=['走'],
    f=>f.block.action_and_dialogue[0].content='小林扶起老王，带他离开车站。此时两人均在画外。'
  ]){
    const v=carryPair()
    mutate(v)
    assert.equal(v.run().size,0,String(mutate))
  }
})

function traveling(){
 const people=['小林','老马','小杨'].map((name,i)=>({name,id:'C'+i,kind:'character'}))
 const ids=people.map(c=>c.id),visible=ids.slice(0,2)
 const action='小林扶住老马，带往小杨处'
 const e={id:'E2',line:6,text:action+'。',sceneLine:3,locationId:'L1'}
 const c={id:'K',mode:'none',modality:'ref_video',eventIds:['E2'],sceneLine:3,actionLine:6,action,
   spatial:{sceneId:'L1',people:ids},bindings:[...people,{id:'layout:1',kind:'layout',componentIds:ids}]}
 const block={scene_id:'L1',scene_block_id:'S',event_ids:['E2'],visible_ids:[...visible],characters:[...visible],voice_only_ids:[],
   action_and_dialogue:[{type:'action',content:e.text}],beat_result:'小林扶老马前往小杨处。'}
 const plan={source:{shots:[],events:[e]},clips:[c],assets:people}
 const reading={ok:true},edits={},script={scene_blocks:[block]}
 const visual={event_id:'V',required_characters:['A0','A1'],speech:[],required_props:[],required_actions:['小林将老马送往小杨']}
 const handoff={links:[{event_id:'V',source_ids:['E2'],from:6,to:6}],events:[visual],
   world:{characters:people.map(({name},i)=>({character_id:'A'+i,name}))}}
 const run=()=>continuityBindings(plan,reading,script,edits,handoff).get('K')
 return {run,block,e,c,visual,reading,handoff,people,edits}
}

test('去向的人名与已审出镜表、事件行动及原动作一致时仅撤销误推的第三人',()=>{
 const x=traveling(),before=structuredClone(x.c)
 const rows=x.run()
 assert.equal(rows?.length,1)
 assert.equal(rows[0].id,'C2')
 assert.equal(rows[0].mentionOnly,true)
 assert.equal(rows[0].event,'V')
 assert.deepEqual(x.c,before)
})

test('去向不排除真正到场、说话、画外、复名、证据不足和手工指定人物',()=>{
 for(const change of [
   x=>x.block.visible_ids.push('C2'),x=>x.block.voice_only_ids.push('C2'),
   x=>x.block.characters.push('C2'),x=>x.c.spatial.offscreenIds=['C2'],
   x=>x.c.refs=['C2'],x=>x.c.spatial.lock=true,x=>x.edits.K={},
   x=>x.visual.required_characters.push('A2'),x=>x.visual.speech.push({speaker:'小杨'}),
   x=>x.visual.required_actions=['小杨接过老马'],x=>x.handoff.links[0].from=3,
   x=>x.people[1].aliases=['小杨'],x=>x.reading.shots=[{line:6}],
   x=>x.block.beat_result='小杨在门前等候',x=>x.block.action_and_dialogue[0].content+='小杨走来。',
   x=>x.c.bindings.at(-1).componentIds=['C0','C1','C8'],
   x=>x.c.action=x.e.text='小林带老马到了小杨处',x=>x.c.action=x.e.text='小林准备把老马带往小杨处'
 ]){
   const x=traveling()
   change(x)
   assert.equal(x.run(),undefined,String(change))
 }
})

function journey(attached=true){
 const x=traveling()
 const {c,block,e,handoff,visual,people}=x
 const prop={id:'P1',kind:'prop',name:'背带'}
 const left=attached?'小林将背带系在老马身上':'小林扶住老马'
 const right='带老马送往小杨处'
 e.text=left+'，'+right+'。'
 const p={...c,id:'P',masterId:'M',cutPlan:{part:1,total:2},action:left,spatial:{sceneId:'L1',people:['C0','C1']},
    bindings:[people[0],people[1],...(attached?[prop]:[])],visualState:attached?[{id:'P1',visible:true}]:[]}
 Object.assign(c,{masterId:'M',cutPlan:{part:2,total:2},action:right,spatial:{sceneId:'L1',people:['C1','C2']},
   staging:{timeline:[{kind:'travel',cue:right}]},bindings:people.slice(1)})
 block.action_and_dialogue[0].content=e.text
 if(attached){
   block.prop_ids=['P1'];block.prop_states=['背带系在老马身上。']
   handoff.world.core_props=[{prop_id:'W1',name:'背带'}]
   visual.required_props=['W1'];visual.end_state={W1:'系在老马身上'}
 }
 x.run=()=>continuityBindings({source:{shots:[],events:[e]},clips:[p,c],assets:[...people,...(attached?[prop]:[])]},
  x.reading,{scene_blocks:[block]},x.edits,handoff).get('K')
 return {...x,p}
}

test('同一句拆成两镜时，去向不占同行者位置，仅延续有明确固定证据的物件',()=>{
 for(const attached of [true,false]){
   const x=journey(attached),rows=x.run()
   assert.deepEqual(rows?.filter(i=>!i.mentionOnly).map(i=>i.id),attached?['C0','P1']:['C0'])
   assert.deepEqual(rows.filter(i=>i.mentionOnly).map(i=>i.id),['C2'])
   assert.ok(rows.every(i=>i.previous==='P' && i.event==='V'))
 }
})

test('地点、接触、同句或独立证据不足时，不从前镜复制出镜与物件',()=>{
 for(const change of [
   x=>x.c.spatial.lock=true,x=>x.c.refs=['C2'],x=>x.p.spatial.offscreenIds=['C0'],
   x=>x.visual.required_characters.push('A2'),x=>x.block.visible_ids.push('C2'),x=>x.block.characters=['C1','C2'],
   x=>x.visual.required_actions=['小杨来迎接老马'],x=>x.visual.end_state.W1='落在地上',
   x=>x.p.visualState[0].visible=false,x=>x.block.prop_states=[],x=>x.c.masterId='N',
   x=>x.c.staging.timeline[0].kind='gesture',x=>x.c.action='带老马送到小杨处',
   x=>x.block.voice_only_ids.push('C2'),x=>x.edits.P={},x=>x.reading.turns=[{line:6}],
   x=>x.handoff.links[0].to=8,x=>x.people[1].aliases=['小杨']
 ]){
   const x=journey()
   change(x)
   assert.equal(x.run(),undefined,String(change))
 }
})
