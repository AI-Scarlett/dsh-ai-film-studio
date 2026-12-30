import test from 'node:test'
import assert from 'node:assert/strict'
import {stageMetrics} from '../src/production/stage-metrics.mjs'
import {meterAttempt} from '../src/production/dispatch.mjs'

function fixture(){
  const usage={requests:0},state={progress:[],trace:[],usage}
  function reserve(role_id,method){
    const {phase}=meterAttempt(usage,{role_id},method)
    return status=>state.trace.push({kind:'request',stage:'story',role_id,phase,status})
  }
  reserve('01','complete')('returned')
  reserve('01','completeJson')('failed')
  return {state,finish:reserve('01','completeJson'),other:reserve('03','complete')}
}

test('并发预占单列，失败只计一次，不推断子阶段、耗时、成功率或费用',()=>{
  const {state,finish,other}=fixture()
  const original=structuredClone(state)
  const [story,gap]=stageMetrics(state)
  assert.equal(story.transportSuccess,0.5)
  assert.equal(story.failed,1)
  assert.deepEqual(gap,{stage:'unreceipted',result:'unconfirmed',requests:2,returned:0,failed:0,
    transportSuccess:null,activeMs:null,observedTokens:null,missingReports:2,inputTokens:null,outputTokens:null,
    retries:null,repairRequests:null,byRole:[{role_id:'01',phase:'review',requests:1},{role_id:'03',phase:'generation',requests:1}]})
  assert.deepEqual(state,original)
  other('returned')
  assert.deepEqual(stageMetrics(state)[1].byRole,gap.byRole.slice(0,1))
  finish('failed')
  assert.equal(stageMetrics(state).length,1)
  assert.equal(stageMetrics(state)[0].failed,2)
  assert.deepEqual(stageMetrics(state),stageMetrics({...state,usage:undefined}))
})

test('只有预占也能读到，非请求事件不抵消预占，同岗位多笔可合并',()=>{
  const {state}=fixture()
  state.trace=[{kind:'review'}]
  const [gap]=stageMetrics(state)
  assert.equal(gap.requests,4)
  assert.equal(gap.byRole.find(r=>r.phase==='review').requests,2)
})

test('历史记录缺项或冲突仅展示总差额，不按剩余岗位猜测',()=>{
  for(const change of [
    s=>delete s.usage.byRole,
    s=>delete s.trace[0].phase,
    s=>s.trace[0].role_id='02',
    s=>s.trace[0].phase='other',
    s=>s.usage.byRole['03'].generation.requests++,
    s=>s.usage.byRole['01'].generation.requests='1',
    s=>s.usage.byRole['01'].review.requests=1.5,
    s=>s.usage.byRole['03'].review.requests=-1,
    s=>s.usage.byRole['01'].extra={requests:1},
    s=>s.usage.byRole['99']=s.usage.byRole['03'],
    s=>{s.usage.byRole['01'].generation.requests--;s.usage.byRole['03'].generation.requests++}
  ]){
    const {state}=fixture()
    change(state)
    const [,gap]=stageMetrics(state)
    assert.equal(gap.requests,2)
    assert.equal(gap.byRole,undefined)
  }
})

test('总量缺失、无效或不大于回执数时保持旧结果',()=>{
  const {state}=fixture()
  const expected=stageMetrics({...state,usage:undefined})
  for(const requests of [null,undefined,-1,0,1,2,3.1,'4',Infinity,2**53]){
    state.usage.requests=requests
    assert.deepEqual(stageMetrics(state),expected)
  }
})
