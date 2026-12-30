import test from 'node:test'
import assert from 'node:assert/strict'
import {actorTimingText} from '../src/crew/semantic-review.mjs'
import {stagingDefects} from '../src/storyboard/staging.mjs'
import {doctorProjection,localFinding,resolveCitations} from '../src/crew/doctor-citations.mjs'

test('不把已在另一演员起姿中出现的双手再算到回应者名下',()=>{
  const action='看见老师举起并张开的双手后，举起自己的双手回应。'
  const row={shot_id:'C3',character_id:'A',micro_timeline:[{action}]}
  const peer={shot_id:'C3',character_id:'B',start_pose:'站在讲台旁，双手张开。'}
  const cast=[{id:'B',name:'老师'}]
  const stage={timeline:[{cue:'举起双手',kind:'gesture'}],limit:1,windowSec:2.116}
  const read=(other,people=cast)=>actorTimingText(row,[row,other],people)
  assert.match(stagingDefects(stage,{action})[0],/超出/u)
  assert.deepEqual(stagingDefects(stage,{action:read(peer)}),[])
  assert.equal(row.micro_timeline[0].action,action)
  for(const wrong of [{start_pose:'双手尚未张开'},{shot_id:'C2'},{character_id:'A'}])assert.equal(read({...peer,...wrong}),action)
  assert.equal(read(peer,[...cast,{id:'C',name:'老师'}]),action)
  row.micro_timeline.push({action:'放下双手，再次举起双手。'})
  assert.match(stagingDefects(stage,{action:read(peer)})[0],/超出/u)
})

test('空道具编号与文字状态须在唯一场次逐项相等，编辑本岗据此复核，不能凭空登记',()=>{
  const block={scene_block_id:'E002',prop_ids:[],prop_states:['桌上有刻痕。']}
  const script={scene_blocks:[block]}
  const issue={issue_id:'E002-PROP',location:'E002，prop_ids / prop_states',original_content:'"prop_ids":[],"prop_states":["桌上有刻痕。"]',evidence:'桌子未登记。'}
  const draft=doctorProjection({issues:[issue]},script).draft
  const message='E002-PROP：无原文编号，不能要求补编号。'
  const route={decision:'route',issues:[message],patches:[],tickets:[{owner:'02',code:'source_conflict',shot_ids:['E002'],message}]}
  const correction=localFinding(draft,route,script)
  assert.equal(correction.id,issue.issue_id)
  assert.match(correction.input.field_definitions,/已有编号/u)
  for(const v of ['"prop_states":["桌上有刻痕。"]',issue.original_content.replace('有','无'),issue.original_content.replace('[]','["P3"]'),issue.original_content+',"prop_ids":[]'])
    assert.equal(resolveCitations({...issue,original_content:v},script),null)
  assert.equal(resolveCitations({...issue,location:'E001'},script),null)
  assert.equal(resolveCitations(issue,{scene_blocks:[block,block]}),null)
  assert.equal(localFinding(draft,{...route,tickets:[{...route.tickets[0],shot_ids:['E001']}]},script),undefined)
})

test('表演时长超限只记录计算项和镜号，保留原错误，不存动作原句，不按复核次数重复记录',async()=>{
 const {reviewCrewBatch}=await import('../src/crew/semantic-review.mjs')
 const {ROLES}=await import('../src/crew/roles.mjs')
 const shot_id='CLIP_005',character_id='C001'
 const role=ROLES.find(r=>r.id==='06'),stage={timeline:[],limit:1,windowSec:3.086}
 const shot={shot_id,character_ids:[character_id],staging:stage,dialogue:''}
 const draft={shot_performances:[{shot_id,character_id,start_pose:'站在门边',end_pose:'拿着信件',
   micro_timeline:[{time:'0-3s',action:'递给客人一封私人信件'}]}]}
 const records=[],errors=[]
 const bridge={stageReview:true,completeJson:async req=>{
  errors.push(JSON.parse(req.prompt).errors)
  return {decision:'pass',issues:[],patches:[]}
 }}
 await assert.rejects(reviewCrewBatch({bridge,selection:{provider:'test',model:'fixture'},role,autoDraft:true,
    source:'',draft,checkShot:()=>[],batch:[shot],onTimingDefect:e=>records.push(e)}),e=>e.code==='STAGE_REVIEW_BLOCKED')
 assert.match(errors[0].join(),/连同起落幅至少需 3.15/u)
 assert.deepEqual(records,[{shot_id,row:0,reason:'duration',requiredMs:3150,windowMs:3086,limit:1,count:1,beats:[['exchange',2400]]}])
})
