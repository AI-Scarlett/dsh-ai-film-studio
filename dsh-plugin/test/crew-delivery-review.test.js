import assert from 'node:assert/strict'
import test from 'node:test'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {ROLES} from '../src/crew/roles.mjs'
import {repairTargets} from '../src/crew/first-pass.mjs'
import {coverageIssues} from '../src/crew/workflow.mjs'

const shot_id='CLIP_001',batch=[{shot_id}]
const pass={decision:'pass',issues:[],patches:[]}
const video={shots:[{shot_id,camera_intent:'固定双人中景',performance_intent:'手指仍轻颤',
  action_sequence:{起势:'手指扶住杯子',物理过程:'将杯子推向客人',落点:'保持手指微颤'}}]}
const prompt='店主推给客人一只白瓷杯，松手后手指仍微颤。'
const issue={severity:'B',location:shot_id,problem:'交接提前到本镜',responsible_agent:'06',
  evidence:prompt,suggestion:'本镜只推杯，下一镜才松手'}
const review={reviews:[{shot_id,verdict:'REVISION_REQUIRED',issues:[issue],rework_tasks:[],
  context_compared:[shot_id],prompt_quote:prompt,visual_check:'店主完成了松手动作',
  audio_check:'没有对白或额外声源',combined_check:'交接提前影响下一镜动作'}]}
async function check(id,draft,answer=pass,opts={}){
  const requests=[]
  const out=await reviewCrewBatch({role:ROLES.find(r=>r.id===id),batch,draft,
    selection:{provider:'fixture',model:'offline'},autoDraft:true,checkShot:()=>[],
    finalTexts:new Map([[shot_id,prompt]]),bridge:{stageReview:true,completeJson:async req=>{
      requests.push(req.system)
      return answer
    }},...opts})
  return {...out,system:requests[0]}
}

test('11 编译前复核不要求短意图复抄摄影参数和声轨，越权或真实冲突仍须拦截',async()=>{
  const {draft,system}=await check('11',video)
  assert.deepEqual(draft,video)
  assert.match(system,/编译前.*camera_intent.*performance_intent.*短意图.*编译器.*05摄影参数.*音频路由/)
  assert.match(system,/持续状态和收势.*实际与摄影、表演或声源冲突/)
  assert.doesNotMatch((await check('11',video,pass,{autoDraft:false})).system,/编译前的动作草稿/)
  const message='摄影表遗漏了主光方向'
  const ticket={owner:'05',code:'camera',message,shot_ids:[shot_id]}
  await assert.rejects(check('11',video,{decision:'route',issues:[message],patches:[],tickets:[ticket]},
    {ticketScope:{ids:[shot_id],owners:['05']}}),e=>e.code==='STAGE_REVIEW_BLOCKED' &&
      e.report.tickets[0]?.owner==='05' && e.report.tickets[0]?.severity==='error')
})

test('12 已列明的退回问题即使没有重复工单也会派单，保留原有退回与证据检查',async()=>{
  const {draft,system}=await check('12',review)
  assert.match(system,/issues 和 rework_tasks.*A\/B 项无需重复.*保留退回结论/)
  assert.match(system,/staging.timeline.*acting_evidence.*真实|staging.timeline.*acting_evidence.*矛盾仍须退回/)
  assert.deepEqual(draft,review)
  assert.deepEqual(coverageIssues('12',draft,batch),[shot_id+' 终审未通过'])
  const preview={clips:[{id:shot_id,prompt,reviewState:'rework'}]}
  const fixes=repairTargets(draft,preview)
  assert.deepEqual([...fixes.tasks.get('06')],[[shot_id,issue.suggestion]])
  preview.clips[0].prompt='已变化的投喂正文'
  const stale=repairTargets(draft,preview)
  assert.equal(stale.tasks.has('06'),false)
  assert.equal(stale.rejected.length,1)
  const unassigned=structuredClone(draft)
  delete unassigned.reviews[0].issues[0].responsible_agent
  assert.match(coverageIssues('12',unassigned,batch).join(),/唯一责任岗/)
  const approved={reviews:[{...draft.reviews[0],verdict:'APPROVED',issues:[]}]}
  assert.doesNotMatch((await check('12',approved)).system,/issues 和 rework_tasks/)
})

