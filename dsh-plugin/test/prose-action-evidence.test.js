import test from 'node:test'
import assert from 'node:assert/strict'
import * as fidelity from '../src/story-utterances.mjs'
const check=(source,body,bio,prior=body)=>fidelity.proseActionErrors(source,{body,character_bios:[bio]},prior)
const original='列金帛于岸，恣贼运取。贼一不犯，曰：「但得其人。」'
const changed='主人让贼搬取金帛，贼只索人。'
test('取用许可之后明示未取，正文及小传不得写成已拿走',()=>{
 const errors=check(original,changed,{behavior:'先取财物而不犯。',relationships:'他们搬取岸上金帛，却只要人。'})
 assert.match(errors.join(),/body.*未取/u)
 for(const k of ['behavior','relationships'])assert.ok(errors.some(s=>s.includes('character_bios[0].'+k)))
 assert.match(check('任由他们拿走钱财。他们分文未取。','他们拿走钱财。',{}).join(),/未取/u)
})
test('实际未取、后续另有取走依据、无关的否定句和对白不误拦',()=>{
 for(const args of [
  [original,'主人让他们拿金帛，他们一件也没拿。',{behavior:'贼人连一件也没拿。'}],
  [original,'盗贼没碰那些金帛。',{behavior:'他们拒绝搬走财物。'}],
  [original,'主人任贼搬取，群贼不取分文。',{behavior:'他们没有搬走金帛。'}],
  [original,'主人任其取财，贼一不犯。',{choice:'贼人并未取走钱财。'}],
  ['他高喊：「任贼运取。贼一不犯。」',changed,{behavior:'先取财物。'}],
  ['任贼取金帛，贼不犯人。',changed,{behavior:'先取财物。'}],
  ['任贼搬取财物。贼分文未取。次日又取走财物。',changed,{behavior:'先取财物。'}],
  ['任他离去。他分文未取。',changed,{}]
 ])assert.deepEqual(check(...args),[])
})
test('正文删去同行人后，仍列两位同行者的旧小传须同步核对',()=>{
 const body='船家摇桨，载着两名婢女离去。',old='船家摇桨，载着女儿和两名婢女离去。'
 assert.match(check('载二婢而去。',body,{choice:'亲自摇桨载她和两名婢女离去。'},old).join(),/character_bios\[0\].choice.*同行/u)
 assert.match(check('车夫送两名伙计回家。','车夫送两名伙计回家。',{behavior:'车夫送老板和两名伙计回家。'},'车夫送老板与两名伙计回家。').join(),/同行/u)
 for(const args of [[body,{choice:'他载着两名婢女离去。'},old],[old,{choice:'他载她和两名婢女离去。'},old],[body,{choice:'他没有载她和两名婢女离去。'},old],[old+body,{choice:'船家载她和两名婢女离去。'},old]]){
   assert.deepEqual(check('',...args),[])
 }
})

test('提取人员比原句多，须按对应行程复核，已列同行者与仅在台词中提到的不报',()=>{
 const q='船家摇桨，载着两名婢女离去。'
 const different='船家载她与两名婢女离去。'
 assert.equal(fidelity.addedCompanion(q,different),true)
 for(const text of [q,'她说「船家载她与两名婢女离去。」','他并未载她与两名婢女离去。','船家载她与两名婢女回家。'])
   assert.equal(fidelity.addedCompanion(q,text),false)
 assert.equal(fidelity.addedCompanion(different,different),false)
})
