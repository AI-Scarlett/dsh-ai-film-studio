import test from 'node:test'
import assert from 'node:assert/strict'
import {checkTickets} from '../src/review-policy.mjs'
import {reviewStage} from '../src/stage-review.mjs'
import {runCrewRole} from '../src/crew/runner.mjs'
import {ROLES} from '../src/crew/roles.mjs'
import {sourceKey,dependencies} from '../src/crew/workflow.mjs'
import {crewSnapshot} from '../src/production/run-store.mjs'
const pass={decision:'pass',issues:[],patches:[]}
const selection={provider:'test',model:'mock'}
const clip=(shot_id,source_shot_id,event,line)=>({shot_id,source_shot_id,event_ids:[event],dialogue_ids:line?[line]:[]})
const clips=[clip('CLIP_010','S007','E007','D005'),clip('CLIP_017','S011','E011','D011'),
  clip('CLIP_020','S013','E013','D013'),clip('CLIP_021','S013','E013'),clip('CLIP_022','S013','E013','D014'),clip('CLIP_007','S005','E005','D004')]
const scope={owners:['01'],ids:clips.map(c=>c.shot_id),clips}
const ticket=(message,shot_ids,code='speech_window',owner='04')=>({message,shot_ids,code,owner})
const notice=(tickets,decision='warn')=>({decision,issues:tickets.map(t=>t.message),tickets,patches:[]})
const checked=(...tickets)=>checkTickets(notice(tickets),{scope,role_id:'01'})
test('bind advisory source and numeric aliases to the exact dialogue, never the clip of the same number',()=>{
  const result=checked(ticket('镜头07（E007）D005需试读',['07']),ticket('S011、S013／D013试读',['S011','S013']),
    ticket('D013 试读',['D013']))
  assert.deepEqual(result.tickets?.map(t=>t.shot_ids),[['CLIP_010'],['CLIP_017','CLIP_020'],['CLIP_020']])
  for(const t of [ticket('S007／D005试读',['CLIP_007']),ticket('S013需试读',['13']),ticket('S007／D013需试读',['07']),ticket('试读',['99']),ticket('S013／D013试读',['CLIP_021'])]){
    assert.equal(checked(t).error?.code,'unknown_shot')
  }
})
test('writer warning gets compact ticket correction even after two accepted repairs, with evidence and severity pinned',async()=>{
  const requests=[],msg='S013 对白试读'
  const result=await reviewStage({selection,stage:'crew_screenwriter',role_id:'01',draft:{note:'a'},ticketScope:scope,
    bridge:{stageReview:true,completeJson:async req=>{
      const p=JSON.parse(req.prompt);requests.push(p)
      if(requests.length<=2)return {decision:'repair',issues:['检查'],patches:[{path:['note'],value:String(requests.length),basis:'format'}]}
      if(requests.length===3)return notice([ticket(msg,['13'])])
      assert.equal(p.draft,undefined)
      assert.deepEqual(p.correction.issue_ids,['I1'])
      return {...notice([ticket('说明调整，保留试读',['CLIP_020'])]),issue_ids:['I1']}
    }}})
  assert.equal(result.draft.note,'2')
  assert.equal(result.report.status,'warning')
  assert.equal(result.report.tickets[0].message,msg)
})
function direction(extra={}){
  const shots=['CLIP_001','CLIP_002'].map(shot_id=>({shot_id,beat_id:'B',duration_sec:5,scene_id:'room',action:'转身',dialogue:'',character_ids:['C1','C2'],refs:['C1','C2','room']}))
  const project={project_id:'room',auto_draft:true,characters:[{character_id:'C3'}],shots,screenplays:[{version:1,body:'转身。'}],beats:[{beat_id:'B'}],storyboard_settings:{}}
  const state={history:[],outputs:{},trace:[],checkpoints:{},partial:{}}
  const docs={'01':{scene_blocks:[{scene_block_id:'B'}]},'02':{overall_score:92,issues:[]},'03':{characters:[{character_id:'C1'}]}}
  for(const role of ROLES.slice(0,3))state.outputs[role.id]={role_id:role.id,version:1,mode:'draft',status:'DRAFT',generation_status:'completed',
    source_key:sourceKey(project,role),dependencies:dependencies(role,state.outputs),data:docs[role.id]}
  const calls=[],reviews=[]
  const run=(decide,options={})=>runCrewRole({project,store:crewSnapshot(state,()=>{}),roleId:'04',model:selection,autoDraft:true,skip_upstream_reason:'test',
    bridge:{stageReview:true,complete:async req=>{
      const ids=req.prompt.match(/本批目标镜头：([^\n]+)/u)[1].split('、')
      calls.push(ids)
      return JSON.stringify({status:'REVIEW',shots:shots.filter(r=>ids.includes(r.shot_id)).map(r=>({...r,audience_focus:'人物目光',info_change:'交代视线落点',edit_cue:'视线停住后切',sound_design:'静默等待回应',narrative_purpose:'交代动作',action:'转身'+calls.length,
        shot_size_intent:'中景',spatial_lock:{axis_id:'A',positions:[{character_id:'C1'}],reference_ids:['C1'],...extra}}))})
    },completeJson:async req=>{const p=JSON.parse(req.prompt);reviews.push(p);return decide(p,reviews.length)}},...options})
  return {state,calls,reviews,run}
}
const self=notice([ticket('CLIP_001站位需要核实',['CLIP_001'],'coverage')],'route')
const append={decision:'repair',issues:['CLIP_001缺少演员站位'],patches:[{path:['shots',0,'spatial_lock','positions',1,'character_id'],value:'C2',basis:'source'}]}
for(const answer of [self,append])test('director '+answer.decision+' reissues only disputed shot then reviews both cuts before persistence',async()=>{
  const {run,calls,reviews,state}=direction()
  const {output}=await run((p,n)=>n===1?answer:pass)
  assert.deepEqual(calls,[['CLIP_001','CLIP_002'],['CLIP_001']])
  assert.equal(reviews.length,2)
  assert.deepEqual(reviews[1].draft.shots.map(r=>r.action),['转身2','转身1'])
  assert.deepEqual(output.data.shots.map(r=>r.action),['转身2','转身1'])
  assert.equal(output.stage_reviewed,true)
  assert.equal(state.history.length,1)
  assert.ok(state.trace.some(e=>e.kind==='batch_repair'&&e.shot_ids.join()==='CLIP_001'))
})
test('repeat local self-route, disabled budget or forged target cannot persist a delivery',async()=>{
  for(const [answer,opts,limit] of [[self,{},2],[self,{allowBatchRedesign:false},1],[notice([ticket('站位',['CLIP_999'],'coverage')],'route'),{},1]]){
    const {run,state,calls}=direction()
    await assert.rejects(run(()=>answer,opts),{code:'STAGE_REVIEW_BLOCKED'})
    assert.equal(calls.length,limit)
    assert.equal(state.history.length,0)
  }
})

