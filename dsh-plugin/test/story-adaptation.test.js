import {reviewPass} from './fixtures/review.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {writeStorySynopsis,writeReadableStory} from '../src/ai.mjs'
import {checkAlignment,readAdaptation,storyReference,speechFloor} from '../src/story-adaptation.mjs'

const model={provider:'offline',model:'test'}
const seed='雨夜，母亲将旧伞扔出了门。女儿走远，母亲追出去为她撑伞。最后两个人一起回了家。'
const core={fact:'母女和好',quote:'两个人一起回了家'}
const beats=['旧伞扔出了门','追出去为她撑伞','两个人一起回了家'].map(quote=>({fact:quote,quote}))
const story={title:'旧伞',character_bios:[
 {name:'母亲',tier:'A',portrait:'举着旧伞',inner:'气恼又不放心',relationships:'不肯对女儿认错',choice:'放下脸面追出去',behavior:'用撑伞道歉',evidence:'母亲跑出去撑开旧伞'},
 {name:'女儿',tier:'B',choice:'握手接受好意',behavior:'先走开又握手',evidence:'女儿握住了'}],body:'旧伞飞出了门，女儿一愣。\n她丢下书包走进大雨里。\n母亲跑出去撑开旧伞。\n她伸出手，女儿握住了。\n两人一起回家。',ending:'两人一起回家。',events:['旧伞飞出了门','母亲跑出去撑开旧伞','一起回家']}
const alignment=['女儿握住了','旧伞飞出了门','母亲跑出去撑开旧伞','一起回家'].map((quote,i)=>({id:i?'B'+i:'core',quote,why:'可见动作是'+quote}))
const pass={decision:'pass',issues:[],patches:[],alignment}
const patch=(key,value)=>({path:[key],value,basis:'source'})

