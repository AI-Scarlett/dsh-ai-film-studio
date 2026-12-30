import {resolveTransitions,transitionBrief} from '../src/story-transitions.mjs'
import {destinationCast} from '../src/production/absent-cast.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
async function tryGap({character=false,fail=false,first={},second={},a,b}={}){
 const pair=character?['老马跑到门外。','老马迁到新居。']:['店里陈列一只花瓶。','老吴买下花瓶。']
 const name=character?'老马':'花瓶',key=character?'C1':'P1'
 const before=b??(character?'迁移前老马的具体地点未载。':'买下前的持有人和地点未载。')
 const after=a??(character?'老马跑到门外。':'花瓶陈列在店里，原文未交代持有人。')
 const bible={world_and_assets:{core_props:character?[]:[{name,prop_id:key}],characters:character?[{name,character_id:key}]:[]},
  visual_events:pair.map((q,i)=>({event_id:'V'+i,source_quote:q,description:q,preconditions:{[key]:i?before:'此前未载'},end_state:{[key]:i?'结果':after}}))}
 const body=pair.join('这时，人们散去了。'),calls=[],errors=[{transition:{key,from:0,to:1},message:'核对'}]
 const base={id:'T1',previousQuote:pair[0],quote:pair[1],detail:character?'origin':'custody',reason:'已知两次动作，之前的具体细节未载',noInference:true}
 const accepted=await resolveTransitions({request:{},prose:{body},bible,errors,report(){},round:1,repairLimit:0,
  bridge:{async completeJson(r){
    calls.push(r)
    return {rows:[calls.length===1?{...base,kind:'unrecorded',...first}:{...base,status:fail?'FAIL':'PASS',...second}]}
  }}})
 return {accepted,errors,calls}
}
test('未载地点或持有人须两次独立取证，交接摘要明确保留未知',async()=>{
 for(const character of [false,true]){
  const {accepted,errors,calls}=await tryGap({character})
  assert.equal(errors.length,0)
  assert.equal(accepted.length,1)
  assert.equal(calls.length,2)
  for(const req of calls)assert.match(req.system,/unrecorded/u)
  const item=JSON.parse(calls[1].prompt).proposed[0]
  for(const k of ['kind','quote','previousQuote','reason','noInference'])assert.ok(!(k in item))
  assert.ok(accepted[0].review.noInference)
  assert.match(transitionBrief(accepted)[0].scope,/不得.*补造交接/u)
 }
})
test('一票否决、错误引文、凭空消失和明确持有均不能按未载放行',async()=>{
 for(const arg of [{fail:true},{first:{previousQuote:'别的原文'}},{second:{previousQuote:'别的原文'}},
  {second:{detail:'origin'}},{second:{noInference:false}},{first:{quote:'花瓶'}},{first:{reason:'已经交付'}},
  {a:'花瓶已被摔碎，持有人未载。'},{b:'持有人为老王，具体位置未载。'},
  {character:true,b:'老马仍在屋内。'},{character:true,b:'老马迁移前在北街，位置未载。'}]){
  const result=await tryGap(arg)
  assert.deepEqual(result.accepted,[],JSON.stringify(arg))
  assert.equal(result.errors.length,1)
 }
})
const text=['场景：王叔下令','王叔听说阿林曾遭老顾斥责。','王叔命阿林恢复与老顾的友谊。']
function setup(i){
 const actors=['王叔','阿林','老顾'].map((name,i)=>({id:'C'+i,name}))
 const events=text.map((text,i)=>({text,line:i+1,locationId:'L',sceneLine:1,id:'E'+i}))
 const pair=['C0','C1']
 return {actors,events,event:events[i],reading:{},script:{scene_blocks:[{scene_block_id:'B',scene_id:'L',characters:pair,visible_ids:pair,
  voice_only_ids:[],event_ids:events.map(r=>r.id),beat_result:text.slice(1).join('')}]},
  clip:{bindings:actors.map(a=>({...a,kind:'character'})),spatial:{sceneId:'L',people:actors.map(a=>a.id)},action:text[i],mode:'none',eventIds:i===1?['E0','E1']:['E2'],sceneLine:1,actionLine:i+1},
  handoff:{links:[{event_id:'V',from:2,to:3,source_ids:['E1','E2']}],events:[{event_id:'V',source_quote:text[2],required_characters:pair,required_props:[],speech:[],required_actions:[text[2]]}],world:{characters:actors.map(a=>({name:a.name,character_id:a.id}))}}}
}
test('听闻与命令中提及的第三人，双份出镜表一致才移除自动挂图',()=>{
 for(const i of [1,2]){
  const facts=setup(i)
  assert.equal(destinationCast(facts).id,'C2')
  assert.equal(destinationCast(facts).mentionOnly,true)
  for(const edit of [f=>f.handoff.events[0].required_characters.push('C2'),f=>f.script.scene_blocks[0].voice_only_ids.push('C2'),
    f=>f.clip.refs=['C2'],f=>f.events[1].text='王叔听说阿林曾遭老顾斥责，老顾在场。',f=>f.handoff.links[0].source_ids.reverse(),f=>f.clip.spatial.lock=true]){
   const f=setup(i);edit(f);assert.equal(destinationCast(f),undefined)
  }
 }
})
