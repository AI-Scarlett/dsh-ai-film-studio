import test from 'node:test'
import assert from 'node:assert/strict'
import { planClips } from '../src/storyboard/clip-planner.mjs'
import { loadRules, resolveAxes, normalizeAssets, normalizePlannedShots, normalizeShots, normalizeSingleShot } from '../src/storyboard/engine.mjs'
import { validShotIR } from './fixtures/shot-ir.mjs'
const rules = loadRules()
const assets = {characters:[{id:'C1',name:'Lin'}],scenes:[{id:'SCENE_01',name:'Study'}],props:[]}
const axesFor = (vendor,opts={}) => resolveAxes(rules,{vendors:[vendor],modalities:['t2v'],duration_budget:'auto',...opts})

test('planner preserves source, dialogue and actions across independent vendor plans', () => {
  const source = [validShotIR({shot_id:'S01',duration_sec:24,event_id:'E1',action:'推门；进入房间；打开灯。',dialogue:'我现在在这座城市里找了你很久，你知道吗？我一直没有放弃过。',dialogue_speaker:'Lin',script_anchor:'原文',prompt_rewrite:{old:1}})]
  const orig = structuredClone(source)
  const plan = planClips(source,{vendor:'veo31@gateway',modality:'t2v',assets})
  assert.equal(plan.clips.length,3)
  assert.equal(plan.shots.map(s=>s.dialogue).join(''),source[0].dialogue)
  assert.equal(plan.shots.map(s=>s.action).join(''),source[0].action)
  assert.ok(plan.shots.every(s=>s.duration_sec===8 && s.source_shot_ids[0]==='S01' && s.script_anchor==='原文' && s.event_ids[0]==='E1' && s.needs_ir_regeneration && !s.prompt_rewrite))
  assert.equal(plan.shots[1].prev_shot_id,plan.shots[0].shot_id)
  assert.equal(plan.shots.at(-1).time_range,'00:16 - 00:24')
  const pv = planClips(source,{vendor:'pixverse-v7@wavespeed'})
  assert.equal(pv.shots.length,1)
  assert.equal(pv.shots[0].duration_sec,24)
  assert.deepEqual(source,orig)
  assert.equal(axesFor('pixverse-v7@wavespeed',{duration_max:60}).budget.max,60)
})

test('discrete models preserve total running time when possible and mark estimated timing', () => {
  const vendor='veo31@gateway'
  const planned=planClips([{shot_id:'A',duration_sec:20,action:'开门。跟进。回头。'}],{vendor})
  assert.equal(planned.clips.at(-1).end_sec,20)
  assert.ok(planned.clips.every(c=>[4,6,8].includes(c.duration_sec)))
  const short=planClips([{action:'点头'}],{vendor})
  assert.equal(short.shots[0].duration_estimated,true)
  assert.match(short.notices.join(' '),/预估/)
})

test('planner merges only short compatible contiguous shots and enforces boundaries', () => {
  const a={shot_id:'a',duration_sec:2,scene_id:'cafe',camera:'固定',action:'老人回头',event_id:'e1'}
  const b={...a,shot_id:'b',connect_prev:true,action:'老人点头',event_id:'e2'}
  const vendor='veo31@gateway'
  const p=planClips([a,b],{vendor})
  assert.equal(p.shots.length,1)
  assert.deepEqual(p.shots[0].source_shot_ids,['a','b'])
  assert.deepEqual(p.shots[0].event_ids,['e1','e2'])
  assert.equal(p.shots[0].duration_sec,4)
  for(const patch of [{scene_id:'road'},{independent_start:true},{dialogue:'你好'},{camera:'仰拍'}]) assert.equal(planClips([a,{...b,...patch}],{vendor}).shots.length,2)
  assert.throws(()=>planClips([a,a],{vendor}),/重复/)
  assert.throws(()=>planClips([a],{vendor,modality:'v2v'}),/不支持/)
})

