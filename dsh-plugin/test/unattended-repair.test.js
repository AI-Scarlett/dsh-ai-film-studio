import test from 'node:test'
import assert from 'node:assert/strict'
import {pendingDenials,routeDenial} from '../src/production/unattended-repair.mjs'

const shot='CLIP_001',quote='松开手后仍双手抓住箱子'
const message=shot+' '+quote+'，改正收手动作，保持道具归属'
const ticket={owner:'11',code:'blocking',message,quote,shot_ids:[shot]}
const project={shots:[{shot_id:shot},{shot_id:'CLIP_002'}]}
function make(){
  const result={coverage_qc:{passed:false,missing_entities:[message]},tickets:[structuredClone(ticket)]}
  return {options:{maxRepairPasses:2,maxRequests:50},usage:{requests:1},trace:[{kind:'request'}],
    unattended:{phase:'audit'},independentReview:{original:'旧版草稿',attempts:[{result}]},
    outputs:{'11':{generation_status:'completed',data:{shots:[{shot_id:shot,action_sequence:{end:quote}}]}},
      '12':{generation_status:'completed',version:3}},
    progress:['06','11','12'].map(id=>({id,status:'draft'})),lastReview:'old',tickets:[],passedStops:[],
    checkpoints:{},polish:{[shot]:{source:'translation'},CLIP_002:{source:'translation'}}}
}
test('逐镜退回留存原稿，仅重做有实际引文的岗位和依赖，改完后须新终审',()=>{
  const s=make()
  assert(routeDenial(s,project))
  assert.equal(s.independentReview,undefined)
  assert.equal(s.auditHistory[0].audit.original,'旧版草稿')
  assert.deepEqual(s.pendingRepair,{'11':[[shot,message]]})
  assert.deepEqual(s.progress.map(r=>r.status),['draft','pending','pending'])
  assert.equal(s.lastReview,undefined)
  assert.deepEqual(Object.keys(s.polish),['CLIP_002'])
  const row=s.outputs['11'].data.shots[0]
  row.action_sequence.end='已松开双手'
  assert.throws(()=>pendingDenials(s),/终审/)
  s.outputs['12'].version++
  assert.equal(pendingDenials(s)[0].quote,quote)
  row.action_sequence.end=' '+quote.slice(0,3)+' '+quote.slice(3)+'。'
  assert.throws(()=>pendingDenials(s),/原样重审/)
  row.action_sequence.end=quote
  s.independentReview=s.auditHistory[0].audit
  s.pendingRepair={}
  assert.equal(routeDenial(s,project),false)
})
test('伪造片号、错误引文、权限越界、不完整多项工单和超预算不会自动重投',()=>{
  for(const change of [
    (s,t)=>t.shot_ids=[], (s,t)=>t.shot_ids=['CLIP_002'],(s,t)=>t.shot_ids=['*'],
    (s,t)=>t.owner='07',(s,t)=>t.owner='12',(s,t)=>t.quote='箱子',(s,t)=>t.quote='改正收手动作',
    (s,t)=>t.code='invalid',(s,t)=>t.message='别的内容',
    (s,t,r)=>r.coverage_qc.missing_entities.push('未定位的原稿问题'),
    (s,t,r)=>r.coverage_qc.passed=true, s=>s.options.maxRepairPasses=0,
    s=>s.options.maxRequests=1, s=>s.unattended.uncertain=true,s=>s.trace=[]
  ]){
    const s=make(),r=s.independentReview.attempts[0].result
    change(s,r.tickets[0],r)
    const before=structuredClone(s)
    assert(!routeDenial(s,project),String(change))
    assert.deepEqual(s,before)
  }
})
