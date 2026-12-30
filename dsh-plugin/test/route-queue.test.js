import test from 'node:test'
import assert from 'node:assert/strict'
import {onModelRoute} from '../src/production/model-queue.mjs'
import {physicalBeats} from '../src/storyboard/staging.mjs'
import {displayConstraint} from '../src/production/render.mjs'
import {motionEvidence} from '../src/production/motion-review.mjs'
test('bound shared production attempts, cancel queued work before charge and release after rejection',async()=>{
 const host={},route={provider:'A',model:'X'},ctrl=new AbortController()
 let open
 const gate=new Promise(r=>{open=r}),order=[]
 const jobs=Array.from({length:9},(_,i)=>onModelRoute(host,route,i===6?ctrl.signal:null,async()=>{
   order.push(i)
   await gate
   if(i===0)throw Error('provider rejected')
 }))
 const results=Promise.allSettled(jobs)
 ctrl.abort()
 await onModelRoute(host,{...route,model:'Y'},null,async()=>order.push(10))
 await onModelRoute({},route,null,async()=>order.push(11))
 assert.deepEqual(order,[0,1,2,3,4,5,10,11])
 open()
 assert.deepEqual((await results).flatMap((r,i)=>r.status==='rejected'?[i]:[]),[0,6])
 assert.deepEqual(order.slice(-2),[7,8])
})
test('the caption prohibition comes only from a verified standalone production note',()=>{
 assert.equal(displayConstraint({continuityNotes:['全片无字幕']},true),'No subtitles')
 assert.equal(displayConstraint({continuityNotes:['不加字幕']},false),'无字幕')
 assert.equal(displayConstraint({toneStyle:'无字幕'},true),'')
})
test('hand gesture vs handheld prop, vocal cue vs a physical mouth action',()=>{
 assert.equal(physicalBeats('她举起双手，张开十指')[0].kind,'gesture')
 assert.equal(physicalBeats('她举起手电筒')[0].kind,'prop')
 const state={tasks:new Map(),comprehensive:true}
 motionEvidence(state,{id:'A',dialogueIds:['D001'],action:'阿松轻轻叫了一声；父亲慢慢转向他'})
 assert.ok([...state.tasks.values()].every(r=>!r.clause.includes('叫了一声')))
 assert.ok([...state.tasks.values()].some(r=>r.clause.includes('转向')))
})
