import {reviewPass} from './fixtures/review.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {studioTextModel} from '../src/index.mjs'
import {storyRoute,prepareStory} from '../src/production/story-first.mjs'
import {adaptSpeech} from '../src/production/scoped-dialogue.mjs'
import {stagePerformance} from '../src/storyboard/staging.mjs'
import {renderClip} from '../src/production/render.mjs'
import {continuityBindings} from '../src/production/continuity-bindings.mjs'

const selection={provider:'fixture',model:'reader'}
const words=['再见。','等我。','再见。']
const script=['模块一：视频故事类型反推','举例：“不能读。”','角色 A：小平','镜头 1','时间：00:00.000 至 00:12.000','画面描述：小平挥手。','角色：小平','台词对白：小平：「再见。」「等我。」「再见。」','镜头 2','时间：00:12.000 至 00:13.000','画面描述：灯灭。','角色：无','台词对白：无（字幕提示：“完”）'].join('\n')
function run(answers,text=script){
 const options={storyMode:'faithful',adaptationBrief:'只换店'}
 const flow=storyRoute({text},options)
 assert.deepEqual(flow.locked,[])
 const calls=[]
 const bridge={async completeJson(req){
   calls.push(req)
   if(!req.label.startsWith('00 '))throw Error('stop before adaptation')
   const turns=answers[Math.min(calls.length,answers.length)-1]
   return {cast:['小平'],summary:'挥手',evidence:[8],shots:[],turns}
 }}
 return {flow,calls,task:prepareStory({storyFlow:flow,text,options,selection},bridge,new AbortController().signal,()=>{},()=>{})}
}
const good=words.map(text=>({line:8,speaker:'小平',mode:'on_screen',text}))
test('完整解析也须独立读稿，重复句逐次留存，首读只收原文',async()=>{
 const {task,calls,flow}=run([good])
 await assert.rejects(task,/stop before adaptation/)
 assert.deepEqual(calls.map(r=>r.label),['00 独立读稿 1/1','限定改编 · 逐句核对'])
 assert.deepEqual(Object.keys(JSON.parse(calls[0].prompt)),['lines'])
 assert.deepEqual(flow.locked.map(r=>r.text),words)
 assert.deepEqual(JSON.parse(calls[1].prompt).lines.map(r=>r.text),words)
 assert.equal(flow.reading.result.ok,true)
})
test('独立读稿漏读交给模型复读，非标准连引号由原行证据与两轮读稿恢复',async()=>{
 for(const text of [script,script.replaceAll('」「','」 「')]){
   const {task,calls,flow}=run([good.slice(0,1),good],text)
   await assert.rejects(task,/stop before adaptation/)
   assert.deepEqual(JSON.parse(calls[1].prompt).targets,[8])
   assert.equal(flow.reading.result.ok,true)
   assert.deepEqual(flow.locked.map(r=>r.text),words)
   if(text!==script)assert.equal(flow.reading.result.corrections.length,1)
 }
})
test('漏读、改词、串人、顺序错误、误把字幕当口播均不得移交改编',async()=>{
 for(const bad of [[],good.slice(1),[{...good[0],speaker:'小白'},...good.slice(1)],
   [good[1],good[0],good[2]],[{...good[0],text:'再见！'},...good.slice(1)],
   [...good,{...good[0],line:13,text:'完'}],[{...good[0],mode:'voice_over'},...good.slice(1)]]){
   const {task,flow,calls}=run([bad])
   await assert.rejects(task,{code:'UPSTREAM_BLOCKED'})
   assert.equal(flow.reading.result.ok,false)
   assert.deepEqual(flow.locked,[])
   assert.ok(calls.every(r=>r.label.startsWith('00 ')))
 }
})
test('只授权店铺改编，数字、重复出现、疑字、声源不能改变，独立复核有否决权',async()=>{
 const before='2个包子（疑）2元。',after='2份快餐（疑）2元。'
 const turns=[{speaker:'李师傅',text:before,mode:'voice_over'}]
 const call=(value,pass=true)=>adaptSpeech({selection,turns,scope:'换成快餐店',limit:0,bridge:{completeJson:async r=>
   r.label.includes('独立')?{passed:pass,issues:pass?[]:['范围不符']}:{changes:[{index:0,before,after:value,reason:'快餐店餐食'}]}}})
 for(const change of [after.replace('2','12'),after.replace('2元','元'),after.replace('疑','正')])await assert.rejects(call(change),{code:'UPSTREAM_BLOCKED'})
 await assert.rejects(call(after,false),{code:'UPSTREAM_BLOCKED'})
 assert.deepEqual((await call(after)).locked,[{...turns[0],text:after}])
 assert.equal(turns[0].text,before)
})
test('独立模型配置缺省、显式和无效值',t=>{
 const dir=mkdtempSync(join(tmpdir(),'studio-model-'))
 t.after(()=>rmSync(dir,{force:true,recursive:true}))
 assert.equal(studioTextModel(dir),undefined)
 const file=join(dir,'text-model.json')
 writeFileSync(file,JSON.stringify(selection))
 assert.deepEqual(studioTextModel(dir),selection)
 writeFileSync(file,'{"model":1}')
 assert.throws(()=>studioTextModel(dir),/provider/)
})
test('先经过再呕吐各占表演窗口，结构化声调保留完整修饰',()=>{
 const s=stagePerformance({action:'客人匆匆经过，吐在地上',windowSec:1.25})
 assert.equal(s.minimumSec,4.4)
 assert.deepEqual(s.timeline.map(t=>t.kind),['travel','mouth'])
 const tone='末段嘴硬地压实语气说完'
 const clip={durationSec:5,action:'客人站在门外。',shotIR:{},audio:{speaker:'客人',mode:'on_screen',dialogue:'好。',speechRoute:'native',tone}}
 assert.ok(renderClip({},clip).prompt.includes(tone))
})
test('同场相邻手持手机通话需逐字原句和动作，挂断或切场不延续',()=>{
 const phone={id:'P1',kind:'prop',name:'手机'},person={id:'C1',kind:'character',name:'小平'}
 const base={sceneLine:3,spatial:{sceneId:'L1'},modality:'ref_video',bindings:[person]}
 const a={...base,id:'a',eventIds:['E1'],action:'小平打电话',bindings:[person,phone]}
 const b={...base,id:'b',eventIds:['E2'],mode:'on_screen',action:'小平开口',speaker:'小平',dialogue:'你好。'}
 const block={scene_block_id:'s1',visible_ids:['C1'],event_ids:['E1','E2'],prop_ids:['P1'],prop_states:[{prop_id:'P1',to:'小平右手'}],beat_result:'小平手持手机',
   action_and_dialogue:[{type:'dialogue',speaker:'小平',line:'你好。',emotion_cue:'手机贴在耳侧'}]}
 const check=patch=>continuityBindings({source:{shots:[]},assets:[person,phone],clips:[a,{...b,...patch}]},{ok:true},{scene_blocks:[block]}).get('b')
 assert.equal(check({})[0].id,'P1')
 for(const patch of [{sceneLine:4},{action:'小平挂断'},{dialogue:'再见。'}])assert.equal(check(patch),undefined)
})

