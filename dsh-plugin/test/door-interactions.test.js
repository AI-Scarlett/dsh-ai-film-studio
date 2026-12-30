import test from 'node:test'
import assert from 'node:assert/strict'
import {spatialFindings} from '../src/crew/spatial.mjs'
import {planSpatial} from '../src/production/spatial.mjs'
import {reviewStage} from '../src/stage-review.mjs'

const knock='抬手敲击斑驳暗红色老木门'
const door={id:'院门',active_leaf:'left',hinge_side:'left',swing:'outward',view_side:'outside',actor_id:'C',
  actor_side:'outside',motion:'hold',from:'closed',to:'closed'}
const open={...door,actor_side:'inside',motion:'push',to:'open'}
function findings(action,leaf,operation='双扇平开',place='院门'){
  const row={shot_id:'S',scene_id:'L',action,character_ids:['C']}
  const spatial_lock={positions:[{character_id:'C',screen_side:'center',facing:'前',gaze_target:'门'}],
    layout:{openings:[{place,kind:'门',operation}]},door:leaf}
  return spatialFindings('04',{shots:[{...row,spatial_lock}]},[row]).filter(f=>f.code.startsWith('door_')).map(f=>f.code)
}
function plan(action){
  const source={shots:[],characters:[],scenes:[{id:'L',name:'院门'}],props:[],intent:{locks:{camera:false}}}
  const clip={id:'S',action,camera:'中景',locationId:'L',refs:[]}
  planSpatial(source,[clip])
  return clip.spatial
}
test('stationary views and dialogue mentioning the door require no invented door movement',()=>{
  for(const t of ['侧脸仰头贴近门缝；画内说：“喂，快开门！听到吗？”说话时保持贴近门缝，等回应。',
    '保持贴近门缝，神情兴奋。无台词、无敲门。','朝向门缝喊：「请打开门扇！」','隔着门缝看向院内']){
    assert.deepEqual(findings(t),[],t)
    assert.equal(plan(t).hinged,false,t)
  }
})
test('spoken requests, nearby static detail and negations do not hide an actual interaction',()=>{
  for(const t of [knock,'门缝由窄变宽','无敲门，随后推开门扇','贴近门缝说：“请开门！”随后敲门','拉开门扇，背景为滑门']){
    assert.deepEqual(findings(t),['door_geometry'],t)
    assert.equal(plan(t).hinged,true,t)
  }
  assert.match(plan(knock).review,/motion=hold/)
  assert.deepEqual(findings(knock+'，说：“快开门！”',open),['door_move'])
  assert.deepEqual(findings(knock+'，说：“请推开门扇！”',door),[])
  assert.deepEqual(findings(knock+'，又推开门扇',open),[])
  assert.deepEqual(findings('门缝由窄变宽',door),['door_still'])
})
test('only an explicitly matching double doorway disallows the single-leaf designation',()=>{
  const action='从门内缓慢推开门扇'
  const single={...open,active_leaf:'single'}
  for(const description of ['双扇平开','两扇木门','木制对开门','双开'])assert.deepEqual(findings(action,single,description),['door_geometry'])
  for(const description of ['单扇平开','单扇，非双扇','不是对开门','普通门'])assert.deepEqual(findings(action,single,description),[])
  assert.deepEqual(findings(action,single,'双扇平开','旁门'),[])
  assert.deepEqual(findings(action,open),[])
  assert.deepEqual(findings(action,{...open,active_leaf:'right',hinge_side:'right'}),[])
  assert.deepEqual(findings(action,{...open,active_leaf:'right'}),['door_geometry'])
})
const draft={shots:[{shot_id:'A',spatial_lock:{}},{shot_id:'B',spatial_lock:{}}]}
const review={stage:'crew_director',role_id:'04',selection:{provider:'test',model:'fixture'},draft,validate:()=>['缺门扇'],
  allowPatch:()=>true,redesignScope:{key:'shots',ids:['A','B']},verifyLastRepair:true}
