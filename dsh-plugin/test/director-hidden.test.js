import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {ROLES} from '../src/crew/roles.mjs'

const point={place:'人位',reason:'前景立柱挡住人物'}
const actor={character_id:'C1',world_mark:'人位',screen_side:'auto',facing:'柜面',gaze_target:'柜面'}
const shot={shot_id:'S1',scene_id:'L1',action:'柜上放着茶杯',character_ids:['C1'],spatial_task:{},refs:['L1','C1']}
const role=ROLES.find(r=>r.id==='04')
const options={role,selection:{provider:'test',model:'fixture'},autoDraft:true,vendor:'seedance25@vercel-gateway',checkShot:()=>[]}
function row(hidden){
  return {...shot,audience_focus:'看向茶杯',info_change:'杯中尚有茶水',edit_cue:'静止后切',sound_design:'店内静默',
    spatial_lock:{axis_id:'柜台',camera_side:'A',cut_type:'reframe',transition_reason:'切向杯子',match_in:'杯子静止',match_out:'杯子静止',
      camera_anchor:'柜台外侧',camera_facing:'柜面',layout:{points:{人位:[0,1],柜面:[1,1]},landmarks:['柜面'],furniture:[],slots:[]},
      positions:[actor],reference_ids:['L1'],view:{eye:[0,-3],target:[0,1],hfov:50,hidden}}}
}
async function run(draft,batch=[shot]){
  const records=[]
  const bridge={stageReview:true,completeJson:async({system,prompt})=>{
    const input=JSON.parse(prompt)
    records.push({...input,system})
    return {decision:'pass',issues:[],patches:[]}
  }}
  try{
    const value=await reviewCrewBatch({...options,draft,batch,bridge})
    return {...value,first:records[0]}
  }catch(e){
    assert.equal(e.code,'STAGE_REVIEW_BLOCKED')
    return {error:e,first:records[0]}
  }
}
test('director review normalizes explicit hidden point reasons while retaining offscreen positions',async()=>{
  const a=row([]),b=row([point])
  b.shot_id='S2'
  b.spatial_lock.layout_ref='S1'
  delete b.spatial_lock.layout
  const input={shots:[a,b]},copy=structuredClone(input)
  const {draft,first}=await run(input,[shot,{...shot,shot_id:'S2'}])
  assert.deepEqual(first.errors,[])
  assert.match(first.system,/世界站位与实际入画/)
  assert.deepEqual(first.draft.shots.map(s=>s.spatial_lock.view.hidden),[{},{人位:point.reason}])
  assert.deepEqual(draft.shots.map(s=>s.spatial_lock.positions[0].screen_side),['center','offscreen'])
  assert.deepEqual(input,copy)
})
test('visibility advice only applies when there is a hidden mark or an offscreen projection',async()=>{
  const a=row()
  assert.doesNotMatch((await run({shots:[a]})).first.system,/世界站位与实际入画/)
  a.spatial_lock.view={eye:[1,-1],target:[1,1],hfov:18}
  const {draft,first}=await run({shots:[a]})
  assert.deepEqual(first.errors,[])
  assert.match(first.system,/画外与保留站位相容/)
  assert.equal(draft.shots[0].spatial_lock.positions[0].screen_side,'offscreen')
})
test('hidden cannot substitute for a required position, override visibility or mask an explicit screen conflict',async()=>{
  for(const [change,pattern] of [
    [a=>a.spatial_lock.positions=[],/缺人物世界站位 C1/],
    [a=>a.spatial_lock.positions=[{...actor,screen_side:'center'}],/投影应为 offscreen/],
    [a=>a.subjects=[{character_id:'C1',visible:true}],/必须入画/],
    [a=>a.subjects=[{asset_id:'C1',visible:true}],/必须入画/]
  ]){
    const a=row([point])
    change(a)
    const {error,first}=await run({shots:[a]})
    assert.ok(error)
    assert.match(first.errors.join(),pattern)
  }
})
test('invalid hidden arrays and locked submissions never silently lose evidence',async()=>{
  for(const hidden of [[point,point],[{place:'别处',reason:'遮挡'}],[{...point,reason:''}],[{...point,extra:true}],[null],
    [{...point,point:'人位'}],[{...point,point:'柜面'}],[{point:'不存在',reason:'遮挡'}],[point,{point:'人位',reason:'另一项'}]]){
    const {first,error}=await run({shots:[row(hidden)]})
    assert.ok(error)
    assert.match(first.errors.join(),/hidden/)
    assert.deepEqual(first.draft.shots[0].spatial_lock.view.hidden,hidden)
  }
  const {first,error}=await run({shots:[row([point])],locked:true})
  assert.ok(error)
  assert.deepEqual(first.draft.shots[0].spatial_lock.view.hidden,[point])
})
test('point and place may name different registered marks, but a behind-camera claim must fit the actual view',async()=>{
  const hidden=[{point:'人位',reason:'人物位于机位后方，不入画'},{place:'柜面',reason:'被前景立柱遮住'}]
  const a=row(hidden)
  const {error,first}=await run({shots:[a]})
  assert.ok(error)
  assert.deepEqual(first.draft.shots[0].spatial_lock.view.hidden,{人位:hidden[0].reason,柜面:hidden[1].reason})
  assert.match(first.errors.join(),/S1 spatial_lock.view.hidden.*人位.*机位后方.*机位前方.*center/)
  assert.deepEqual(a.spatial_lock.view.hidden,hidden)
  a.spatial_lock.view.eye=[0,2]
  a.spatial_lock.view.target=[0,3]
  assert.deepEqual((await run({shots:[a]})).first.errors,[])
})
test('an occluder or a negated rear position cannot trigger the rear check, but internal cuts are checked',async()=>{
  for(const reason of ['人物并不在机位后方，由前景挡住','人物位于镜头下方画外','近处立柱遮住人物']){
    assert.deepEqual((await run({shots:[row({人位:reason})]})).first.errors,[])
  }
  const a=row()
  a.duration_sec=4
  a.action_phases=[{t:'0-2s'},{t:'2-4s'}]
  a.spatial_lock.cuts=[{at:2,anchor:'柜台东侧',facing:'柜台',eye:[2,1],target:[0,1],hfov:30,hidden:[{point:'人位',reason:'站在摄影机正后方'}]}]
  const {error,first}=await run({shots:[a]})
  assert.ok(error)
  assert.match(first.errors.join(),/cuts\[0\].hidden.*机位后方.*center/)
})

