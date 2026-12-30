import test from 'node:test'
import assert from 'node:assert/strict'
import {writtenVerseCues,writtenVerseErrors,proseActionErrors,sourceChecks,implicitSubjectGuide} from '../src/story-utterances.mjs'
import {openingContextIssue} from '../src/prose-context.mjs'
import {checkExtraction} from '../src/story-evidence.mjs'

const poem='勤耕十亩。可养一家。',heading='故时俗四言诗曰：「'+poem+'」'
test('时俗引诗有文字依据而无声源，保留上句说话人',()=>{
 for(const p of [heading,'時俗五言詩云：「'+poem+'」']){
  const cues=writtenVerseCues('客曰：「好。」众人散去。'+p)
  assert.deepEqual(cues,[{turn:2,text:poem}])
  assert.equal(writtenVerseErrors(cues,p).length,1)
  assert.deepEqual(writtenVerseErrors(cues,'时俗诗写道：〈'+poem+'〉'),[])
 }
})
test('不把朗读、复引或普通标题误作静默引诗',()=>{
 for(const p of ['客吟'+heading,'请众人读。'+heading,heading+'众人齐声诵之。',heading+heading,'五言诗曰：「'+poem+'」'])assert.deepEqual(writtenVerseCues(p),[])
})
function eventErrors({lead='老者答道：',spoken='客曰：我手举鼎，也能跑。',acts=['客手举鼎'],evidence=['客手举鼎'],props=['P1'],locked=[],speaker='老者',before={},quote,others=[]}={}){
 const line=quote??lead+'「'+spoken+'」'
 const event={required_actions:acts,required_props:props,required_visual_evidence:evidence,preconditions:before,end_state:{},required_characters:['C1','C2'],speech:quote?[]:[{speaker,text:spoken},...others]}
 const characters=['老者','客'].map((name,i)=>({name,character_id:'C'+(i+1),motivation:'有依据'}))
 const world_and_assets={characters,core_scenes:[{}],core_props:[{prop_id:'P1',name:'鼎'}]}
 return checkExtraction({visual_events:[event],world_and_assets},{body:line,events:[line],locked})
}
test('转引中的动作、画面证据、道具、在场人须分别回核',()=>{
 const fields=eventErrors().map(e=>e.field)
 for(const k of ['required_actions','required_visual_evidence','required_props','required_characters'])assert.ok(fields.includes('visual_events.0.'+k),k)
 assert.match(implicitSubjectGuide('老者答道：「客曰：我手举鼎，也能跑。」','老者答道：「客曰：我手举鼎，也能跑。」'),/转引/u)
})
test('只说到动作不等于展示，保留现场证据和已锁定事件',()=>{
 for(const p of [{lead:'客手举鼎，老者答道：'},{locked:[{text:'客曰：我手举鼎，也能跑。',speaker:'老者'}]},{spoken:'我手举鼎，也能跑。'},{speaker:'来人'},{others:[{speaker:'客',text:'我在。'}]}])
  assert.ok(!eventErrors(p).some(e=>e.message.includes('转引')))
})
test('转述者只复述原话时不能被定为当场举鼎',()=>{
 const errors=eventErrors({acts:['老者转述客手举鼎之言'],evidence:['老者讲述旧事'],props:[]})
 assert.ok(!errors.some(e=>e.field.endsWith('required_actions')))
})
const omitted='一人敏捷，令于堂中读《春秋》，将客引入。至门，主人高声读《春秋》。'
const read='一人敏捷，安排他在堂中读《春秋》，把客人引入。至门，主人大声读《春秋》。'
const inspect=(source,body)=>proseActionErrors(source,{body,events:[body],character_bios:[],ending:body})
test('省略受命人且后文明确另有读者，返核代词，保留原文',()=>{
 assert.match(inspect(omitted,read).join(''),/受命/u)
 assert.match(sourceChecks(omitted),/受命/u)
})
test('有明示受事、不同书目或仍保留省略不误伤',()=>{
 for(const [s,b] of [[omitted.replace('令于','令客于'),read],[omitted.replace('高声读《春秋》','高声读《诗经》'),read],[omitted,omitted]])assert.doesNotMatch(inspect(s,b).join(''),/受命/u)
})
test('烧毁、重设同在本事件时，不能把重设写入首次烧毁前',()=>{
 const quote='守军先把鼎砸碎；匠人再铸，第三次才换了铜。'
 assert.ok(eventErrors({quote,before:{P1:'此前鼎被砸碎，匠人再铸。'}}).some(e=>e.field.endsWith('preconditions.P1')))
 assert.ok(!eventErrors({quote,before:{P1:'鼎仍在台上，是否曾遭砸碎未载。'}}).some(e=>e.field.endsWith('preconditions.P1')))
})
const original='郡门外有大池，不雨亦不涸。众人过桥。',first='郡门外有一口大池，天不下雨也不干涸。'
test('持久水文背景只在首条单独摘录时提示，保留后续干涸',()=>{
 const next='众人过桥。',body=first+next+'大池终于干涸。'
 assert.match(openingContextIssue(original,{body,events:[first,next]})||'',/背景/u)
 assert.match(sourceChecks(original),/背景/u)
 assert.ok(!openingContextIssue(original,{body,events:[first+next,'大池终于干涸。']}))
 assert.ok(!openingContextIssue(original,{body,events:[next,'大池终于干涸。']}))
})
