import test from 'node:test'
import assert from 'node:assert/strict'
import {editorialScenes,activeEditorialScenes} from '../src/production/dispatch.mjs'
import {mergeSceneDraft,sceneRepairBrief} from '../src/crew/judgement.mjs'

const block=(id,content)=>({scene_block_id:id,event_ids:[id],action_and_dialogue:[{type:'action',content}]})
const a=block('E001','字幕交代曾任库管。'),b=block('E002','谈了一天。'),c=block('E003','回到门口。')
const draft={title:'原题',logline:'原梗概',scene_blocks:[a,b,c]}
const writer={data:draft,stage_reviewed:true,version:4}
const issue={location:'第2场 E002',original_content:'谈了一天。',severity:'B',suggestion:'交代时间',evidence:'谈了一天。'}
const revised=block('E002','谈了一天。窗外渐暗。')
test('编剧只收到本版有据场次的写权限，拒绝伪造引文和不完整定位',()=>{
 assert.deepEqual(editorialScenes([issue],writer),['E002'])
 assert.equal(editorialScenes([issue,{...issue,original_content:'不存在。',citation_sources:[{scene:'E003'}]}],writer),undefined)
 assert.equal(editorialScenes([issue],{...writer,stage_reviewed:false}),undefined)
 const task=new Map([['*','修改灯光']])
 const ticket={stage:'before_breakdown',targets:{'01':[...task]},writerVersion:4,scenes:['E002']}
 assert.deepEqual(activeEditorialScenes(ticket,task,writer),['E002'])
 assert.equal(activeEditorialScenes(ticket,task,{...writer,version:5}),undefined)
 assert.equal(activeEditorialScenes(ticket,new Map([['*','其他']]),writer),undefined)
 assert.equal(activeEditorialScenes({...ticket,stage:'other'},task,writer),undefined)
})
test('整稿误交时只并入有据场，保留上次审过的字幕、标题和未涉场次',()=>{
 const patch={title:'误改',logline:'误改',scene_blocks:[block('E001','站在门口。'),revised,block('E003','走远。')]}
 const next=mergeSceneDraft(draft,patch,[],true,['E002'])
 assert.deepEqual(next,{...draft,scene_blocks:[a,revised,c],patched_scenes:['E002']})
 assert.equal(patch.scene_blocks[0].action_and_dialogue[0].content,'站在门口。')
 assert.match(sceneRepairBrief(draft,true,['E002']),/本次仅可修改.*E002.*谈了一天。/u)
 assert.equal(mergeSceneDraft(draft,patch,[],true),patch)
})
test('多场返修不能漏场、错序、改对白或挪动事件',()=>{
 const merge=rows=>mergeSceneDraft(draft,{scene_blocks:rows},[],true,['E002','E003'])
 assert.deepEqual(merge([revised,c]).patched_scenes,['E002','E003'])
 for(const rows of [[a,c],[a,c,revised],[a,{...revised,event_ids:['E001']},c],[a,{...revised,action_and_dialogue:[{type:'dialogue',speaker:'林',line:'新话。'}]},c]]){
   assert.throws(()=>merge(rows),{code:'SCENE_MISMATCH'})
 }
})

import {resolveTransitions} from '../src/story-transitions.mjs'
test('复核否决跨三项以上只恢复唯一原文段落，不能补缺句、错字、重复段或通过意见',async()=>{
 const events=['他走到门外。','他绕过树。','邻人看见了。','他回到屋里。']
 const text=events.join(''),story=events[0]+'\n\n'+events[1]+events[2]+'\n\n'+events[3]
 for(const [body,quote,status,expected] of [[story,text,'FAIL',story],[story,text,'PASS'],[story,text.replace('树','桥'),'FAIL'],
     [story,text.replace(events[1],''),'FAIL'],[story+story,text,'FAIL'],[story.replace('邻人','片刻后，邻人'),text,'FAIL']]){
   const errors=[{message:'核对',transition:{key:'C1',from:2,to:3}}]
   const bible={world_and_assets:{characters:[{character_id:'C1',name:'小林'}],core_props:[]},visual_events:events.map((q,i)=>({event_id:'V'+i,source_quote:q,preconditions:{C1:'在场'},end_state:{C1:'在场'}}))}
   const reply={id:'T1',status,quote,reason:'先前的地点无法确认。'}
   const bridge={completeJson:async r=>({rows:[r.label.includes('状态判读')?{id:'T1',kind:'equivalent',quote:events[2],reason:'原文显示仍在场。'}:reply]})}
   const receipts=await resolveTransitions({bridge,request:{},prose:{body},bible,errors,repairLimit:0,round:1,report(){}})
   assert.equal(receipts.length,0)
   assert.equal(errors[0].evidence?.quote,expected)
   assert.equal(reply.quote,quote)
 }
})
