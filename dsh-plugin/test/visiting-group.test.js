import {test} from 'node:test'
import assert from 'node:assert/strict'
import {groupCastGuide} from '../src/story-utterances.mjs'

test('结伴去访时提示核实共同到场者，合称不自动扩为额外人物',()=>{
 for(const [phrase,who] of [['壤等率集同年诣瑶起居。','同年'],['与诸生诣园，观植蔬。','诸生'],['小夏携同窗一同前往书院。','同窗'],['老师带领同学们去博物馆。','同学们']]){
   const guide=groupCastGuide(phrase)
   assert.ok(guide.includes(who),phrase)
   assert.match(guide,/已有角色的合称不重复建角/u)
   assert.match(guide,/核实.*同行/u)
 }
})
test('时间词同年、未成行、提议及书中行程不证明实际参与',()=>{
 for(const phrase of ['同年赴京。','同年首冠于壤。','他未与同窗前往书院。','若与诸生诣园，便可相会。','他想与诸生诣园。','他打算带领同学们去郊游。','她与同窗一同去过吗？','他说：「与诸生诣园。」','纸上写〈与诸生诣园〉。','他提到同窗去京城。','她与同事去向不明。','老师带领同学们去年的演出很精彩。']){
  assert.equal(groupCastGuide(phrase),'',phrase)
 }
})

import {proseActionErrors} from '../src/story-utterances.mjs'
test('把消歧说明照搬进旁白应退回，原稿已有文字、对白和题字不误伤',()=>{
 const check=(body,source='林生拜访同窗。')=>proseActionErrors(source,{body,events:[]},body)
 assert.match(check('他去访旧友，人物关系与“林生”所指保留原文歧义。')[0],/编校说明/u)
 for(const x of ['他说：「这里保留原文歧义。」','纸上写〈保留原文歧义〉。','他拿起了手稿，仍未理解原文歧义。','她决定保留原文歧义。'])assert.deepEqual(check(x),[])
 assert.deepEqual(check('人物关系保留原文歧义。','人物关系保留原文歧义。'),[])
})