test('发言编号校验区分错序和缺失，程序只展开核准发言，姓名在引号之外',async()=>{
 const {renderStoryEvents}=await import('../src/production/locked-story.mjs')
 const turns=[good[0],{...good[1],mode:'voice_over'},good[2]]
 const rows=['1|小平挥手。【D1】','2|风停了。【D2】','3|船离岸。','4|小平跑到桥边。','5|小平回头。【D3】']
 const parse=events=>renderStoryEvents({title:'渡口',events},turns)
 const {story,errors}=parse(rows)
 assert.deepEqual(errors,[])
 assert.ok(story.body.includes('小平（画外音）：「等我。」'))
 assert.equal(story.body.match(/小平：「再见。」/gu).length,2)
 const reversed=parse(['1|小平挥手。【D2】','2|风停了。【D1】',...rows.slice(2)])
 assert.match(reversed.errors.join(''),/应为 D1，实为 D2/)
 assert.doesNotMatch(reversed.errors.join(''),/缺少 D/)
 for(const row of ['1|小平挥手。','1|小平挥手。【D1】【D1】','1|小平挥手。【D0】','1|「小平：再见。」【D1】','1|小平挥手。【D4】'])
   assert.ok(parse([row,...rows.slice(1)]).errors.length)
})
test('限定改编错序由模型复核修正，最终审查依据绑定展开正文',async()=>{
 const {writeReadableStory}=await import('../src/ai.mjs')
 const events=['1|小平跑到桥边。【D1】','2|远处传来汽笛声。【D2】','3|一只小船悄悄离岸。','4|小平举起红手帕。','5|小平挥手告别。【D3】']
 const wrong=['1|小平跑到桥边。【D2】','2|远处传来汽笛声。【D1】',...events.slice(2)]
 const calls=[]
 const bridge={stageReview:true,async completeJson(r){
   const data=JSON.parse(r.prompt);calls.push(data)
   if(calls.length===1)return {title:'渡口',events:wrong,character_bios:[{name:'小平',tier:'B',choice:'告别',behavior:'挥手帕',evidence:'小平举起红手帕'}]}
   if(calls.length===2){
     assert.match(data.errors.join(''),/应为 D1，实为 D2/)
     return {decision:'repair',issues:['顺序需调整'],patches:events.slice(0,2).map((value,i)=>({path:['events',i],basis:'source',value}))}
   }
   assert.deepEqual(data.errors,[])
   assert.ok(data.source.rendered.includes('小平跑到桥边。小平：「再见。」'))
   return {...reviewPass(r),alignment:[{id:'core',quote:'小平举起红手帕',why:'送别'},{id:'B1',quote:'小平跑到桥边',why:'追到桥边'},{id:'B2',quote:'挥手告别',why:'告别'}]}
 }}
 const adaptation={items:[{id:'core'},{id:'B1'},{id:'B2'}]}
 const story=await writeReadableStory(bridge,{mode:'use',seed:'小平在桥边告别。',duration:'30秒',locked_dialogues:good,exactTurns:true},selection,{production:true,adaptation,targetSec:30,repairLimit:2})
 assert.equal(story.stage_review.status,'passed')
 assert.equal(story.stage_review.attempts,2)
 assert.equal(story.events.join(''),story.body.replaceAll('\n',''))
 assert.equal(story.stage_review.alignment[2].at,story.body.indexOf('挥手告别'))
})