const bridgeFor=(path,value)=>({stageReview:true,completeJson:async()=>({decision:'repair',issues:['门扇缺失'],
  patches:[{path:['shots',1,'spatial_lock','door',...path],value,basis:'creative'}]})})
test('missing door geometry including IDs is reissued only to the scoped director and never patched in place',async()=>{
  for(const bridge of [bridgeFor([],door),bridgeFor(['id'],door.id),bridgeFor(['actor_id'],door.actor_id)]){
    await assert.rejects(reviewStage({...review,bridge}),e=>{
      assert.equal(e.code,'STAGE_REVIEW_BLOCKED')
      assert.equal(e.report.repairable,true)
      assert.deepEqual(e.report.redesign,{ids:['B'],reason:'structure'})
      assert.deepEqual(e.report.changes,[])
      return true
    })
    assert.equal(draft.shots[1].spatial_lock.door,undefined)
  }
})
test('a protected identity change or an out-of-scope door cannot trigger structural resubmission',async()=>{
  const existing=structuredClone(draft)
  existing.shots[1].spatial_lock.door=door
  for(const options of [{stage:'crew_camera',role_id:'05'}, {redesignScope:{key:'shots',ids:['A']}}, {draft:existing}]){
    await assert.rejects(reviewStage({...review,...options,bridge:bridgeFor(['id'],'新门')}),e=>{
      assert.equal(e.code,'STAGE_REVIEW_BLOCKED')
      assert.equal(e.report.redesign,undefined)
      assert.deepEqual(e.report.changes,[])
      return true
    })
  }
  assert.equal(door.id,'院门')
})

test('导演修改既有家具点位清单须重交同场镜头，不能把替换数组作为叶补丁应用',async()=>{
 const shots=['A','B','C'].map(shot_id=>({shot_id,scene_id:shot_id==='C'?'L2':'L1',spatial_lock:{layout:{furniture:[{count:1,places:['座位','空位']}]}}}))
 const bridge={stageReview:true,completeJson:async()=>({decision:'repair',issues:['家具点位重复'],
    patches:[{path:['shots',0,'spatial_lock','layout','furniture',0,'places'],basis:'source',value:['座位']}]})}
 await assert.rejects(reviewStage({...review,bridge,draft:{shots},redesignScope:{key:'shots',ids:['A','B','C']}}),e=>{
   assert.deepEqual(e.report.redesign,{ids:['A','B'],reason:'structure'})
   assert.deepEqual(e.report.changes,[])
   return true
 })
 assert.equal(shots[0].spatial_lock.layout.furniture[0].places.length,2)
})

test('仅导演可清除单一道具格的无效邻接，仍需重审，不接受任意空值或删除真实关系',async()=>{
 const run=(slots,field='adjacent',options={})=>{
   const draft={shots:[{shot_id:'A',spatial_lock:{layout:{slots}}}]}
   const patch={path:['shots',0,'spatial_lock','layout','slots',0,field],value:null,basis:'format'}
   const bridge={stageReview:true,completeJson:async({prompt})=>JSON.parse(prompt).draft.shots[0].spatial_lock.layout.slots[0].adjacent?
     {decision:'repair',issues:['邻接无效'],patches:[patch]}:{decision:'pass',issues:[],patches:[]}}
   return reviewStage({...review,bridge,draft,validate:()=>[],...options})
 }
 const slots=[{place:'格一',item:'水瓶',adjacent:'椅子'}]
 const r=await run(slots)
 assert.deepEqual(r.draft.shots[0].spatial_lock.layout.slots,[{place:'格一',item:'水瓶'}])
 assert.equal(slots[0].adjacent,'椅子')
 assert.equal(r.report.attempts,2)
 await assert.rejects(run(slots,'item'),/叶字段|邻接无效/)
 await assert.rejects(run([...slots,{place:'椅子'}]),/叶字段|邻接无效/)
 await assert.rejects(run(slots,'adjacent',{role_id:'05'}),/叶字段|邻接无效/)
})
