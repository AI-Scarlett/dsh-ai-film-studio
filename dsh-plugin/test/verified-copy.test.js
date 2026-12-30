import test from 'node:test'
import assert from 'node:assert/strict'
import {developStory} from '../src/story-development.mjs'
import {bioVersion} from '../src/story-biographies.mjs'
import {body,prose,plan} from './fixtures/gate-evidence.mjs'
const quote='请把箱子送到码头，留好收据，千万别把箱里的名册遗失了。'
const event='小秋回答：「'+quote+'」'
const typo=quote.replace('册','策')
const approved=body.replace('小秋查阅名册',event)
function data(){
 const story=structuredClone(prose)
 story.body=approved
 story.events[1]=event
 story.character_bios[0].evidence=event
 story.bio_version=bioVersion(story.body,story.character_bios)
 story.stage_review={status:'passed'}
 const b=plan(),row=b.visual_events[1]
 row.description='小秋回答'
 row.required_actions=['小秋回答']
 row.required_visual_evidence=['小秋开口回答']
 row.speech=[{speaker:'小秋',direction:'小声',text:typo}]
 b.visual_events[2].preconditions.P1='小秋库房'
 return {story,b}
}
async function simulate(opts={}){
 const {story,b}=data(),calls=[],stages=[]
 const out=await developStory({completeJson:async r=>{
  calls.push(r)
  return calls.length===1?b:{checks:[]}
 }},{logline_idea:story.body},{prose:story,faithfulProse:true,originalProse:approved,targetSec:60,
   repairLimit:0,sparseStateReview:true,citationReview:true,onProgress:e=>stages.push(e),...opts})
 return {out,calls,stages,b}
}
test('原文、已审正文、唯一事件原句相同才可回填提取副本的单字误抄，独审仍需通过',async()=>{
 const {out,calls,stages,b}=await simulate()
 assert.equal(out.bible.visual_events[1].speech[0].text,quote)
 assert.deepEqual(out.bible.visual_events[1].speech[0],{...b.visual_events[1].speech[0],text:quote})
 assert.equal(b.visual_events[1].speech[0].text,typo)
 assert.ok(calls.some(r=>r.label.includes('Gate0')))
 assert.equal(out.reason,'GATE0')
 assert.ok(!out.handoff)
 assert.deepEqual(stages.filter(e=>e.stage==='VERIFIED_COPY'),[{stage:'VERIFIED_COPY',event:1,line:0,turn:0}])
})
test('旧任务、锁定或原稿不一致均走原有拦截',async()=>{
 for(const opts of [{citationReview:false},{originalProse:approved.replace(quote,typo)},{locked:[{speaker:'小秋',text:quote}]}]){
  const {out,stages}=await simulate(opts)
  assert.equal(out.bible.visual_events[1].speech[0].text,typo)
  assert.ok(!out.handoff)
  assert.ok(!stages.some(e=>e.stage==='VERIFIED_COPY'))
 }
})

import {verifiedCopy} from '../src/verified-copy.mjs'
test('不推断说话人、位置和歧义文本，不跨行借用对白',()=>{
 const {story,b}=data(),events=b.visual_events
 events.forEach((e,i)=>e.source_quote=story.events[i])
 assert.deepEqual(verifiedCopy(approved,story,events),{event:1,line:0,turn:0,text:quote})
 for(const change of [
  (s,e)=>e[1].speech[0].speaker='路人',
  (s,e)=>e[1].speech[0].text=typo.replace('遗失','移失'),
  (s,e)=>e[1].speech[0].text=quote.slice(1),
  (s,e)=>e[1].speech[0].text=quote.replace('。','！'),
  (s,e)=>e[2].speech.push(e[1].speech[0]),
  (s,e)=>e[1].source_quote=quote,
  s=>s.stage_review.status='blocked',
  s=>s.body+=event,
  s=>s.character_bios.push(s.character_bios[0])
 ]){
   const s=structuredClone(story),e=structuredClone(events)
   change(s,e)
   assert.equal(verifiedCopy(approved,s,e),undefined)
 }
})

