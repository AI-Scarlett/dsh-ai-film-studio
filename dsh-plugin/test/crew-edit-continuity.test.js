import test from 'node:test'
import assert from 'node:assert/strict'
import {lightAngles,keyLightProblem,keyLightEvidence,lampBrief} from '../src/crew/facing-light.mjs'
import {cutLedger,editBrief,continuityIndex,continuityBrief} from '../src/crew/edit-continuity.mjs'
import {dependencyData,changedInputs} from '../src/crew/workflow.mjs'
import {vendorCapabilities} from '../src/storyboard/vendor-capabilities.mjs'
import {recommendVendorProfiles} from '../src/storyboard/vendor-selector.mjs'
import {validShotIR} from './fixtures/shot-ir.mjs'

test('同版本内容变化使直接下游过期，其他岗位和旧格式兼容',()=>{
  const role={upstream:['04']},outputs={'04':{version:1,data:{shots:[{action:'抬头'}]}},'03':{data:{}}}
  const out={upstream_data:dependencyData(role,outputs)}
  outputs['03'].data.value=3
  assert.equal(changedInputs(role,out,outputs),false)
  outputs['04'].data.shots[0].action='转身'
  assert.equal(changedInputs(role,out,outputs),true)
  assert.equal(changedInputs(role,{},outputs),false)
  const downstream={id:'10',upstream:['04']}
  const block={scene_block_id:'b',event_ids:['e']}
  outputs['01']={data:{scene_blocks:[block]}}
  const stamp={upstream_data:dependencyData(downstream,outputs)}
  block.event_ids=['f']
  assert.equal(changedInputs(downstream,stamp,outputs),true)
})
test('每个候选按编译生成秒数计价，未知价格不进有预算的主备队列',()=>{
  const base=vendorCapabilities().find(p=>p.id==='minimax-h3@api')
  const recommend=(costs,maxCostUsd)=>{
    const profiles=costs.map((cost,i)=>({...base,id:'p'+i+'@api',profile_id:'p'+i+'@api',source_verified:true,
      prompt_template:'H3 prompt template',cost_per_second_usd:cost}))
    return recommendVendorProfiles({...validShotIR(),edit_sec:2,first_frame_image:'/tmp/start.png',last_frame_image:'/tmp/end.png'},
      {modality:'start_end',deliveryKind:'prompt_text',catalog:{version:2,profiles},maxCostUsd})
  }
  const r=recommend([0.03,0.1,null,0.02],0.12)
  assert.deepEqual([r.recommended,...r.alternatives].map(p=>p?.estimated_cost_usd),[0.08,0.12],JSON.stringify(r.rejected))
  assert.deepEqual(r.rejected.map(p=>p.estimated_cost_usd),[0.4,null])
  assert.equal(recommend([null]).recommended.estimated_cost_usd,null)
  assert.equal(recommend([0],0).recommended.estimated_cost_usd,0)
  assert.throws(()=>recommend([0],-1),/预算/)
})
function lock(){
  return {positions:[{character_id:'A',world_mark:'人',screen_side:'left'}],
    layout:{points:{人:[0,0],窗:[0,-2],顶灯:[0,0]}},view:{eye:[0,-4]},cuts:[{at:1,eye:[2,0]},{at:3,eye:[0,2]}]}
}
test('灯位相对机位逐段重算，天顶和缺坐标不强判前后',()=>{
  const l=lock(),lighting={key_light:'窗外直射',key_mark:'窗',camera_relative:'front'}
  assert.deepEqual(keyLightEvidence(l,{lighting}).map(v=>v.direction),['front','side','back'])
  assert.equal(keyLightProblem(l,{lighting}),undefined)
  assert.match(keyLightProblem(l,{lighting:{...lighting,camera_relative:'back'}}),/冲突/)
  assert.equal(lightAngles(l,'A','顶灯',3)[0].direction,'vertical')
  assert.deepEqual(lightAngles(l,'A','顶灯'),[])
  assert.deepEqual(lightAngles(l,'B','窗'),[])
  assert.deepEqual(keyLightEvidence(l,{lighting:{...lighting,key_light:'镜面反射'}}),[])
  assert.match(lampBrief([{shot_id:'s',spatial_lock:l}]),/地标不等于已亮灯/)
})
test('同场首次与前次出镜按成片顺序回看，跨场、画外和未来镜不混入',()=>{
  const ids=['a','b','c','d','e','f']
  const dirs=ids.map(shot_id=>({shot_id,scene_id:shot_id==='b'?'外':'内',spatial_lock:lock()}))
  dirs[3].spatial_lock.positions[0].screen_side='offscreen'
  const acting=ids.map(shot_id=>({shot_id,character_id:'A',end_pose:'末态'+shot_id}))
  const rows=continuityIndex(dirs,[...dirs].reverse(),acting,[],new Set(['e']))
  assert.equal(rows.length,1)
  assert.deepEqual(Object.values(rows[0].compare[0]).slice(1).map(r=>r.id),['a','c','e'])
  const text=continuityBrief([dirs[4]],dirs,{'04':{data:{shots:dirs}},'06':{data:{shot_performances:acting}}})
  assert.doesNotMatch(text,/末态[ bdf]/)
  assert.match(text,/末态c/)
})
test('出点使用剪入时长，双向核对接点和换场依据',()=>{
  const clip=(id,startSec,scene_id)=>({id,startSec,endSec:startSec+3,durationSec:5,editSec:3,
    shotIR:{director:{scene_id,spatial_lock:{match_in:'收手',match_out:'收手',cut_type:'match'}}}})
  const a=clip('a',0,'家'),b=clip('b',3,'家'),c=clip('c',6,'街')
  assert.deepEqual(cutLedger([a,b]).errors,[])
  assert.equal(cutLedger([a,b]).cuts[0].outSec,3)
  assert.match(cutLedger([a,b,c]).errors.join(),/换场/)
  b.shotIR.director.spatial_lock.match_in='抬手'
  assert.match(cutLedger([a,b]).errors.join(),/接点/)
  b.shotIR.director.spatial_lock.cut_type='reframe'
  assert.match(cutLedger([a,b]).errors.join(),/转场/)
  b.shotIR.director.spatial_lock.transition_reason='切至另一人'
  assert.deepEqual(cutLedger([a,b]).errors,[])
  b.startSec=5
  assert.match(cutLedger([a,b]).errors.join(),/出点/)
  const s={shot_id:'s',duration_sec:5,edit_sec:3,edit_end_sec:9,staging:{timeline:[{cue:'停顿',startSec:2,endSec:3}]}}
  assert.match(editBrief([s],[s]),/"generated":5,"use":3,"cut":9.*停顿/)
})

