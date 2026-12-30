import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createRunStore,runAutomatic} from '../src/production/automatic.mjs'

const runId='storage-check-0026',selection={provider:'fixture',model:'offline'}
const text='《河岸》\n第一场 外 河岸 日\n小林望着远处。'
const options={approvalMode:'unattended',storyMode:'direct',maxRequests:3,concurrency:1}
for(const scenario of ['low','unknown','retry'])test('unattended storage stop before charging '+scenario,async()=>{
  const dir=mkdtempSync(join(tmpdir(),'film-storage-'))
  let calls=0,checks=0
  const store=createRunStore(dir,{storageStats:path=>{
    assert.equal(dir,path)
    checks++
    if(scenario==='unknown')throw new Error('unavailable')
    return {bsize:4096,bavail:scenario==='retry' && checks===1?65536:256}
  }})
  const bridge={async completeJson(){
    calls++
    throw Object.assign(new Error('限流'),{code:'LLM_RATE_LIMITED',status:429})
  }}
  try{
    const r=await runAutomatic({action:'start',runId,text,selection,options},{store,bridge})
    assert.equal(r.status,'blocked')
    assert.match(r.error,/任务盘/u)
    assert.equal(calls,scenario==='retry'?1:0)
    assert.equal(r.usage.requests,calls)
    assert.equal(store.read(runId).trace.filter(e=>e.kind==='request').length,calls)
    assert.equal(r.summary.copyable_clips,0)
    assert.equal(r.summary.unattended.passed,false)
    assert.ok(!r.summary.unattended.uncertain)
  }finally{store.close();rmSync(dir,{recursive:true,force:true})}
})