import {reviewStage} from '../src/stage-review.mjs'
import {castTargets} from '../src/literary-review.mjs'
import {reviewPass} from './fixtures/review.mjs'
async function review(first,enabled=true){
 const calls=[],draft={body:'小秋开门。\n他抬头。',events:['小秋开门。','他抬头。'],ending:'他抬头。',
   character_bios:[{name:'小秋',tier:'A',evidence:'小秋开门。'}]}
 const r=await reviewStage({bridge:{stageReview:true,completeJson:req=>{
  calls.push(req)
  if(calls.length===1)return first(draft)
  return reviewPass(req)
 }},stage:'story_preview',selection:{model:'offline'},source:{original:draft.body},
 draft,proseRecheck:true,storyEvents:true,repairLimit:4,verifyLastRepair:true,allowPatch:()=>false,
 reviewTargets:v=>castTargets(v.character_bios),previewLinks:enabled})
 assert.deepEqual(r.draft,draft)
 return calls
}
test('复核按当前正文提示事件与小传引文所在段落，不重放错误补丁或扩大权限',async()=>{
 const answer=d=>({decision:'repair',issues:['补充遗漏'],patches:[{path:['events'],value:d.events,basis:'source'}]})
 const calls=await review(answer)
 assert.match(calls[0].system,/引文位置/)
 assert.match(calls[0].system,/小传下标0在第1段/)
 assert.match(JSON.parse(calls[1].prompt).feedback.join(''),/事件表与现稿逐项相同/)
 assert.doesNotMatch((await review(answer,false))[0].system,/引文位置/)
})
test('误把检查表交成草稿补丁时只提示正确答复位置，不采纳其内容',async()=>{
 const calls=await review(()=>({decision:'repair',issues:['缺表'],patches:[{path:['checks'],value:'不可信内容',basis:'source'}]}))
 const f=JSON.parse(calls[1].prompt).feedback.join('')
 assert.match(f,/答复顶层 checks/)
 assert.doesNotMatch(f,/不可信内容/)
})

import {scriptCheckGuide,objectReveal} from '../src/preview-links.mjs'
test('剧本检查清单同时指出漏行、多行、重复行与引文失配，不能复制拒收文字',()=>{
 const units=['S1','S2','S3','D003'].map(id=>({id,source:'小秋回答'}))
 const guide=scriptCheckGuide(units,[['S1','小秋'],['S1','小秋'],['S2','回答'],['C1','伪造'],['D003','危险文字']])
 assert.match(guide,/缺行 S3/)
 assert.match(guide,/额外或无效行 1/)
 assert.match(guide,/编号重复 S1/)
 assert.match(guide,/未逐字匹配 D003/)
 assert.doesNotMatch(guide,/危险文字|伪造/)
 assert.equal(scriptCheckGuide([...units,{id:'C003'}]),'')
})
test('仅在场景中只有已登记实物且有两端依据时提请核实静物显露，不改变状态',()=>{
 const v={required_props:['P1'],required_actions:[],required_characters:[],speech:[],
  required_visual_evidence:['旧瓶在旁'],preconditions:{P1:'在旁'},end_state:{P1:'在旁'}}
 const previous=structuredClone(v)
 assert.match(objectReveal(v),/静物首次显露/)
 for(const change of [{required_props:[]},{required_characters:['C1']},{speech:[{}]},{end_state:{}},{required_visual_evidence:[]},{required_actions:['落地']}]){
  assert.equal(objectReveal({...v,...change}),'')
 }
 assert.deepEqual(v,previous)
})

