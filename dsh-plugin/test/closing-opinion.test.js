import test from 'node:test'
import assert from 'node:assert/strict'
import {proseActionErrors,sourceChecks} from '../src/story-utterances.mjs'
import {writeReadableStory} from '../src/ai.mjs'

const endings=[
 ['咸以至孝所感。','众人都认为，这是他的至孝所感。'],
 ['此成笑耳。','此成笑耳。'],
 ['鞠爱过于所生。','他对小明的爱护，超过了对亲生孩子的爱。']
]
function sample(tail){
 const parts=['小明跟着父亲来到河边。','父亲拾起旧船桨。','小明伸手接了过去。','他们把小船划回了村口。',tail]
 return {title:'归家',body:parts.join('\n'),ending:tail,events:parts,character_bios:[]}
}
for(const [source,tail] of endings)test('纯评语留在正文，单列事件须复核 '+source,()=>{
 const seed='二人归。'+source,draft=sample(tail)
 const errors=(s,d)=>proseActionErrors(s,d).join()
 assert.match(errors(seed,draft),/events\[4\].*评语/u)
 assert.match(sourceChecks(seed),/评语/u)
 assert.doesNotMatch(errors(seed,{...draft,events:draft.events.slice(0,-1)}),/评语/u)
 for(const other of ['二人归。','甲说：「'+source+'」','二人归。'+source+'众人鼓掌。'])
  assert.doesNotMatch(errors(other,draft),/评语/u)
 for(const text of ['众人起身。'+tail,'甲说：「'+tail+'」',tail+'他转身离开。','众人大笑。','众人终于发现了失物。'])
  assert.doesNotMatch(errors(seed,sample(text)),/评语/u)
})
test('独立审稿仍能看见末段、原结局和最后的实际动作，原始回包不变',async()=>{
 const seed='二人归。此成笑耳。'
 const draft=sample('此成笑耳。'),saved=structuredClone(draft)
 draft.character_bios=[{name:'小明',tier:'A',background:'跟随父亲来到河边。',portrait:'伸手接过了父亲的旧船桨。',inner:'原文未说明心理。',relationships:'与父亲共同划船。',behavior:'拿起船桨。',choice:'接过船桨后和父亲一起划船回村。',evidence:'小明伸手接了过去。'}]
 let p
 const bridge={stageReview:true,completeJson:async r=>{
  if(r.label.startsWith('故事首稿'))return draft
  p=JSON.parse(r.prompt)
  throw Error('independent')
 }}
 await assert.rejects(writeReadableStory(bridge,{mode:'use',inputKind:'prose',seed,duration:'30秒'},
 {provider:'offline',model:'fixture'},{production:true,draftSchema:true}),/independent/u)
 assert.equal(p.draft.body,saved.body)
 assert.equal(p.draft.ending,saved.ending)
 assert.deepEqual(p.errors,[])
 assert.deepEqual(p.draft.events,saved.events.slice(0,-1))
 assert.deepEqual(draft.events,saved.events)
})
import {reviewStage} from '../src/stage-review.mjs'
test('正文和摘录修改因漏交末句撤回时，复核保留原异议，不只提示末句',async()=>{
 const draft=sample('二人回家。')
 const edited=sample('父子到家了。')
 const replies=[]
 await assert.rejects(reviewStage({stage:'story_preview',selection:{model:'fixture'},source:{original:draft.body},draft,
   storyEvents:true,proseRecheck:true,repairLimit:4,verifyLastRepair:true,allowPatch:()=>true,
   validate:d=>d.body.endsWith(d.ending)?[]:['正文或结尾不一致，ending 须逐字复制当前 body 末句，含末尾标点'],
   bridge:{stageReview:true,completeJson:({prompt})=>{
    replies.push(JSON.parse(prompt))
    if(replies.length>1)throw Error('stop')
    return {decision:'repair',issues:['身份归属没有依据。','核对实际到达地点。'],
      patches:['body','events'].map(k=>({path:[k],value:edited[k],basis:'source'}))}
   }}}),/stop/u)
 assert.deepEqual(replies[1].draft,draft)
 assert.match(replies[1].feedback.join(),/身份归属没有依据.*实际到达地点/u)
 assert.match(replies[1].feedback.join(),/同步.*ending/u)
})
test('职业和考试顺序未明示时先给来源约束，明确的复试不拦截',()=>{
 assert.match(sourceChecks('有一人，不记其名，以烧炼为业。'),/职业.*身份/u)
 assert.match(sourceChecks('遂去二犬，乃改为言。再次，退解头为第六十五人。'),/名次.*另一次考试/u)
 assert.doesNotMatch(sourceChecks('再次，另行考试，退解头为第六十五人。'),/另一次考试/u)
 assert.doesNotMatch(sourceChecks('有一方士，不记其名，以烧炼为业。'),/职业.*身份/u)
})
import {implicitSubjectGuide,passiveSubjectErrors} from '../src/story-utterances.mjs'
test('被动句后省略主语，跨岗不能将后句动作自动归给上一施事',()=>{
 const seed='复为识者所诮，追而耻之，以至自经。'
 const text='他又被识者讥笑，追而耻之，终于离开。'
 const merged='识者讥笑并追而耻之'
 const check=(source,body,value)=>passiveSubjectErrors(source,body,{visual_events:[{description:value,required_actions:[value],required_visual_evidence:[value]}]})
 assert.match(implicitSubjectGuide(seed,text),/主语/u)
 assert.deepEqual(check(seed,text,merged).map(x=>x.field),['description','required_actions','required_visual_evidence'].map(k=>'visual_events.0.'+k))
 for(const line of ['他被识者讥笑，追而耻之。','甲说：「识者讥笑并追而耻之。」','识者讥笑。','未说明识者讥笑并追而耻之'])assert.deepEqual(check(seed,text,line),[])
 assert.deepEqual(check(seed.replace('，追','，识者追'),text,merged),[])
 assert.deepEqual(check(seed,text.replace('，追','，识者追'),merged),[])
})
