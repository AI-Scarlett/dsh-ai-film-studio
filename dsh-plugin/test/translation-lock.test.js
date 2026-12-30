import assert from 'node:assert/strict'
import test from 'node:test'
import {translationLockError as error} from '../src/production/crew-preview.mjs'
test('precise age in Chinese words can be translated in words without adding numeric locks',()=>{
 const before='Reference 1. Lens: 50mm（全画幅等效）; Height: 约1.5米. "晚安。" Tone & Style: 五十岁。'
 const t='Reference 1. Lens: 50mm (full frame); Height: approx. 1.5 m. "晚安。" Tone & Style: fifty years old.'
 assert.equal(error(before,t),'')
 for(const age of ['50 years old','50-year-old']){
   assert.match(error(before,t.replace('fifty years old',age)),/第5个锁定项原文为无，译文为50.*英文数词/)
 }
 for(const pair of [['50mm','35mm'],['1.5','1.6'],['Reference 1','Reference 2'],['晚安','回家'],['1.5','']]){
   const msg=error(before,t.replace(...pair))
   assert.ok(msg)
   assert.doesNotMatch(msg,/英文数词|晚安|回家/)
 }
})
test('original numeric age stays locked, extra and removed values still fail',()=>{
 assert.equal(error('50岁','50 years old'),'')
 assert.match(error('50岁','51 years old'),/原文为50，译文为51$/)
 assert.match(error('50岁','fifty years old'),/译文为无/)
 assert.equal(error('没有数值','no numbers'),'')
})
