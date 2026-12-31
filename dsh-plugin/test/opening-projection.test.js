import test from 'node:test'
import assert from 'node:assert/strict'
import {openingProjection} from '../src/crew/opening-projection.mjs'
import {projectPoint} from '../src/production/scene-space.mjs'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {ROLES} from '../src/crew/roles.mjs'

function sample(){
  const cast=[{character_id:'A',name:'老何'},{character_id:'B',name:'阿青'}]
  const batch=['CLIP_001','CLIP_002'].map((shot_id,i)=>({shot_id,scene_id:'L1',
    action:i?'阿青看着老何。':'老何摸着桌面。',character_ids:i?['B','A']:['A'],
    tone_style:'午后，老何和穿黄外套的阿青，站在院里。',
    reading_evidence:{scene:'院里',line:3+i,visible:i?['阿青','老何']:['老何'],voiceOnly:[],depicted:[]}}))
  const lead={character_id:'A',world_mark:'老何站位',screen_side:'auto',facing:'朝向阿青站位',gaze_target:'桌面'}
  const guest={character_id:'B',world_mark:'阿青站位',screen_side:'auto',facing:'朝向老何站位',gaze_target:'老何'}
  const shots=batch.map(({shot_id,scene_id,action},i)=>({shot_id,scene_id,action,
    audience_focus:'看向桌面',info_change:'两人相望',edit_cue:'静止后切',sound_design:'静默',
    spatial_lock:{axis_id:'桌边',camera_side:'A',camera_anchor:'院门外',camera_facing:'院内桌面',
      cut_type:i?'reframe':'reestablish',transition_reason:'同侧重构图',match_in:'望向桌面',match_out:'望向桌面',
      positions:i?[{...lead},guest]:[lead],reference_ids:i?['A','B']:['A'],
      layout:{points:{老何站位:[0,0],阿青站位:[2,0],桌面:[.5,.5]},landmarks:['桌面'],slots:[],furniture:[],openings:[]},
      view:i?{eye:[-1,-2],target:[1,0],hfov:55}:{eye:[-2,-1],target:[.5,.3],hfov:48}}}))
  return {shots,batch,cast}
}
const check=({shots,batch,cast})=>openingProjection(shots,new Map(batch.map(s=>[s.shot_id,s])),cast)

test('首镜遗漏明确同场静止人物，返回核验后的视角建议且不改草稿',()=>{
  const value=sample(),before=structuredClone(value)
  const problem=check(value)
  assert.match(problem,/CLIP_001.*阿青站位.*u=0.537.*hfov/u)
  assert.deepEqual(value,before)
  const {view,layout}=value.shots[0].spatial_lock
  view.hfov=Number(problem.match(/改为 (\d+)°/u)[1])
  assert.equal(projectPoint(layout.points.阿青站位,view).side,'offscreen')
  assert.equal(projectPoint(layout.points.老何站位,view).side,'center')
  assert.equal(check(value),undefined)
})

test('不推测声源、画中人、未证实在场者、走位及非相邻镜的站位',()=>{
  for(const change of [
    (a)=>a.reading_evidence.voiceOnly.push('阿青'),
    (a)=>a.reading_evidence.depicted.push('阿青'),
    (a)=>Object.assign(a,{dialogue_mode:'voice_over',dialogue_character_id:'B'}),
    (a,b)=>a.tone_style=b.tone_style='老何站在院里，阿青穿着黄外套。',
    (a,b)=>a.tone_style=b.tone_style='老何和阿青尚未一起站在院里。',
    (a,b)=>b.action='阿青走到桌边。',
    (a,b)=>b.reading_evidence.line++,
    (a,b)=>b.scene_id='L2',
    (a,b,x)=>x.view.hidden={阿青站位:'立柱遮挡'},
    (a,b,x)=>x.cuts=[x.view],
    (a,b,x,y)=>y.positions[1].move_evidence='换位',
    (a,b,x,y)=>y.layout.points.阿青站位=[3,2],
    (a,b,x)=>x.positions[0].facing='望向院门',
    (a,b,x,y)=>x.positions.push(y.positions[1])
  ]){
    const v=sample()
    change(...v.batch,...v.shots.map(s=>s.spatial_lock))
    assert.equal(check(v),undefined,String(change))
  }
})

test('04 复审不得用通过掩盖首镜投影冲突，修正视角后复验清洁',async()=>{
  const {shots,batch,cast}=sample()
  const inputs=[]
  const bridge={stageReview:true,completeJson:async({prompt})=>{
    inputs.push(JSON.parse(prompt).errors)
    return {decision:'pass',issues:[],patches:[]}
  }}
  const run=()=>reviewCrewBatch({bridge,role:ROLES.find(r=>r.id==='04'),selection:{provider:'fixture',model:'offline'},
    vendor:'veo31@gateway',autoDraft:true,checkShot:()=>[],draft:{shots},batch,cast})
  await assert.rejects(run(),e=>e.code==='STAGE_REVIEW_BLOCKED')
  assert.match(inputs[0].join(),/阿青站位.*hfov/u)
  shots[0].spatial_lock.view.hfov=23
  await run()
  assert.deepEqual(inputs.at(-1),[])
})

test('斜向观察按投影横坐标复算，世界西侧的人可以位于画面右侧',async()=>{
  const {obliqueProjection}=await import('../src/crew/semantic-review.mjs')
  const s={shot_id:'A02',spatial_lock:{layout:{points:{a:[-.5,0],b:[.5,0]}},
    view:{eye:[-1,3],target:[0,0],hfov:60},positions:[
      {character_id:'west',world_mark:'a'},{character_id:'east',world_mark:'b'}]}}
  assert.match(obliqueProjection([s]),/east","left".*west","right"/)
  assert.match(obliqueProjection([s]),/无量纲.*左缘 -1.*右缘 \+1.*除以 2.*不能当成米数/)
  const close={action:'他用空着的手覆上她的手背',shot_id:'B',spatial_lock:{...s.spatial_lock,
    layout:{points:{a:[0,0],b:[1,0]}},view:{eye:[1.5,-2.5],target:[.5,0],hfov:24}}}
  assert.match(obliqueProjection([close]),/站位投影占全宽比例.*0[.]81.*手部三维坐标/)
  s.spatial_lock.view.eye=[0,3]
  assert.equal(obliqueProjection([s]),'')
  s.spatial_lock.view={}
  assert.equal(obliqueProjection([s]),'')
})
