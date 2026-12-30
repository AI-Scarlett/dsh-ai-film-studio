import {directorLayoutSlot,layoutSlotBrief} from '../src/crew/reference-coverage.mjs'
import {strict as assert} from 'node:assert'
import test from 'node:test'

const shot_id='CLIP_002',id='layout:CLIP_002:4',componentIds=['L001','C001','P001','P002']
const plan={shot_id,ai_mode:'multi_ref',refs:[id],visual_specs:[{kind:'layout',id,name:'合成站位',componentIds}]}
const draft={shot_id,spatial_lock:{reference_ids:[...componentIds],axis_id:'窗边'}}
test('导演按原序逐项列全合成图素材时按预排恢复单槽，保留记录和原稿',()=>{
  const receipts=[]
  const shot=directorLayoutSlot(draft,[plan],receipts)
  assert.deepEqual(shot.spatial_lock,{reference_ids:[id],axis_id:'窗边'})
  assert.deepEqual(draft.spatial_lock.reference_ids,componentIds)
  assert.deepEqual(receipts,[{shot_id,componentIds,reference_id:id}])
  assert.equal(directorLayoutSlot(shot,[plan],receipts),shot)
  assert.equal(receipts.length,1)
})
test('不改错序、漏项、越界、嵌套、错镜、混槽与锁定稿',()=>{
  for(const change of [
    r=>r.spatial_lock.reference_ids.reverse(),r=>r.spatial_lock.reference_ids.pop(),
    r=>r.spatial_lock.reference_ids[1]='C002',r=>r.locked=true,r=>r.spatial_lock.approved=true,
    r=>r.status='APPROVED',r=>r.shot_id='CLIP_003',(r,p)=>p.refs.push('P003'),
    (r,p)=>p.visual_specs[0].parentId='L3',(r,p)=>p.ai_mode='i2v',
    (r,p)=>p.visual_specs[0].componentIds[1]=r.spatial_lock.reference_ids[1]='layout:3',
    (r,p)=>p.visual_specs[0].componentIds[1]=r.spatial_lock.reference_ids[1]='P002'
  ]){
    const [r,p]=structuredClone([draft,plan]),receipts=[]
    change(r,p)
    assert.equal(directorLayoutSlot(r,[p],receipts),r)
    assert.deepEqual(receipts,[])
  }
})
test('仅在有合成图的批次给导演、制图和视频岗本镜槽位，不把移动家具当成固定位',()=>{
  const earlier={shot_id:'CLIP_001',refs:['L001','C001','P001'],action:'他把木椅往后挪了挪'}
  const batch=[earlier,plan]
  assert.match(layoutSlotBrief('04',batch),/spatial_lock\.reference_ids.*CLIP_001.*layout:CLIP_002:4.*\n.*prop_handoff/u)
  assert.match(layoutSlotBrief('10',batch),/reference_slots/u)
  assert.match(layoutSlotBrief('11',batch),/asset_refs/u)
  assert.doesNotMatch(layoutSlotBrief('04',[plan]),/活动家具/u)
  assert.equal(layoutSlotBrief('04',[earlier]),'')
  assert.equal(layoutSlotBrief('08',batch),'')
})

test('提前区分移动座椅和人物站坐落点，窗玻璃与玻璃窗均提示结构与通行性',async()=>{
  const {ROLES,buildCrewPrompt}=await import('../src/crew/roles.mjs')
  const role=ROLES.find(r=>r.id==='04')
  const batch=[{...plan,action:'她把椅子往旁边挪。'},{shot_id:'CLIP_003',action:'她在椅子上坐稳。'}]
  assert.match(layoutSlotBrief('04',batch),/站位、坐位.*不改已锁坐标/u)
  for(const word of ['玻璃窗','窗玻璃','杯子']){
    const project={project_id:'p',auto_draft:true,shots:[{...plan,scene_id:'L001',action:word+'映出白发。'}]}
    const prompt=buildCrewPrompt(role,{project})
    assert.equal(prompt.includes('【门窗布景】'),word!=='杯子')
  }
})
