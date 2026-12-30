import test from 'node:test'
import assert from 'node:assert/strict'
import {proseActionErrors} from '../src/story-utterances.mjs'
const seed='使者携银两上路，途中遇盗。数日获贼。'
const check=(text,src=seed)=>proseActionErrors(src,{body:text,events:[text],character_bios:[]}).filter(e=>e.includes('财物'))
test('遭遇盗贼不自动推定财物损失，同步提示所有涉及字段',()=>{
 const body='使者途中遇盗，银两被劫。'
 const issues=proseActionErrors(seed,{body,events:[body],character_bios:[{name:'官吏',background:'经办银两被盗一案。'},{name:'使者',choice:'银两遭抢后报案。'}]})
 assert.equal(issues.length,1)
 for(const s of ['body','events[0]','character_bios[0].background','character_bios[1].choice'])assert.ok(issues[0].includes(s))
 assert.equal(check('货物被抢走。','船运货物，途中遇贼。').length,1)
})
test('保留未定结果、明确损失、引语和无关对象',()=>{
 for(const text of ['未说明银两被劫。','银两被劫与否不明。','不知银两是否被抢。','「银两被盗。」','银两被盗？','有人猜测银两被劫。','银两未被劫走。','货物被盗。','只说他遇盗，后来获贼。'])
  assert.deepEqual(check(text),[],text)
 for(const src of ['使者途中遇盗，银两被盗。','银两遇盗，为贼所夺。','使者携银两，遇盗，尽失之。','使者携银两，遭盗，银两尽被劫去。'])
  assert.deepEqual(check('银两被盗。',src),[])
})
