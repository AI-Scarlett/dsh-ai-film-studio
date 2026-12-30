import test from 'node:test'
import assert from 'node:assert/strict'
import {proseActionErrors} from '../src/story-utterances.mjs'
const source='苏颋方当大用，而张说与瑰善。吊客至，多说先公寮旧。颋常以说，父之执友，事之甚谨。'
const check=(body,s=source,bios=[])=>proseActionErrors(s,{body,character_bios:bios})
test('古文中父辈交好者不可被近处另一个名字或代词取代，谈及的人不等于谈话者',()=>{
 const errors=check('苏颋正将受到重用，张说与他交好。吊客接连到来，多是张说先父的旧僚旧友。')
 assert.equal(errors.length,2)
 assert.match(errors[0],/张说与瑰善/u)
 assert.match(errors[1],/谈论/u)
})
test('保留原称和谈论行为，补全姓氏与保留原句均可',()=>{
 for(const body of ['苏颋将受重用，张说与苏瑰交好。吊客大多谈起先公的旧僚。',source,'张说和瑰相交甚好，吊客中多有人说起先公旧僚。'])
  assert.deepEqual(check(body),[])
})
test('对照小传的交友对象和吊客身份，原文明确另有关系时不误报',()=>{
 const errors=check('张说和瑰交好。吊客谈起先公的故交。',source,[{name:'张说',background:'与苏颋交好。'},{name:'吊客',behavior:'多是先父的旧僚旧友。'}])
 assert.deepEqual(errors.map(e=>e.split(' ')[0]),['character_bios[0].background','character_bios[1].behavior'])
 assert.deepEqual(check('张说与苏颋交好。吊客多是先公旧僚。',source+'张说与苏颋善。吊客皆先公寮旧。'),[])
})
test('没有父辈线索、原文引用和宾客身份另有依据时不改写',()=>{
 for(const [s,b] of [['他与人为善。','他和他交好。'],['客曰：「张说与瑰善。吊客至，多说先公寮旧。」','吊客多是先父的旧僚。'],[source,'张说与瑰交好。有人说：「吊客多是先父的旧僚。」'],['宾客皆为先公旧僚。','宾客多是先公旧僚。']])
  assert.deepEqual(check(b,s),[])
})

test('先行词明确的代词和谈论话题都不认作身份替换',()=>{
 assert.deepEqual(check('苏瑰来访，张说与他交好。吊客多是说起先公旧僚。'),[])
 assert.deepEqual(check('张说与瑰交好，吊客多是谈论先公旧僚。'),[])
})
