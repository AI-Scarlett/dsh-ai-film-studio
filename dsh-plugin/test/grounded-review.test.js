import assert from 'node:assert/strict'
import test from 'node:test'
import {developStory} from '../src/story-development.mjs'
import {GATE0_RULES} from '../src/production/story-acts.mjs'
import {events,body,prose,plan} from './fixtures/gate-evidence.mjs'
import {checkExtraction} from '../src/story-evidence.mjs'
import {writeReadableStory} from '../src/ai.mjs'
import {closingOpinionIssue} from '../src/story-utterances.mjs'

const rule='AI_BUDGET_EXCEEDED'
const issue={rule_id:rule,status:'FAIL',field:'five_act_narrative',fix_instruction:'压缩叙述，确保成片不超过25秒。'}
async function run(retry,requirement){
 const calls=[],bible=plan()
 bible.visual_events[2].preconditions.P1='小秋库房'
 const out=await developStory({completeJson:async r=>{
  if(r.label.includes('圣经1'))return bible
  if(!r.label.includes('Gate0'))return {}
  calls.push(r)
  const total=String(JSON.parse(calls[0].prompt.split('\n').at(-1)).five_act_narrative.total_char_count)
  const claim={...issue,evidence:total}
  if(r.repair)return {checks:retry(claim)}
  return {checks:GATE0_RULES.map(rule_id=>rule_id===rule?claim:{rule_id,status:'PASS',evidence:rule_id==='DRAMA_FLAT_ENDING'?events[2]:events[0]})}
 }},{logline_idea:body,requirement},{prose,originalProse:body,faithfulProse:true,targetSec:25,repairLimit:0,sparseStateReview:true})
 return {calls,out}
}
test('仅凭总字数退整份五幕先补证，不因重复无依据否决重写正文',async()=>{
 const {out,calls}=await run(c=>[c])
 assert.equal(calls.length,2)
 assert.match(calls[1].system,/仅引用.*总字数/u)
 assert.equal(out.reason,'GATE0')
 assert.equal(out.handoff,null)
 assert.equal(out.failed_items[0].review_gap,true)
})
test('补证发现动作超时仍退稿，明示字数限制及全文朗读保留原否决',async()=>{
 const real={...issue,evidence:events[0],fix_instruction:'取回货箱动作超时。'}
 const {out,calls}=await run(()=>[real])
 assert.equal(calls.length,2)
 assert.equal(out.reason,'STORY_REVISION')
 assert.equal(out.failed_items[0].evidence,real.evidence)
 for(const text of ['正文最多10字','全文朗读']){
  const r=await run(()=>[],text)
  assert.equal(r.calls.length,1)
  assert.equal(r.out.reason,'STORY_REVISION')
 }
})
const actions=(q,a,extra={})=>checkExtraction({world_and_assets:{core_scenes:[{}],characters:[{name:'小秋',motivation:'回家'}]},
 visual_events:[{required_actions:a,required_characters:[],required_props:[],required_visual_evidence:[],speech:[],...extra}]},{body:q,events:[q]})
