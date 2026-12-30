import test from 'node:test'
import assert from 'node:assert/strict'
import {proseActionErrors} from '../src/story-utterances.mjs'

const check=(source,body)=>proseActionErrors(source,{body,events:[body],character_bios:[]}).filter(e=>e.includes('自述本领'))
test('把自述本领的间接叙述改成逐字台词时定位新增句，不删除原有发言',()=>{
 const seed='主人问：「有何本领？」客自言能画。主人答：「好。」'
 assert.match(check(seed,'主人问：「有何本领？」客自言：「能画。」主人答：「好。」')[0],/第2处.*间接叙述/u)
 assert.equal(check('客自云善书。','客自称：“善书。”').length,1)
})
test('已有直接引语、嵌套、原句失配或无逐句对应时不自动断言',()=>{
 for(const [seed,text] of [
   ['客自言：「能画。」','客自言：「能画。」'],['客自言能画。','客自言能画。'],
   ['客自言能画。','有人说：「能画。」'],['客自言能画。','客自言：「能画龙。」'],
   ['客自言能画。','客自言：「能画。」主人说：「好。」'],
   ['她说：「客自言能画。」','客自言：「能画。」'],['客自言：能画。','客自言：「能画。」'],
   ['客自言能画。','客写下〈能画〉。'],['客自言能画。','客自言：「能画。']])
   assert.deepEqual(check(seed,text),[])
})