test('unassigned estimates stay visible without becoming a whole-project rewrite or hiding hard errors',async()=>{
  const message='S013对白需试读'
  const opts={selection,stage:'crew_screenwriter',role_id:'01',draft:{note:'a'},ticketScope:scope,
    bridge:{stageReview:true,completeJson:async()=>notice([ticket(message,['S013']),ticket('D005预估需试读',['07'])])}}
  const {report}=await reviewStage(opts)
  assert.equal(report.status,'warning')
  assert.equal(report.tickets[0].unassigned,true)
  assert.deepEqual(report.tickets[0].shot_ids,[])
  assert.deepEqual(report.tickets[1].shot_ids,['CLIP_010'])
  await assert.rejects(reviewStage({...opts,validate:()=>['缺少原句']}),{code:'STAGE_REVIEW_BLOCKED'})
  for(const issue of ['试读发现台词缺失','试读发现漏词','语气犹豫']){
    await assert.rejects(reviewStage({...opts,bridge:{stageReview:true,completeJson:async()=>notice([ticket(issue,['S013'])])}}),{code:'STAGE_REVIEW_BLOCKED'})
  }
})

test('correction with a restated issue cannot move its shot to an unrelated target or change its owner',async()=>{
  for(const [ids,owner] of [[['CLIP_017'],'01'],[['CLIP_010'],'03']]){
    const opts={selection,stage:'crew_director',role_id:'04',draft:{},ticketScope:{...scope,owners:['01','03']}}
    let calls=0
    const bridge={stageReview:true,completeJson:async()=>++calls===1?notice([ticket('动作异常',['CLIP_010'],'bad','01')],'route'):
      {...notice([ticket('重述动作',ids,'continuity',owner)],'route'),issue_ids:['I1']}}
    await assert.rejects(reviewStage({...opts,bridge}),e=>e.report?.ticket_errors.at(-1).code==='scope_changed' && !e.report.tickets.length)
    assert.equal(calls,4)
  }
})

