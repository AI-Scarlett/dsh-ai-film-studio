import test from 'node:test'
import assert from 'node:assert/strict'
import {proseActionErrors} from '../src/story-utterances.mjs'
import {developStory} from '../src/story-development.mjs'
import {GATE0_RULES} from '../src/production/story-acts.mjs'
import {events,body,prose,plan} from './fixtures/gate-evidence.mjs'
const check=(seed,lines)=>proseActionErrors(seed,{body:lines.join('\n'),events:lines,character_bios:[{name:'甲'}]}).join()
test('自往数为责数，不能新增次数，否定与明示频次不拦截',()=>{
 const seed='二人不相得，自往数某，肆言极骂。'
 for(const v of ['他亲自前往多次数落某人。','他亲自前去反复责备某人。','他自己去了，多次指责某人。'])
  assert.match(check(seed,[v]),/责骂次数/u)
 for(const v of ['他没有亲自前往多次数落某人。','他亲自前往数落某人。','他说：「他亲自前去多次责骂。」'])
  assert.doesNotMatch(check(seed,[v]),/责骂次数/u)
 assert.doesNotMatch(check(seed.replace('自往','屡次自往'),['他亲自前往多次数落。']),/责骂次数/u)
})
test('仅载犯法背景，不能单列成没有可见行动的一场',()=>{
 const raw='某作县令，有一老翁犯法，某以酒罚之。'
 const a='某任县令时，有一老翁犯法。',b='某罚他喝酒。'
 assert.match(check(raw,[a,b]),/events\[0\].*犯法/u)
 for(const lines of [[a+b,'他停了。'],['老人偷了物件，因此犯法。',b],['老人说：「有人犯法。」',b]])
  assert.doesNotMatch(check(raw,lines),/犯法/u)
 assert.doesNotMatch(check('某作县令，老翁盗窃被捕。',[a,b]),/犯法/u)
})
test('潜觇只表示暗中窥察，无据不指定进入地点',()=>{
 const source='乃令二勇士持兵器潜觇之。初无所睹。'
 assert.match(check(source,['他命两名勇士持兵器，潜入窥看。']),/潜觇/u)
 for(const s of ['勇士暗中窥看。','他没有潜入窥看。','他说：「潜入窥看。」'])
  assert.doesNotMatch(check(source,[s]),/潜觇/u)
 assert.doesNotMatch(check(source.replace('潜觇','入观潜觇'),['勇士潜入窥看。']),/潜觇/u)
})
test('结尾长引语列举的多项数量被重复转述，保留原话，不阻断原文已有后续',()=>{
 const line='他说：「师云有符，以三尺布，一斗米，一只鸡，一斗酒，受得此法。」'
 const tail='他说，先前用三尺布、一斗米、一只鸡和一斗酒换得法术。'
 const lines=['甲来。','乙来。','甲问。',line,tail]
 assert.match(check(line,lines),/末段.*原话/u)
 assert.doesNotMatch(check(line+tail,lines),/末段.*原话/u)
 assert.doesNotMatch(check(line,[...lines.slice(0,4),'他说，另有三尺布。']),/末段.*原话/u)
})
for(const value of ['29','"targetSec":29'])test('仅用目标时长 '+value+' 作证仍须补证，明确展示可见动作下限，接受真实时长否决',async()=>{
 const calls=[],bible=plan(),key='AI_BUDGET_EXCEEDED'
 bible.visual_events[2].preconditions.P1='小秋库房'
 const out=await developStory({completeJson:async r=>{
  if(r.label.includes('圣经1'))return bible
  if(!r.label.includes('Gate0'))return {}
  calls.push(r)
  if(r.repair)return {checks:[{rule_id:key,status:'FAIL',field:'five_act_narrative.act_1_setup',evidence:events[0],fix_instruction:'走位和停顿时间不足'}]}
  return {checks:GATE0_RULES.map(rule_id=>({rule_id,status:'PASS',evidence:rule_id===key?value:rule_id==='DRAMA_FLAT_ENDING'?events[2]:events[0]}))}
 }},{logline_idea:body},{prose,originalProse:body,faithfulProse:true,targetSec:29,repairLimit:0,sparseStateReview:true})
 assert.equal(calls.length,2)
 assert.match(calls[1].system,/目标秒数.*证据/u)
 assert.match(calls[1].system,/动作时长下限/u)
 assert.equal(out.reason,'STORY_REVISION')
 assert.equal(out.failed_items[0].fix_instruction,'走位和停顿时间不足')
})
async function repairKnowledge(patch,limit=1,registered=false){
 const bible=plan(),calls=[]
 bible.visual_events[2].preconditions.P1='小秋库房'
 const v=bible.visual_events[1]
 if(!registered){
  bible.world_and_assets.core_props.pop()
  Object.assign(v,{required_props:[],preconditions:{},end_state:{}})
 }
 v.end_state.K1='小秋已知去向'
 const fix={field:'visual_events.1.preconditions',value:{K1:'小秋尚未知去向'}}
 const out=await developStory({completeJson:async r=>{
  calls.push(r)
  if(r.label.includes('圣经1'))return bible
  if(r.label.includes('圣经2'))return patch
  if(r.label.includes('圣经3'))return {patches:[fix]}
  return {}
 }},{logline_idea:body},{prose,originalProse:body,faithfulProse:true,targetSec:29,repairLimit:limit,sparseStateReview:true})
 return {out,calls}
}
test('知情键缺失不授权登记下一场物件，整表和叶字段都不能夹带',async()=>{
 const field='visual_events[1].preconditions'
 for(const patch of [
   {patches:[{field,value:{K1:'未获知',P1:'库房'}}]},
   {patches:[{field:field+'.P1',value:'库房'}]},
   {patches:[{field:'visual_events.1.required_props',value:['P1']}]},
   {visual_events:[{},{preconditions:{K1:'未获知',P1:'库房'}}]}
 ]){
  const {out,calls}=await repairKnowledge(patch)
  assert.match(calls[1].prompt,/只补知情/u)
  assert.equal(out.failed_items[0].code,'PATCH_REJECTED')
  const v=out.bible.visual_events[1]
  assert.deepEqual(v.preconditions,{})
  assert.deepEqual(v.required_props,[])
  assert.deepEqual(v.end_state,{K1:'小秋已知去向'})
 }
})
test('在原预算内按原稿重交，真实道具已有登记时不收窄授权',async()=>{
 const patch={patches:[{field:'visual_events.1.preconditions.P1',value:'库房'}]}
 const {out,calls}=await repairKnowledge(patch,2)
 assert.match(calls[2].prompt,/整份补丁未采用/u)
 assert.deepEqual(out.bible.visual_events[1].preconditions,{K1:'小秋尚未知去向'})
 const a=await repairKnowledge(patch,1,true)
 assert.doesNotMatch(a.calls[1].prompt,/只补知情/u)
})
import {writerBrief} from '../src/crew/writer-contract.mjs'
test('分批仅交本批事件，全片梗概在首尾两批保持一致',()=>{
 const events=[{id:'E1',text:'开场动作'},{id:'E2',text:'结尾动作'}]
 const handoff={logline:'他拾到钥匙，终于打开门。',secret:'内部记录'}
 const project={auto_draft:true,story_handoff:handoff,writer_source:{events}}
 for(const e of events){
  const brief=writerBrief(project,[e.id])
  assert.ok(brief.includes(handoff.logline))
  assert.match(brief,/全片.*logline.*本批/u)
  assert.ok(!brief.includes(handoff.secret))
  const data=JSON.parse(brief.split('\n').at(-1))
  assert.deepEqual(data.beats.map(t=>t.id),[e.id])
 }
 for(const p of [{...project,auto_draft:false},{...project,writer_source:{oii:true,shots:events}}])
  assert.ok(!writerBrief(p,['E1']).includes(handoff.logline))
 assert.ok(!writerBrief(project).includes(handoff.logline))
})
import {physicalBeats,stagingDefects} from '../src/storyboard/staging.mjs'
test('不演示钱物或物理交接，既不扣交接时间也不漏后续实交',()=>{
 const stage={windowSec:2.001,limit:1,timeline:[]}
 for(const action of ['不演示交易对象、钱物或物理交接。','没有发生物理交接。','不安排实物交接。','不演示交接。','本镜不发生物理交接。']){
  assert.deepEqual(physicalBeats(action),[],action)
  assert.deepEqual(stagingDefects(stage,{action}),[],action)
  assert.deepEqual(physicalBeats(action+'小贩随后递给他一枚铜钱。').map(b=>b.verb),['递给'])
 }
 for(const action of ['实际发生物理交接。','没有犹豫，交接钱物。','不演示交易对象，二人交接。','不能不发生物理交接。','不演示交易对象、随即交接。','不演示交接流程，随后交接。']){
  assert.match(stagingDefects(stage,{action})[0],/3\.15/u,action)
 }
})
test('补知情时允许原样回传空道具表和另一端，实际改动则整批撤回',async()=>{
 for(const same of [true,false]){
  const {out}=await repairKnowledge({patches:[
    {field:'visual_events.1.preconditions',value:{K1:'小秋尚未知去向'}},
    {field:'visual_events.1.required_props',value:[]},
    {field:'visual_events.1.end_state',value:{K1:same?'小秋已知去向':'改成另一人已知'}}
  ]})
  const row=out.bible.visual_events[1]
  assert.deepEqual(row.preconditions,same?{K1:'小秋尚未知去向'}:{})
  assert.deepEqual(row.end_state,{K1:'小秋已知去向'})
  if(!same)assert.equal(out.failed_items[0].code,'PATCH_REJECTED')
 }
})
