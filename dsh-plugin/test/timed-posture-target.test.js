import test from 'node:test'
import assert from 'node:assert/strict'
import {motionEvidence,reviewMotion} from '../src/production/motion-review.mjs'
import {physicalBeats} from '../src/storyboard/staging.mjs'

const source='志成顺势一屁股坐上旁边的软垫，夸张地举起双手。舟舟松开手笑了。志成说'
const seated='坐上旁边的软垫'
const none={kind:'none',cue:''}
const pass={decision:'pass',issues:[],patches:[]}
const patch=i=>({decision:'repair',issues:['另记坐上软垫'],patches:['kind','cue'].map((key,j)=>({
  path:['rows',i,key],basis:'source',value:['posture',seated][j]}))})
function session(...actions){
  const state={tasks:new Map(),records:{},comprehensive:true}
  const read=()=>actions.map((action,i)=>motionEvidence(state,{id:'M'+i,action}))
  read()
  const run=(decide,check)=>reviewMotion({state,selection:{provider:'fixture',model:'offline'},
    save:r=>assert.equal(r.checked,true),bridge:{stageReview:true,async completeJson({label,prompt,system}){
      const input=JSON.parse(prompt)
      if(label.startsWith('00 '))return {rows:input.map(t=>({index:t.index,...decide(t,system)}))}
      return check(input,system)
    }}})
  return {state,run,read}
}

test('同行的搀扶与已计时行走共享时窗，先扶后走、否定、维持姿势不套用',async()=>{
  const actions=['小安搀扶着爷爷走上台阶','小安搀扶着爷爷松开后独自走上台阶','小安没有搀扶着爷爷走上台阶','小安仍搀扶着爷爷']
  const {run,read}=session(...actions)
  const verify=(t,system)=>{
    assert.match(system,/concurrentContact.*exchange/u)
    assert.deepEqual(t.knownHere,[{kind:'travel',cue:'走上',concurrentContact:'搀扶着'}])
  }
  await run((t,system)=>{
    if(!t.index){verify(t,system);return {kind:'exchange',cue:'搀扶着'}}
    assert.ok(!t.knownHere?.some(k=>k.concurrentContact))
    return none
  },({source},system)=>{verify(source[0],system);return pass})
  assert.deepEqual(read()[0],[{kind:'exchange',cue:'搀扶着'}])
})

test('the timed seated landing and its target are visible to both readers even on a shared shot',async()=>{
  const {read,run,state}=session('舟舟双脚站在静止的滑板上，紧紧抓着志成的胳膊。舟舟说',source)
  const verify=(t,system)=>{
    assert.match(system,/knownHere.*none/)
    assert.deepEqual(t.knownHere,[{kind:'posture',cue:'坐上',covers:seated}])
  }
  let reviews=0
  await run((t,system)=>{
    if(t.index===3)verify(t,system)
    if(t.index===4){
      assert.equal(t.sameShotAs,3)
      assert.deepEqual(t.knownHere,[{kind:'gesture',cue:'举起双手'}])
    }
    if(t.index===5){assert.equal(t.knownHere,undefined);return {kind:'gesture',cue:'松开手'}}
    return none
  },({source:rows,draft,feedback},system)=>{
    verify(rows[3],system)
    assert.deepEqual(state.records,{})
    if(!reviews++)return patch(3)
    assert.match(feedback.join(),/rows\[3\].*坐上旁边的软垫.*已计时.*none/u)
    assert.equal(draft.rows[3].kind,'none')
    return pass
  })
  assert.equal(reviews,2)
  assert.deepEqual(physicalBeats(source,'',read()[1]).map(t=>t.verb),['坐上','举起双手','松开手'])
  assert.equal(await run(()=>assert.fail('unexpected replay')),0)
})

test('a repeated landing, its target noun and an invalid patch cannot be accepted as new movements',async()=>{
  for(const cue of ['坐上',seated,'旁边的软垫',source.split('，')[0]]){
    const {state,run}=session(source)
    await assert.rejects(run(t=>t.index===0?{kind:'posture',cue}:none,()=>pass),{code:'STAGE_REVIEW_BLOCKED'})
    assert.deepEqual(state.records,{})
  }
  const rejected=session(source)
  await assert.rejects(rejected.run(()=>none,()=>patch(0)),{code:'STAGE_REVIEW_BLOCKED'})
  assert.deepEqual(rejected.state.records,{})
  const uncertain=session(source)
  await assert.rejects(uncertain.run(()=>none,()=>({decision:'clarify',issues:['动作有争议'],patches:[]})),
    {code:'STAGE_NEEDS_CONFIRMATION'})
  assert.deepEqual(uncertain.state.records,{})
})

test('a later distinct landing in the same clause stays reviewable and a negated seat is not timed',async()=>{
  const action='小安坐上身旁的长凳后扯住袖子。孩子没有坐上软垫。'
  const {read,run}=session(action)
  await run(t=>{
    if(t.index===0){
      assert.equal(t.knownHere[0].covers,'坐上身旁的长凳')
      return {kind:'gesture',cue:'扯住袖子'}
    }
    assert.equal(t.knownHere,undefined)
    return none
  },()=>pass)
  assert.deepEqual(physicalBeats(action,'',read()[0]).map(t=>t.verb),['坐上','扯住袖子'])
})
