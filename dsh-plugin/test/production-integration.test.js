import test from 'node:test'
import assert from 'node:assert/strict'
import {Readable} from 'node:stream'
import {createStoryboardHandler} from '../src/storyboard-routes.mjs'
import {planProduction} from '../src/production/plan.mjs'
import {parsePack,auditDelivery} from '../src/production/audit.mjs'

const text='第一幕：送伞\n小青（递给他雨伞）：“收好。”\n小林（点头）：“谢谢。”'
async function request(payload,authorized=true,bridge=null) {
  const handler=createStoryboardHandler({connection:{requestRejection:()=>authorized?undefined:'deny'},bridge,ready:Promise.resolve()})
  const req=Object.assign(Readable.from([Buffer.from(JSON.stringify(payload))]),{url:'/film-studio/storyboard/production/plan',method:'POST'})
  let status,body
  await handler(req,{on(){},writeHead(n){status=n},end(value){body=JSON.parse(value)}})
  return {status,...body}
}

test('owner-only production desk: draft, time change, export and independent audit',async()=>{
  assert.notEqual((await request({text},false)).status,200)
  const original=await request({text})
  assert.equal(original.status,200,JSON.stringify(original.error))
  const {clips,markdown,approved}=original.result
  assert.equal(approved,false)
  assert.equal(clips.length,2)
  const [first,last]=clips
  const data={text,pack:markdown,edits:{[first.id]:{sourceHash:first.sourceHash,durationSec:6}}}
  const {result}=await request(data)
  assert.equal(result.originalAudit.coverage.covered,2)
  assert.equal(result.clips[1].startSec,6)
  assert.equal(result.clips[1].fingerprint,last.fingerprint)
  assert.deepEqual(parsePack(result.markdown).map(c=>c.prompt),result.clips.map(c=>c.prompt))
  assert.match(result.clips[0].prompt,/0-6s/)
  assert.equal(result.options.vendor,'seedance25@vercel-gateway')
  assert.equal((await request({...data,text:text+'\n小青：“再见。”'})).status,400)
  data.edits[first.id].prompt=first.prompt.replace('收好。','等会。')
  const tampered=await request(data)
  assert.equal(tampered.result.status,'blocked')
  assert.deepEqual(tampered.result.coverage.changed,['D001'])
})

test('only selected clip leaves the desk, rejected review never replaces a draft',async()=>{
  const payload={text,polishIds:['CLIP_001'],selection:{provider:'test',model:'test'}}
  const {result}=await request({text})
  const first=result.clips[0]
  let passed=false, calls=0
  const bridge={async completeJson({prompt}){
    calls++
    assert.ok(!prompt.includes('谢谢。'))
    const input=JSON.parse(prompt)
    return input.candidate ? {passed,issues:[]} : {prompt:input.draft.replace('递给他雨伞','轻轻递给他雨伞')}
  }}
  const bad=await request(payload,true,bridge)
  assert.equal(bad.result.clips[0].prompt,first.prompt)
  assert.ok(bad.result.issues.some(i=>i.code==='polish_failed'))
  passed=true
  const good=await request(payload,true,bridge)
  assert.equal(good.result.clips[0].polished,true)
  assert.match(good.result.markdown,/轻轻递给他雨伞/)
  assert.equal(calls,4)
})

test('strict target, explicit post route and unresolved alternative are not implicit approvals',async()=>{
  const strict=await planProduction({text,options:{mode:'timed',targetSec:7}})
  assert.equal(strict.status,'blocked')
  assert.equal(strict.coverage.covered,2)
  const post=await planProduction({text,options:{audioMode:'post'}})
  assert.equal(post.status,'draft')
  assert.equal(auditDelivery(post.source,parsePack(post.markdown)).coverage.covered,2)
  const alt=await planProduction({text:text.replace('收好','收好（/拿好）')})
  assert.equal(alt.status,'blocked')
  assert.equal(alt.source.issues.find(i=>i.severity==='error').line,2)
})

test('an adaptation needs an explicit source-bound decision; old package still compares against original',async()=>{
  const original=await planProduction({text})
  const change={speaker:'小青',before:'收好。',after:'拿好。',confirmed:true}
  const options={mode:'director',allowTrim:true,dialogueChanges:{D001:change},voiceProfiles:{C001:{timbre:'清亮'}}}
  const result=await planProduction({text,options,pack:original.markdown})
  assert.equal(result.originalAudit.coverage.covered,2)
  assert.equal(result.changes[0].before,'收好。')
  assert.match(result.clips[0].prompt,/清亮.*拿好。/)
  assert.match(result.screenplay,/拿好。/)
  await assert.rejects(planProduction({text,options:{...options,locks:{dialogue:true}}}),/锁定/)
  change.confirmed=false
  await assert.rejects(planProduction({text,options}),/锁定/)
})