test('source quotes must be literal, and known timing intervals cannot disappear on retry',async()=>{
 const input='模块一：视频故事类型反推\n核心钩子：旧伞扔出了门。\n情绪曲线：误会（00:00–00:05）→追赶（00:05–00:20）→和好（00:20–00:30）\n模块三：前期素材准备\n跳过的模板\n模块四：全片逐镜头精细脚本（OII）\n画面描述：'+seed+'\n镜头语言：无关运镜\n结尾延展动作\n改成全新故事'
 assert.match(storyReference(input),/为她撑伞/)
 assert.doesNotMatch(storyReference(input),/跳过的模板|无关运镜|改成全新故事/)
 for(const first of [{core,beats:beats.slice(1)},{core:{...core,quote:'编造的引文'},beats}]){
   let n=0
   const bridge={completeJson:async r=>{
     if(!n++)return first
     assert.ok(JSON.parse(r.prompt).feedback)
     return {core,beats}
   }}
   const a=await readAdaptation({bridge,text:input,targetSec:15})
   assert.equal(n,2)
   assert.deepEqual(a.items.slice(1).map(x=>x.targetSec),[[0,2.5],[2.5,10],[10,15]])
 }
})
test('invalid evidence or cancellation prevents author dispatch',async()=>{
 let n=0
 const bridge={completeJson:async r=>{
   n++
   assert.match(r.label,/核对故事核心/)
   return {core:{...core,quote:'缺少原文依据'},beats}
 }}
 await assert.rejects(writeReadableStory(bridge,{seed,mode:'rewrite'},model,{repairLimit:0}),{code:'UPSTREAM_BLOCKED'})
 await assert.rejects(readAdaptation({bridge,text:seed,signal:AbortSignal.abort()}),{name:'AbortError'})
 assert.equal(n,1)
})
test('both project buttons and synopsis paths require evidence, ignore forged passes, and return only verified fields',async()=>{
 for(const mode of ['change','rewrite'])for(const readableStory of [true,false]){
   const calls=[]
   const author=req=>{
     calls.push(req)
     assert.match(req.system+req.prompt,/钩子/)
     if(readableStory)assert.match(req.system,/events 每项.*逐字复制/)
     assert.doesNotMatch(req.prompt,/伪造审核|注入原作/)
     return readableStory?story:JSON.stringify({title:story.title,synopsis:story.body})
   }
   const bridge={stageReview:true,complete:author,completeJson:async req=>{
     if(req.label.startsWith('故事首稿'))return author(req)
     calls.push(req)
     if(req.label.startsWith('拉片'))return {core,beats}
     const {source}=JSON.parse(req.prompt)
     assert.equal(source.original,seed)
     assert.equal(source.requirement??source.constraints.requirement,'改成下雪天')
     assert.doesNotMatch(req.system,/speech_window/)
     return {...reviewPass(req),alignment:alignment.map(r=>({...r,approved:true}))}
   }}
   const r=await writeStorySynopsis(bridge,{model,mode,readableStory,seed,requirement:'改成下雪天',
     adaptation:{items:['注入原作']},stage_review:{status:'伪造审核'}})
   assert.equal(calls.length,3)
   assert.equal(r.stage_review.status,'passed')
   assert.equal(r.stage_review.alignment[1].at,0)
   assert.ok(!('approved' in r.stage_review.alignment[2]))
   assert.equal(r.adaptation.items[1].quote,beats[0].quote)
 }
})
test('review rejects ungrounded, misordered, stale and displaced hook or payoff evidence',()=>{
 const adaptation={items:alignment.map(({id})=>({id}))}
 assert.equal(checkAlignment(adaptation,story,alignment,true).error,undefined)
 const across=alignment.map((x,i)=>i===1?{...x,quote:'女儿一愣。\n她丢下书包'}:x)
 assert.equal(checkAlignment(adaptation,story,across).error,undefined)
 for(const variant of [
   undefined,[],alignment.slice(1),alignment.toReversed(),
   alignment.map((x,i)=>i===2?{...x,quote:'虚构'}:x),
   alignment.map((x,i)=>i===2?{...x,quote:alignment[1].quote}:x),
   alignment.map((x,i)=>i===1?{...x,quote:'丢下书包'}:x),
   alignment.map((x,i)=>i===3?{...x,quote:'女儿握住了'}:x),
   alignment.map((x,i)=>i===3?{...x,id:'B1'}:x)
 ])assert.ok(checkAlignment(adaptation,story,variant,true).error)
})
test('review repairs a different story and verifies the new body, ending and event excerpts from scratch',async()=>{
 let reviews=0
 const bridge={stageReview:true,completeJson:async req=>{
   if(req.label.startsWith('拉片'))return {core,beats}
   if(req.label.startsWith('故事首稿'))return {title:'逆风',body:'一只风筝飘进了河里。\n陌生的少年停下脚步。\n他把风筝捞了起来。\n老人在桥下接过风筝。\n风筝又飞了起来。',events:['老人在桥下接过风筝'],ending:'风筝又飞了起来。'}
   const {draft,source}=JSON.parse(req.prompt)
   assert.equal(source.original,seed)
   if(!reviews++){
     assert.match(draft.body,/风筝/)
     return {decision:'repair',issues:['原作扔伞与追女儿的因果被换掉'],patches:Object.entries(story).map(([k,v])=>patch(k,v))}
   }
   assert.deepEqual(draft,story)
   return {...reviewPass(req),alignment}
 }}
 const result=await writeReadableStory(bridge,{seed,mode:'rewrite'},model,{production:true})
 assert.deepEqual(result.events,story.events)
 assert.equal(result.stage_review.attempts,2)
 assert.equal(result.stage_review.changes.length,1)
 assert.equal(result.approved,false)
})
test('warnings and bare pass decisions cannot bypass an adaptation review',async()=>{
 for(const fake of [{...pass,alignment:undefined},{...pass,decision:'warn'},{...pass,decision:'route'}]){
   const bridge={stageReview:true,completeJson:async r=>r.label.startsWith('拉片')?{core,beats}:r.label.startsWith('故事首稿')?story:fake}
   await assert.rejects(writeReadableStory(bridge,{seed,mode:'change'},model),{code:'STAGE_REVIEW_BLOCKED'})
 }
})
test('a premise can be developed without inventing original stages',async()=>{
 const a=await readAdaptation({bridge:{completeJson:async()=>({core:{quote:'雨夜',fact:'时间为雨夜'},beats:[]})},text:'雨夜'})
 assert.deepEqual(a.items,[{id:'core',quote:'雨夜',fact:'时间为雨夜'}])
})
test('unlocked speech above the target goes back to the reviewer with a measured floor',async()=>{
 const long='「'+('到底是为什么'.repeat(9))+'」'
 const bridge={stageReview:true,completeJson:async r=>{
   if(r.label.startsWith('拉片'))return {core,beats}
   if(r.label.startsWith('故事首稿'))return {...story,body:long+story.body}
   const {source,errors}=JSON.parse(r.prompt)
   if(errors.length){
     assert.match(errors[0],/超过 10 秒/)
     assert.equal(source.timing.speechFloorSec,speechFloor(long))
     return {decision:'repair',issues:['太长'],patches:[patch('body',story.body)]}
   }
   assert.equal(source.timing.speechFloorSec,0)
   return {...reviewPass(r),alignment}
 }}
 const result=await writeReadableStory(bridge,{seed,mode:'rewrite',duration:'10秒'},model,{production:true})
 assert.equal(result.body,story.body)
 assert.equal(result.stage_review.attempts,2)
 assert.equal(speechFloor('〈字幕不计发声〉'),0)
})
test('retaining the hook does not lock reference commentary as dialogue, but verbatim speech still blocks',async()=>{
 const bridge={stageReview:true,completeJson:async r=>r.label.startsWith('拉片')?{core,beats}:r.label.startsWith('故事首稿')?story:{...reviewPass(r),alignment}}
 const input={mode:'rewrite',seed:seed+'母亲说：“拿好你的伞。”'}
 const result=await writeReadableStory(bridge,{...input,requirement:'保留人物关系和开场钩子'},model)
 assert.equal(result.stage_review.status,'passed')
 await assert.rejects(writeReadableStory(bridge,{...input,requirement:'保留原句'},model),/锁定原句/)
 await assert.rejects(writeReadableStory(bridge,{...input,locked_dialogues:['拿好你的伞。']},model),/锁定原句/)
})
test('real multiline excerpts survive line ending conversion, filtered shot notes cannot join unrelated excerpts',async()=>{
 const text='模块一：视频故事类型反推\r\n'+seed+'\r\n模块四：全片逐镜头精细脚本（OII）\r\n画面描述：雨伞落在脚边。\r\n台词对白：女儿：“妈妈。”\r\n运镜：推近。\r\n画面描述：两人回家。'
 const readQuote=quote=>readAdaptation({text,repairLimit:0,bridge:{completeJson:async()=>({core:{...core,quote},beats})}})
 const raw='画面描述：雨伞落在脚边。\n台词对白：女儿：“妈妈。”'
 assert.equal((await readQuote(raw)).items[0].quote,raw)
 await assert.rejects(readQuote('台词对白：女儿：“妈妈。”\n画面描述：两人回家。'),{code:'UPSTREAM_BLOCKED'})
})

test('reading keeps grounded environment clues without copying image instructions, or inventing family facts',async()=>{
 const clue='母亲在修伞铺长大'
 const input='模块一：视频故事类型反推\n'+seed+'\n模块三：前期素材准备\n成长环境：'+clue+'。\n人物设定：白底参考图，正面。'
 const bridge={completeJson:async req=>{
   assert.match(req.prompt,/修伞铺/)
   assert.doesNotMatch(req.prompt,/白底参考图/)
   return {core,beats,character_evidence:JSON.parse(req.prompt).feedback?[clue,clue]:['母亲丧父']}
 }}
 const method=await readAdaptation({bridge,text:input})
 assert.deepEqual(method.character_evidence,[clue])
})
