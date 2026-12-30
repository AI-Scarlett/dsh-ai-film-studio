import test from 'node:test'
import assert from 'node:assert/strict'
import {absentCast} from '../src/production/absent-cast.mjs'

function sample(action='小秋离开东阳，前往南州投周伯'){
 const clip={action,actionLine:8,sceneLine:5,eventIds:['E3'],mode:'none',bindings:[{kind:'character',id:'A'},{kind:'character',id:'B'}],spatial:{sceneId:'L1',people:['A','B']}}
 const event={id:'E3',line:8,sceneLine:5,locationId:'L1',text:action}
 const block={scene_block_id:'SB1',scene_id:'L1',scene_name:'东阳居处及前往南州的途中',event_ids:['E2','E3'],visible_ids:['A'],characters:['A'],voice_only_ids:[],prop_ids:[],beat_result:'小秋离开东阳前往南州投周伯。',action_and_dialogue:[{type:'action',content:action+'。'}]}
 const actors=[{name:'小秋',id:'A'},{name:'周伯',id:'B'}]
 const handoff={links:[{event_id:'V1',source_ids:['E2','E3'],from:7,to:8}],world:{characters:[{name:'小秋',character_id:'C1'},{name:'周伯',character_id:'C2'}]},events:[{event_id:'V1',required_characters:['C1'],required_actions:['前往南州投周伯'],required_props:[],speech:[]}]}
 return {clip,event,script:{scene_blocks:[block]},actors,handoff,reading:{}}
}
test('出发投奔由剧本、出镜表、视觉事件共同证实只有行路人时解除受访人的自动绑定',()=>{
 for(const p of [sample(),sample('小秋离开东阳，前去投奔在南州的周伯')]){
  const r=absentCast(p)
  assert.equal(r?.id,'B')
  assert.equal(r.visibleId,'A')
  assert.equal(r.mentionOnly,true)
 }
})
test('存在同行、相遇、异名、人工锁或出镜依据不一致时保留原绑定',()=>{
 for(const f of [
  p=>p.clip.spatial.lock=true,p=>p.clip.spatial.offscreenIds=['B'],p=>p.reading.shots=[{line:8}],
  p=>p.handoff.events[0].required_characters.push('C2'),p=>p.handoff.events[0].required_actions=['南州与周伯相遇'],
  p=>p.script.scene_blocks[0].visible_ids.push('B'),p=>p.script.scene_blocks[0].scene_name='东阳至西州途中',
  p=>p.script.scene_blocks[0].beat_result='前往南州投周伯，途中相遇。',p=>p.actors.push({id:'C',name:'周伯父'}),
  p=>p.script.scene_blocks[0].action_and_dialogue.push({type:'action',content:'周伯前来接应。'}),
  p=>p.handoff.links[0].to=7]){
   const p=sample(); f(p)
   assert.equal(absentCast(p),undefined,String(f))
 }
 for(const t of ['小秋与周伯同行','小秋离开东阳，前往南州迎接周伯','小秋离开东阳，前往西州投周伯','小秋携周伯离开东阳，前往南州投周伯','小秋与人同行，前往南州投周伯'])
  assert.equal(absentCast(sample(t)),undefined,t)
})
test('批准场次用代词复述同一出发行程，保留行路人；身份或地点冲突仍不自动删除绑定',()=>{
 const p=sample('小秋离开东阳，前去投奔在南州的周伯')
 const b=p.script.scene_blocks[0]
 b.scene_name='东阳至南州途中（具体路线未载）'
 b.beat_result='小秋失官后住在东阳，随后离开东阳，前往南州投奔周伯。'
 p.handoff.events[0].required_actions=['小秋居于东阳','小秋前去投奔周伯']
 const line=b.action_and_dialogue[0]
 line.content='以小秋在东阳居住的状态起始；她离开东阳，踏上前往南州投奔周伯的行程。具体路线与途中行动不作设定。'
 assert.equal(absentCast(p)?.id,'B')
 for(const [from,to] of [['她离开','另一个人离开'],['前往南州','前往东州'],['离开东阳','离开西州'],['行程','行程，周伯在门前相迎']]){
   const q=structuredClone(p)
   q.script.scene_blocks[0].action_and_dialogue[0].content=line.content.replace(from,to)
   assert.equal(absentCast(q),undefined,from)
 }
})

test('转述原话只解除自动推断的第三人绑定，保留同场出镜、显式引用和证据不一致的情况',async()=>{
 const {destinationCast}=await import('../src/production/absent-cast.mjs')
 const actors=['阿秋','老陈','店员'].map((name,i)=>({id:'C'+i,name}))
 const text='阿秋把老陈嘱咐她的话一一转告店员。'
 const p={
  actors,reading:{},events:[],
  clip:{sceneLine:5,actionLine:8,eventIds:['E'],mode:'none',action:text,spatial:{sceneId:'L',people:actors.map(a=>a.id)},bindings:actors.map(a=>({...a,kind:'character'}))},
  event:{id:'E',sceneLine:5,line:8,locationId:'L',text},
  script:{scene_blocks:[{scene_block_id:'B',scene_id:'L',event_ids:['E'],visible_ids:['C2','C0'],characters:['C0','C2'],voice_only_ids:[],action_and_dialogue:[{type:'action',content:'阿秋把老陈嘱咐她的话转告了店员。'}]}]},
  handoff:{links:[{event_id:'V',source_ids:['E'],from:8,to:8}],world:{characters:actors.map(a=>({name:a.name,character_id:'V'+a.id}))},events:[{event_id:'V',required_characters:['VC0','VC2'],required_actions:['阿秋转述老陈嘱咐她的话'],speech:[],required_props:[]}]}
 }
 const r=destinationCast(p)
 assert.equal(r?.id,'C1')
 assert.equal(r.visibleId,'C0')
 for(const mutate of [x=>x.clip.refs=['C1'],x=>x.clip.spatial.lock={},x=>x.event.text+='老陈点头。',
   x=>x.events.push({id:'E2',sceneLine:5,text:'老陈推门走进来。'}),
   x=>x.script.scene_blocks[0].visible_ids.push('C1'),x=>x.script.scene_blocks[0].voice_only_ids.push('C1'),
   x=>x.handoff.events[0].required_characters.push('VC1'),x=>x.handoff.events[0].required_actions.push('老陈点头'),
   x=>x.handoff.links[0].from=9,x=>x.reading.shots=[{line:8}],x=>x.actors.push({id:'C4',name:'老陈叔叔'})]){
   const q=structuredClone(p);mutate(q)
   assert.equal(destinationCast(q),undefined,String(mutate))
 }
})
