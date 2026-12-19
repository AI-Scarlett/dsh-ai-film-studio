import test from 'node:test'
import assert from 'node:assert/strict'
import {Readable} from 'node:stream'
import {ROLES,publicRoles} from '../src/crew/roles.mjs'
import {buildSystemPrompt} from '../src/crew/system-prompt.mjs'
import {judgementFor,unwrapDelivery} from '../src/crew/judgement.mjs'
import {createCrewHandler} from '../src/crew-routes.mjs'
import {parsePack} from '../src/production/audit.mjs'
import {auditProductionArtifact} from '../src/production-constraints.mjs'

test('each role receives a distinct professional test without leaking the model prompt',()=>{
  assert.equal(new Set(publicRoles().map(r=>r.summary)).size,12)
  for(const role of ROLES){
    const system=buildSystemPrompt({role}),brief=judgementFor(role.id)
    for(const line of Object.values(brief).slice(1))assert.ok(system.includes(line),role.id)
    assert.ok(!publicRoles().find(r=>r.id===role.id).system)
  }
  assert.match(buildSystemPrompt({stage:'camera'}),/焦段、光圈/)
  assert.match(buildSystemPrompt({role:ROLES[0]}),/关掉画面听对白/)
})
test('same-version complementary rows survive and conflicting rows require rework',()=>{
  const role=ROLES.find(r=>r.id==='11'),a={shot_id:'a',dialogue:'好。'},b={shot_id:'b',dialogue:'再见。'}
  const data={shots:[a],[role.output]:{shots:[b]}}
  assert.deepEqual(unwrapDelivery(role,data).shots,[a,b]);assert.deepEqual(data.shots,[a])
  assert.throws(()=>unwrapDelivery(role,{shots:[a],[role.output]:{shots:[{...a,dialogue:'不行'}]}}),/冲突/)
  assert.deepEqual(unwrapDelivery(role,{anything:{shots:[b]}}),{anything:{shots:[b]}})
})
test('review asks for reverse evidence; invented evidence cannot become a confirmed blocker',async()=>{
  const result=await auditProductionArtifact({stage:'screenplay',text:'他说别来，却伸手扶住她。',context:{role_id:'01',beats:[{beat_id:'a',goal:'保护对方'}]},selection:{provider:'test',model:'review'},bridge:{completeJson:async ({system,prompt})=>{
    assert.match(system,/允许言行有意反差/);assert.match(prompt,/保护对方/)
    return {findings:[{category:'logic_consistency',severity:'blocker',claim:'不合理',evidence:'他推开了她'}]}
  }}})
  assert.equal(result.model_checked,true);assert.equal(result.findings.filter(f=>f.severity==='blocker').length,0)
})
test('owner can recover draft without a bridge or terminal review, including unresolved slots',async()=>{
  const snapshot={'11':{role_id:'11',version:1,data:{shots:[{shot_id:'X',duration_sec:5,dialogue:'回家吧。',action_sequence:{起势:'阿雪停步',物理过程:'回头',落点:'等她'}}]}}}
  const handle=createCrewHandler({connection:{requestRejection:()=>undefined},store:{snapshot:()=>snapshot},readProject:async project_id=>({project_id,name:'归途',shots:[{shot_id:'X'}],screenplays:[{body:'阿雪：“回家吧。”'}]})})
  const req=Object.assign(Readable.from([Buffer.from('{"project_id":"demo"}')]),{method:'POST',url:'/film-studio/crew/preview'})
  let payload
  await handle(req,{writeHead(){},end(s){payload=JSON.parse(s)}})
  assert.equal(payload.result?.status,'blocked',JSON.stringify(payload.error))
  const md=payload.result.markdown
  assert.match(md,/缺少12终审/);assert.match(md,/待修复草稿/);assert.match(md,/10\/11挂图为空/)
  assert.equal(parsePack(md).length,1);assert.match(parsePack(md)[0].prompt,/回家吧/)
})
