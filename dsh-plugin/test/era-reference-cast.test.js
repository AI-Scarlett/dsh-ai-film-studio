import test from 'node:test'
import assert from 'node:assert/strict'
import {eraReferenceErrors} from '../src/era-reference-cast.mjs'

const quote='梁主初霸一方时，曾有天降毛发、地震之事。'
const original='梁主命使者出行。梁主初霸一方，天雨毛，地震者耳。'
function sample(){
 return {world_and_assets:{characters:[{name:'梁主',character_id:'C1'},{name:'使者',character_id:'C2'}]},
  visual_events:[{source_quote:'梁主命使者出行。',required_characters:['C1','C2']},
   {source_quote:quote,required_characters:['C1'],required_actions:['交代梁主初霸一方时发生的异象'],speech:[]}]}
}
test('概述只以君主纪时，两处文字相互印证后只退该事件人物表',()=>{
 const b=sample(),before=structuredClone(b)
 const problems=eraReferenceErrors(original,b)
 assert.deepEqual(b,before)
 assert.equal(problems.length,1)
 assert.equal(problems[0].field,'visual_events.1.required_characters')
 assert.match(problems[0].message,/C1.*时间.*在场/u)
 b.visual_events[1].required_characters=[]
 assert.deepEqual(eraReferenceErrors(original,b),[])
})
test('朝代概述保留另一人物，来源缺失、引语、亲历或发言不据此退回',()=>{
 const b=sample(),e=b.visual_events[1]
 e.required_characters.push('C2')
 assert.equal(eraReferenceErrors(original,b).length,1)
 for(const body of ['梁主命人记下地震。','年长者说：「梁主初霸一方，地震。」','梁主初霸一方，亲见地震。']){
   assert.deepEqual(eraReferenceErrors(body,b),[])
 }
 for(const line of ['梁主初霸一方时，亲自视察灾情。','梁主初霸一方时，曾有地震，遂命赈灾。','梁主命人出行。','「梁主初霸一方时，曾有地震。」']){
   e.source_quote=line
   assert.deepEqual(eraReferenceErrors(original,b),[])
 }
 e.source_quote=quote
 e.speech=[{speaker:'梁主',text:'不可。'}]
 assert.deepEqual(eraReferenceErrors(original,b),[])
})
test('在位期间的灾异纪时也查，不给缺失人物表或未登记身份造编号',()=>{
 const b=sample(),e=b.visual_events[1]
 e.source_quote='梁主在位期间，曾有大旱。'
 assert.equal(eraReferenceErrors('梁主在位时，大旱。',b).length,1)
 assert.deepEqual(eraReferenceErrors(original,{}),[])
 e.required_characters=['C2']
 assert.deepEqual(eraReferenceErrors('梁主在位时，大旱。',b),[])
})
