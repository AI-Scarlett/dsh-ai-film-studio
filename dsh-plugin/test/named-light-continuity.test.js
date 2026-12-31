import test from 'node:test'
import assert from 'node:assert/strict'
import {firstCameras,lightContinuity,sceneDraft} from '../src/production/lighting.mjs'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {ROLES} from '../src/crew/roles.mjs'

const shots=['CLIP_001','CLIP_002','CLIP_003'].map(shot_id=>({shot_id,scene_id:'L1'}))
const base={shot_id:'CLIP_001',lighting:{key_light:'东窗柔光'},light_quality:'柔光',color_temperature:'暖色4300K',
  shadow_detail:'浅影落向西墙，室内散射光补光',lighting_contrast:'中反差'}
const note=id=>'无；与'+id+'保持同场主光方向、冷暖及质感'
const next={...base,shot_id:'CLIP_002',lighting_change:note(base.shot_id)}
const last={...base,shot_id:'CLIP_003',lighting_change:note(next.shot_id)}

test('按分镜顺序核对同场主光延续，05与08登记顺序不同也不误加空变体',()=>{
  const plans=[last,base,next]
  const map=firstCameras(shots,plans)
  assert.deepEqual(lightContinuity(shots,plans),[])
  assert.deepEqual(map.get('L1').continuations,['CLIP_002','CLIP_003'])
  assert.deepEqual(map.get('L1').variants,[])
  const row={scene_id:'L1',lighting_variants:[{shot_id:'CLIP_002'}]}
  assert.deepEqual(sceneDraft([row],map,true)[0].lighting_variants,[])
  assert.equal(row.lighting_variants.length,1)
})

test('错场、未来、自引、伪造或重复镜号均不能触发同光清理',()=>{
  for(const [rows,plans] of [
    [[{...shots[0],scene_id:'L2'},shots[1],shots[2]],[base,next,last]],
    ...['CLIP_003','CLIP_002','CLIP_999'].map(ref=>[shots,[base,{...next,lighting_change:note(ref)},last]]),
    [[shots[0],...shots],[base,next,last]],[shots,[base,base,next,last]],[shots,[next,last]]
  ]){
    const issue=lightContinuity(rows,plans).find(f=>f.id===next.shot_id)
    assert.match(issue.message,/lighting_change 引用 .*无效/)
    const map=firstCameras(rows,plans)
    assert.ok(!map.get('L1').continuations.includes(next.shot_id))
    const row={scene_id:'L1',lighting_variants:[{shot_id:next.shot_id}]}
    assert.equal(sceneDraft([row],map,true)[0].lighting_variants[0].shot_id,next.shot_id)
  }
})

test('延续镜号不能掩盖主光、光质、反差和色温冲突，实际换光仍须登记变体',()=>{
  for(const change of [{lighting:{key_light:'西窗柔光'}},{light_quality:'硬光'},{lighting_contrast:'低反差'},{color_temperature:'3400K'}]){
    const changed={...next,...change}
    assert.ok(lightContinuity(shots,[base,changed]).some(f=>f.id===next.shot_id))
    assert.deepEqual(firstCameras(shots,[base,changed]).get('L1').variants,[changed])
  }
  const lamp={...next,lighting_change:next.lighting_change+'，但按亮壁灯。'}
  assert.deepEqual(firstCameras(shots,[base,lamp]).get('L1').variants,[lamp])
  const altered={...lamp,color_temperature:'3200K'}
  const stale={...last,lighting_change:note(base.shot_id),color_temperature:'3200K'}
  assert.match(lightContinuity(shots,[base,altered,stale])[0].message,/color_temperature.*CLIP_001/)
  assert.deepEqual(firstCameras(shots,[base,altered,stale]).get('L1').variants,[altered,stale])
})

test('分批复核不追溯只读前镜自身的引用，仍然校验本镜与前镜的实际差异',async()=>{
  const review=row=>reviewCrewBatch({role:ROLES.find(r=>r.id==='05'),selection:{provider:'test',model:'offline'},autoDraft:true,
    batch:[shots[2]],previousCamera:next,previousScene:'L1',vendor:'minimax-h3@api',checkShot:()=>[],
    draft:{shot_camera_specs:[{...row,focal_length:'50mm',shot_size:'近景',composition:'手在画面左侧',focus_target:'手',depth_of_field:'浅景深',
      aperture:'f/4',framing_must_include:['手'],camera_motion:{primary:'固定'},camera_angle:'俯角约18度',camera_height:'距地面1.25米'}]},
    bridge:{stageReview:true,completeJson:()=>({decision:'pass',issues:[],patches:[]})}})
  assert.equal((await review(last)).report.status,'passed')
  await assert.rejects(review({...last,color_temperature:'3200K'}),{code:'STAGE_REVIEW_BLOCKED'})
  await assert.rejects(review({...last,lighting_change:note('CLIP_099')}),{code:'STAGE_REVIEW_BLOCKED'})
})

test('同一主光引用可带画外声音说明，仍需前镜存在且无实际换光',()=>{
  const lighting_change='与CLIP_001保持同一舞台主光方向、冷暖和质感；画外掌声延续不触发调光。'
  const c={...next,lighting_change}
  const map=row=>firstCameras(shots,[base,row]).get('L1')
  assert.deepEqual(map(c).continuations,['CLIP_002'])
  assert.deepEqual(map(c).variants,[])
  const ref=lighting_change=>map({...c,lighting_change}).continuations
  assert.deepEqual(ref('承接CLIP_001同一舞台聚光方向与冷暖，不另作调光。'),['CLIP_002'])
  assert.deepEqual(ref('承接CLIP_003同一舞台聚光方向与冷暖，不另作调光。'),[])
  for(const row of [{...c,color_temperature:'3200K'},{...c,lighting_change:lighting_change.replace('001','003')}]){
    assert.equal(lightContinuity(shots,[base,row]).length,1)
    assert.deepEqual(map(row).variants,[row])
  }
  for(const text of [lighting_change.replace('不触发','触发'),lighting_change+'灯光转为蓝色。',
      lighting_change.replace('；','，但开灯；')]){
    assert.equal(map({...c,lighting_change:text}).variants.length,1)
  }
})
