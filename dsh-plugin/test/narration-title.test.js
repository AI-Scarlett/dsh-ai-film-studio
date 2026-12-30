import {test} from 'node:test'
import assert from 'node:assert/strict'
import {sameNarration} from '../src/story-utterances.mjs'
test('保留完整书名，不忽略书名外的叙述',()=>{
 const seed='他走到院门外，见来人捧着一本《春秋》。后来两人各自离开。'
 assert.ok(sameNarration(seed,seed.replace('后来','\n后来')))
 assert.equal(sameNarration(seed,seed.replace('春秋','春天')),false)
 for(const s of ['《一二三四五六七八九十十一十二》','他读《一二三四五六七八九十十一十二》','「他问：《一二三四五六七八九十十一十二》可在？」',seed.replace('》','')])
   assert.equal(sameNarration(s,'\n'+s),false)
})
