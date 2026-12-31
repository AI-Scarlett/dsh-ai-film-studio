import test from 'node:test'
import assert from 'node:assert/strict'
import {performanceRange,speechCoverage} from '../src/production/performance-time.mjs'
import {speechIntervalError,backgroundProjection,obliqueProjection} from '../src/crew/semantic-review.mjs'
import {earlyListenerError} from '../src/crew/listener-cues.mjs'

const window={startSec:1,endSec:4}
const cue=(time,action='口型与对白同步')=>({time,action})
const check=(...times)=>speechIntervalError(times.map(t=>cue(t)),window)
test('毫秒并集不重计套叠、乱序和重复的发言，不修改输入',()=>{
  const times=['00:03–00:04','1秒到2.5秒','1.3–2s','1.3–2s']
  const runs=times.map(performanceRange),before=structuredClone(runs)
  assert.deepEqual(speechCoverage(runs,window),{gaps:[[2500,3000]],missing:500,breath:0,deficit:500})
  assert.deepEqual(runs,before)
  assert.match(check(...times),/未覆盖.*2.5–3 秒/)
  assert.equal(check(...times,'00：00：02.500至00：00：03'),undefined)
})
test('只抵扣一次预排换气和一次 50 毫秒误差',()=>{
  const checkGap=to=>speechIntervalError([cue('1–2'),cue('2.2-3'),cue(to+'–4')],{...window,breathSec:0.35})
  assert.equal(checkGap(3.2),undefined)
  assert.match(checkGap(3.201),/仍缺 0.051 秒/)
  assert.equal(check('1.025–3.975'),undefined)
})
test('拦截非法时码、零时长、倒置和越界，指出问题行',()=>{
  for(const t of ['00:65–00:67','1-2.0001','2-3秒-4秒','2-2','3-1','0–4','1–4.051'])
    assert.match(check('1–2',t),/micro_timeline\[1\].time/,t)
  assert.equal(check('前半段','2–4'),undefined)
  for(const action of ['听对方说话','尚未开口说话','不说话','禁止说出','准备开口'])
    assert.equal(speechIntervalError([cue('0–1',action)],window),undefined)
})
test('听者按完整分秒定位，不能把 00:02 截断为零秒',()=>{
  const evaluate=time=>earlyListenerError({staging:{speech:window},dialogue_character_id:'A'},
    {character_id:'B',micro_timeline:[cue(time,'听到起声后转头')]})
  assert.equal(evaluate('0–00:02'),undefined)
  assert.match(evaluate('00:00–00:01'),/听者反应/)
})
test('重投影保留切机时刻，画外或机后锚点不能被登记为遮挡',()=>{
  const view={eye:[-1,3],target:[0,0],hfov:60,hidden:{a:'门柱',c:'墙面'}}
  const shot={shot_id:'S',spatial_lock:{layout:{points:{a:[-.5,0],b:[.5,0],c:[-2,6]},landmarks:['c']},
    view,cuts:[{...view,at:2.1}],positions:[{character_id:'甲',world_mark:'a'},{character_id:'乙',world_mark:'b'}]}}
  assert.match(obliqueProjection([shot]),/"S",2.1,.*"occluded","right"/)
  assert.match(backgroundProjection([shot],['背景位置']),/"c","画外"/)
})
test('后续动作的明确边界和剪辑点取较早者，估时不限制尾音',()=>{
  assert.equal(speechIntervalError([cue('1–4.5')],window,5),undefined)
  assert.match(speechIntervalError([cue('1–4.5')],{...window,limitSec:4.25},5),/超出发声窗 1–4.25/)
})
