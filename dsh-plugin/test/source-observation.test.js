import test from 'node:test'
import assert from 'node:assert/strict'
import {proseActionErrors} from '../src/story-utterances.mjs'
import {writerIssues} from '../src/crew/writer-contract.mjs'
import {sharedEvidenceGuide} from '../src/literary-review.mjs'
import {writeReadableStory} from '../src/ai.mjs'

function check(seed,body,names=['甲'],events=[body]){
 return proseActionErrors(seed,{body,events,character_bios:names.map(name=>({name}))}).join(' ')
}
test('册文受领核对从原始授受语句出发，不依赖授予二字或逗号',()=>{
 const seed='甲赍册文，自蜀至灵武授肃宗。'
 for(const line of ['甲携赍册文，自蜀至灵武，授肃宗。','甲带着册文抵达灵武，授予肃宗。','甲持册文授给肃宗。']){
  assert.match(check(seed,line),/册文授予对象“肃宗”/u)
  assert.doesNotMatch(check(seed,line,['甲','唐肃宗']),/册文授予对象/u)
 }
 for(const line of ['甲持册文，未授肃宗。','甲说：「奉册文授肃宗。」','甲持册文授肃宗之子。','甲持册文，拟授肃宗。'])
  assert.doesNotMatch(check(seed,line),/册文授予对象/u)
})
test('归降与婚配的合并不依赖夫妻关系跟在同一个事件中',()=>{
 const seed='甲降晋，帝厚之，妻以妹，室家甚笃。'
 const a='甲降晋后，皇帝把妹妹嫁给他。'
 assert.match(check(seed,a),/归降、婚配/u)
 assert.doesNotMatch(check(seed,a,['甲'],['甲降晋','皇帝把妹妹嫁给他。']),/归降、婚配/u)
 assert.doesNotMatch(check(seed,'甲降晋后，皇帝不肯把妹妹嫁给他。'),/归降、婚配/u)
})
test('原文与正文双证据区分履历和行动，动物独立行动不得漏列',()=>{
 const seed='有骑将甲，弓矢绝伦。以劳累官至郡守，兼御史大夫。忽有一狐起于军前，狐奔入草间。歘有野雉惊起马足。'
 const a='骑将甲以弓矢绝伦闻名，因劳累官至郡守，兼御史大夫。',b='一只狐奔进草地。野雉从马蹄边受惊飞起。'
 const result=check(seed,a+b,['甲'],[a,b])
 assert.match(check(seed,'狐正好奔进草地。忽然有野雉从马蹄边受惊飞起。'),/狐、野雉/u)
 assert.match(result,/events\[0\].*履历/u)
 assert.match(result,/character_bios.*狐、野雉/u)
 assert.doesNotMatch(check(seed,a+b,['甲','狐狸','野雉'],[b]),/履历|动物/u)
 for(const line of ['甲说：「'+b+'」','画上有一只狐和一只野雉。','甲带着野雉和狐回来。','狐没有奔入草地。'])
  assert.doesNotMatch(check(seed,line),/动物/u)
 assert.doesNotMatch(check(seed,'骑将甲因劳累官至郡守，随即整队出城。'),/履历/u)
})
test('引文共享不构成小传违规，区分复核短引和人物原证',()=>{
 const ids=['C1','C2'].map(id=>({id,passages:['甲'.repeat(33)]}))
 assert.match(sharedEvidenceGuide(ids),/checks.*1至32.*evidence.*2至120/u)
})
test('编校说明不作动作，保护原文与人物陈述',()=>{
 const inspect=(content,text='他上奏。')=>writerIssues({writer_source:{events:[{id:'E1',text}]}},{scene_blocks:[{scene_block_id:'L1',scene_name:'厅',event_ids:['E1'],action_and_dialogue:[{type:'action',content}]}]}).join()
 for(const text of ['场景地点未载。他上奏。','上奏地点未载。他上奏。','他获任；任命过程不作补写。']){
  assert.match(inspect(text),/编校/u)
  assert.doesNotMatch(inspect(text,text),/编校/u)
 }
 for(const text of ['他不作补写。','他还没写完。','他指着纸说：「场景地点未载。」'])assert.doesNotMatch(inspect(text),/编校/u)
})
test('首稿在创作前获得针对性核对提示，普通故事和引文不加入提示',async()=>{
 async function brief(seed){
  let system=''
  await assert.rejects(writeReadableStory({stageReview:true,async completeJson(r){system=r.system;throw Error('stop')}},
   {mode:'use',seed,inputKind:'prose',duration:'30秒'},{provider:'test',model:'fixture'},{production:true,draftSchema:true}),/stop/)
  return system
 }
 assert.match(await brief('甲赍册文，自蜀至灵武授肃宗。'),/册文受领/u)
 assert.match(await brief('甲降晋，帝厚之，妻以妹，室家甚笃。'),/归降和婚配/u)
 assert.match(await brief('甲以劳累官至郡守，兼御史大夫。狐奔入草地。野雉惊起。'),/履历.*动物/u)
 assert.doesNotMatch(await brief('甲说：「狐奔入草地。」'),/独立行动的动物/u)
})