test('推上船后另列本人登船为重复，已在船上和回头动作不重复',()=>{
 const q='同伴不等小秋答应，就把他推上去。'
 const a='同伴把小秋推上小舟。'
 const check=(b,c=a)=>actions(q,[c,b]).map(x=>x.message).join()
 assert.match(check('小秋登上小舟；原文未载是否回应。'),/重复登船/u)
 for(const b of ['小秋登上小舟后回头。','小秋已在小舟上。','小秋又登上小舟。','阿明登上小舟。'])
  assert.doesNotMatch(check(b),/重复登船/u)
 assert.doesNotMatch(check('小秋登上小舟。','同伴把小秋推到船边。'),/重复登船/u)
})
test('仅抽象风气变化不能充当空场可见依据，具体事件有据时不拦',()=>{
 const q='不久，当地风气一齐改变，和顺兴起。'
 const a=['呈现当地风气改变及和顺兴起的结果。']
 const only={required_visual_evidence:['当地风气发生改变。','和顺兴起。']}
 assert.match(actions(q,a,only).map(x=>x.message).join(),/风气/u)
 assert.deepEqual(actions(q,[...a,'村民在门口排队读书。'],{...only,required_characters:['C1']}),[])
 assert.deepEqual(actions('大风将树吹倒。',['树倒下。'],{required_visual_evidence:['倒地的树。']}),[])
})
test('有署名评价的篇末反问与人物问话分开核验',()=>{
 const q='先生之言当矣，但不食不窃，岂不美欤。'
 const tail='先生这番话是对的；但若不吃也不偷，岂不是更好吗。'
 const issue=(src,v)=>closingOpinionIssue(src,{body:'众人离去。\n'+v,events:['众人离去。',v],ending:v})
 assert.match(issue(q,tail),/评语/u)
 assert.equal(issue('问道：「'+q+'」',tail),'')
 assert.equal(issue(q,'小秋问：「'+tail+'」'),'')
 assert.equal(issue(q,'小秋叹了一声，转身离开。'),'')
})
test('空动作和状态缺项同时存在，连续两次原样回复后停止并保留两项问题',async()=>{
 const b=plan(),calls=[]
 b.visual_events[0].required_actions=[]
 b.visual_events[2].preconditions.P1='小秋库房'
 b.visual_events[1].end_state.K1='已读名册'
 const out=await developStory({completeJson:async r=>{
  calls.push(r)
  if(r.label.includes('圣经1'))return b
  return {patches:[{field:'visual_events.0.required_actions',value:[]}]}
 }},{logline_idea:body},{prose,originalProse:body,faithfulProse:true,targetSec:25,repairLimit:4,sparseStateReview:true})
 assert.equal(calls.length,3)
 assert.equal(out.reason,'PRE_CHECK')
 assert.deepEqual(out.failed_items.map(x=>x.field),['visual_events.0.required_actions','visual_events.1.preconditions'])
 assert.equal(out.handoff,null)
})
async function preview(last,ending,event,structured=true){
 const first=['小秋跟着父亲来到河边。','父亲拾起旧船桨。','小秋伸手接了过去。','他们把小船划回了村口。']
 const draft={title:'回家',body:[...first,last].join('\n'),events:[...first,event],ending,
 character_bios:[{name:'小秋',tier:'A',background:'跟随父亲来到河边。',portrait:'伸手接过了父亲的旧船桨。',inner:'原文未说明心理。',relationships:'与父亲共同划船。',behavior:'拿起船桨。',choice:'接过船桨后和父亲一起划船回村。',evidence:'小秋伸手接了过去。'}]}
 let p
 await assert.rejects(writeReadableStory({stageReview:true,completeJson:async r=>{
  if(r.label.startsWith('故事首稿'))return draft
  p=JSON.parse(r.prompt)
  throw Error('independent')
 }},{mode:'use',inputKind:'prose',seed:'小秋与父归家。',duration:'30秒'},{provider:'test',model:'fixture'},
 {production:true,draftSchema:structured}),/independent/u)
 assert.equal(draft.ending,ending)
 assert.equal(draft.body,p.draft.body)
 return p
}
test('整段误作末句且末事件正好是完整末句，交独审前按正文单独取值',async()=>{
 const last='小秋收好船桨。父亲把船系在岸边。',e='父亲把船系在岸边。'
 const p=await preview(last,last,e)
 assert.equal(p.draft.ending,e)
 assert.deepEqual(p.errors,[])
 assert.equal((await preview(last,last,e,false)).draft.ending,last)
 assert.equal((await preview(last,last,'把船系在岸边。')).draft.ending,last)
 const quote='小秋说：「到家了。」父亲把船系在岸边。'
 assert.equal((await preview(quote,quote,e)).draft.ending,quote)
})
