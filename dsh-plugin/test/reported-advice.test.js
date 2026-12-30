import test from 'node:test'
import assert from 'node:assert/strict'
import {destinationCast} from '../src/production/absent-cast.mjs'
import {indirectSpeechGuide} from '../src/story-utterances.mjs'

function setup(text='阿秋如实把老陈的叮嘱告诉店员。'){
 const actors=['阿秋','老陈','店员'].map((name,i)=>({id:'C'+i,name}))
 return {
  actors,reading:{},events:[],
  clip:{sceneLine:5,actionLine:8,eventIds:['E'],mode:'none',action:text,spatial:{sceneId:'L',people:actors.map(a=>a.id)},bindings:actors.map(a=>({...a,kind:'character'}))},
  event:{id:'E',sceneLine:5,line:8,locationId:'L',text},
  script:{scene_blocks:[{scene_block_id:'B',scene_id:'L',event_ids:['E'],visible_ids:['C2','C0'],characters:['C0','C2'],voice_only_ids:[],beat_result:'阿秋如实转述老陈的提醒；店员知情。',action_and_dialogue:[{type:'action',content:'店员问起缘由。'+text}]}]},
  handoff:{links:[{event_id:'V',source_ids:['E'],from:8,to:8}],world:{characters:actors.map(a=>({name:a.name,character_id:'V'+a.id}))},events:[{event_id:'V',required_characters:['VC0','VC2'],required_actions:['阿秋告诉店员老陈的叮嘱'],speech:[],required_props:[]}]}
 }
}
test('转告第三人的叮嘱，人物名单、转述对象及事件相符才移除名字误绑',()=>{
 for(const line of ['阿秋如实把老陈的叮嘱告诉店员。','阿秋把老陈的叮嘱如实转告了店员。','阿秋告诉店员老陈的叮嘱。']){
  const p=setup(line)
  const r=destinationCast(p)
  assert.equal(r?.id,'C1')
  assert.equal(r.visibleId,'C0')
 }
})
test('保留确实到场、发言、否定、锁定、接收方或内容不符、同场另有记载的第三人',()=>{
 for(const mutate of [
  x=>x.clip.refs=['C1'],x=>x.clip.spatial.lock={},x=>x.event.refs=['C1'],
  x=>x.events.push({sceneLine:5,id:'E2',text:'老陈随后到场。'}),
  x=>x.script.scene_blocks[0].beat_result+='老陈点头。',
  x=>x.script.scene_blocks[0].beat_result='阿秋如实转述老陈的提醒，老陈走进来。',
  x=>x.script.scene_blocks[0].action_and_dialogue[0].content+='老陈走了。',
  x=>x.script.scene_blocks[0].voice_only_ids=['C1'],
  x=>x.handoff.events[0].required_actions=['店员告诉阿秋老陈的叮嘱'],
  x=>x.handoff.events[0].required_actions=['阿秋告诉店员老陈的告诫'],
  x=>x.handoff.events[0].required_characters.push('VC1'),
  x=>x.handoff.events[0].speech.push({}),x=>x.handoff.links[0].from=10]){
  const p=setup();mutate(p);assert.equal(destinationCast(p),undefined,String(mutate))
 }
 for(const line of ['阿秋没有把老陈的叮嘱告诉店员。','阿秋要把老陈的叮嘱告诉店员。','阿秋拉着老陈转告店员。'])
  assert.equal(destinationCast(setup(line)),undefined)
})
test('无逐字对白时仍需保留提议内容、条件及缘由，真实台词事件不混入',()=>{
 const row={event_id:'V2',required_actions:['张先生提议二人别讲寻常话'],speech:[]}
 const guide=indirectSpeechGuide([row,{...row,event_id:'V3',speech:['好。']}])
 assert.match(guide,/V2.*间接叙述.*内容.*条件.*理由.*不补台词/u)
 assert.doesNotMatch(guide,/V3/u)
})
