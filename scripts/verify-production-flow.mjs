// Read-only acceptance using user-selected fixtures, never bundled with the source.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Readable} from 'node:stream'
import {createStoryboardHandler} from '../dsh-plugin/src/storyboard-routes.mjs'
import {parsePack,auditDelivery} from '../dsh-plugin/src/production/audit.mjs'
import {vendorCapabilities} from '../dsh-plugin/src/storyboard/vendor-capabilities.mjs'

export async function verifyProductionFlow(raw,first,second) {
  const handler=createStoryboardHandler({connection:{requestRejection:()=>undefined},ready:Promise.resolve()})
  const run=async(text,options={},pack='')=>{
    const req=Object.assign(Readable.from([Buffer.from(JSON.stringify({text,options:{title:'麻袋里的学费',...options},pack}))]),{method:'POST',url:'/film-studio/storyboard/production/plan'})
    let status,body
    await handler(req,{on(){},writeHead(code){status=code},end(s){body=JSON.parse(s)}})
    assert.equal(status,200,body.error?.message)
    return body.result
  }
  const original=await run(raw,{},first), b=(await run(raw,{},second)).originalAudit
  const a=original.originalAudit
  const s=original.source
  assert.deepEqual([s.acts.length,s.dialogues.length,s.shots.length,s.characters.length,s.scenes.length,s.props.length],[5,34,16,5,3,6])
  assert.equal(original.status,'blocked')
  assert.ok(s.issues.some(i=>i.line===84 && i.severity==='error'))
  assert.deepEqual([a.clipCount,a.totalSec,a.coverage.covered,b.clipCount,b.totalSec,b.coverage.covered],[20,188,3,41,295,30])
  assert.deepEqual(b.coverage.missing,['D003','D011','D013','D032'])
  assert.ok(b.issues.some(i=>i.clipId==='S41' && i.code==='binding_mismatch'))
  assert.equal(b.issues.filter(i=>i.code==='style_missing').length,41)
  const select=word=>raw.replace('野山菌（/野山笋）',word)
  const text=select('野山笋'), sample=await run(text,{vendor:'minimax-h3@api'})
  const defaults=await run(text)
  assert.ok(defaults.clips.every(c=>c.vendor==='seedance25@vercel-gateway' && c.modality==='ref_video' && c.prompt.includes('@（')))
  assert.equal((await run(select('野山菌'))).status,'draft')
  assert.equal(sample.status,'draft')
  const strict=await run(text,{mode:'timed'})
  assert.ok(strict.issues.some(i=>i.code==='target_duration' && i.severity==='error'))
  assert.equal(strict.coverage.covered,34)
  assert.equal(sample.coverage.events.covered,51)
  assert.ok(sample.clips.every(c=>c.prompt.split('\n').length===6 && c.prompt.includes(sample.source.toneStyle.replace(/。$/u,'')) && !/\b(false|undefined|null)\b/u.test(c.prompt)))
  assert.ok(sample.clips[0].bindings.some(b=>b.kind==='layout'))
  assert.ok(sample.clips[0].bindings.some(b=>b.id.endsWith(':sealed')))
  assert.ok(sample.clips.some(c=>c.bindings.some(b=>b.id.endsWith(':opening'))))
  const shoe=sample.timeline.findIndex(c=>c.changes.some(v=>v.to==='穿鞋'))
  assert.ok(shoe>0 && sample.clips[shoe].modality==='ref_video')
  assert.ok(sample.clips.slice(shoe+1).every(c=>!c.bindings.some(b=>b.id==='P002')))
  assert.equal(sample.timeline.at(-1).states.find(s=>s.id==='P003').quantity,3)
  assert.equal(sample.musicTimeline[0].endSec,30)
  const back=parsePack(sample.markdown)
  assert.deepEqual(back.map(c=>c.prompt),sample.clips.map(c=>c.prompt))
  assert.equal(auditDelivery(sample.source,back).coverage.covered,34)
  const matrix=[]
  for(const v of vendorCapabilities()) {
    const r=await run(text,{vendor:v.id,audioMode:v.supports_audio?'native_sync':'post'})
    assert.deepEqual(r.master,sample.master)
    assert.equal(r.coverage.covered,34,v.id)
    assert.equal(r.status,v.lang==='en'?'blocked':'draft',v.id)
    if(v.lang==='en') assert.ok(r.issues.filter(i=>i.severity==='error').every(i=>/翻译|英文/u.test(i.message)))
    assert.equal(r.totalSec,r.clips.reduce((n,c)=>n+c.durationSec,0))
    matrix.push([v.id,r.clips.length,r.totalSec,r.status])
  }
  for(const maxSec of [4,6,8,9,15]) {
    const r=await run(text,{maxSec})
    assert.equal(r.status,'draft')
    assert.ok(r.clips.every(c=>c.durationSec<=maxSec && c.minSec<=c.durationSec))
    assert.equal(r.coverage.covered,34)
  }
  return {original,sample,a,b,matrix}
}

if(process.argv[1] && (await import('node:url')).pathToFileURL(process.argv[1]).href===import.meta.url) {
  assert.equal(process.argv.length,5,'提供初稿、20镜版、41镜版的路径')
  const {sample,matrix}=await verifyProductionFlow(...await Promise.all(process.argv.slice(2).map(f=>readFile(f,'utf8'))))
  console.log({master:sample.master.length,clips:sample.clips.length,seconds:sample.totalSec,profiles:matrix.length,dialogues:sample.coverage.covered})
}
