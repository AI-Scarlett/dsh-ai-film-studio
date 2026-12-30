import test from 'node:test'
import assert from 'node:assert/strict'
import {continuityBindings} from '../src/production/continuity-bindings.mjs'
import {planAssets} from '../src/production/assets.mjs'

function fixture(action='小林作势，拟弹劾已离任的老周'){
  const characters=['老周','小林'].map((name,i)=>({id:'C'+i,name,aliases:[name]}))
  const assets=characters.map(a=>({...a,kind:'character'}))
  const e={id:'E2',sceneLine:4,locationId:'L1',line:6,text:action+'。',dialogueIds:[]}
  const source={characters,shots:[],events:[e],scenes:[{id:'L1',name:'大堂',aliases:['大堂']}],props:[],dialogues:[]}
  const c={id:'K',sceneLine:4,actionLine:6,action,eventIds:['E2'],dialogueIds:[],mode:'none',modality:'ref_video',
    bindings:assets,spatial:{sceneId:'L1',people:['C0','C1']},refs:[]}
  const plan={source,assets,clips:[c],timeline:[]}
  const b={scene_block_id:'B',scene_id:'L1',event_ids:['E1','E2'],characters:['C1'],visible_ids:['C1'],voice_only_ids:[],
    action_and_dialogue:[{type:'action',content:e.text}],beat_result:'议事结束；老周不在场。'}
  const script={scene_blocks:[b]},reading={ok:true,shots:[],turns:[]},edits={}
  const handoff={links:[{event_id:'V',source_ids:['E2'],from:5,to:6}],events:[{event_id:'V',required_characters:['hero']}],
    world:{characters:[{character_id:'hero',name:'小林'},{character_id:'other',name:'老周'}]}}
  const run=()=>continuityBindings(plan,reading,script,edits,handoff)
  return {source,c,e,plan,b,script,reading,edits,handoff,run}
}

test('缺席人物只撤销姓名推断，不动原句、资产登记或场景参考',()=>{
  for(const text of ['小林作势，拟顷覆已取士的老周','小林提及老周','小林打算拜访老周']){
    const {source,c,run}=fixture(text)
    const before=planAssets(source,[c])
    assert.deepEqual(before.bindings.K.map(b=>b.id),['L1','C0','C1'])
    const changes=run()
    assert.equal(changes.get('K')[0].mentionOnly,true)
    const after=planAssets(source,[c],{},changes)
    assert.deepEqual(after.bindings.K.map(b=>b.id),['L1','C1'])
    assert.deepEqual(c.spatial.people,['C1'])
    assert.equal(source.events[0].text,text+'。')
    assert.equal(c.action,text)
    assert.equal(source.characters.length,2)
  }
})

test('编剧和原文证据须一致，单凭人物表缺项、猜测和引语不能断定缺席',()=>{
  for(const change of [
    ({b})=>b.beat_result='如果老周不在场。',({b})=>b.beat_result='“老周不在场。”',({b})=>b.beat_result='尚待核实；老周不在场。',
    ({b})=>b.beat_result='老周不在场外。',({b})=>b.beat_result='',
    ({b})=>b.visible_ids.push('C0'),({b})=>b.characters.push('C0'),({b})=>b.voice_only_ids.push('C0'),
    ({b})=>b.action_and_dialogue=[],({b})=>b.scene_id='L3',({script,b})=>script.scene_blocks.push(b),
    ({handoff:h})=>h.world.characters[0].name='老王',({handoff:h})=>h.links[0].to=5,
    ({handoff:h})=>h.events[0].required_characters.push('other'),({handoff:h})=>h.events[0].speech=['X'],
    ({handoff:h})=>h.links=[],({handoff:h})=>h.events=[],({handoff:h})=>h.events[0].required_props=['P']
  ]){
    const f=fixture()
    change(f)
    assert.equal(f.run().size,0,String(change))
  }
})

test('出镜、对白、分段、手工绑定和空间锁均受保护',()=>{
  for(const action of ['小林拉住老周','小林准备扶起老周','小林望向老周，提及老周','小林走近，老周','小林提起老周，老周转身','小林拍了拍老周','小林想起身旁的老周']){
    assert.equal(fixture(action).run().size,0,action)
  }
  for(const change of [
    ({reading})=>reading.shots.push({line:6,visible:['老周']}),({reading})=>reading.turns.push({line:6}),
    ({c})=>c.spatial.lock={},({c})=>c.camera='中景',({c})=>c.refs.push('C0'),({c})=>c.speaker='老周',
    ({edits})=>edits.K={},({c})=>c.continuingActor='C0',({c})=>c.mode='voice_over',
    ({plan,c})=>plan.clips.push({...c,id:'K2'}),({c})=>c.eventIds.push('E3'),({c})=>c.visualState=[{id:'P'}],
    ({source})=>source.oii=true,({c})=>c.family={id:'C0'},({c})=>c.spatial.offscreenIds=['C0']
  ]){
    const f=fixture()
    change(f)
    assert.equal(f.run().size,0,String(change))
  }
})
