import test from 'node:test'
import assert from 'node:assert/strict'
import {proseActionErrors} from '../src/story-utterances.mjs'
const source='县令之女嫁赵氏。尝为舅求官，候父下朝而问。归告其夫曰：「舅得官矣。」'
const check=(body,bio={},seed=source)=>proseActionErrors(seed,{body,character_bios:[bio]})
test('婚后叙事中的舅无明示家系时，不把母系或夫家推断写成亲属事实',()=>{
 for(const term of ['舅舅','舅父','母亲的弟弟','公公','丈夫的父亲']){
  const issues=check('她为'+term+'求官。',{relationships:'她帮'+term+'求官。'})
  assert.equal(issues.length,2)
  assert.match(issues[0],/^body .*舅.*保留原称/u)
  assert.match(issues[1],/^character_bios\[0\]\.relationships/u)
 }
 assert.deepEqual(check('她替舅求官。回去告诉丈夫：「舅得官矣。」',{background:'替舅求官。'}),[])
})
test('同查小传姓名与行为，姑的古称不机械替换为父系姑姑或婆婆',()=>{
 const seed='其女嫁魏氏。一日，姑有疾，女告其夫。'
 for(const name of ['姑姑','婆婆','姑母']){
  const issues=check('姑生病了。',{name,behavior:name+'在家养病。'},seed)
  assert.deepEqual(issues.map(i=>i.split(' ')[0]),['character_bios[0].name','character_bios[0].behavior'])
 }
})
test('已有明确家系、现代亲称、仅在引语出现、无婚姻背景时不强制改称',()=>{
 for(const seed of ['他去拜访舅父。','她嫁到邻村。后告丈夫舅舅来了。','其女嫁李氏。其舅即母之弟，后告其夫。','其女嫁李氏，告其夫曰：「舅来矣。」','其女嫁李氏，其姑且留宿，后告其夫。','其女嫁李氏，见姑娘，后告其夫。'])
  assert.deepEqual(check('舅舅和姑姑都来了。',{},seed),[],seed)
})
