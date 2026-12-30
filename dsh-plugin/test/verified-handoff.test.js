import test from 'node:test'
import assert from 'node:assert/strict'
import {offscreenMoves,matchesMove} from '../src/crew/prop-transfers.mjs'
import {continuityBindings} from '../src/production/continuity-bindings.mjs'
import {planAssets} from '../src/production/assets.mjs'

const action='衔接提案：学徒转身，将捏着的10元人民币纸币递到师傅伸出的右手里。师傅接稳后，学徒松开手。'
const cash={characters:[{id:'A',name:'木匠师傅（店主）',aliases:['木匠师傅']},{id:'B',name:'小学徒'}],
  props:[{id:'P1',name:'10 元人民币纸币'},{id:'P2',name:'100 元人民币纸币'}]}
const moves=(content,source=cash,visible_ids=['A','B'])=>offscreenMoves([{scene_block_id:'S8',visible_ids,
  prop_ids:[],action_and_dialogue:[{type:'action',content}]}],source)
test('a proposed direct handoff keeps object, recipient and hand distinct and never grants approval',()=>{
  const [m]=moves(action)
  assert.equal(m.kind,'handoff')
  assert.equal(m.prop_id,'P1')
  assert.equal(m.approved,false)
  assert.ok(m.proposal)
  const match=(state,prior='小学徒右手指间')=>matchesMove(m,state,null,null,null,prior)
  assert.ok(match('木匠师傅右手掌心'))
  for(const state of ['木匠师傅左手掌心','小学徒右手掌心','木匠师傅的口袋','木匠师傅尚未拿着'])assert.equal(match(state),false)
  assert.equal(match('师傅右手中','店员左手'),false)
  assert.equal(moves(action.replace('10元','100元'))[0].prop_id,'P2')
  assert.deepEqual(moves(action.replace('10元','110元')),[])
})
test('direct transfers need visible, unique actors, completion and non-negated evidence',()=>{
  assert.deepEqual(moves(action,cash,['B']),[])
  assert.deepEqual(moves(action,{...cash,characters:[...cash.characters,{id:'C',name:'铁匠师傅'}]}),[])
  for(const t of [action.replace('接稳','没有接稳'),action.replace('接稳','准备接'),action.replace('松开手','仍握紧'),
    action.replace('师傅接','学徒接'),action.replace('10元','5元'),'“'+action+'”',action.split('。')[0]])assert.deepEqual(moves(t),[],t)
})

