import test from 'node:test'
import assert from 'node:assert/strict'
import {motionEvidence,reviewMotion} from '../src/production/motion-review.mjs'
import {physicalBeats,stagePerformance} from '../src/storyboard/staging.mjs'

const none={kind:'none',cue:''}
const posture={kind:'posture',cue:'蹲下'}
const gesture={kind:'gesture',cue:'用双臂围成一个篮圈'}
const combined=posture.cue+gesture.cue
const pass={decision:'pass',issues:[],patches:[]}
function exercise(...actions){
  const state={tasks:new Map(),records:{},comprehensive:true}
  const read=()=>actions.map((action,i)=>motionEvidence(state,{id:'M'+i,action}))
  read()
  const run=(decide,check=()=>pass)=>reviewMotion({state,selection:{provider:'fixture',model:'offline'},
    save:r=>assert.equal(r.checked,true),bridge:{stageReview:true,async completeJson({label,prompt}){
      const input=JSON.parse(prompt)
      if(label.startsWith('00 '))return {rows:input.map(t=>({index:t.index,...decide(t)}))}
      return check(input)
    }}})
  return {read,run,state}
}

test('同镜省略上下文的第 5 个分句中，支撑变化和手臂成形各记一次，再次读取复用已审核结果',async()=>{
  const action='老师把球交还给孩子，'+combined+'。孩子将球高高举起，完成一次扣篮。'
  for(const fill of [gesture,{...posture,extras:[gesture]},{...none,extras:[gesture]},{kind:'gesture',cue:combined}]){
    const {read,run,state}=exercise('孩子奋力把皮球往上一抛，球未过篮圈便落下来。老师把球捡起。',action)
    let checks=0
    assert.equal(await run(t=>t.index===4?fill:none,({source,draft,errors})=>{
      checks++
      assert.equal(source[4].sameShotAs,3)
      assert.equal(source[4].alreadyTimed,posture.cue)
      assert.equal(source[4].remainingCue,gesture.cue)
      assert.deepEqual(errors,[])
      assert.deepEqual(draft.rows[4],{...gesture,extras:[none,none,none]})
      assert.deepEqual(state.records,{})
      return pass
    }),7)
    assert.equal(checks,1)
    const evidence=read()[1]
    assert.deepEqual(evidence,[gesture])
    const beats=physicalBeats(action,'',evidence)
    assert.deepEqual(beats.map(b=>b.verb),['蹲下',gesture.cue,'举起'])
    assert.equal(beats[0].end,beats[1].start)
    const timeline=stagePerformance({action,evidence,windowSec:8}).timeline
    assert.equal(timeline[1].startSec,timeline[0].endSec)
    assert.equal(timeline[1].endSec-timeline[1].startSec,1)
    assert.equal(await run(()=>assert.fail('重复请求')),0)
  }
})

test('遗漏明确手势时精确提示，补齐后仍要独立复审，未解决的替换和重复不放行',async()=>{
  const {read,run}=exercise('她坐下用双手比出心形')
  let n=0
  await run(()=>none,({errors})=>{
    if(++n===1){
      assert.match(errors.join(),/rows\[0\].*坐下.*known.*gesture.*用双手比出心形/u)
      return {decision:'repair',issues:['遗漏独立成形动作'],patches:['kind','cue'].map((key,i)=>({
        path:['rows',0,key],basis:'source',value:['gesture','用双手比出心形'][i]}))}
    }
    assert.deepEqual(errors,[])
    return pass
  })
  assert.equal(n,2)
  assert.deepEqual(read()[0],[{kind:'gesture',cue:'用双手比出心形'}])
  for(const row of [none,posture,{kind:'travel',cue:gesture.cue},{...posture,extras:[gesture,gesture]},
    {...posture,extras:[{kind:'gesture',cue:'虚构姿势'}]},{...gesture,extras:[{kind:'gesture',cue:'双臂'}]}]){
    const fixture=exercise(combined)
    await assert.rejects(fixture.run(()=>row),{code:'STAGE_REVIEW_BLOCKED'})
    assert.deepEqual(fixture.state.records,{})
  }
})

test('明确否决不能被主项整理覆盖，否定、引语、静态或重复语境不强加手势',async()=>{
  const blocked=exercise(combined)
  await assert.rejects(blocked.run(()=>({...posture,extras:[gesture]}),()=>({
    decision:'clarify',issues:['无法确定支撑是否改变'],patches:[]})),{code:'STAGE_NEEDS_CONFIRMATION'})
  assert.deepEqual(blocked.state.records,{})
  for(const action of ['他没有'+combined,'准备'+combined,'他保持蹲下的姿势','他喊“'+combined+'”',
    combined+'。又'+combined,'他蹲下双手垂在身侧','他蹲下，双臂已经围成一个篮圈']){
    const {run,read}=exercise(action)
    await run(t=>{assert.equal(t.remainingCue,undefined,action);return none})
    assert.deepEqual(read()[0],[])
  }
})

test('其他分句中重复已计时动作时，标明有误的补充位置并保留正确主项',async()=>{
  const {run}=exercise('他小心翼翼地扯住袖子蹲下')
  let seen=false
  await assert.rejects(run(()=>({kind:'gesture',cue:'扯住袖子',extras:[posture]}),({errors})=>{
    seen=true
    assert.match(errors.join(),/rows\[0\]\.extras\[0\].*蹲下.*known/u)
    return pass
  }),{code:'STAGE_REVIEW_BLOCKED'})
  assert.equal(seen,true)
})
