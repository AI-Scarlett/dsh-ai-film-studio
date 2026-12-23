import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {edition,diagnostics,findMethods,methodReceipt} from '../src/knowledge/methods.mjs'
import {attachmentIssues} from '../src/production/attachment-plan.mjs'
import {foreignSlots} from '../src/crew/reference-coverage.mjs'
import {productionSnapshot,productionEvidence,snapshotChanges} from '../src/production/production-evidence.mjs'
import {compareEvidence,blindRound,swappedVotes,checkHypothesis} from '../src/production/case-evaluation.mjs'
import {checkResumeBudget} from '../src/production/automatic.mjs'
import {possibleWork,recoveryClass,rememberTask,recoverTasks} from '../src/production/recovery.mjs'

const book=JSON.parse(readFileSync(new URL('../src/knowledge/casebook.json',import.meta.url)))
for(const m of book.methods.filter(m=>m.kind==='creative')){
  test('diagnosis with positive and negative examples '+m.id,()=>{
    assert.match(m.source_blob,/^[a-f0-9]{40}$/u)
    assert.ok(findMethods(m.stages[0],'',m.symptom).some(r=>r.id===m.id))
    assert.deepEqual(findMethods(m.stages[0],m.symptom,'网络连接超时'),[])
  })
}
test('diagnostics stay out of writing and obsolete receipts never inherit a new rule',()=>{
  assert.equal(diagnostics.length,10)
  for(const m of diagnostics){
    for(const stage of m.stages)assert.ok(!findMethods(stage,m.tags.join(' '),m.symptom).some(r=>r.id===m.id))
    assert.match(m.source_blob,/^[a-f0-9]{40}$/u)
  }
  const ids=[book.methods[0].id]
  const old=methodReceipt([{methods:{edition:'old',ids}},{methods:{edition,ids}}])
  assert.equal(old.entries[0].card,undefined)
  assert.equal(old.entries[1].card.id,ids[0])
})

function sample(){
  const text='一张车票。',selection={provider:'local',model:'offline',token:'sensitive'}
  const options={vendor:'minimax-h3@api',modality:'i2v',targetSec:4,mode:'faithful',private:'sensitive'}
  const clips=[{id:'x',modality:'i2v',action:'检票',dialogueIds:['D1'],eventIds:['E1'],bindings:[{id:'K',kind:'keyframe',componentIds:['P','C']}],
    referenceList:[],startSec:0,endSec:4,durationSec:6,editSec:4,shotMaster:{reference_ids:['K']},prompt:'检票员抬手。'}]
  return {text,selection,options,runId:'test',snapshot:productionSnapshot(text,options,selection),clips,
    usage:{requests:1},outputs:{'04':{version:2,dependencies:{'03':1},data:{title:'sensitive'}}}}
}

test('history distinguishes source, dependencies, frozen channel constraints, media and permission unknowns',()=>{
  const s=sample(),a=productionEvidence(s)
  assert.equal(a.roles[0].dependencies['03'],1)
  assert.ok(a.snapshot.profile.modes.includes('i2v'))
  assert.ok(a.snapshot.profile.verified_at)
  assert.equal(a.verification.providerPermissions,null)
  assert.equal(a.verification.renderedVideo,null)
  assert.doesNotMatch(JSON.stringify(a),/sensitive/u)
  s.options.maxRequests=3
  assert.equal(checkResumeBudget(s,{options:{maxRequests:4}}),4)
  assert.deepEqual(snapshotChanges(s),[])
  for(const change of [x=>x.text+='一',x=>x.options.targetSec++,x=>x.selection.model='new',x=>x.snapshot.profile.hash='old']){
    const other=structuredClone(s)
    change(other)
    assert.throws(()=>checkResumeBudget(other,{}),/续跑依据/)
  }
  delete s.snapshot
  assert.equal(productionEvidence(s).snapshot,null)
})

