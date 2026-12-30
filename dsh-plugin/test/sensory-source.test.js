import test from 'node:test'
import assert from 'node:assert/strict'
import {proseActionErrors} from '../src/story-utterances.mjs'
const seed='后与众人会，闻客有异香之气，一著衣，则历月不歇。'
const check=(body,s=seed,bio={})=>proseActionErrors(s,{body,character_bios:[bio]})
test('在场闻到的香气不能无据改成转述，历月不扩写为数月',()=>{
 const issues=check('众人相聚时，他听说客人身上有一种奇异香气，沾在衣服上，数月不散。')
 assert.equal(issues.length,2)
 assert.match(issues[0],/^body .*气味.*传闻/u)
 assert.match(issues[1],/^body .*历月.*数月/u)
 assert.deepEqual(check('他闻到客人身上的异香，一沾衣服便历月不散。'),[])
})
test('同一稿里的传话与嗅觉不混淆，非气味、原文转述、引语和另一个时间段不触发',()=>{
 for(const [body,s] of [
  ['他听说了此事。相会时，闻到客人身上的异香。数月后两人重逢。',seed],
  ['他听说客人身上有香气。','闻人言客身有异香。'],
  ['众人听说客身有香气。','据说客身有异香。'],
  ['她听说客人身上有异香。','她说：「闻客有异香之气。」'],
  ['他听说香料的来历，闻到客人身上的香气。',seed],
  ['客人身上的香气，数月不散。','客身有异香，数月不散。'],
  ['他听说了客人来访。战事持续数月不歇。衣上香气，历月不歇。',seed],
  ['她说：「听说客人身上有异香。」',seed]
 ])assert.deepEqual(check(body,s),[],body)
})
test('小传保留嗅觉和叙述来源，气味之外另有传闻仍可保留',()=>{
 const issues=check('他闻到了气味。',seed,{behavior:'听说客人有异香。',inner:'听说客人来了。'})
 assert.equal(issues.length,1)
 assert.match(issues[0],/^character_bios\[0\]\.behavior /u)
})
