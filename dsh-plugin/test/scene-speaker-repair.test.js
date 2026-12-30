import test from 'node:test'
import assert from 'node:assert/strict'
import {mergeSceneDraft,sceneRepairBrief} from '../src/crew/judgement.mjs'
import {writerIssues} from '../src/crew/writer-contract.mjs'
const people=[{id:'C001',name:'苏老师',aliases:['老师','小苏']},{id:'C002',name:'吴老师',aliases:['老师']}]
const row=(id,speaker,line)=>({scene_block_id:id,event_ids:[id],scene_name:'讲台',action_and_dialogue:[{type:'action',content:'抬头。'},{type:'dialogue',speaker,line}]})
const before={scene_blocks:[row('E001','C001','到了。'),row('E002','C002','走吧。')]}
const project={writer_source:{characters:people,events:[{id:'E001'},{id:'E002'}],dialogues:before.scene_blocks.map(b=>({eventId:b.scene_block_id,characterId:b.action_and_dialogue[1].speaker,text:b.action_and_dialogue[1].line}))}}
const silent=(id,...event_ids)=>({scene_block_id:id,scene_name:'门前',event_ids,action_and_dialogue:[{type:'action',content:'转身。'}]})
const original={scene_blocks:[silent('E001','E001','E002'),silent('E003','E003'),silent('E004','E004','E005')]}
test('编剧返修表列出完整事件范围和画外标记，动作正文不混入原场索引',()=>{
  const off=row('E006','小苏（画外音）','到了。')
  const text=sceneRepairBrief({scene_blocks:[...original.scene_blocks,off]},true)
  assert.ok(text.includes('["E001",["E001","E002"],[]]'))
  assert.ok(text.includes('["E006",["E006"],[["小苏","到了。",true]]]'))
  assert.doesNotMatch(text,/转身|抬头/u)
  assert.doesNotMatch(sceneRepairBrief(original),/event_ids|E002/u)
})
test('三个无声场按原号和整组事件交付，返修不允许跨场挪动或改变全稿场序',()=>{
  const patch=(...scene_blocks)=>mergeSceneDraft(original,{scene_blocks},people,true)
  const [a,b,c]=original.scene_blocks
  assert.equal(patch(c).scene_blocks[0],a)
  assert.deepEqual(patch(c,a).patched_scenes,['E004','E001'])
  const reject=(blocks,reason,pattern)=>assert.throws(()=>patch(...blocks),e=>
    e.code==='SCENE_MISMATCH' && e.reason===reason && pattern.test(e.message))
  reject([{...a,scene_block_id:'CLIP_999'}],'unknown_scene',/第1块.*E001.*E002/u)
  reject([{...a,scene_block_id:'E002',event_ids:['E002']}],'unknown_scene',/原场表/u)
  reject([a,a],'duplicate_scene',/第2块.*E001/u)
  reject([{...a,event_ids:['E002','E001']}],'scene_events',/事件范围.*E001.*E002/u)
  reject([{...c,event_ids:b.event_ids}],'scene_events',/E004.*E005/u)
  reject([c,b,a],'scene_order',/整稿场序/u)
  reject([silent('E001','E001'),silent('E003','E002','E003'),c],'scene_events',/E001.*E002/u)
  reject([row('E003','小苏','新增台词')],'speech',/发言/u)
  assert.equal(patch(a,b,c).scene_blocks.length,3)
})
test('返工按唯一的原角色登记比对编号和称呼，全稿与局部均保留模型原词',()=>{
  const first=row('E001','苏老师','到了。')
  const next={scene_blocks:[first,row('E002','吴老师','走吧。')]}
  assert.equal(mergeSceneDraft(before,next,people),next)
  assert.deepEqual(writerIssues(project,next),[])
  const partial=mergeSceneDraft(before,{scene_blocks:[row('E001','小苏','到了。')]},people)
  assert.deepEqual(writerIssues(project,partial),[])
  assert.equal(partial.scene_blocks[1],before.scene_blocks[1])
  assert.equal(before.scene_blocks[0].action_and_dialogue[1].speaker,'C001')
  assert.throws(()=>mergeSceneDraft(before,next),/整稿/u)
})
test('改词、同名、错人、画外切换和发言倒序不能靠称呼转换过关',()=>{
  for(const first of [row('E001','苏老师','到了！'),row('E001','老师','到了。'),row('E001','吴老师','到了。'),row('E001','苏老师（画外音）','到了。'),row('E001','C001','到了。')]){
    if(first.action_and_dialogue[1].speaker==='C001')first.action_and_dialogue[1].mode='voice_over'
    const draft={scene_blocks:[first,before.scene_blocks[1]]}
    assert.throws(()=>mergeSceneDraft(before,draft,people),{code:'SCENE_MISMATCH'})
    assert.ok(writerIssues(project,draft).length)
  }
  assert.throws(()=>mergeSceneDraft(before,{scene_blocks:before.scene_blocks.slice().reverse()},people),/整稿/u)
})