test('主光按来向与视轴投影，反打左右交换，镜像、多光、反射与轴上不推断',async()=>{
 const {sourceProjection,lightSideConflict,lightSideBrief}=await import('../src/crew/facing-light.mjs')
 const lock={view:{eye:[0,-3],target:[0,0]}}
 const d={scene_id:'L',shot_id:'s',spatial_lock:lock}
 const key_light='画外西南侧的暖色实景感主光，位于机位侧并偏画面右方，斜照人物与花，方向由西南朝东北'
 const c={shot_id:'s',lighting:{key_light}}
 assert.equal(sourceProjection(lock,key_light).side,'左')
 assert.match(lightSideConflict(d,c),/画面左/)
 assert.equal(lightSideConflict(d,{...c,shot_id:'x'}),undefined)
 assert.equal(lightSideConflict(d,{...c,lighting:{key_light:key_light.replace('右','左')}}),undefined)
 const brief=scene=>lightSideBrief([d],[d],[],[scene])
 assert.match(brief({scene_id:'L',light_source:'画外西南侧主光；画外南侧补光'}),/西南",-0.707,"左/)
 assert.doesNotMatch(brief({scene_id:'X',light_source:'画外西南侧主光'}),/西南/)
 for(const s of ['画外西南侧反射主光','画外南侧主光','画外西南侧和画外东北侧主光','画面左前方斜照'])assert.equal(sourceProjection(lock,s),undefined)
 for(const change of [{cuts:[{}]},{mirrored:true},{view:{eye:[0,0],target:[0,0]}}])assert.equal(sourceProjection({...lock,...change},key_light),undefined)
 lock.view.eye=[0,3]
 assert.equal(sourceProjection(lock,key_light).side,'右')
 assert.equal(lightSideConflict(d,c),undefined)
})

test('偏轴机位仍按真实取景复算，光源自身方位模糊时不可套用场景默认值',async()=>{
 const {lightSideBrief}=await import('../src/crew/facing-light.mjs')
 const shot={scene_id:'L',shot_id:'s',spatial_lock:{camera_anchor:'交接点南侧，东偏南',camera_facing:'朝北偏东',view:{eye:[0,-3],target:[0.45,0]}}}
 const brief=key_light=>lightSideBrief([shot],[shot],[{shot_id:'s',lighting:{key_light}}],[{scene_id:'L',light_source:'画外西南侧主光；南侧补光'}])
 assert.match(brief('沿本场固定方向，由画面左前方斜照'),/西南",-0.594,"左/)
 assert.doesNotMatch(brief('主光从北偏东侧斜照'),/西南/)
})

test('未指定光源时不发送方向向量，防止把取景右轴错当光源位置',async()=>{
 const {lightSideBrief}=await import('../src/crew/facing-light.mjs')
 const s={shot_id:'S',scene_id:'L',spatial_lock:{view:{eye:[0,-3],target:[0,0]}}}
 assert.equal(lightSideBrief([s],[s]),'')
 assert.equal(lightSideBrief([s],[s],[{shot_id:'S',lighting:{key_light:'画面左侧'}}]),'')
 assert.match(lightSideBrief([s],[s],[],[{scene_id:'L',light_source:'画外东侧主光'}]),/"S","东",1,"右"/u)
})