test('normalization keeps timing, frame ratio and audio policy through text-only generation', () => {
  for(const ratio of ['9:16','16:9']) {
    const axes=axesFor('veo31@gateway',{aspect_ratio:ratio})
    const shot=normalizeShots([validShotIR({duration_sec:5})],{axes,assets}).shots[0]
    assert.equal(shot.duration_sec,6)
    assert.equal(shot.action_phases[0].t,'0-6s')
    assert.equal(shot.aspect_ratio,ratio)
    assert.equal(shot.start_frame_prompt.aspect_ratio,ratio)
    assert.equal(shot.end_frame_prompt.aspect_ratio,ratio)
    assert.equal(shot.compilation_reports[0].delivery_kind,'prompt_text')
    assert.equal(shot.compilation_reports[0].status,'success',shot.compilation_reports[0].errors.join(';'))
  }
  const blocked = normalizeShots([validShotIR({dialogue:'Wait!',dialogue_speaker:'Lin'})],{axes:axesFor('runway45@magnific'),assets}).shots[0]
  assert.equal(blocked.audio_mode,'native_sync')
  assert.equal(blocked.dialogue,'Wait!')
  assert.equal(blocked.generation_status,'blocked')
  assert.ok(blocked.compilation_reports[0].errors.some(e=>e.includes('不支持原生音频')))
})

test('image-led text drafts use generated frame plans without inventing submitted files', () => {
  const axes=axesFor('happywan@replicate',{modalities:['i2v','start_end']})
  const s=normalizeShots([validShotIR()],{axes,assets}).shots[0]
  assert.equal(s.compilation_reports.length,2)
  assert.ok(s.start_frame_prompt.prompt && s.end_frame_prompt.prompt)
  for(const c of s.compilation_reports) {
    assert.equal(c.status,'success',JSON.stringify(c.errors))
    assert.deepEqual(c.request,{})
  }
})

test('fixed plans preserve source IDs, original event and anchor; redraw never concatenates IDs', () => {
  const axes=axesFor('happywan@replicate')
  const plan=[validShotIR({shot_id:'EXT-17',event_id:'EV-01',script_anchor:'The door',beat_type:'视觉补镜',source_artifact_ids:['script-1'],refs:['@C1']})]
  const result=normalizePlannedShots([validShotIR({shot_id:'different',index:1})],{axes,assets,plan}).shots[0]
  assert.equal(result.shot_id,'EXT-17')
  assert.equal(result.event_id,'EV-01')
  assert.equal(result.script_anchor,'The door')
  assert.equal(result.beat_type,'视觉补镜')
  assert.deepEqual(result.refs,['C1'])
  const shot=normalizeSingleShot({shot:validShotIR({shot_id:'bogus'})},{axes,assets,shot:result,previous:{shot_id:'S01'}})
  assert.equal(shot.shot_id,'EXT-17')
  assert.equal(shot.shot_id_stable,shot.shot_id)
  assert.equal(shot.compilation_reports[0].shot_id,shot.shot_id)
  assert.deepEqual(shot.source_artifact_ids,['script-1'])
})

test('short visually complete assets pass without padding; verbose filler fails', () => {
  const character={name:'小禾',anchors:['黑发','蓝色校服','圆脸'],background_mode:'light-gray',views:['front'],prompt:'7岁女孩，黑发圆脸，蓝色棉布校服，浅灰底正面。',prompt_en:'Seven-year-old girl, black hair, round face, blue cotton uniform on a gray background.'}
  const scene={name:'书房',background_mode:'empty',prompt:'无人物的空镜，左侧木桌，右侧窗户照入阳光。',prompt_en:'Empty room with wooden desk at left, sunlight from a window at right.'}
  const prop={name:'陶罐',background_mode:'light-gray',prompt:'单件陶瓷罐，直径15厘米，浅灰背景。',prompt_en:'One ceramic pot, 15 cm diameter on a gray background.'}
  const a=normalizeAssets({characters:[character],scenes:[scene],props:[prop,{...prop,prompt:'高清'.repeat(150)}]})
  for(const kind of ['characters','scenes','props']) assert.equal(a[kind][0].prompt_quality.valid,true,JSON.stringify(a[kind][0].prompt_quality))
  assert.equal(a.props[1].prompt_quality.valid,false)
})
