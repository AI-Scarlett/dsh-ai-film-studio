import test from 'node:test'
import assert from 'node:assert/strict'
import {proseActionReview as review} from '../src/story-utterances.mjs'
const original='主事遣书童往驿站，告知掌柜。'
const first='他派书童往驿站。',second='书童往驿站，告知掌柜。'
const check=(a,b,source=original)=>review(source,{body:a+b,events:[a,b]})
test('同一人同一目的地先出现在指令再出现在行动，复核不能凭词组重复计作两次到达',()=>{
 const s=check(first,second)
 assert.match(s,/events\[0\].*events\[1\].*命令内容.*两次抵达/u)
 assert.ok(!s.includes('书童') && !s.includes('驿站'))
})
test('不同目的地、行动者、否定、引语、重复片段和不明来源不提示重复到达',()=>{
 for(const b of [second.replace('驿站','码头'),second.replace('书童','仆人'),'书童未往驿站，告知掌柜。','他喊：「'+second+'」',second+second,'书童往驿站，没告知掌柜。'])
  assert.doesNotMatch(check(first,b),/命令内容/u)
 for(const a of ['他没有派书童往驿站。','他准备派书童往驿站。','他说：「'+first+'」'])
  assert.doesNotMatch(check(a,second),/命令内容/u)
 assert.doesNotMatch(check(first,second,'主事遣仆人往驿站，告知掌柜。'),/命令内容/u)
})
