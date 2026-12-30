import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {DatabaseSync} from 'node:sqlite'
import {fileURLToPath} from 'node:url'
import {resolveProductionOptions as options,runProductionAdapter} from '../scripts/production-adapter.mjs'
import {vendorCapabilities} from '../dsh-plugin/src/storyboard/vendor-capabilities.mjs'
import {planProduction} from '../dsh-plugin/src/production/plan.mjs'
import {createRunStore,validRunId} from '../dsh-plugin/src/production/run-store.mjs'

const text='第一幕：海边\n小林（递伞）：“拿好。”'
const script=fileURLToPath(new URL('../scripts/production-adapter.mjs',import.meta.url))

test('one canonical production profile; partial inputs override only named settings',()=>{
  const defaults=options()
  assert.deepEqual(defaults,{vendor:'seedance25@vercel-gateway',modality:'ref_video',aspect_ratio:'16:9',audioMode:'native_sync',musicMode:'post',mode:'faithful',approvalMode:'automatic',referenceStyle:'manual',durationBudget:'auto'})
  const prefs={vendors:['minimax-h3'],aspectRatio:'9:16',audio_mode:'post',locks:{identity:true,camera:true},token:'never-copy'}
  const project={storyboard_settings:{vendors:['happywan'],audioMode:'native_sync',duration_budget:'6-8s',locks:{voice:true}},screenplays:[{body:'never-copy'}]}
  const request={selection:{provider:'example',model:'editor'},options:{video_model:'Seedance 2.5',aspect_ratio:' ',max_sec:'9',locks:{camera:false},dialogueChanges:{}},meta:{modalities:['参考生视频']}}
  const resolved=options(request,project,prefs)
  assert.equal(resolved.vendor,defaults.vendor)
  assert.equal(resolved.modality,defaults.modality)
  assert.equal(resolved.audioMode,'native_sync')
  assert.equal(resolved.durationBudget,'6-8s')
  assert.equal(resolved.aspect_ratio,'9:16')
  assert.equal(resolved.maxSec,9)
  assert.deepEqual(resolved.locks,{identity:true,camera:false,voice:true})
  assert.deepEqual(resolved.dialogueChanges,{})
  assert.deepEqual(options({options:resolved}),resolved)
  assert.doesNotMatch(JSON.stringify(resolved),/never-copy|editor|video_model|max_sec/)
  assert.equal(options({},project,prefs).vendor,'happywan@replicate')
  assert.equal(options({},null,prefs).vendor,'minimax-h3@api')
  assert.equal(options({model:'editor',options:{modality:'r2v'}}).vendor,defaults.vendor)
  const legacy=options({mode:'图生视频',audio_mode:'原生音频',approval_mode:'auto',adaptation_mode:'导演优化'})
  assert.equal(legacy.modality,'i2v')
  assert.equal(legacy.mode,'director')
  assert.equal(legacy.audioMode,'native_sync')
  assert.equal(legacy.approvalMode,'automatic')
  assert.deepEqual(prefs.locks,{identity:true,camera:true})
})

test('every catalog entry uses a supported mode and aspect; explicit model and media conflicts are not hidden',async()=>{
  for(const p of vendorCapabilities()) {
    const resolved=options({vendor:p.id})
    assert.equal(resolved.vendor,p.id)
    assert.ok(p.modes.includes(resolved.modality),p.id)
    assert.ok(p.aspect_ratios.includes(resolved.aspect_ratio),p.id)
    if(p.supports_audio===false)assert.equal(resolved.audioMode,'post')
  }
  assert.equal(options({vendor:'kling'},{modality:'ref_video'}).modality,'multi_ref')
  assert.equal(options({vendor:'runway',aspectRatio:'9:16'}).aspect_ratio,'720:1280')
  for(const input of [{vendor:'unknown-vendor'},{vendor:'runway',modality:'ref_video'},{aspect_ratio:'100:3'},{approvalMode:'approve_everything'},{maxSec:false}])assert.throws(()=>options(input),{code:'PRODUCTION_INPUT',status:400})
  const requested={vendor:'runway',audioMode:'native_sync'}
  assert.equal(options(requested).audioMode,'native_sync')
  const result=await runProductionAdapter({text,options:requested})
  assert.equal(result.status,'blocked')
  assert.ok(result.issues.some(i=>i.severity==='error' && /原生对白/.test(i.message)))
})