test('a registered offscreen bystander may remain in blocking notes without an image slot, never an unregistered actor or reference',async()=>{
  for(const [actor,side,refs,ok] of [['C3','offscreen',['C1'],true],['C3','left',['C1'],false],['C9','offscreen',['C1'],false],['C3','offscreen',['C1','C3'],false]]){
    const {run,state}=direction({positions:[{character_id:actor,screen_side:side}],reference_ids:refs})
    if(ok){
      const {output}=await run(()=>pass)
      assert.equal(output.stage_reviewed,true)
    }else{
      await assert.rejects(run(()=>pass,{allowBatchRedesign:false}),{code:'STAGE_REVIEW_BLOCKED'})
      assert.equal(state.history.length,0)
    }
  }
})
test('a contradictory explicit source and dialogue cannot redirect a hard ticket to a same-number clip',()=>{
  const proposal=notice([ticket('S007 D005 原文缺失',['CLIP_007'],'dialogue','01')],'route')
  assert.equal(checkTickets(proposal,{role_id:'04',scope}).error.code,'unknown_shot')
})

test('timing notes follow voiced parts of the named source shots, never an extra silent cut',()=>{
  const clips=[clip('V1','S012','E012'),clip('V2','S012','E012','D012'),clip('V3','S014','E014','D014'),
    clip('V4','S015','E015'),clip('V5','S016','E016','D015'),clip('V6','S016','E016')]
  const local={owners:[],clips,ids:clips.map(c=>c.shot_id)}
  const inspect=t=>checkTickets(notice([t]),{scope:local,role_id:'01'})
  const msg='镜头12、14、16的预计发声时长占满窗口，需试读'
  for(const raw of [['12','14','15','16'],['V1','V3','V4','V5']]){
    assert.deepEqual(inspect(ticket(msg,raw,'timing_estimate')).tickets?.[0].shot_ids,['V2','V3','V5'])
  }
  assert.equal(inspect(ticket('预计发声窗口偏紧',['V4'])).error?.code,'unknown_shot')
  assert.equal(inspect(ticket('镜头12需试读',['V5'])).error?.code,'unknown_shot')
  assert.deepEqual(inspect(ticket('镜头12的动作需要估时',['V1'],'timing_estimate')).tickets[0].shot_ids,['V1'])
})

test('one speech split can be mapped without retry, two actual voiced clips still need evidence',()=>{
  const inspect=cs=>checkTickets(notice([ticket('S013需试读',['S013'])]),{role_id:'01',scope:{...scope,clips:cs}})
  assert.deepEqual(inspect(clips.filter(c=>c.shot_id!=='CLIP_022')).tickets[0].shot_ids,['CLIP_020'])
  assert.equal(inspect(clips).error.code,'unknown_shot')
})