test('compositing inputs are distinct from upload slots and each modality catches mismatches',()=>{
  const s=sample(),c=s.clips[0],row=productionEvidence(s).shots[0]
  assert.equal(row.editSec,4)
  assert.equal(row.generationSec,6)
  assert.deepEqual(row.composites[0].componentIds,['P','C'])
  assert.deepEqual(row.compiledVideoSlots.map(r=>r.id),['K'])
  assert.deepEqual(attachmentIssues(c),[])
  c.referenceList=[{id:'C'}]
  assert.ok(attachmentIssues(c).length)
  c.modality='t2v'
  assert.ok(attachmentIssues(c).length)
  const refs=[{id:'C',picture:1},{id:'P',picture:2}]
  for(const modality of ['multi_ref','ref_video']){
    const valid={bindings:refs,referenceList:refs,modality,shotMaster:{reference_ids:['C','P']}}
    assert.deepEqual(attachmentIssues(valid),[])
    for(const slots of [refs.slice(1),refs.toReversed(),[refs[0],refs[0]],[refs[0],{id:'extra'}]])
      assert.ok(attachmentIssues({...valid,referenceList:slots}).length)
    assert.deepEqual(foreignSlots({ai_mode:modality,refs:['C','P']},{spatial_lock:{reference_ids:['L']}},['C','L','X']),['X'])
  }
})

test('same-source retests isolate changes and blind rounds exchange the exact reviewed text',()=>{
  const s=sample(),t=sample()
  t.clips[0].prompt='检票员抬起右手。'
  const a=productionEvidence(s),b=productionEvidence(t)
  const comparison=compareEvidence(a,b)
  assert.equal(comparison.fixed,true)
  assert.deepEqual(comparison.rows[0].different,['promptHash'])
  const round=i=>blindRound(a,b,s.clips,t.clips,i)
  assert.deepEqual(round(1).A,round(2).B)
  assert.doesNotMatch(JSON.stringify(round(2)),/runId|model|offline|hash/iu)
  assert.deepEqual([['A','B'],['B','A'],['A','A'],['tie','tie'],['tie','B']].map(v=>swappedVotes(...v)),
    ['stable_first','stable_second','reversal','tie','inconclusive'])
  b.shots[0].anchors='changed'
  assert.equal(compareEvidence(a,b).fixed,false)
  t.clips[0].prompt+='无依据动作'
  assert.throws(()=>round(1),/不符/)
  b.snapshot.sourceSha256='other'
  assert.throws(()=>round(2),/同一任务/)
})
test('hypotheses preserve counterexamples, check edit time bounds and deduplicate source retests',()=>{
  const obs={evidence:productionEvidence(sample()),id:'x',at:3.9,prediction:'手应停止',observed:'手停住',matches:true,failureCondition:'手还在移动'}
  const counter={...obs,observed:'还在移动',matches:false}
  assert.deepEqual(checkHypothesis([obs,counter]),{sources:1,support:1,counterexamples:1,independent:false,conflicted:true})
  const changed=structuredClone(counter)
  changed.evidence.snapshot.sourceSha256='other'
  assert.equal(checkHypothesis([obs,changed]).independent,true)
  assert.throws(()=>checkHypothesis([{...obs,at:4}]),/时码/)
})
test('prediction id defeats transient retries, request ids do not, only confirmed safe failure clears the task',async()=>{
  for(const r of [{task_id:12},{prediction_id:'p1'}]){
    assert.ok(possibleWork(r))
    assert.equal(recoveryClass({status:503,details:r}),'uncertain')
  }
  assert.equal(recoveryClass({status:503,request_id:'request'}),'transient')
  const s={trace:[]}
  rememberTask(s,{task_id:12},null,{inputHash:'a',stage:'story'})
  const lookup=fields=>recoverTasks(s,{lookupTask:async()=>({status:'failed',id:'12',safeToRetry:true,billed:false,...fields})},null,()=>{})
  for(const bad of [{id:'13'},{billed:true},{safeToRetry:false},{status:'pending'}])
    await assert.rejects(lookup(bad),{code:'PROVIDER_TASK_PENDING'})
  await lookup({})
  assert.deepEqual(s.pendingTasks,{})
})
