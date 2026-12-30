import test from 'node:test'
import assert from 'node:assert/strict'
import {dispatchedActorGuide} from '../src/story-utterances.mjs'

test('差遣有实际任务的无名人物，连同书名出现时也核实双方身份',()=>{
 for(const s of ['其后使人至都参访，著《梦记》。','王遣人问之。','遣人语云：「勿来。」','遣人船往迎。','派人去村里查问。','差人送信。','《旧案》所记，命人往城东取书。']){
   const note=dispatchedActorGuide(s)
   assert.match(note,/已有使者.*受遣.*独立行动.*小传.*别名.*异地.*目的地/u)
   assert.ok(!note.includes(s))
 }
})
test('言语、书名、条件、否定、未定计划及感受不作为已经差遣的依据',()=>{
 for(const s of ['甲说：「派人去找他。」','题〈遣人问之〉','著《使人至都参访》。','不曾派人去问。','若遣人问之。','打算派人去看。','命人？','令人伤心。','令人问心无愧。','使人想起往事。','没有遣人问之。','未遣人问之。','派人去看看？','《使人送信。','他派人去。',null]){
   assert.equal(dispatchedActorGuide(s),'',s)
 }
})
