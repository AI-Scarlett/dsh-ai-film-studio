import {speechIntervalError} from '../src/crew/semantic-review.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
const speech={startSec:0.25,endSec:2.619}
const make=(time,action)=>({time,action})
test('口型明确晚于已分配发声窗时要求核实时序，不误报完整口型、听者和分段发言',()=>{
 const face=make('0.45-2.619秒','指尖轻触，面向对方说话，触摸与发声并行。')
 const end=make('2.619–3秒','发声结束，笑意稍收。')
 assert.match(speechIntervalError([make('0.25-0.45','手指落下'),face,end],speech),/0.25–2.619/)
 for(const rows of [[{...face,time:'0.25-2.619'},end],[face,make('0.25–0.45秒','开口说第一字')],[end],
   [make('0.25-1s','听父亲说话')],[make('0.25-1s','准备开口说话')],[make('0.25-2.6s','说完整句')]]){
   assert.equal(speechIntervalError(rows,speech),undefined)
 }
})

test('对白同步的不同表述及毫秒舍入也需核实完整区间',()=>{
  for(const cue of ['口型与画内对白同步','口型与声音同步','唇形与本镜台词保持同步']){
    assert.match(speechIntervalError([make('0.65—2.62秒',cue)],speech),/未覆盖/u)
    assert.equal(speechIntervalError([make('0.25—2.62秒',cue)],speech),undefined)
    assert.equal(speechIntervalError([make('0.65—2.62秒','禁止'+cue)],speech),undefined)
  }
})