const listener={shot_id,character_id:'C1',start_pose:'望着对方',end_pose:'安静听着',
  micro_timeline:[{time:'1–3',action:'等对方说完，保持原姿态。'}],listening_response:'安静听着'}
const acting={shot_performances:[listener]}
const cut={shot_id,action:'阿青在听',reaction:'目光停在对方身上',edit_cue:'留出收势，再切至阿青摇头回应。'}
const scope={batch:[cut],cast:[{id:'C1',name:'阿青'},{id:'C2',name:'李伯'}]}
test('06 复核不把人物小传中的切后动作补入当镜，错误补丁整批拒收',async()=>{
  const inputs=[]
  const out=await check('06',acting,pass,{...scope,bridge:{stageReview:true,completeJson:async req=>{
    inputs.push(JSON.parse(req.prompt))
    if(inputs.length>1)return pass
    return {decision:'repair',issues:['角色 arc 提到摇头'],patches:[
      {path:['shot_performances',0,'micro_timeline',0,'action'],value:'听完后轻轻摇了摇头并微笑',basis:'source'},
      {path:['shot_performances',0,'listening_response'],value:'听完后微笑',basis:'source'}]}
  }}})
  assert.equal(inputs.length,2)
  assert.match(inputs[1].feedback.join(),/CLIP_001 C1 的摇头.*安排在切后/)
  assert.deepEqual(out.draft,acting)
  assert.deepEqual(out.report.changes,[])
  assert.match((await check('06',acting,pass,scope)).system,/edit_cue.*切后.*psychology.arc.*不能决定具体镜次/)
})

test('06 已提前演出的动作不得直接放行，人物、镜号、否定句及下镜提示不混用',async()=>{
  const early={...listener,end_pose:'点点头后看向对方'}
  const scene={...scope,batch:[{...cut,edit_cue:'保持原位。下一镜才阿青点头。'}]}
  await assert.rejects(check('06',{shot_performances:[early]},pass,scene),
    e=>e.code==='STAGE_REVIEW_BLOCKED' && e.message.includes('点头'))
  for(const note of ['不提前点头','点头留给下一镜','切后点头','点头前保持静止','听李伯点头示意']){
    const valid={shot_performances:[{...listener,listening_response:note},{...early,character_id:'C2'}]}
    assert.deepEqual((await check('06',valid,pass,scene)).draft,valid)
  }
  const next={...early,shot_id:'CLIP_002'}
  const both={shot_performances:[listener,next]}
  assert.deepEqual((await check('06',both,pass,{...scene,batch:[...scene.batch,next]})).draft,both)
})

test('06 未明确指定切后动作、同名歧义、前镜切入、当镜已有相同动作时不改变请求',async()=>{
  for(const change of [
    {batch:[{...cut,edit_cue:'从上镜切至阿青摇头回应'}]},
    {batch:[{...cut,edit_cue:'不要再切至阿青摇头'}]},
    {batch:[{...cut,edit_cue:'再切至李伯摇头'}]},
    {batch:[{...cut,action:'阿青摇摇头'}]},
    {batch:[{...cut,staging:{timeline:[{cue:'摇头'}],windowSec:8,limit:2}}]},
    {cast:[...scope.cast,{id:'C3',name:'阿青'}]},
    {autoDraft:false}
  ])assert.doesNotMatch((await check('06',acting,pass,{...scope,...change})).system,/psychology.arc/)
})

test('已按道具登记的穿戴物仍逐镜核对，无证据不推定已穿戴',async()=>{
 const draft={props:[{prop_id:'P',state_timeline:[{shot_id,holder:'C',position:'佩戴于脸部'}]}],costumes:[]}
 const text=(await check('09',draft)).system
 assert.match(text,/逐镜核实实际佩戴人.*不为同一物件重复创建服装.*归属错误/)
 draft.props[0].state_timeline[0].position='手中'
 assert.doesNotMatch((await check('09',draft)).system,/不为同一物件重复创建服装/)
})
