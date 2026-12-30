import test from 'node:test'
import assert from 'node:assert/strict'
import {proseActionErrors} from '../src/story-utterances.mjs'
function review(lead,next,source=lead+next,first=lead){
 const draft={body:lead+next,events:[first,next]}
 const before=structuredClone(draft)
 const errors=proseActionErrors(source,draft)
 assert.deepEqual(draft,before)
 return errors
}
test('亲属背景独列为动作须退回摘录，保留原文、正文和人物关系',()=>{
 for(const [lead,next,source] of [
  ['陈公，其女嫁入周氏。','一次，她向父亲询问。','陈公，其女嫁周氏。尝问父。'],
  ['王员外，其女嫁赵氏。','其女尝访父。'],
  ['李公，他的女儿嫁给林家。','有一天，女儿回家。','李公，其女嫁林家。一日，归家。']
 ]){
  const issues=review(lead,next,source)
  assert.equal(issues.length,1)
  assert.match(issues[0],/^events\[0\].*背景.*保留正文/u)
 }
})
test('姓名籍贯和世系仍需保留，却不能只凭身份另演一镜',()=>{
 for(const lead of ['张三是吴郡人，本名张明。','李彦字正初，县令李青之子。']){
  const [err]=review(lead,'后来他奉诏入京。',undefined,lead.slice(0,-1))
  assert.match(err,/^events\[0\].*背景/u)
 }
})
test('婚嫁为实际剧情、同条已有动作、缺乏依据和引语均不臆断为背景',()=>{
 const lead='陈公，其女嫁入周氏。',next='一日，她回到家。'
 for(const [a,b,s,c] of [
  [lead,'迎亲队伍已经到了。'],[lead,'一日，父亲备好彩礼，随即迎亲。'],
  ['次日，其女嫁入周氏。',next],['陈公离世，其女嫁入周氏。',next],
  [lead,next,'她写下：「陈公，其女嫁周氏。一日，她回家。」'],
  [lead,next,'陈公，其女嫁林氏。尝回家。'],[lead,next,undefined,lead+next],
  ['陈公，其女嫁入周氏，当天回门。',next],['王青是吴郡人，本名王明，拿起信纸。',next]
 ])assert.deepEqual(review(a,b,s,c),[],a+b)
})