function fixture(){
  const actors=['学徒','店主','姐姐'].map((name,i)=>({id:'C'+i,name,kind:'character',aliases:[name]}))
  const prop={id:'P',name:'竹篮',aliases:['竹篮'],kind:'prop'}
  const c={sourceShotId:'S',bindings:[actors[0],actors[1],prop],spatial:{sceneId:'room'},modality:'ref_video',
    visualState:[{id:'P',holderId:'C1',visible:true}]}
  const prev={...structuredClone(c),id:'v1',eventIds:['E1'],dialogueIds:['D1'],action:'店主把竹篮递给学徒',dialogue:'接好。'}
  const next={...structuredClone(c),id:'v2',eventIds:['E2'],action:'姐姐在后面微笑',dialogue:'好。'}
  const frame={id:'S',line:12,text:'店主和学徒在门口，姐姐点头。'}
  const plan={source:{shots:[frame]},assets:[...actors,prop],clips:[prev,next],timeline:[{},{}]}
  const evidence={line:12,visible:actors.map(c=>c.name)}
  const item={type:'action',after_dialogue_id:'D1',content:'学徒抬手托住竹篮。店主等他接稳，随后松开双手。'}
  const block={scene_block_id:'E1',prop_ids:['P'],event_ids:['E1','E2'],action_and_dialogue:[
    {type:'dialogue',line:prev.dialogue},item,{type:'action',content:'姐姐朝学徒微笑着点点头。'},{type:'dialogue',line:next.dialogue}]}
  const run=(edits={})=>continuityBindings(plan,{ok:true,shots:[evidence]},{scene_blocks:[block]},edits).get('v2')||[]
  return {next,prev,actors,prop,evidence,item,run}
}
test('an intended release, a different object or a hidden participant cannot transfer ownership',()=>{
  for(const mutate of [
    ({item})=>item.content='学徒抬手托住竹篮。店主等他接稳，准备松开双手。',
    ({item})=>item.content='学徒抬手托住竹篮。店主等他接稳，随后松开左手里的水壶。',
    ({item})=>item.content='学徒抬手托住竹篮。店主等他接稳，随后松开双手，又把竹篮拿回。',
    ({prev})=>prev.spatial.offscreenIds=['C0'],({next})=>next.spatial.offscreenIds=['C1'],
    ({evidence})=>evidence.voiceOnly=['店主']
  ]){
    const state=fixture();mutate(state)
    assert.equal(state.run().some(t=>t.holder),false,String(mutate))
  }
})
test('the asset planner applies a source-backed adjacent transfer and recognizes a gesture addressed to a listener',()=>{
  const {next,prev,actors,prop,run}=fixture()
  const rows=run()
  assert.deepEqual(rows.map(r=>r.id),['C2','P'])
  assert.equal(rows[1].from,'C1')
  assert.equal(rows[1].holder,'C0')
  const source={characters:actors,props:[prop]}
  const clips=[{...prev,action:'店主提着竹篮递给学徒',refs:['C0','C1','P']},{...next,refs:['C0','C1','P']}]
  const result=planAssets(source,clips,{},new Map([['v2',rows]]))
  assert.deepEqual(result.timeline.map(t=>t.states.find(v=>v.id==='P')?.holderId),['C1','C0'])
  assert.equal(result.timeline[1].changes[0].reason,rows[1].action)
})
test('no proposed transfer through an edit, cut, hidden actor, denial or incomplete handover',()=>{
  for(const mutate of [
    ({next})=>next.spatial.lock={},({prev})=>prev.spatial.lock={},({next})=>next.spatial.sceneId='yard',
    ({next})=>next.spatial.offscreenIds=['C0'],({evidence})=>evidence.voiceOnly=['学徒'],
    ({prev})=>prev.action='店主准备把竹篮递给学徒',({item})=>item.content='学徒抬手托住竹篮。店主没有松手。',
    ({item})=>item.content='学徒握着竹篮。店主正要松手。',({item})=>item.content='店主等他接稳，松开双手。学徒托住竹篮。'
  ]){
    const state=fixture();mutate(state)
    assert.equal(state.run().some(t=>t.holder),false,String(mutate))
  }
  assert.equal(fixture().run({v1:{}}).some(t=>t.holder),false)
})

test('relative clauses keep an observer out of the ledger and a receipt assigns the receiving subject',()=>{
  const {actors,prop}=fixture()
  const clips=['学徒拎起竹篮','姐姐朝拎着竹篮跑出院子的学徒喊','店主站在窗前，从学徒手里接过竹篮','学徒不肯从店主手里接过竹篮']
    .map((action,i)=>({id:'V'+i,action}))
  const r=planAssets({characters:actors,props:[prop]},clips)
  assert.deepEqual(r.timeline.map(t=>t.states.find(v=>v.id==='P').holderId),['C0','C0','C1','C1'])
})

test('an unnumbered scene changes custody only on a unique confirmed transfer',()=>{
  const {actors,prop}=fixture()
  const offer='学徒把竹篮递到店主面前'
  const clips=['学徒拎起竹篮',offer,'竹篮内装着青菜'].map((action,i)=>({
    id:'V'+i,sceneLine:7,action,eventIds:['E'+i],modality:'ref_video',bindings:[...actors,prop],spatial:{},
    visualState:[{id:'P',holderId:'C0',visible:true}]
  }))
  const source={shots:[],events:[],characters:actors,props:[prop]}
  const plan={source,clips,assets:[...actors,prop],timeline:planAssets(source,clips).timeline}
  const entry={type:'action',content:offer+'。衔接提案：店主伸出双手接稳竹篮，学徒再松开双手。'}
  const block={scene_block_id:'B',event_ids:['E1'],visible_ids:['C0','C1'],prop_ids:['P'],
    prop_states:[{prop_id:'P',from:'学徒右手',to:'店主双手'}],action_and_dialogue:[entry]}
  const get=(b={},edits={})=>continuityBindings(plan,{ok:true},{scene_blocks:[{...block,...b}]},edits)
  const r=planAssets(source,clips,{},get())
  assert.deepEqual(r.timeline.map(t=>t.states.find(v=>v.id==='P').holderId),['C0','C1','C1'])
  for(const patch of [{visible_ids:['C0']},{voice_only_ids:['C1']},{prop_states:[]},{action_and_dialogue:[entry,entry]},
    ...['没有接稳','准备接稳','接稳另一只'].map(v=>({action_and_dialogue:[{...entry,content:entry.content.replace('接稳',v)}]}))]){
    assert.equal(get(patch).has('V1'),false)
  }
  assert.equal(get({},{V1:{}}).size,0)
  clips[1].spatial.lock={}
  assert.equal(get().size,0)
})

