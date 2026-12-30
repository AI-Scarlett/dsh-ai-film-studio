import test from 'node:test'
import assert from 'node:assert/strict'
import {castTargets,checkLiteraryEvidence} from '../src/literary-review.mjs'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {ROLES} from '../src/crew/roles.mjs'

const character={name:'小夏',behavior:'她把掉落的车票夹进书里。',distinctive_details:'习惯拿旧票作书签'}
const row=['C1','车票夹进书里','只有拿旧票作书签的她会把票夹进书里']
const choice='怕错过末班车仍停下捡票，耽误了上车'
const pass=check=>({decision:'pass',issues:[],patches:[],checks:[check]})
const review=respond=>reviewCrewBatch({
  role:ROLES.find(r=>r.id==='03'),selection:{provider:'fixture',model:'offline'},
  draft:{characters:[structuredClone(character)]},batch:[],autoDraft:true,
  bridge:{stageReview:true,completeJson:({prompt})=>respond(JSON.parse(prompt))}
})

test('03 corrects an extra checks column on an untiered character without rewriting the draft',async()=>{
  let calls=0
  const {draft,report}=await review(input=>{
    assert.deepEqual(input.draft.characters,[character])
    if(++calls===1)return pass([...row,choice])
    const feedback=input.feedback.join()
    assert.match(feedback,/C1.*checks.*应为3列.*实际4列/u)
    assert.match(feedback,/只修正.*checks.*不要.*草稿.*repair/u)
    assert.doesNotMatch(feedback,/缺少|错位|引文/u)
    return pass(row)
  })
  assert.equal(report.attempts,2)
  assert.deepEqual(report.changes,[])
  assert.deepEqual(draft.characters,[character])
  assert.equal(report.checks[0].quote,row[1])
  assert.equal(report.checks[0].change,undefined)
})

test('the fourth column remains mandatory and meaningful only for A and B roles',()=>{
  for(const tier of ['A','B']){
    const units=castTargets([{...character,tier}])
    assert.match(checkLiteraryEvidence(units,[row]),/C1.*应为4列.*实际3列.*选择/u)
    assert.match(checkLiteraryEvidence(units,[[...row,row[2]]]),/第4列/u)
    assert.equal(checkLiteraryEvidence(units,[[...row,choice]])[0].change,choice)
  }
})

test('row shape, wrong order, stale quotes and generic conclusions remain separate failures',()=>{
  const units=castTargets([{...character,tier:'C'}])
  assert.match(checkLiteraryEvidence(units,[{id:'C1'}]),/C1.*数组/u)
  assert.match(checkLiteraryEvidence(units,[['C2',...row.slice(1)]]),/C1.*编号/u)
  assert.match(checkLiteraryEvidence(units,[['C1','掉落的书',row[2]]]),/C1.*引文/u)
  assert.match(checkLiteraryEvidence(units,[['C1',row[1],'全部检查通过']]),/具体/u)
})

test('repeated extra columns still block the review and independent concerns still require confirmation',async()=>{
  await assert.rejects(review(()=>pass([...row,choice])),{code:'STAGE_REVIEW_BLOCKED'})
  await assert.rejects(review(({feedback})=>feedback.length
    ?{decision:'clarify',issues:['原作另有同名角色，无法判定身份'],patches:[]}
    :pass([...row,choice])),{code:'STAGE_NEEDS_CONFIRMATION'})
})

test('03 uses the unique name in the story handoff for tier only, preserving its own evidence',async()=>{
  const bios=[{name:character.name,tier:'A',evidence:'先前小传的原文'}]
  const units=castTargets([character],bios)
  assert.match(checkLiteraryEvidence(units,[row]),/应为4列/)
  assert.match(checkLiteraryEvidence(units,[['C1',bios[0].evidence,row[2],choice]]),/逐字/)
  for(const invalid of [[...bios,...bios],[{...bios[0],name:'夏'}],null]){
    assert.equal(castTargets([character],invalid)[0].arc,false)
  }
  assert.ok(castTargets([character,character],bios).every(r=>!r.arc))
  assert.equal(castTargets([{...character,tier:'A'}],[{...bios[0],tier:'C'}])[0].arc,true)
  const {report,draft}=await reviewCrewBatch({
    role:ROLES.find(r=>r.id==='03'),selection:{provider:'fixture',model:'offline'},
    storyBios:bios,draft:{characters:[structuredClone(character)]},batch:[],autoDraft:true,
    bridge:{stageReview:true,completeJson:({prompt})=>{
      assert.equal(JSON.parse(prompt).review_targets[0][1],'A '+character.name)
      return pass([...row,choice])
    }}
  })
  assert.equal(report.checks[0].change,choice)
  assert.deepEqual(draft.characters,[character])
})
