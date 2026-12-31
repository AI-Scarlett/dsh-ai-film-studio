import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewStage} from '../src/stage-review.mjs'
import {proseActionErrors,inscriptionCues,writtenVerseErrors} from '../src/story-utterances.mjs'
const check=(s,body,events=[body])=>proseActionErrors(s,{body,events,character_bios:[]})
test('赴市仅为往集市，旁白不能据此新增进城路线',()=>{
 assert.match(check('有客赴市，负薪而归。','客人进城后背柴回家。').join(),/赴市.*进城/u)
 for(const [source,body] of [['有客赴市，归来。','客人去集市后回家。'],['有客入城赴市，归来。','客进城后回来了。'],['有客赴市，归来。','客没有进城，只去赶集。'],['有客赴市，归来。','他说：「客进城了。」'],['客赴市集，归来。','客进城后回来了。']])
  assert.doesNotMatch(check(source,body).join(),/赴市/u)
})
test('收束判断没有单独现场，保留原文和已发生的事件',()=>{
 const s='甲病卒。俱如乙之言也。',end='乙先前所言，果然都应验了。'
 assert.match(check(s,'甲死去。'+end,['甲死去。',end]).join(),/收束判断.*现场/u)
 for(const [src,body,events] of [[s,'甲死去。'+end,['甲死去。'+end]],[s,'甲说：「'+end+'」',[end]],['甲病卒。',end,[end]],[s,'甲跑来大喊，果然都应验了。',['甲跑来大喊，果然都应验了。']]])
   assert.doesNotMatch(check(src,body,events).join(),/收束判断/u)
})
test('明确题其上云保留画内文字，朗读、含混来源或重复引文不强分',()=>{
 const q='此路向西。'
 const cues=inscriptionCues('客曰：「好。」行人题其上云：「'+q+'」')
 assert.deepEqual(cues,[{turn:2,text:q}])
 assert.equal(writtenVerseErrors(cues,'题道：「'+q+'」','题字').length,1)
 assert.deepEqual(writtenVerseErrors(cues,'题道：〈'+q+'〉','题字'),[])
 for(const seed of ['答题云：「此路向西。」','题其上云：「此路向西。」又读之。','题其上云：「此路向西。」又曰：「此路向西。」','他说：「题其上云：『此路向西。』」','朗读题其上云：「此路向西。」','题其上云：「此路向西。'])
   assert.deepEqual(inscriptionCues(seed),[])
})
test('混合意见删项复查按旧稿定位，保留其余问题和现行稿件',async()=>{
 const events=['只写偏好。','阿勇进门。','阿兰转身。'],draft={events,body:events.join('')}
 let calls=0
 await assert.rejects(reviewStage({stage:'story_preview',storyEvents:true,proseRecheck:true,repairLimit:4,verifyLastRepair:true,
  selection:{provider:'offline',model:'fixture'},draft,allowPatch:()=>true,validate:()=>[],bridge:{stageReview:true,completeJson:async r=>{
   if(!calls++)return {decision:'repair',issues:['events[0]是静态介绍，应移除。','另核实阿兰动机。'],patches:[{path:['events'],basis:'source',value:events.slice(1)}]}
   const p=JSON.parse(r.prompt)
   assert.deepEqual(p.draft.events,events.slice(1))
   assert.match(p.feedback.join(),/上版.*已移除.*只写偏好。.*阿勇进门。/u)
   assert.match(p.feedback.join(),/另核实阿兰动机/u)
   throw Error('stop')
  }}}),/^Error: stop$/u)
})
test('下一次混交仍引用被移除的旧编号时，复核保留对应关系，重排后不沿用',async()=>{
 for(const reverse of [false,true]){
  let calls=0
  const events=['客人素来喜欢画。','客人拜访画师。','画师捧起卷轴。']
  const draft={body:events.join(''),events}
  await assert.rejects(reviewStage({stage:'story_preview',storyEvents:true,proseRecheck:true,repairLimit:4,verifyLastRepair:true,
    selection:{provider:'offline',model:'fixture'},draft,allowPatch:()=>true,validate:()=>[],bridge:{stageReview:true,completeJson:async r=>{
     const p=JSON.parse(r.prompt)
     const issues=['events[0]是喜好介绍。','核对正文其他段。']
     if(!calls++)return {decision:'repair',issues,patches:[{path:['events'],value:events.slice(1),basis:'source'}]}
     if(calls===2)return {decision:'repair',issues,patches:[{path:['events'],value:reverse?events.slice(1).reverse():[events[1],'画师捧起卷轴'],basis:'source'}]}
     assert.equal(p.feedback.join().includes('客人素来喜欢画。'),!reverse)
     throw Error('stop')
    }}}),/^Error: stop$/u)
 }
})
test('独立榜文不当对白，保留引文编号，读榜和人名不强制静音',()=>{
 const q='每日只取三人。'
 for(const notice of ['榜云','榜文曰','告示上写道','榜上書曰']){
  const cues=inscriptionCues('众人问：「几人？」'+notice+'：「'+q+'」')
  assert.deepEqual(cues,[{turn:2,text:q}])
  assert.equal(writtenVerseErrors(cues,'榜云：「'+q+'」','题字').length,1)
  assert.deepEqual(writtenVerseErrors(cues,'榜文写着：〈'+q+'〉','题字'),[])
 }
 for(const name of ['李榜云','宣读榜文曰','未出榜云','张榜者曰','读榜云','拟榜云'])
  assert.deepEqual(inscriptionCues(name+'：「'+q+'」'),[])
 assert.deepEqual(inscriptionCues('榜云：「'+q+'」吏朗读之。'),[])
})
