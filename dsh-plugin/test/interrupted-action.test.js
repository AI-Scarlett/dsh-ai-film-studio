import test from 'node:test'
import assert from 'node:assert/strict'
import * as facts from '../src/story-utterances.mjs'
const seed='他平素常自乘之。被围将逃。以此马奔而鞴之，马见鞍，辄蹄啮不得近，乃止。'
const check=(body,bio={},source=seed)=>facts.proseActionErrors(source,{body,character_bios:[bio]},body)
const end='马见鞍便踢咬，他无法靠近，只得停下。'
test('受阻前把计划写成已骑马逃走，首稿和返修都定位正文与具体小传字段',()=>{
 const bad='他骑着这匹马奔出，想给马套上鞍具。'
 const errors=check(bad+end,{portrait:'平素常骑；危急时骑马奔出，试图给马套鞍。',choice:'弃下众人，骑马奔出并尝试套鞍。',behavior:'准备骑马奔出。'})
 assert.equal(errors.length,3)
 for(const key of ['body','character_bios[0].portrait','character_bios[0].choice'])assert.ok(errors.some(s=>s.startsWith(key)&&s.includes('受阻')),key)
 assert.equal(check('他想骑马逃走。'+end,{choice:'他骑马逃走了。'}).length,1)
 assert.equal(check('他已经骑上马。'+end).length,1)
})
test('常骑、拟骑、未骑、条件、引语与另一次有据的成功不能判为已逃',()=>{
 for(const body of ['他平时骑马奔出。','他正要骑着这匹马奔出。','他本想骑马逃走。','他试图骑上马。','他准备好马鞍，打算骑马逃走。','他并未骑马逃走。','若能骑马逃走就好。','他喊：「我骑马逃走了。」','他想乘此马奔逃，为它装鞍。','以此马奔而鞴之，马见鞍，辄蹄啮不得近，乃止。'])
  assert.deepEqual(check(body+end),[],body)
 for(const source of [seed+'次日，他骑马奔出。','他说：「'+seed+'」','他将逃，已经骑马奔出城门，途中下马。','他将逃，马见鞍不能近，另换马匹。'])
  assert.deepEqual(check('他骑马奔出。'+end,{},source),[],source)
})
test('意图和紧随的受阻在起草及独审时提醒，成功或仅引语不给提示',()=>{
 for(const source of [seed,'他正要登船，风浪太大，未能成行。','她想进门，却被拦住。'])
  assert.match(facts.interruptedActionGuide(source),/意图.*受阻/u)
 for(const source of ['他登船远去。','他打算去江边。后来如愿以偿。','他喊：「她想进门，却被拦住。」'])
  assert.equal(facts.interruptedActionGuide(source),'')
})
