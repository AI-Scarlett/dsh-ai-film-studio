import test from 'node:test'
import assert from 'node:assert/strict'
import * as lib from '../src/story-utterances.mjs'
const source='母丧，亲戚为举哀。'
const body='母亲去世，亲戚们为他举哀。'
const cast=[{name:'阿陈'}]
test('丧事原文与正文都明示集体行动时，在建档前核对群体小传',()=>{
 assert.match(lib.groupCastGuide(source),/群体称谓核对：亲戚.*独立行动/u)
 assert.match(lib.mourningGroupErrors(source,body,cast)[0],/character_bios.*亲戚/u)
 for(const name of ['亲戚们','陈家亲戚','亲属','众亲友'])assert.deepEqual(lib.mourningGroupErrors(source,body,[...cast,{name}]),[])
})
test('不从话中、否定、仅提及或假设登记群体',()=>{
 for(const line of ['亲戚不曾举哀。','若亲戚为他举哀。','亲戚听说了这件事。','他说：「亲戚为举哀。」','亲戚们打算为他举哀。','亲戚为他举哀吗？']){
  assert.doesNotMatch(lib.groupCastGuide(line),/群体称谓核对：亲戚/u)
  assert.deepEqual(lib.mourningGroupErrors(line,body,cast),[])
  assert.deepEqual(lib.mourningGroupErrors(source,line,cast),[])
 }
})
