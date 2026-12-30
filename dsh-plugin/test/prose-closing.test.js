import test from 'node:test'
import assert from 'node:assert/strict'
import {proseActionErrors} from '../src/story-utterances.mjs'
const prefix='她来询问。\n他没有回答。\n她回到家中。\n她告诉家人：'
const check=(quote,last,extra='',source,head=prefix)=>{
 const dialogue='「'+quote+'」'
 const original=source??('她问，父不答。归告其家曰：'+dialogue+extra)
 return proseActionErrors(original,{body:head+dialogue+'\n\n'+last})
}
test('原作以一句发言收束，新增第五段把这句改述为消息须联查正文和摘录',()=>{
 for(const [words,last] of [
  ['舅得詹事矣。','父亲没有明言的答复，到了女儿口中，成了舅已得詹事的消息。'],
  ['渡船到了！','这就是渡船到了的消息。'],
  ['船队平安到港。','她转达了船队已经平安到港的消息。']
 ]){
  const issues=check(words,last)
  assert.equal(issues.length,1)
  assert.match(issues[0],/^body .*末段.*原话.*ending.*events/u)
 }
})
test('原作另有结果、独立动作、疑问、否定、非末句与不同信息均不按重复处理',()=>{
 const msg='她转达了船队平安到港的消息。',words='船队平安到港。'
 for(const args of [
  [words,msg,'家人相庆。'],[words,'她把船队平安到港的消息递到船长手中。'],
  [words,'她转达了船队明日出发的消息。'],['船队平安到港吗？',msg],
  [words,'她转达了船队没有平安到港的消息。'],[words,msg,'','家人听说船队平安到港。'],
  [words,msg,'',undefined,'她说：'],[words,'她转达了船队平安到港的消息。随后她把信放下。'],
  ['好。','这就是好的消息。'],[words,'她转达了船队平安到港的消息。','','她转达了船队平安到港的消息。她说：「船队平安到港。」']
 ])assert.deepEqual(check(...args),[],String(args))
})
