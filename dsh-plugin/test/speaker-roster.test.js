import assert from 'node:assert/strict'
import {test} from 'node:test'
import * as evidence from '../src/story-utterances.mjs'

const original='守将入城。近臣曰：「天晚了。」街衢卖花者云：「还早。」'
const one=[{name:'守将'}]
const issues=(cast=one,s=original,body=s)=>evidence.speakerRosterErrors(s,body,cast)
test('两个独立发言称谓在原稿和正文逐字对应，独角小传先退回核查',()=>{
 const result=issues()
 assert.equal(result.length,1)
 assert.match(result[0],/character_bios.*第1.*近臣.*第2.*街衢卖花者.*同人.*无言/u)
 assert.deepEqual(issues([...one,{name:'近臣'},{name:'卖花者'}]),[])
 assert.deepEqual(issues([{name:'守将（近臣）'}]),[])
})
test('简称、职业别名、同一发言人、题字、转述、对白内引语与不一致引文不推定新增角色',()=>{
 for(const s of [
   '书曰：「天晚了。」使者曰：「还早。」',
   '父老叹息曰：「天晚了。」老父笑道：「还早。」',
   '卖花者曰：「天晚了。」街衢卖花者云：「还早。」',
   '近臣曰：「天晚了。」近臣曰：「还早。」',
   '近臣曰：「还早。」街衢卖花者云：「还早。」',
   '守将曰：「近臣曰：『天晚了。』街衢卖花者云：『还早。』」',
   '牌上写着〈近臣曰：「天晚了。」街衢卖花者云：「还早。」〉',
   '近臣曰：「天晚了。」街衢卖花者云：「还早。'
 ])assert.deepEqual(issues(one,s),[],s)
 for(const body of [original.replace('还早','尚早'),original.replace('近臣','小张'),original.replace('街衢卖花者','他')])
  assert.deepEqual(issues(one,original,body),[])
})
