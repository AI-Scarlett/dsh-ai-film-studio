import test from 'node:test'
import assert from 'node:assert/strict'
import {proseActionErrors} from '../src/story-utterances.mjs'
const seed='吊客至，多说先公寮旧。颋常以说，父之执友，事之甚谨。'
const clause='吊客到来，多谈及张说先父的旧僚旧友。'
const check=(s,events=['他展读诗作。'],source=seed)=>proseActionErrors(source,{
 body:s+'他展读诗作。',events,character_bios:[{name:'张说'},{name:'吊客',behavior:s}]})
test('谈话内容增添具体亲属归属，正文与小传都退回，事件仍须覆盖谈话',()=>{
 const issues=check(clause)
 for(const path of ['body','character_bios[1].behavior','events'])assert.ok(issues.some(row=>row.startsWith(path+' ')))
})
test('保留先公原称和来客谈论活动，整段摘录或独立摘录均可',()=>{
 for(const line of ['吊客到来，多谈起先公的旧友。','来客多说先公寮旧。','吊客都在议论先公从前的同僚。']){
  assert.deepEqual(check(line,[line]),[])
  assert.deepEqual(check(line,[line+'他展读诗作。']),[])
  assert.match(check(line)[0],/^events /u)
 }
})
test('原注明言、引语和未提到来客的另一段不触发亲属猜测检查',()=>{
 assert.deepEqual(check(clause,[clause],seed+'注：张说先父的旧僚旧友。'),[])
 assert.deepEqual(check('有人说：「吊客谈及张说先父的旧僚。」'),[])
 assert.deepEqual(check('后来他另说起张说先父的遗物。'),[])
})
test('同名角色一句内的父辈执友关系不能前后对调',()=>{
 const source='苏颋读诗。张说与瑰善。颋常以说，父之执友，事之甚谨。'
 const checkBio=text=>proseActionErrors(source,{body:'苏颋把张说视为父亲的执友。',character_bios:[{name:'张说'},{name:'苏颋',background:text}]})
 assert.match(checkBio('苏颋是张说父亲的执友。')[0],/执友/u)
 assert.deepEqual(checkBio('张说是苏颋父亲的执友。'),[])
})