test('taking something out of a container does not assign the container to the subject',()=>{
  const {actors,prop}=fixture()
  const source={characters:actors,props:[prop,{id:'B',name:'饭盒'}]}
  const clips=['学徒从敞开的竹篮里取出饭盒，开心地捧着跑出门','店主提起竹篮','学徒从竹篮内轻轻拿出饭盒','学徒从竹篮中掏出饭盒，再拎起竹篮']
    .map((action,i)=>({id:'V'+i,action,refs:['P','B']}))
  const r=planAssets(source,clips)
  assert.deepEqual(r.timeline.map(t=>['P','B'].map(k=>t.states.find(v=>v.id===k).holderId)),[[null,'C0'],['C1','C0'],['C1','C0'],['C0','C0']])
})

test('a reviewed action targets a registered retinue, not the possessor named inside it',()=>{
  const action='管家驱赶赵先生的随从出门'
  const assets=['赵先生','管家','赵先生随从'].map((name,i)=>({name,id:'C'+i,kind:'character'}))
  const event={id:'E',line:3,sceneLine:1,locationId:'L',text:action+'。'}
  const clip={id:'K',actionLine:3,sceneLine:1,modality:'ref_video',mode:'none',eventIds:['E'],action,
    spatial:{sceneId:'L'},bindings:assets.slice(0,2)}
  const block={scene_id:'L',scene_block_id:'S',event_ids:['E'],characters:['C1','C2'],visible_ids:['C1','C2'],
    voice_only_ids:[],prop_ids:[],beat_result:action,action_and_dialogue:[{type:'action',content:action+'。'}]}
  const handoff={world:{characters:assets.map((a,i)=>({name:a.name,character_id:'B'+i}))},
    links:[{event_id:'V',source_ids:['E'],from:3,to:3}],events:[{event_id:'V',required_characters:['B1','B2'],description:action,required_props:[],speech:[]}]}
  function run(change=()=>{}){
    const input=structuredClone({plan:{source:{events:[event],shots:[]},clips:[clip],assets},reading:{ok:true},script:{scene_blocks:[block]},handoff})
    change(input)
    return continuityBindings(input.plan,input.reading,input.script,{},input.handoff)
  }
  const entry=run().get('K')
  assert.deepEqual(entry.map(r=>[r.id,!!r.mentionOnly]),[['C2',false],['C0',true]])
  assert.equal(entry[1].visibleId,'C2')
  for(const change of [q=>delete q.handoff,q=>q.handoff.events[0].required_characters=['B1','B0'],
    q=>q.handoff.events[0].description='管家赶走赵先生',q=>q.handoff.links[0].source_ids=['other'],
    q=>q.script.scene_blocks[0].visible_ids.push('C0'),q=>q.plan.clips[0].refs=['C0'],
    q=>q.plan.clips[0].spatial.offscreenIds=['C2'],q=>q.plan.clips[0].spatial.lock={},
    q=>q.plan.clips[0].action='管家望向赵先生的左右两侧',q=>q.plan.source.events[0].text='管家没有驱赶赵先生的随从出门',
    q=>q.plan.assets.push({...q.plan.assets[2],id:'other'}),q=>q.plan.clips[0].mode='voice_over']){
    assert.equal(run(change).size,0)
  }
})
