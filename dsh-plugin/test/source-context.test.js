import test from 'node:test'
import assert from 'node:assert/strict'
import {proseActionErrors} from '../src/story-utterances.mjs'
const issue=(seed,body)=>proseActionErrors(seed,{body,events:[body],character_bios:[]})
const note='苏颋方当大用，而张说与瑰善。吊客至，多说先公寮旧。颋常以说，父之执友，事之甚谨。'
test('识别同句转折及分号后其中的明确来客身份，保留真实人物关系',()=>{
 const errors=issue(note,'苏颋正将受到重用，张说又与苏颋交好。天色将暮，吊客上门；其中多是苏颋先父的旧日僚友。')
 assert.ok(errors.some(s=>s.includes('交好对象')))
 assert.ok(errors.some(s=>s.includes('谈论的对象')))
 for(const text of ['张说又与瑰交好。吊客上门；其中多人谈起先公的旧日僚友。','吊客上门；家人迎接。门外另有一队人，其中多是先父的旧僚。','张说未与苏颋交好。吊客上门；其中多是谈及先公旧僚的人。','他说：「吊客上门；其中多是先父的旧日僚友。」'])assert.deepEqual(issue(note,text),[])
 assert.deepEqual(issue(note+'吊客多是先公旧日僚友。','吊客上门；其中多是先父的旧日僚友。'),[])
})
test('区分停车和卸车马行装，保留否定、引述和明确卸装',()=>{
 const seed='其孀嫂方税驾，遂严妆。'
 assert.ok(issue(seed,'他的孀嫂刚卸下车马行装。').some(s=>s.includes('税驾')))
 for(const text of ['没有卸下车马行装。','她未曾卸下行装。','她说：「卸下车马行装。」','刚停车休息。'])assert.deepEqual(issue(seed,text),[])
 assert.deepEqual(issue(seed+'遂卸下车马行装。','卸下车马行装。'),[])
})
test('传闻发生频度不推为预言应验',()=>{
 const seed='虽闻泛言，往往而有。'
 assert.ok(issue(seed,'这说法虽只泛泛听闻，却往往应验。').some(s=>s.includes('应验')))
 for(const text of ['据说这种事往往发生。','并非次次应验。','「这说法往往应验。」','此事未必应验。'])assert.deepEqual(issue(seed,text),[])
 assert.deepEqual(issue(seed+'其言往往应验。','这说法往往应验。'),[])
})

import {sourceChecks,inscriptionGuide} from '../src/story-utterances.mjs'
import {sharedEvidenceGuide,castTargets} from '../src/literary-review.mjs'
test('只在有对应原文线索时提醒亲属、自述、官称、群体及传闻',()=>{
 assert.match(sourceChecks(note),/父辈.*来客/)
 assert.match(sourceChecks('监军使鱼全𬤇特进至，方税驾。虽闻泛言，往往而有。'),/停歇.*传闻.*官衔/)
 assert.match(sourceChecks('浚因求为妾。后曰：「我所以屈节为汝家作妾，门户计耳！」'),/后文当事人/)
 assert.match(sourceChecks('发使案问，召诸御史。'),/群体/)
 for(const s of ['求为妾。','发使案问。','「方税驾。」','《父之执友》与他善。'])assert.equal(sourceChecks(s),'')
})
test('只标记原摘录已有题字的事件，不混同同场对白',()=>{
 const h=inscriptionGuide([{event_id:'V1',source_quote:'他说：「字。」'},{event_id:'V2',source_quote:'上书〈字〉。'}])
 assert.match(h,/V2.*〈〉/); assert.ok(!h.includes('V1'))
 assert.equal(inscriptionGuide([{event_id:'V2',description:'题字〈字〉'}]),'')
})
test('共用超长引文提示只指向相关人物，不代写判断',()=>{
 const evidence='甲乙两人先后赶到衙门，得知此事，便将案上所存档案一起交还原主，不再过问。'
 const units=castTargets(['甲','乙','丙'].map(name=>({name,tier:'C',evidence:name==='丙'?'丙在门前。':evidence})))
 assert.match(sharedEvidenceGuide(units),/C1、C2。/)
 assert.equal(sharedEvidenceGuide(units.slice(1)),'')
})
