import test from 'node:test'
import assert from 'node:assert/strict'
import {proseActionReview as review} from '../src/story-utterances.mjs'

const source='公令书童往驿站，告知掌柜。选以为婿。后迎内子。'
const first='他令书童往驿站，',second='告知掌柜。'
const check=(events,body=events.join(''))=>review(source,{events,body,character_bios:[]})
test('拆分后相邻两条仍核对下令与异地行动，不能因为省主语就反向要求合并',()=>{
 const msg=check([first,second,'客人迎接内子。'])
 assert.match(msg,/events\[0\].*events\[1\].*省略主语.*合并/u)
 assert.match(msg,/婚后称谓/u)
 assert.match(check([first+second]),/主语.*同步/u)
})
test('相邻数组仍须逐字相接，排除他人转述、否定、计划和跨句巧合',()=>{
 for(const next of ['没有告知掌柜。','打算告知掌柜。','客人告知掌柜。','他说：「告知掌柜。」','未能告知掌柜。'])
  assert.doesNotMatch(check([first,next]),/相邻摘录/u)
 assert.doesNotMatch(check([first,second],first+'到了翌日，'+second),/相邻摘录/u)
 assert.doesNotMatch(check([first.replace('，','。'),second]),/相邻摘录/u)
})
