import test from 'node:test'
import assert from 'node:assert/strict'
import {parseSource} from '../src/production/source.mjs'
import {gestureConflicts} from '../src/production/gesture-timing.mjs'
import {timedEvidence} from '../src/production/ledger-evidence.mjs'
import {resolveProductionOptions as options} from '../src/production/defaults.mjs'

test('单一编号时窗保留无对白演员与原声，不把标题、设定和无字幕说明排成镜头',()=>{
  for(const [verb,count] of [['注视着大门。',0],['低声说“到了。”',1]]){
    const text='# 《等候》｜短片 8 秒\n16:9。旧礼堂里，老李站在过道上。\n1 0–8秒 老李'+verb+'\n无字幕。'
    const doc=parseSource(text)
    assert.equal(doc.type,'screenplay')
    assert.deepEqual(doc.events.map(e=>[e.line,e.startSec,e.endSec]),[[3,0,8]])
    assert.equal(doc.dialogues.length,count)
    if(count)assert.equal(doc.dialogues[0].speaker,'老李')
    const links=timedEvidence(doc,[{line:3,scene:'礼堂',visible:['老李']}])
    assert.equal(links[0].scene,'礼堂')
    assert.deepEqual(parseSource(text,{},links).events[0].refs,['C001','L001'])
  }
  assert.equal(parseSource('说明\n1 0-8 费用区间').events.length,0)
  assert.equal(parseSource('附录\n16:9。空镜\n1 0-8 费用区间').events.length,0)
})

test('短动作收束不能拖至发言结束，持续姿态与不同主体不误报',()=>{
  const clip={id:'CLIP_002',speaker:'小云',mode:'on_screen',staging:{speech:{endSec:4},timeline:[{kind:'gesture',cue:'摇摇头',startSec:0.5,endSec:1.5}]}}
  const check=落点=>gestureConflicts([{...clip,shotIR:{video:{action_sequence:{落点}}}}])
  assert.equal(check('小云说完收住摇头，抬眼。')[0].responsible_agent,'11')
  assert.equal(check('小云说完后，摇头动作已收住。').length,0)
  assert.equal(check('大伯说完收住摇头。').length,0)
  clip.staging.speech.endSec=1.5
  assert.equal(check('小云说完收住摇头。').length,0)
})

test('无人值守授权仅接受本次显式选项，不继承项目、偏好和导入设置',()=>{
  const policy={approvalMode:'unattended'}
  assert.equal(options({options:policy}).approvalMode,'unattended')
  assert.equal(options().approvalMode,'automatic')
  for(const args of [[{},policy],[{intent:policy}],[{},{},policy]])assert.throws(()=>options(...args),/明确选择/)
})

import {repairAffects} from '../src/production/dispatch.mjs'
test('并发时只让上游即将变动的岗位暂停，不废弃已经开始的独立返修',()=>{
  const pending=new Map([['04',new Map()]])
  assert.equal(repairAffects(pending,'07'),false)
  for(const id of ['04','05','06','08','09','10','11','12'])assert.equal(repairAffects(pending,id),true)
  pending.set('03',new Map())
  assert.equal(repairAffects(pending,'07'),true)
  assert.equal(repairAffects(new Map([['unknown',null]]),'07'),true)
})

import {layoutText,rowCountErrors} from '../src/production/scene-space.mjs'
test('指定排次的布景定位不限定整个房间的家具数量',()=>{
  const plan={furniture:[{name:'最后一排旧课桌',count:1,places:['后排'],facing:'朝前'}]}
  assert.match(layoutText(plan),/本次定位登记1张最后一排旧课桌/u)
  assert.deepEqual(rowCountErrors('Set layout tracks 1 old desk in the last row.',plan),[])
  assert.equal(rowCountErrors('Only 1 old desk in the last row (facing forward) in the entire room.',plan).length,1)
  assert.deepEqual(rowCountErrors('The entire room is lit. 1 old desk in the last row.',plan),[])
})

import {speechRelation} from '../src/production/gesture-timing.mjs'
test('仅提取相容的表情发声短语，保留硬先后、画外发言和不同演员的界限',()=>{
  const actor={character_id:'c1',micro_timeline:[{time:'0.1–0.5',action:'眨眼'}]}
  const turn={characterId:'c1',speaker:'父亲',direction:'父亲朝她眨眨眼说',mode:'on_screen'}
  assert.equal(speechRelation(turn,[actor]).phrase,'眨眨眼说')
  for(const change of [{mode:'voice_over'},{direction:'先眨眼然后说'},{direction:'先打招呼，再眨眼说'},{characterId:'c2'}])
    assert.equal(speechRelation({...turn,...change},[actor]),undefined)
})

import {directorRepairBrief} from '../src/crew/semantic-review.mjs'
test('摄影回退时，04 的旧机位坐标是退回证据，原稿约束仍须保护',()=>{
  const data='定向返工，只改有证据的缺陷：[["CLIP_001","原机位视点在演员背后"]]\n'
  assert.match(directorRepairBrief('04',data),/保护原稿指定的机位/u)
  assert.equal(directorRepairBrief('05',data),'')
  assert.equal(directorRepairBrief('04','首轮拍摄机位'),'')
  assert.equal(directorRepairBrief('04',data.replace('机位视点','音效')),'')
})

import {rearReactionError} from '../src/crew/semantic-review.mjs'
test('人物面向有坐标的画外对象时，背后拍不到眼部反应，转头或镜像保留复核空间',()=>{
  const shot={action:'阿平望向窗外，眼里泛起泪光'}
  const row={spatial_lock:{positions:[{world_mark:'椅子',facing:'面向窗户',gaze_target:'窗户'}],
    layout:{points:{椅子:[1,2],窗户:[1,8]}},view:{eye:[1,-2]}}}
  assert.match(rearReactionError(shot,row),/背后/u)
  assert.equal(rearReactionError({action:'阿平转头，眼里泛起泪光'},row),undefined)
  row.spatial_lock.view.eye=[3,4]
  assert.equal(rearReactionError(shot,row),undefined)
})
