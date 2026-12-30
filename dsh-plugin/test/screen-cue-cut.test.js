import {test} from 'node:test'
import assert from 'node:assert/strict'
import {planGroups,actionDemand} from '../src/storyboard/staging.mjs'
const timeline=[{kind:'precision',cue:'按掉手机闹铃'},{kind:'gesture',cue:'把脸埋进枕头'}]
const demand=(start,rows=timeline)=>actionDemand({timeline:rows},'小红'+start+'按掉手机闹铃，把脸埋进枕头。')
test('伸手按键在同一个已计时接触中完成，动作顺序与手势时长不缩短',()=>{
  const {beats,minimumSec}=demand('伸手')
  assert.deepEqual(beats.map(b=>[b.verb,b.ms]),[['按掉手机闹铃',2700],['把脸埋进枕头',1000]])
  assert.equal(minimumSec,4.45)
  for(const start of ['伸手，随后','伸手停住再','伸手后用另一只手','伸手。小周'])assert.equal(demand(start).beats.length,3)
  assert.equal(demand('伸手',[{kind:'gesture',cue:'伸手'},...timeline]).beats.length,3)
})
test('拆镜时保留新句的屏幕位置与其后影像，不转移前景动作',()=>{
  const cut=part=>planGroups('小红按掉手机闹铃，把脸埋进枕头。'+part+'，一段录像开始播放。',{maxActions:2,maxSec:15,evidence:[...timeline,{kind:'prop',cue:'开始播放'}]})
  assert.deepEqual(cut('手机屏幕上'),['小红按掉手机闹铃，把脸埋进枕头','手机屏幕上，一段录像开始播放'])
  assert.equal(cut('她看向手机屏幕上')[0],'小红按掉手机闹铃，把脸埋进枕头。她看向手机屏幕上')
})