test('引用取自原始行，有效编号精确保留句号，重复、越界、逆序和附带矛盾引文都拒收',async()=>{
 const refs=good.map(({speaker,line,mode},i)=>({speaker,line,mode,quoteIndex:i+1}))
 const {flow,task}=run([refs])
 await assert.rejects(task,/stop before adaptation/)
 assert.deepEqual(flow.locked.map(t=>t.text),words)
 for(const rows of [[...refs].reverse(),[refs[0],refs[1],refs[0]],
   [{...refs[0],quoteIndex:4},...refs.slice(1)],[{...refs[0],text:'别走。'},...refs.slice(1)]]){
   const x=run([rows])
   await assert.rejects(x.task,{code:'UPSTREAM_BLOCKED'})
   assert.deepEqual(x.flow.locked,[])
 }
 const retry=run([[{...good[0],text:'再见'},...good.slice(1)],refs])
 await assert.rejects(retry.task,/stop before adaptation/)
 assert.equal(retry.flow.locked[0].text,'再见。')
 assert.equal(retry.flow.reading.parts[0].second.turns[0].quoteIndex,1)
})

test('同类物资跨时段出现必须两次核准两端证据，不改动道具状态',async()=>{
 const {resolveTransitions,transitionBrief}=await import('../src/story-transitions.mjs')
 const quotes=['昨日工人把空纸箱装车。','翌日，商贩正在整理纸箱。']
 const props=[{prop_id:'P1',name:'纸箱'}]
 const bible={world_and_assets:{core_props:props},visual_events:quotes.map((q,i)=>({
   event_id:'E'+i,source_quote:q,preconditions:{P1:i?'摊前':'地上'},end_state:{P1:i?'堆整齐':'车上'}
 }))}
 const before=structuredClone(bible)
 const evidence={id:'T1',categoryOnly:true,previousQuote:'工人把空纸箱装车',quote:'商贩正在整理纸箱',reason:'隔日不同场合的同类包装材料'}
 for(const variant of ['ok','noProp','noProof','reject','wrongEvent','wrongReview','sameCitation','unconfirmed']){
  const proposal={kind:'category',...evidence},review={status:'PASS',...evidence}
  if(variant==='noProof')delete proposal.previousQuote
  if(variant==='wrongEvent')proposal.previousQuote=quotes[1]
  if(variant==='reject')review.status='FAIL'
  if(variant==='wrongReview')review.previousQuote='凭空捏造'
  if(variant==='sameCitation')review.quote=review.previousQuote='纸箱'
  if(variant==='unconfirmed')delete review.categoryOnly
  const bridge={completeJson:async r=>({rows:[r.label.includes('状态复核')?review:proposal]})}
  const errors=[{transition:{key:variant==='noProp'?'C1':'P1',from:0,to:1},message:'前后不符'}]
  const accepted=await resolveTransitions({bridge,request:{model:selection},prose:{body:quotes.join('')},bible,errors,round:1,repairLimit:0,report:()=>{}})
  assert.equal(accepted.length,variant==='ok'?1:0,variant)
  assert.equal(errors.length,1-accepted.length)
  if(accepted.length)assert.equal(transitionBrief(accepted)[0].previousQuote,evidence.previousQuote)
  assert.deepEqual(bible,before)
 }
})

