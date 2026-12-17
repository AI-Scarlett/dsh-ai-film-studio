import test from 'node:test'
import assert from 'node:assert/strict'
import { buildMaster,planClips } from '../src/production/planner.mjs'
import { vendorCapabilities } from '../src/storyboard/vendor-capabilities.mjs'
import { vendorAllowedDurations, resolveAxes, loadRules } from '../src/storyboard/engine.mjs'

const fragment='我从车站走到山脚，路上停下两次，又送回去300本书。'
const source={
  events:[
    {id:'E1',text:'场景：车站前，一排木椅。',act:1},
    {id:'E2',text:'画面动作（字幕：“终于到了”）：老人转身，走向车站。',act:1},
    {id:'E3',text:'画外音/妹妹：怎么回事？',act:1,dialogueIds:['D1']},
    {id:'E4',text:`小女孩：“${fragment.repeat(3)}”`,act:1,dialogueIds:['D2']},
  ],
  dialogues:[
    {id:'D1',mode:'voice_over',speaker:'妹妹',text:'怎么回事？',eventId:'E3'},
    {id:'D2',mode:'on_screen',speaker:'小女孩',text:fragment.repeat(3),direction:'抬眼，颤抖着，紧抿双唇，慢慢低头',eventId:'E4'},
  ],
  shots:[{id:'S1',act:1,title:'老人转身走向车站',text:'正反打，切至男孩。',refs:['C1'],startSec:0,endSec:23}],
  targetSec:12,
}

test('master follows source events, excludes stage labels and pairs voice-over with its visible subject',()=>{
  const master=buildMaster(source)
  assert.deepEqual(master.flatMap(m=>m.eventIds),['E1','E2','E3','E4'])
  assert.equal(master.length,2)
  const {clips}=planClips(source,master)
  assert.match(clips[0].action,/老人转身.*木椅/u)
  assert.deepEqual(clips[0].refs,['C1'])
  assert.equal(clips[0].mode,'voice_over')
  assert.equal(clips[0].speaker,'妹妹')
  assert.doesNotMatch(clips.map(c=>c.action).join(''),/终于到了|字幕|正反打|切至|我从车站|画面动作|怎么回事/u)
  assert.notEqual(clips[1].action,clips[2].action)
  assert.equal(clips[1].clocks.rate,3)
})

test('all video profiles preserve exact source speech and use supported discrete durations without mutating master',()=>{
  const master=buildMaster(source), before=structuredClone(master)
  for (const profile of vendorCapabilities()) {
    const {clips,issues,totalSec}=planClips(source,master,{vendor:profile.id,audioMode:'silent_for_dubbing'})
    const allowed=vendorAllowedDurations(profile)
    assert.deepEqual(issues.filter(i=>i.severity==='error'),[],profile.id)
    assert.ok(issues.some(i=>i.severity==='warning'))
    assert.equal(clips.at(-1).endSec,totalSec)
    let cursor=0
    for (const c of clips) {
      assert.equal(c.startSec,cursor)
      assert.ok(allowed.includes(c.durationSec) && c.minSec<=c.durationSec)
      assert.ok(profile.modes.includes(c.modality))
      cursor+=c.durationSec
    }
    for (const d of source.dialogues) assert.equal(clips.filter(c=>c.dialogueIds.includes(d.id)).map(c=>c.dialogue).join(''),d.text)
  }
  assert.deepEqual(master,before)
})

test('strict timing, unsupported vendor, invalid cap, missing line and unsupported native audio cannot silently pass',()=>{
  const master=buildMaster(source)
  for (const options of [{mode:'timed'},{mode:'strict_time'},{lockedDuration:true},{vendor:'bogus'},{maxSec:3},{vendor:'runway45@magnific',audioMode:'native_sync'}]) {
    assert.ok(planClips(source,master,options).issues.some(i=>i.severity==='error'))
  }
  assert.ok(planClips(source,master.slice(1)).issues.some(i=>i.severity==='error' && /D1/.test(i.message)))
  const {clips}=planClips(source,master,{maxSec:6})
  assert.ok(clips.length>2 && clips.every(c=>c.durationSec<=6 && c.minSec<=c.durationSec))
})

test('six-second plan does not force an eight-second final phase; silent production permits natural facial motion',()=>{
  const axes=resolveAxes(loadRules(),{duration_budget:'6-8s',audio_mode:'silent_for_dubbing',vendors:['minimax-h3@api']})
  assert.doesNotMatch(axes.budget.rule,/4-8s|0-4s/)
  assert.doesNotMatch(axes.audio.rule,/闭口/)
  assert.match(axes.audio.rule,/进食/u)
})

test('storyboard-only imports use the visible action instead of camera notes or captions',()=>{
  const input={shots:[{id:'S1',title:'抬头',text:'景别与运镜：近景切正反打。\n视频提示词：她抬眼。镜头切至男人转身。'}]}
  const master=buildMaster(input)
  const plan=planClips(input,master)
  assert.deepEqual(plan.clips.map(c=>c.action),['她抬眼','男人转身'])
  assert.ok(plan.clips.every(c=>c.sourceShotId==='S1'))
})