import {GATE0_RULES} from '../src/production/story-acts.mjs'
test('无对白，单引总字数压片长只重审预算，保留字数上限、实际时长和独审否决',async()=>{
 const rule='AI_BUDGET_EXCEEDED',field='five_act_narrative.total_char_count'
 const note='将正文压至28秒内可承载的字数，同时保留原文事件、发言与顺序。'
 const count=body.replace(/\s/gu,'').length
 for(const [requirement,fix_instruction,n] of [['',note,2],['全文朗读',note,1],['正文上限20字',note,1],['',note+'实际动作已超时。',1],['','按实际动作和停顿复核时长。',1]]){
   const b=plan(),calls=[]
   b.visual_events[2].preconditions.P1='小秋库房'
   const failure={rule_id:rule,status:'FAIL',field,evidence:String(count),fix_instruction}
   const out=await developStory({completeJson:async r=>{
     if(r.label.includes('圣经1'))return b
     if(!r.label.includes('Gate0'))return {}
     calls.push(r)
     if(r.repair)return {checks:[failure]}
     return {checks:GATE0_RULES.map(rule_id=>rule_id===rule?failure:{rule_id,status:'PASS',evidence:prose.events[rule_id==='DRAMA_FLAT_ENDING'?2:0]})}
   }},{logline_idea:body,requirement},{prose,faithfulProse:true,originalProse:body,targetSec:28,sparseStateReview:true,repairLimit:0,citationReview:true})
   assert.equal(calls.length,n)
   assert.equal(out.reason,n===2?'GATE0':'STORY_REVISION')
   assert.ok(!out.handoff)
   if(n===2)assert.match(calls[1].system,/发言为零/)
 }
})
test('人物中文状态仅补同事件缺失一侧，其他状态与道具不得从邻场带入',async()=>{
 const field='visual_events.1.preconditions'
 const cases=[{value:{C1_职任:'未知',C1_知名度:'已有'}},{value:{C1_职任:'未知',P1:'邻场'}},
  {value:{C1_职任:'未知',C1_知名度:'改写'}},{value:{C1_职任:'未知'}},{field:field+'.C1_职任',value:'未知'}]
 for(const change of cases){
  const b=plan(),calls=[]
  b.world_and_assets.core_props.pop()
  Object.assign(b.visual_events[1],{required_props:[],preconditions:{C1_知名度:'已有'},end_state:{C1_知名度:'已有',C1_职任:'任职'}})
  b.visual_events[2].preconditions.P1='小秋库房'
  const out=await developStory({completeJson:async r=>{
   calls.push(r)
   if(r.label.includes('圣经1'))return b
   if(r.label.includes('圣经2'))return {patches:[{field,...change}]}
   return {}
  }},{logline_idea:body},{prose,originalProse:body,faithfulProse:true,targetSec:29,repairLimit:1,sparseStateReview:true,citationReview:true})
  assert.match(calls[1].prompt,/中文状态缺项/)
  const ok=change===cases[0]
  assert.deepEqual(out.bible.visual_events[1].preconditions,ok?change.value:{C1_知名度:'已有'})
  if(!ok)assert.equal(out.failed_items[0].code,'PATCH_REJECTED')
 }
})

test('导演转场修改后区分旧意见与现值，保留其他质疑和独审否决',async()=>{
  const {reviewStage}=await import('../src/stage-review.mjs')
  const shot_id='CLIP_003',draft={shots:[{shot_id,spatial_lock:{cut_type:'reestablish',
    match_in:'无字',match_out:'字幕结束',transition_reason:'切入字幕'}}]}
  const value='前镜字幕消失，切入无字画面。'
  const seen=[]
  const options={stage:'crew_director',role_id:'04',draft,selection:{model:'offline'},
    redesignScope:{key:'shots',ids:[shot_id]},allowPatch:()=>true,verifyLastRepair:true,
    validate:()=>[],bridge:{stageReview:true,async completeJson({prompt}){
      seen.push(JSON.parse(prompt))
      if(seen.length>1)return {decision:'repair',issues:['前后镜冲突'],
        patches:[{path:['shots',0,'spatial_lock','transition_reason'],value:value+seen.length,basis:'creative'}]}
      return {decision:'repair',issues:['CLIP_003 的 transition_reason 没有可见接点','还需确认字幕时长'],
        patches:[{path:['shots',0,'spatial_lock','transition_reason'],value,basis:'creative'}]}
    }}}
  await assert.rejects(reviewStage(options),/前后镜冲突/u)
  assert.equal(seen[1].draft.shots[0].spatial_lock.transition_reason,value)
  const feedback=seen[1].feedback.join(' ')
  assert.ok(feedback.includes(value))
  assert.match(feedback,/上一稿.*没有可见接点.*还需确认字幕时长/u)
  assert.equal(draft.shots[0].spatial_lock.transition_reason,'切入字幕')
})

test('同一走出动作的方向和收幅落点不重复计时，真正的第二次移动仍计入',async()=>{
  const {physicalBeats,stagingDefects}=await import('../src/storyboard/staging.mjs')
  const action='演员从起点向走出方向行进并走出门外；本镜止于演员走出后的落点。'
  const stage={timeline:[],windowSec:3,limit:2}
  const beats=physicalBeats(action)
  assert.equal(beats.length,1)
  assert.equal(beats[0].end,action.indexOf('门外'))
  assert.deepEqual(stagingDefects(stage,{action}),[])
  assert.equal(physicalBeats('演员走出，另一人随后走出。').length,2)
  assert.equal(physicalBeats('演员走出，又走进，随后再次走出。').length,3)
  assert.equal(physicalBeats('演员走出门外；本镜止于演员再次走出后的落点。').length,2)
  assert.equal(physicalBeats('演员走出门外；本镜止于另一人走出后的落点。').length,2)
  assert.equal(physicalBeats('演员向走出方向行进。').length,1)
})
