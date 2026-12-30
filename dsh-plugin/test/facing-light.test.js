import test from 'node:test'
import assert from 'node:assert/strict'
import {facingLightError} from '../src/crew/facing-light.mjs'

function sample(key_light='门灯的暖色实景光从小林身后、靠门口一侧的上方照来，形成背侧轮廓光；不作为正面主照明。'){
  const shot={shot_id:'S2',scene_id:'L',character_ids:['C'],action:'小林抬头看灯，轻声说话。'}
  const camera={shot_id:'S2',lighting:{key_light}}
  const person={character_id:'C',world_mark:'台阶',screen_side:'right',facing:'朝向门灯',gaze_target:'门灯'}
  const layout={points:{台阶:[0,0],门灯:[0,1],门口:[0,2]},landmarks:['门灯','门口']}
  const director={shot_id:'S2',scene_id:'L',spatial_lock:{layout,positions:[person]}}
  return [shot,camera,[{id:'C',name:'小林'}],[director]]
}

test('05 对照04的站位、朝向与视线，识别同一盏灯被写在人物身后',()=>{
  for(const text of [undefined,'门灯从他身后照来。','主光为门灯，位于小林的身后。','摄影设定：门灯在人物正后方。']){
    const args=sample(text),before=structuredClone(args)
    assert.match(facingLightError(...args),/lighting\.key_light.*小林.*门灯/u)
    assert.deepEqual(args,before)
  }
})
test('机位关系、光效、其他灯和反射不等于同灯在人物身后',()=>{
  for(const text of ['门灯的暖色实景光从小林前上方照来，镜头观察到逆光。','门灯位于摄影机身后。','门灯从小林身后的相机一侧反射过来。',
    '门灯形成背侧轮廓光。','门灯在画面背景中，小林身后有轮廓光。','门灯不在小林身后。','门灯在小林面前，壁灯从小林身后照来。',
    '另一盏门灯在小林身后。','门灯旁的壁灯从小林身后照来。','门灯位于小周身后。','小林转头后，门灯位于小林身后。']){
    assert.equal(facingLightError(...sample(text)),undefined,text)
  }
})
test('转头、多人、不同镜或灯位不明确时不推断照明冲突',()=>{
  for(const change of [
    (s,c,lock)=>s.action='小林看门灯后转头离开。',
    (s,c,lock)=>lock.match_out='他回过头来。',
    (s,c,lock)=>lock.positions[0].facing='背对门灯',
    (s,c,lock)=>lock.positions[0].gaze_target='门口',
    (s,c,lock)=>lock.positions[0].screen_side='offscreen',
    (s,c,lock)=>lock.positions.push({character_id:'B'}),
    (s,c,lock)=>lock.cuts=[{}],
    (s,c,lock)=>delete lock.layout.points.门灯,
    (s,c,lock)=>lock.layout.points.门灯=[0,0],
    (s,c)=>c.shot_id='S3',s=>s.scene_id='L2',s=>s.character_ids.push('B')
  ]){
    const args=sample()
    change(args[0],args[1],args[3][0].spatial_lock)
    assert.equal(facingLightError(...args),undefined,String(change))
  }
})