test('external offline mode shares native planning, without model calls or project writes',async()=>{
  const expected=await planProduction({text,options:options()})
  const result=await runProductionAdapter({text,selection:{provider:'demo',model:'editor'}})
  assert.equal(result.adapterMode,'offline')
  assert.equal(result.modelCalled,false)
  assert.equal(result.approved,false)
  assert.equal(result.markdown,expected.markdown)
  assert.deepEqual(result.coverage,expected.coverage)
  assert.deepEqual(result.clips.map(c=>c.fingerprint),expected.clips.map(c=>c.fingerprint))
  const cli=spawnSync(process.execPath,[script],{input:JSON.stringify({text}),encoding:'utf8'})
  assert.equal(cli.status,0,cli.stderr)
  assert.equal(JSON.parse(cli.stdout).markdown,expected.markdown)
})

test('reject forged bridge, credential payloads, incomplete selection and unsafe checkpoint keys',async()=>{
  let touched=false
  const injected={text,get bridge(){touched=true;return {}}}
  for(const payload of [injected,{text,storeDir:'/tmp'},{text,options:{token:'never-copy'}},{text,selection:{model:'editor'}},{text,projectId:'other'},{action:'resume',runId:'../bad'}]) {
    await assert.rejects(runProductionAdapter(payload),{code:'PRODUCTION_INPUT'})
  }
  assert.equal(touched,false)
  await assert.rejects(runProductionAdapter({text},{bridge:{completeJson(){touched=true}}}),/store/)
  await assert.rejects(runProductionAdapter({text},{signal:AbortSignal.abort()}),{name:'AbortError'})
  assert.equal(touched,false)
  const cli=spawnSync(process.execPath,[script],{input:'{"secret":"sensitive-text"',encoding:'utf8'})
  assert.equal(cli.status,1)
  assert.doesNotMatch(cli.stderr,/sensitive-text/)
})

const selection={provider:'fixture',model:'offline'}
const runId='Aa0-'.repeat(4)
test('start and resume reject invalid checkpoint IDs before dispatch, including unattended starts without an ID',async()=>{
  let calls=0
  const host={storeDir:':memory:',bridge:{completeJson(){calls++;return {}}}}
  for(const id of [null,123,runId.slice(1),runId.repeat(5)+'x',runId+'/',runId+'K']){
    for(const action of ['start','resume']){
      await assert.rejects(runProductionAdapter({action,text,selection,runId:id},host),
        {code:'PRODUCTION_INPUT',message:/runId/})
    }
  }
  await assert.rejects(runProductionAdapter({action:'resume'},host),/runId/)
  await assert.rejects(runProductionAdapter({text,selection,options:{approvalMode:'unattended'}},host),/runId/)
  assert.equal(calls,0)
})

test('a host ID reserves one run, survives retries and cannot identify another script',async t=>{
  const store=createRunStore(':memory:')
  t.after(()=>store.close())
  let calls=0
  const host={store,bridge:{completeJson(){calls++;return {}}}}
  const input={runId,text,selection,options:{approvalMode:'unattended',maxRequests:1}}
  const pending=store.claim(runId)
  try{await assert.rejects(runProductionAdapter(input,host),{code:'RUN_BUSY'})}
  finally{pending.release()}
  assert.equal(calls,0)
  const first=await runProductionAdapter(input,host)
  assert.equal(first.runId,runId)
  assert.equal(calls,1)
  const second=await runProductionAdapter(input,host)
  assert.equal(second.runId,first.runId)
  assert.deepEqual(second.usage,first.usage)
  await assert.rejects(runProductionAdapter({...input,text:text+'\n小林离开。'},host),/其他原文/)
  assert.equal(store.read(runId).text,text)
  assert.equal(calls,1)
})

test('automatic IDs remain optional and only adapter-owned stores close on return or error',async t=>{
  const close=t.mock.method(DatabaseSync.prototype,'close')
  const host={storeDir:':memory:',bridge:{completeJson(){return {}}}}
  const request={text,selection,options:{maxRequests:1}}
  const automatic=await runProductionAdapter(request,host)
  assert.ok(validRunId(automatic.runId))
  assert.equal(close.mock.callCount(),1)
  const longest=runId.repeat(5)
  const explicit=await runProductionAdapter({...request,runId:longest},host)
  assert.equal(explicit.runId,longest)
  assert.equal(close.mock.callCount(),2)
  await assert.rejects(runProductionAdapter({action:'resume',runId:longest},host),/未找到可恢复/)
  assert.equal(close.mock.callCount(),3)
  const store=createRunStore(':memory:')
  try{
    await runProductionAdapter({...request,runId},{...host,store})
    await assert.rejects(runProductionAdapter({action:'resume',runId:longest},{...host,store}),/未找到可恢复/)
    assert.equal(close.mock.callCount(),3)
    assert.equal(store.read(runId).text,text)
  }finally{store.close()}
})
