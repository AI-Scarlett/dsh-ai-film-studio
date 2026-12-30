import test from 'node:test'
import assert from 'node:assert/strict'
import {stagePerformance} from '../src/storyboard/staging.mjs'
import {parseSource} from '../src/production/source.mjs'
import {buildMaster,planClips} from '../src/production/planner.mjs'
test('an off-camera line does not delay the opening gesture, only the post-quote action',()=>{
 const action='阿青抬起手；小江转头；阿青挥手'
 const run=n=>stagePerformance({action,speechSec:3,windowSec:8,afterQuote:n})
 const s=run(action.indexOf('小江'))
 assert.ok(s.timeline[0].startSec<s.speech.endSec)
 assert.equal(s.timeline[1].startSec,s.speech.endSec)
 assert.ok(s.timeline[2].startSec>=s.timeline[1].endSec)
 assert.ok(run(undefined).timeline[1].startSec<s.speech.endSec)
})
test('reaction follows voice, budget overrun increases minimum instead of truncating',()=>{
 const s=stagePerformance({action:'小马说；老郑笑了',speechSec:3,windowSec:3,afterQuote:4})
 assert.equal(s.timeline[0].startSec,s.speech.endSec)
 assert.ok(s.minimumSec>3)
 assert.ok(s.settleSec>=0)
})
test('source quote after text is scoped to the timed event and explicit overlap is preserved',()=>{
 const opts={vendor:'veo31@gateway',modality:'multi_ref',mode:'faithful',targetSec:16}
 for(const word of ['','同时']){
   const text=['16:9。阿明与小波站在客厅。','1 0-8 阿明轻声说“先别告诉她。”'+word+'小波转头。','2 8-16 小波笑着说“好。”'].join('\n')
   const source=parseSource(text,opts)
   const s=planClips(source,buildMaster(source,opts),opts,true,5).clips[0].staging
   assert.equal(s.timeline[0].startSec>=s.speech.endSec,!word)
 }
})
test('completed action, off-camera line and subsequent response occupy distinct intervals',()=>{
 const action='她停下手。家人的画外音说；她抱住纸箱'
 const s=stagePerformance({action,windowSec:8,speechSec:2.369,beforeQuote:action.indexOf('家人'),afterQuote:action.indexOf('她抱'),
   evidence:[{kind:'gesture',cue:'停下手'},{kind:'gesture',cue:'抱住纸箱'}]})
 assert.equal(s.timeline[0].endSec,s.speech.startSec)
 assert.equal(s.speech.endSec,s.timeline[1].startSec)
 assert.ok(Math.abs(s.speech.endSec-s.speech.startSec-2.369)<0.0001)
 assert.ok(s.settleSec>=0)
})

import {timingKey} from '../src/production/motion-review.mjs'
import {speechWindow,fitsEdit} from '../src/production/speech-clock.mjs'
test('the audio window stops at a following response, not at the end of the whole take',()=>{
 const action='阿青说；小江转头'
 for(const phrase of [action,'阿青说；小江笑了']){
  const staging=stagePerformance({action:phrase,speechSec:2,windowSec:8,afterQuote:4})
  const clip={durationSec:8,editSec:8,staging,clocks:{spokenSec:2.2}}
  assert.equal(speechWindow(clip).endSec,staging.timeline[0].startSec)
  assert.equal(fitsEdit(clip),false)
  assert.equal(fitsEdit({...clip,clocks:{spokenSec:2}}),true)
 }
 const staging=stagePerformance({action,speechSec:2,windowSec:8})
 assert.equal(speechWindow({durationSec:8,staging}).endSec,8)
})

test('有余量的时码稿在台词与后置动作间留出气口，不改语速、切点与动作时长',()=>{
 const opts={vendor:'veo31@gateway',modality:'multi_ref',mode:'faithful',targetSec:16}
 const make=word=>{
  const text=['16:9。阿明与小波站在客厅。','1 0-8 阿明轻声说“天黑了，我们回家吧。”'+word+'小波转头。','2 8-16 小波笑着说“好。”'].join('\n')
  const source=parseSource(text,opts)
  return planClips(source,buildMaster(source,opts),opts,true,5).clips[0]
 }
 const a=make(''),b=make('同时')
 assert.equal(a.staging.speech.breathSec,0.35)
 assert.equal(b.staging.speech.breathSec,undefined)
 assert.equal(a.staging.timeline[0].startSec,a.staging.speech.endSec)
 assert.equal(a.staging.speech.startSec,b.staging.speech.startSec)
 assert.ok(Math.abs(a.staging.speech.endSec-b.staging.speech.endSec-0.35)<1e-6)
 assert.equal(a.durationSec,b.durationSec)
 assert.equal(a.dialogue,b.dialogue)
 assert.equal(a.clocks.spokenSec,b.clocks.spokenSec)
})

test('单字称呼与短答在转头或靠近之前也留出气口，显式同时动作不延后',()=>{
 const opts={vendor:'veo31@gateway',modality:'multi_ref',mode:'faithful',targetSec:16}
 for(const word of ['','同时']){
  const text=['16:9。阿明与父亲坐在客厅。','1 0-8 阿明叫了一声“爸。”'+word+'父亲转头。','2 8-16 父亲笑着说“再叫一声。”'+word+'阿明凑近了些。'].join('\n')
  const source=parseSource(text,opts)
  const master=buildMaster(source,opts)
  const take=planClips(source,master,opts,true,5).clips[1]
  const motion={tasks:new Map(),alignments:new Map(),retakes:{[timingKey(take)]:[{kind:'travel',cue:'凑近了些'}]}}
  const {clips}=planClips(source,master,opts,true,5,motion)
  assert.equal(clips.length,2)
  assert.equal(clips[1].staging.timeline[0].cue,'凑近了些')
  for(const c of clips){
   const {speech,timeline}=c.staging
   assert.equal(speech.breathSec,word?undefined:0.35)
   assert.equal(timeline[0].startSec>=speech.endSec,!word)
   assert.equal(c.editSec??c.durationSec,8)
   assert.equal(speech.startSec,0.25)
   assert.ok(fitsEdit(c))
  }
 }
})
