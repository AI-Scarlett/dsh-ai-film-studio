import assert from 'node:assert/strict'
import test from 'node:test'
import {proseActionErrors} from '../src/story-utterances.mjs'
const source='兖州有民家妇姓贺氏，里人谓之织女。父母以农为业。其夫出外。'
const lead='兖州有一户人家，妇人姓贺，乡里称她为织女。'
const detail='她的父母以农为业。'
const action='丈夫便外出贩卖。'
function check(opening,tail=detail+action,original=source){
 return proseActionErrors(original,{body:opening+tail,events:[opening,action]}).filter(x=>x.includes('称谓'))
}
test('开篇只有姓氏称谓，下一事件漏掉中间的职业背景时，保留正文并联查事件边界',()=>{
 assert.equal(check(lead).length,1)
 assert.equal(check('城里有户人家，男子姓沈，邻里称他为秀才。','他的父亲以打铁为业。'+action,'父以打铁为业。里人称之为秀才。').length,1)
})
test('已经包含行动、当场命名、没有职业间隔或原文无称谓依据不提示',()=>{
 for(const args of [[lead+detail+action],['众人当场称她为织女。'],[lead,action],[lead,detail+action,'她为农家女。'],[lead,'她的父母以农为业，正下地收麦。'+action]]){
  assert.deepEqual(check(...args),[])
 }
})