test('按复核索引局部退修连带重复原话，越权修改不生效，复核仍看全表',async()=>{
 const turns=['拿面包吧。','有两个。','拿面包吧。'].map(text=>({speaker:'小平',text,mode:'on_screen'}))
 const changes=turns.map(({text:before},index)=>({index,before,after:index===1?'有两份。':'拿饭。',reason:'换餐食'}))
 let n=0
 const answer=await adaptSpeech({turns,scope:'换餐食',selection,limit:1,bridge:{completeJson:async r=>{
   const p=JSON.parse(r.prompt)
   switch(++n){
    case 1:return {changes}
    case 2:return {passed:false,issues:[{index:0,problem:'语气词丢失'}]}
    case 3:
     assert.deepEqual(p.targets,[0,2])
     return {changes:changes.map(c=>({...c,after:c.index===1?'有四份。':'拿饭吧。'}))}
    case 4:
     assert.deepEqual(p.changes.map(c=>c.after),['拿饭吧。','有两份。','拿饭吧。'])
     return {passed:true,issues:[]}
   }
 }}})
 assert.equal(answer.attempts,2)
 assert.equal(answer.locked[1].text,'有两份。')
 assert.deepEqual(answer.history[0].targets,[0,2])
})

test('非线性时序需不同原行和独立引文，互斥事实不得当作时序推断放行',async()=>{
 const {readSourceTime}=await import('../src/production/source-time.mjs')
 const text='模块四：全片逐镜头精细脚本（OII）\n画面描述：奶奶推开窗户。\n运镜：固定。\n画面描述：闪回到奶奶关窗的时候。'
 const evidence=[{line:2,quote:'奶奶推开窗户'},{line:4,quote:'闪回到奶奶关窗的时候'}]
 for(const mode of ['ok','wrongLine','conflict','fail','fabricated','missing']){
   const review={id:'R1',status:'PASS',...evidence[1],reason:'原文明确回溯'}
   if(mode==='fail')review.status='FAIL'
   if(mode==='fabricated')review.quote='奶奶打开了窗户'
   const row={kind:mode==='conflict'?'conflict':'explicit',relation:'关窗早于开窗',evidence:mode==='wrongLine'?[evidence[0],{...evidence[1],line:3}]:evidence}
   const bridge={completeJson:async r=>r.label.includes('独立')?{complete:true,checks:mode==='missing'?[]:[review]}:{rows:[row]}}
   const task=readSourceTime({text,bridge,selection,limit:0})
   if(mode==='ok')assert.deepEqual((await task).rows[0].evidence,evidence)
   else await assert.rejects(task,{code:'UPSTREAM_BLOCKED'})
 }
 assert.equal(await readSourceTime({text:'普通故事',limit:0}),undefined)
})
