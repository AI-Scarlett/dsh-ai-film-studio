import test from 'node:test'
import assert from 'node:assert/strict'
import {castTargets,checkLiteraryEvidence} from '../src/literary-review.mjs'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {ROLES} from '../src/crew/roles.mjs'

const character={
  character_id:'C001',name:'阿昆',identity:'码头的修船工',behavior:'举起纸船',
  distinctive_details:'纸船被风吹回后才把线系到船头',
  psychology:{desire:'想让船下水',fear:'怕风吹翻小船',arc:'从直接放手改为牵线护送'},
  voice_profile:{voice_id:'V01',timbre:'低沉沙哑',speaking_rate:'每秒约三字',verbal_habits:'常用问句收尾',basis:'按船坞工作背景拟定声音'}
}
const result='换成岸上的旁观者就无法亲手给船头系线'
const verify=(quote,bio=character)=>checkLiteraryEvidence(castTargets([bio]),[['C1',quote,result]])

test('03 can cite the individual character fields used to test a role substitution',()=>{
  for(const quote of ['举起纸船','修船工','把线系到船头','船下水','吹翻小船','改为牵线护送',
    '低沉沙哑','每秒约三字','常用问句收尾','船坞工作背景']){
    assert.equal(verify(quote)[0].quote,quote)
  }
  assert.equal(castTargets([character])[0].source,'举起纸船')
})

test('character quotes cannot be assembled across fields or taken from an unrelated record',()=>{
  for(const quote of ['举起纸船 想让船下水','纸船想让船','纸船被吹回','C001','V01','别人的叙述']){
    assert.match(verify(quote,{...character,notes:'别人的叙述'}),/C1.*第2列.*引文/)
  }
  const sibling={name:'小河',behavior:'紧紧握住桨柄'}
  const rows=[['C1','握住桨柄',result],['C2','握住桨柄','换成船头的乘客就触不到木桨']]
  assert.match(checkLiteraryEvidence(castTargets([character,sibling]),rows),/C1.*引文/)
  assert.match(verify('牵线护送',{...character,evidence:'只引用这条小传原文'}),/引文/)
  assert.match(verify('舟'.repeat(33),{...character,distinctive_details:'舟'.repeat(33)}),/引文/)
})

test('03 feedback directs a stale citation to the current field without rewriting the draft',async()=>{
  let calls=0
  const {draft,report}=await reviewCrewBatch({
    role:ROLES.find(r=>r.id==='03'),selection:{provider:'fixture',model:'offline'},
    draft:{characters:[structuredClone(character)]},batch:[],autoDraft:true,
    bridge:{stageReview:true,completeJson:({prompt})=>{
      const {review_targets,feedback}=JSON.parse(prompt)
      assert.equal(review_targets[0][2],character.behavior)
      if(++calls===2)assert.match(feedback.join(),/C1.*第2列.*同一字段.*review_targets/)
      return {decision:'pass',issues:[],patches:[],checks:[['C1',calls===1?'摘自旧稿':'纸船被风吹回',result]]}
    }}
  })
  assert.equal(calls,2)
  assert.deepEqual(report.changes,[])
  assert.deepEqual(draft.characters,[character])
  assert.equal(report.checks[0].quote,'纸船被风吹回')
})

test('03 逐人标列数，附带的小传引文、姓名或他人字段不能替代本人的描述',async()=>{
  const card={...character,evidence:'上游附加的小传引文'},bare={character_id:'C002',name:'学徒'}
  const bios=[{name:card.name,tier:'B',evidence:'旧稿引文'}]
  const claimed=['C1',card.evidence,result,'风把船吹回时，他改为牵线护送']
  const second=['C2',bare.name,'学徒没有足够经验独立做出判断']
  for(const quote of [card.evidence,card.name,bios[0].evidence,bare.name]){
    const rows=castTargets([card,bare],bios)
    assert.match(checkLiteraryEvidence(rows,[[claimed[0],quote,...claimed.slice(2)],second]),/第2列.*引文/u)
  }
  assert.equal(castTargets([card],undefined)[0].source,card.behavior)
  assert.equal(castTargets([{name:'本人',evidence:'',behavior:'禁止当引文'}])[0].source,'')
  let attempts=0
  const {report}=await reviewCrewBatch({role:ROLES.find(r=>r.id==='03'),selection:{provider:'test',model:'offline'},
    storyBios:bios,draft:{characters:[card,bare]},autoDraft:true,batch:[],
    bridge:{stageReview:true,completeJson:({system,prompt})=>{
      const {feedback,check_columns,review_targets}=JSON.parse(prompt)
      assert.deepEqual(check_columns,{C1:4,C2:3})
      assert.equal(review_targets[0][2],card.behavior)
      assert.match(system,/characters.*behavior.*voice_profile.*旧版纯名册 C2/u)
      assert.doesNotMatch(system,/character_bios 的 evidence/u)
      const checks=++attempts===1?[claimed.slice(0,3),[...second,'多余列']]:[['C1',card.behavior,...claimed.slice(2)],second]
      if(attempts===2){
        assert.match(feedback.join(),/C1 应为4列.*C2 应为3列.*characters\[0\].*behavior/u)
        assert.doesNotMatch(feedback.join(),/character_bios|不能引同一人的行为/u)
      }
      return {decision:'pass',issues:[],patches:[],checks}
    }}})
  assert.equal(attempts,2)
  assert.equal(report.checks[0].quote,card.behavior)
  assert.equal(report.checks[1].quote,bare.name)
})
