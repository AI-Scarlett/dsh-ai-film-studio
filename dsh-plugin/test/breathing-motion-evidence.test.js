import test from 'node:test'
import assert from 'node:assert/strict'
import {motionEvidence,reviewMotion} from '../src/production/motion-review.mjs'
import {physicalBeats,stagePerformance} from '../src/storyboard/staging.mjs'

const selection={provider:'fixture',model:'offline'}
const pass={decision:'pass',issues:[],patches:[]}
const empty={kind:'none',cue:''}
const gesture={kind:'gesture',cue:'低头闻花'}
function session(...actions){
  const state={tasks:new Map(),records:{},comprehensive:true}
  const shots=actions.map((action,i)=>({id:'S'+i,action}))
  const read=()=>shots.map(s=>motionEvidence(state,s,'',''))
  read()
  const run=completeJson=>reviewMotion({state,selection,save:r=>assert.ok(r.checked),bridge:{stageReview:true,completeJson}})
  return {state,shots,read,run}
}
const label=(rows,answer=pass)=>async req=>req.label.startsWith('00 ')?{rows}:answer
const change=(i,pair)=>({decision:'repair',issues:['核对可见落点'],patches:Object.entries(pair).map(([k,value])=>({
  path:['rows',i,k],basis:'source',value
}))})
test('a targeted sniff takes one gesture before a different actor squats, only after independent review',async()=>{
  const {run,read,shots}=session('孩子把水仙放在椅子脚边，说','老人低头闻花。孩子蹲下来笑着说')
  const prompts=[]
  await run(async req=>{
    const input=JSON.parse(req.prompt)
    prompts.push(input)
    assert.match(req.system,/整体记一次 gesture/)
    if(req.label.startsWith('00 '))return {rows:input.map(({index})=>({index,...empty}))}
    if(input.errors.length){
      assert.match(input.errors.join(),/rows\[1\].*gesture.*低头闻花/)
      return change(1,gesture)
    }
    assert.equal(input.draft.rows[1].kind,'gesture')
    return pass
  })
  assert.equal(prompts.length,3)
  assert.deepEqual(read(),[[],[gesture]])
  const stage=stagePerformance({action:shots[1].action,evidence:read()[1],windowSec:5})
  assert.deepEqual(stage.timeline.map(v=>[v.kind,v.cue]),[['gesture','低头闻花'],['posture','蹲下']])
  assert.equal(await run(()=>assert.fail('rechecked a verified decision')),0)
})
test('a reversal to none cannot remove the checked physical target, nor can a repeated patch grant approval',async()=>{
  const {run,state}=session('老人低头闻花')
  const replies=[{rows:[{index:0,...empty}]},change(0,gesture),change(0,gesture),change(0,empty)]
  await assert.rejects(run(async()=>replies.shift()),e=>e.code==='STAGE_REVIEW_BLOCKED' && /gesture/.test(e.message))
  assert.deepEqual(state.records,{})
  assert.equal(replies.length,0)
})
test('short directed actions cover multiple objects, with no mouth or support charge',async()=>{
  for(const cue of ['低下头轻嗅玫瑰','偏头闻一闻茶叶','俯首闻咖啡','探头嗅了嗅杯口']){
    const {run,read,shots}=session('她'+cue)
    await run(label([{index:0,kind:'gesture',cue}]))
    assert.deepEqual(physicalBeats(shots[0].action,'',read()[0]).map(b=>b.kind),['gesture'])
  }
  for(const mismatch of [{kind:'mouth',cue:'低头闻花'},{kind:'posture',cue:'低头闻花'},{kind:'gesture',cue:'低头'},empty]){
    const {run,read}=session('老人低头闻花')
    await assert.rejects(run(label([{index:0,...mismatch}])),{code:'STAGE_REVIEW_BLOCKED'})
    assert.deepEqual(read(),[[]])
  }
})
test('no additional rule for passive perception, a head pose, intent, repeated cues or a compound operation',async()=>{
  for(const action of ['他低头闻到花香','低头闻声','她闻言低头','她微微低头闻花','他没有低头闻花','不要低头闻花',
    '她准备低头闻花','他一直低头闻花','他低头闻花，低头闻花','她低头笑了','她拿起杯子低头闻茶','她一边挥手一边低头闻花']){
    const {run,read}=session(action+'。旁人微笑')
    let count=0
    await run(async req=>{
      count++
      assert.doesNotMatch(req.system,/整体记一次 gesture/,action)
      return req.label.startsWith('00 ')?{rows:JSON.parse(req.prompt).map(({index})=>({index,...empty}))}:pass
    })
    assert.equal(count,2,action)
    assert.deepEqual(read(),[[]])
  }
})
