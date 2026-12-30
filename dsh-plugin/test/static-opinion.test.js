import assert from 'node:assert/strict'
import test from 'node:test'
import {staticRelationshipEvents} from '../src/story-utterances.mjs'
const names=[{name:'陈老师'},{name:'小罗'}]
const check=(line,body=line)=>staticRelationshipEvents({events:[line],character_bios:names,body})
test('长期或程度副词修饰的并列态度是背景，原样留在正文',()=>{
 for(const line of ['陈老师很赏识、看重小罗。','陈老师一向很赏识并且器重他。','陈老师素来看重且信任小罗。','陈老师十分敬重小罗。','陈老师一直都很器重她。']){
   assert.match(check(line)[0],/关系背景/u,line)
   assert.deepEqual(check(line,'小罗说：「'+line+'」'),[])
 }
})
test('有可见动作、时点变化、否定或人物未核对时不建议撤掉事件',()=>{
 for(const line of ['陈老师很赏识小罗，亲手递上聘书。','陈老师很赏识、提拔小罗。','陈老师才开始看重小罗。','陈老师一向不信任小罗。','陈老师很看重小罗的选择。','陈老师忽然很看重小罗。','他很赏识小罗。','陈老师很赏识小昭。','陈老师很信任小罗吗？'])
   assert.deepEqual(check(line),[],line)
})
