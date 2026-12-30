import test from 'node:test'
import assert from 'node:assert/strict'
import {parseSource} from '../src/production/source.mjs'
test('重复的轻声说不生成演员，前置称谓必须有跨行依据',()=>{
 const d=parseSource('1 0-8许师傅望着窗外，轻声说“下雪了。”\n2 8-16许师傅仍站在原位，轻声说“天冷。”')
 assert.deepEqual(d.dialogues.map(d=>[d.speaker,d.line,d.text]),[['许师傅',1,'下雪了。'],['许师傅',2,'天冷。']])
 assert.equal(d.characters.length,1)
 assert.equal(d.characters[0].name,'许师傅')
})
test('重复的声音说明不指向假角色，明确后置主语覆盖前面的动作主体',()=>{
 const a=parseSource('1 0-4轻声说“雪。”\n2 4-8轻声说“好。”')
 assert.ok(!a.characters.some(c=>c.name==='轻声'))
 const b=parseSource('1 0-8小雨看着阿文，阿文低声说“冷吗？”\n2 8-16小雨轻声说“不冷。”阿文点头。')
 assert.deepEqual(b.dialogues.map(d=>d.speaker),['阿文','小雨'])
})
