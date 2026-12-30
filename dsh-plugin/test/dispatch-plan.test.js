import test from 'node:test'
import assert from 'node:assert/strict'
import {planProduction} from '../src/production/plan.mjs'
import {dispatchLines} from '../src/production/dispatch-background.mjs'
const options={vendor:'seedance25@vercel-gateway',modality:'ref_video',approvalMode:'automatic'}
const assemble=(line='陆青差遣使者前往，邀请陈安归乡。')=>{
 const scene='陆青遣人之处。陈安客居洛阳为叙述背景。'
 const body=['《归来》','角色1：陈安','角色2：陆青','角色3：使者','第1场','场景：'+scene,'陆青盼陈安归乡。',line].join('\n')
 const world={characters:['陈安','陆青','使者'].map((name,i)=>({name,character_id:'C'+i})),core_scenes:[{scene_id:'L1',name:scene}]}
 const events=[{event_id:'V1',scene_id:'L1',required_characters:['C0','C1','C2'],source_quote:'陈安客居洛阳时，陆青派人前往。',required_visual_evidence:['陈安客居洛阳这一叙述背景'],required_actions:['陆青派人前往'],speech:[]}]
 const script={body,links:[{event_id:'V1',from:7,to:8,source_ids:['E002','E003']}],stage_review:{status:'passed'}}
 return {original:'陈安在洛阳，陆青遣人归请。',bible:{world_and_assets:world,visual_events:events},script}
}
const run=async (input,edits={},hint=true)=>planProduction({text:input.script.body,options,edits},
 {adaptive:true,cutVersion:5,dispatch:hint?dispatchLines(input):undefined})
const cast=p=>p.clips.map(c=>c.spatial.people)
test('已审遣使场景中只提及的异地人物不生成同框参考，保持动作时长和名单',async()=>{
 const sample=assemble(),base=await run(sample,{},false),p=await run(sample)
 assert.deepEqual(cast(base),[['C001','C002'],['C001','C002','C003']])
 assert.deepEqual(cast(p),[['C002'],['C002','C003']])
 assert.deepEqual(p.clips.map(c=>c.bindings.map(b=>b.id)),[['L001','C002'],['L001','C002','C003']])
 assert.deepEqual(p.clips.map(c=>[c.action,c.editSec]),base.clips.map(c=>[c.action,c.editSec]))
 assert.ok(!p.assets.some(a=>a.kind==='layout'))
 assert.equal(p.source.characters.length,3)
})
test('保留会面、明示同框、编辑、未通过审核、错行及其他场次的实际人物',async()=>{
 for(const line of ['陆青派使者前往邀请陈安，随后与陈安相见。','陈安与陆青同框，陆青派使者前往。','陆青面向陈安，差遣使者前往。']){
  const p=await run(assemble(line))
  assert.ok(p.clips.some(c=>c.action.includes('使者') && c.spatial.people.includes('C001')),line)
 }
 for(const change of [s=>s.script.stage_review.status='blocked',s=>s.script.links[0].from++,s=>s.script.links.push(s.script.links[0]),s=>s.bible.visual_events[0].speech=[{speaker:'陈安'}]]){
  const sample=assemble()
  change(sample)
  assert.deepEqual(cast(await run(sample)),cast(await run(sample,{},false)))
 }
 const sample=assemble(),base=await planProduction({text:sample.script.body,options}),c=base.clips[1]
 assert.deepEqual(cast(await run(sample,{[c.id]:{sourceHash:c.sourceHash,camera:'三人同框'}}))[1],cast(base)[1])
})
test('原镜指定、空间锁、已审连续性、错场和别名冲突优先，原连续性映射不变',async()=>{
 const sample=assemble(),dispatch=dispatchLines(sample)
 const {dispatchBindings}=await import('../src/production/dispatch-background.mjs')
 const base=await run(sample,{},false),c=base.clips[1]
 const prior=new Map([[c.id,[{id:'C001'}]]])
 assert.deepEqual(dispatchBindings(dispatch,base.source,[c],{},prior),prior)
 for(const changed of [{refs:['C001']},{spatial:{...c.spatial,lock:{}}},{sceneLine:c.sceneLine+1},{eventIds:['E002']}])
  assert.equal(dispatchBindings(dispatch,base.source,[{...c,...changed}],{}).size,0)
 const old=new Map([[c.id,[{id:'C003'}]]])
 assert.equal(dispatchBindings(dispatch,base.source,[c],{},old).get(c.id).length,2)
 assert.deepEqual(old.get(c.id),[{id:'C003'}])
 sample.bible.world_and_assets.characters[1].aliases=['陈安']
 assert.equal(dispatchLines(sample).size,0)
})
