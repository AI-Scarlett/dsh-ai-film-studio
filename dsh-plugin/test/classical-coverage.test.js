import test from 'node:test'
import assert from 'node:assert/strict'
import {proseActionErrors} from '../src/story-utterances.mjs'
const seed='时宰互相排摈。吊客至，多说先公寮旧。翌日苏颋乃上封，大陈其忠贞。颋以说父之执友，而说重其才器，深加敬慕焉。'
const lines=['执政者排挤他。','吊客来访，多谈起先公的旧僚。','苏颋上奏。','他极力陈说张说忠贞正直。','张说也看重苏颋的才器，深加敬慕。']
const body=lines.join('')
const check=(draft={},source=seed)=>proseActionErrors(source,{body,events:lines,character_bios:[{name:'张说'},{name:'苏颋'}],...draft})
test('只摘录上奏会遗漏阻力、来客谈话及奏疏中的行动依据',()=>{
 const errors=check({events:[lines[2]]})
 assert.equal(errors.length,1)
 for(const term of ['排挤','谈起','陈说'])assert.ok(errors[0].includes(term))
 assert.deepEqual(check({events:[lines.slice(0,2).join(''),lines.slice(2).join('')]}),[])
})
test('正文中的编校插语须移除，但引语、题名、原文确有的说法不处理',()=>{
 assert.ok(check({body:'原文另记他来访。'+body}).some(e=>e.includes('编校')))
 for(const addition of ['「原文另记他来访。」','《原文另记》'])assert.deepEqual(check({body:addition+body}),[])
 assert.deepEqual(check({body:'原文另记他来访。'+body},'原文另记他来访。'+seed),[])
})
test('正文和原文均指出敬慕方向时，人物内心或关系栏反写须单独核查',()=>{
 for(const inner of ['其才器受到苏颋敬慕。','其才器也为苏颋所敬重。']){
  const issues=check({character_bios:[{name:'张说',inner},{name:'苏颋'}]})
  assert.equal(issues.length,1)
  assert.match(issues[0],/character_bios\[0\].inner .*敬慕/u)
 }
})
test('对方才器受到敬慕和双方互相敬重时保留，未断言身份的字样不触发',()=>{
 for(const inner of ['敬慕苏颋的才器。','苏颋的才器受他敬慕。','苏颋敬重他是父亲的执友。'])
  assert.deepEqual(check({character_bios:[{name:'张说',inner},{name:'苏颋'}]}),[])
 assert.deepEqual(check({character_bios:[{name:'张说',inner:'其才器受到苏颋敬慕。'},{name:'苏颋'}]},seed+'二人互相敬慕。'),[])
})
