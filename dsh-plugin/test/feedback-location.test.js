import test from 'node:test'
import assert from 'node:assert/strict'
import {refreshBiographyFeedback} from '../src/source-obligations.mjs'
const note='信使小传的 behavior 写成“以送信这一行动出现”，应改成具体动作。另核对收件者。'
function check(fields={},extra=[],feedback=note){
 const character_bios=[{name:'信使',portrait:'以送信这一行动出现。',behavior:'送信。',...fields},...extra]
 const next=structuredClone(character_bios)
 next[0].behavior='送信至驿站。'
 return refreshBiographyFeedback([feedback],{character_bios},{character_bios:next},[{path:['character_bios',0,'behavior'],value:next[0].behavior}])[0]
}
test('重复退回的引文在同人另一栏，明确定位且保留独立意见',()=>{
 const out=check()
 assert.ok(out.includes('character_bios[0].portrait'))
 assert.ok(out.includes('character_bios[0].behavior'))
 assert.ok(out.includes('另核对收件者。'))
 assert.ok(!out.includes('以送信这一行动出现'))
})
test('多人、多栏、原值确有其文或意见涉及多栏时不推断',()=>{
 assert.equal(check({inner:'以送信这一行动出现。'}),note)
 assert.equal(check({},[{name:'信使',behavior:'不同的人'}]),note)
 assert.equal(check({},[{name:'乙',portrait:'以送信这一行动出现。'}]),note)
 assert.equal(check({behavior:'以送信这一行动出现。'}),note)
 assert.equal(check({},[],note+'另查 portrait。'),note+'另查 portrait。')
})