test('导演首次填表和沿用平面图都指定 hidden 的对象格式，保留成对文本的原地标和原因',async()=>{
  const {geometryBrief,inheritedGeometry}=await import('../src/production/scene-space.mjs')
  for(const brief of [geometryBrief,inheritedGeometry]){
    assert.match(brief,/view.hidden.*\{"已有地标名":"遮挡依据"\}.*不能用数组/u)
  }
  const a=row(['人位：前景立柱挡住人物','柜面:被柜门挡住'])
  const input={shots:[a]},original=structuredClone(input)
  const {draft,first}=await run(input)
  assert.deepEqual(first.errors,[])
  assert.deepEqual(first.draft.shots[0].spatial_lock.view.hidden,{人位:'前景立柱挡住人物',柜面:'被柜门挡住'})
  assert.equal(draft.shots[0].spatial_lock.positions[0].screen_side,'offscreen')
  assert.deepEqual(input,original)
})
test('隐蔽说明不能补造缺失依据、覆盖重复点或绕开投影复核',async()=>{
  for(const h of [['人位'],['人位： '],['人位：部分挡住'],['人位：未被挡住'],['人位：不在画外'],['人位：正面可见'],['未知：被柱挡住'],['人位：柱后','人位:柜面后'],['人位：被遮挡','柜面'],['人位：柱后',point],['人位:遮挡:柜面'],['人位：遮挡\n柜面：门后']]){
    const {first,error}=await run({shots:[row(h)]})
    assert.ok(error)
    assert.match(first.errors.join(),/hidden/u)
    assert.deepEqual(first.draft.shots[0].spatial_lock.view.hidden,h)
  }
  const h=['人位：站在摄影机正后方']
  const {first,error}=await run({shots:[row(h)]})
  assert.ok(error)
  assert.match(first.errors.join(),/机位前方/u)
  const locked=await run({shots:[row(h)],locked:true})
  assert.ok(locked.error)
  assert.deepEqual(locked.first.draft.shots[0].spatial_lock.view.hidden,h)
})

test('空名单镜与相邻镜人数变化要区分在场和入画，仍以实际机位和原文为准',async()=>{
  const single=()=>({...shot,shot_id:'S2',character_ids:[],refs:['L1']})
  const second=()=>({...row(),shot_id:'S2'})
  const a=second()
  a.spatial_lock.positions=[]
  const together=await run({shots:[row(),a]},[shot,single()])
  assert.match(together.first.system,/character_ids 为空.*全程画外.*不得.*挂图/u)
  assert.match(together.first.system,/实际入画.*仍须阻断/u)
  const unrelated=await run({shots:[row(),a]},[shot,{...single(),scene_id:'L9'}])
  assert.doesNotMatch(unrelated.first.system,/character_ids 为空/u)
  const extra=await run({shots:[second()]},[single()])
  assert.match(extra.first.system,/screen_side=auto.*逐段投影.*offscreen/u)
  assert.deepEqual(extra.first.draft.shots[0].spatial_lock.positions,[actor])
  assert.doesNotMatch((await run({shots:[row()]})).first.system,/character_ids 为空/u)
})
