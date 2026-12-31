import test from 'node:test'
import assert from 'node:assert/strict'
import {eventWindows} from '../src/production/event-windows.mjs'
import {buildMaster,planClips} from '../src/production/planner.mjs'
import {parseSource} from '../src/production/source.mjs'
import {physicalBeats} from '../src/storyboard/staging.mjs'
import {trimSpeechGaps} from '../src/production/auto-edit.mjs'

function solve(ends,minimum,sites,max=12){
  const events=ends.map((endSec,i)=>({id:'E'+i,line:i+1,locationId:sites?.[i],startSec:ends[i-1]??0,endSec}))
  const clips=minimum.flatMap((ns,i)=>ns.map(minSec=>({eventIds:['E'+i],minSec})))
  return eventWindows(events,clips,max)
}
test('约束从末端向前传递，未受影响的切点保留，整段不超出厂商容量',()=>{
  const result=solve([4,8,12,16],[[2],[1.5,2.5],[5.123],[4]],['A','A','A','A'])
  assert.deepEqual(result.cuts.map(c=>c.endSec),[2.877,6.877,12,16])
  assert.equal(result.shortfallSec,0)
  const capped=solve([6,8],[[2],[2]],['A','A'],5)
  assert.deepEqual(capped.cuts.map(c=>c.endSec),[5,8])
})
test('不能跨场或用未知地点借时，总量不足与单镜超限分开处理',()=>{
  for(const sites of [undefined,['A','B'],['A',null]]){
    const result=solve([4,8],[[2],[5]],sites)
    assert.equal(result.reason,'scene_boundary')
    assert.equal(result.cuts,undefined)
  }
  const short=solve([4,8],[[4],[4.001]],['A','A'])
  assert.equal(short.reason,'total_shortfall')
  assert.equal(short.shortfallSec,0.001)
  assert.equal(solve([6,12],[[2],[2]],['A','A'],5).reason,'take_capacity')
  assert.equal(solve([4,8],[[1,5.001],[1]],['A','A'],5),undefined)
})
function planned(extra={},withSite=true){
  const options={vendor:'seedance25@vercel-gateway',modality:'ref_video',storyMode:'direct',mode:'faithful',...extra}
  const text=['16:9。书店里，小林穿灰背心。','1 0-7 小林望着门外。','2 7-9 小林说“明天我还会再来的。”'].join('\n')
  const source=parseSource(text,options)
  if(withSite)for(const e of source.events)e.locationId='L001'
  const snapshot=structuredClone(source.events)
  const plan=planClips(source,buildMaster(source,options),options,true,5)
  assert.deepEqual(source.events,snapshot)
  assert.ok(!plan.issues.some(i=>i.code==='auto_retime'))
  return plan
}
test('只有直接制作且明确选择弹性分段才改同场切点，原文及总时长不变',()=>{
  const fixed=planned()
  const err=fixed.issues.find(i=>i.code==='source_timecode')
  assert.equal(err.timing.budget.reason,'local_shortfall')
  assert.equal(fixed.clips.some(c=>c.eventWindow || c.priorCut),false)
  const plan=planned({eventTiming:'flexible'})
  assert.ok(!plan.issues.some(i=>i.severity==='error'))
  assert.equal(plan.issues.find(i=>i.code==='event_retime').changes.length,2)
  assert.equal(plan.totalSec,9)
  assert.ok(plan.clips[0].endSec<7)
  assert.equal(plan.clips[0].endSec,plan.clips[1].startSec)
  assert.equal(plan.clips[1].dialogue,'明天我还会再来的。')
  assert.ok(plan.clips.every(c=>c.minSec<=c.editSec && c.editSec<=c.durationSec))
  assert.equal(plan.clips[1].eventWindow.originalStartSec,7)
})
test('场景未核实、目标不同、时间锁和机位锁不能隐式放开',()=>{
  const unknown=planned({eventTiming:'flexible'},false)
  assert.equal(unknown.issues.find(i=>i.code==='source_timecode').timing.budget.needsSceneEvidence,true)
  for(const extra of [{targetSec:10},{storyMode:'auto'},{preserveSourceTiming:true},{mode:'timed'},
    {locks:{shotDuration:true}},{locks:{camera:true}},{locks:{shotCount:true}}]){
    const p=planned({eventTiming:'flexible',...extra})
    assert.ok(p.issues.some(i=>i.code==='source_timecode'))
    assert.ok(!p.issues.some(i=>i.code==='event_retime'))
  }
})
test('时窗自身已足够确定精度，是否另填总秒数不改变发声估值',()=>{
  const a=planned(),b=planned({targetSec:9})
  assert.deepEqual(a.clips.map(c=>c.clocks),b.clips.map(c=>c.clocks))
  assert.equal(a.clips.at(-1).clocks.bufferSec,0.5)
})
test('已锁定取用时长只报告跨镜停顿，不回写剪辑点',()=>{
  const clips=[0,1].map(i=>({id:String(i),masterId:'M',speaker:'阿林',mode:'on_screen',dialogue:'等等',
    dialogueIds:['D'],startSec:5*i,endSec:5*(i+1),editSec:5,durationSec:5,minSec:1.25}))
  const saved=structuredClone(clips),issues=[]
  const setup=new Map(clips.map(c=>[c.id,{action:'阿林说',speechSec:0.6,speaking:true}]))
  trimSpeechGaps(clips,setup,{},issues,true)
  assert.deepEqual(clips,saved)
  assert.ok(issues.some(i=>i.code==='speech_gap'))
})
test('一次按下自拍键与快门同类，引用、否定、长按不算一次普通按键',()=>{
  for(const button of ['快门','自拍键','拍照键','快门按钮']){
    const beats=physicalBeats('小林按下'+button)
    assert.deepEqual(beats.map(b=>[b.kind,b.ms]),[['gesture',1000]])
  }
  for(const text of ['小林没有按下自拍键','小林说『按下自拍键』','小林按下自拍键不放'])
    assert.equal(physicalBeats(text).length,0,text)
})
