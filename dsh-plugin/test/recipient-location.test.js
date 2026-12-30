import test from 'node:test'
import assert from 'node:assert/strict'
import {proseActionErrors} from '../src/story-utterances.mjs'
import {scriptCastGuard} from '../src/production/script-cast.mjs'

const source='其子携雉兔而归，进膳于母，顾揖来客。'
const drift='其子在母亲处进膳，顾揖来客。'
const errors=(seed,body)=>proseActionErrors(seed,{body,character_bios:[]},body)
const guard=scriptCastGuard({original:source,story:'儿子进膳给母亲。',world:{characters:[],core_props:[]},
 events:[{event_id:'E1',source_quote:'儿子进膳给母亲。'},{event_id:'E2',source_quote:'回屋。'}]})
const check=(text,more={},id='E1')=>guard.check(id,{line:8,dialogueIds:[],text,...more})
test('原稿明确给谁，正文改成人物所在处时退回核对',()=>{
 for(const [a,b] of [[source,drift],['奉茶于客。','他在客人那里奉茶。'],['他送药给父亲。','他到父亲那儿送药。']]){
  const items=errors(a,b)
  assert.equal(items.length,1)
  assert.match(items[0],/^body .*接受者.*地点.*事件.*小传/u)
 }
})
test('忠实转写、明确地点、其他动作和多次行为不靠推断裁决',()=>{
 for(const v of ['儿子进膳给母亲。','儿子向母亲进膳。','儿子在母亲处为她进膳。','儿子在母亲处进膳给她。','儿子在母亲处进膳，又进膳于父。','儿子在母亲处读书。','他在母亲处进膳吗？','他没有在母亲处进膳。','甲说：「乙在母亲处进膳。」'])assert.deepEqual(errors(source,v),[],v)
 for(const s of ['进膳于母亲家。','进膳于母处。','进膳于母亲房内。','欲进膳于母。','若进膳于母，便归。','未进膳于母。','进膳于母？','进膳于母，后进膳于父。','他说：「进膳于母。」','题〈进膳于母〉。','进膳于母国。'])assert.deepEqual(errors(s,drift),[],s)
})
test('剧本核对原稿与同一事件，保留角色称谓变化，不把对白当动作',()=>{
 assert.match(check('儿子在卢姨处进膳。'),/E1 第8行.*接受者/u)
 assert.match(check('儿子在母亲处进膳。'),/E1 第8行/u)
 assert.equal(check('儿子向母亲进膳。'),undefined)
 assert.equal(check(drift,{dialogueIds:['D1']}),undefined)
 assert.equal(check(drift,{post:true}),undefined)
 assert.equal(check(drift,{},'E2'),undefined)
})
