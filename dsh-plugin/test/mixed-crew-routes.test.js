import assert from 'node:assert/strict'
import test from 'node:test'
import {checkTickets} from '../src/review-policy.mjs'
import {reviewStage} from '../src/stage-review.mjs'
import {createRunStore,runAutomatic} from '../src/production/automatic.mjs'
import {reviewPass} from './fixtures/review.mjs'

const selection={provider:'fixture',model:'offline'}
const ids=['CLIP_001','CLIP_002']
const scope={ids:[...ids,'CLIP_003'],owners:['08','09'],clips:ids.map(shot_id=>({shot_id}))}
const local={owner:'10',code:'prompt',message:'两镜起幅漏掉主光方向',shot_ids:ids}
const upstream={owner:'09',code:'missing_asset',message:'第二镜道具缺少白底参考设计',shot_ids:ids.slice(1)}
const route=(...tickets)=>({decision:'route',patches:[],issues:tickets.map(t=>t.message),tickets})
async function review(first,correction){
  let n=0
  const draft={image_tasks:ids.map(shot_id=>({shot_id}))}
  let report
  await assert.rejects(reviewStage({stage:'crew_image_prompt',role_id:'10',selection,draft,
    ticketScope:scope,redesignScope:{key:'image_tasks',ids},bridge:{stageReview:true,
      completeJson:async()=>++n===1?first:correction||first}}),e=>{
    report=e.report
    return e.code==='STAGE_REVIEW_BLOCKED'
  })
  assert.equal(report.status,'blocked')
  assert.equal(report.redesign,undefined)
  return report
}

test('混合派单按原顺序核对，逐项保留本岗与上游的镜号和硬错误，不传递审批字段',async()=>{
  for(const list of [[local,upstream],[upstream,local],[{...upstream,owner:'08'},local]]){
    const report=await review(route(...list.map(t=>({...t,approved:true,source_field:'forced'}))))
    assert.equal(report.attempts,1)
    assert.equal(report.checked,true)
    assert.deepEqual(report.localRepairs,[{...local,severity:'error'}])
    assert.deepEqual(report.tickets,[{...list.find(t=>t!==local),severity:'error'}])
  }
})

test('混合派单任一项越界、降级、错引或夹带补丁，整组均不下发',async()=>{
  for(const answer of [
    route({...local,shot_ids:['CLIP_003']},upstream),route(local,{...upstream,shot_ids:['NOT_HERE']}),
    route({...local,shot_ids:[]},upstream),route(local,{...upstream,owner:'11'}),
    route({...local,severity:'warning'},upstream),route(upstream,{...local,code:'style_note'}),
    {...route(upstream,local),issues:[local.message,upstream.message]},
    {...route(local,upstream),patches:[{path:['image_tasks',0,'prompt'],value:'修改',basis:'creative'}]}
  ]){
    const report=await review(answer)
    assert.deepEqual(report.tickets,[])
    assert.equal(report.localRepairs,undefined)
  }
  for(const opts of [{role_id:'10',scope},{role_id:'10',localIds:ids}]){
    assert.equal(checkTickets(route(local,upstream),opts).error.code,'upstream')
  }
})

test('纠正混合派单时本岗和上游均须保持原问题、岗位与镜号',async()=>{
  const first=route(upstream,{...local,code:'invalid'})
  const correct=route(upstream,local)
  assert.equal((await review(first,correct)).attempts,2)
  for(const proposal of [route(upstream,{...local,owner:'08'}),route({...upstream,owner:'08'},local),
    route(upstream,{...local,shot_ids:ids.slice(1)}),route({...upstream,shot_ids:ids},local)]){
    const report=await review(first,proposal)
    assert.deepEqual(report.tickets,[])
    assert.equal(report.localRepairs,undefined)
  }
})

// Use an in-memory run to exercise the actual scheduler and checkpoint gates.
async function dispatch({maxRepairPasses=2,wrong=false,repeat=false}={}){
  const store=createRunStore(':memory:'),runId='mixed-routing-001',calls=[]
  const text='《茶铺》\n第一场 内 茶铺 日\n小何抬起头。\n小何：“慢慢来。”'
  const bridge={stageReview:true,completeJson:async({role_id:id,label,prompt})=>{
    if(label.startsWith('智能复核')){
      if(id==='04')return route(
        {owner:'04',code:'camera',message:'请核对机位是否遮住说话人',shot_ids:[ids[1]]},
        {owner:wrong?'02':'01',code:'continuity',message:'核对抬头与前后反应顺序',shot_ids:[ids[0]]})
      return reviewPass({prompt})
    }
    calls.push(id)
    if(id==='00')return {summary:'茶铺',evidence:[4],cast:['小何'],shots:[],turns:[{line:4,speaker:'小何',text:'慢慢来。',mode:'on_screen'}]}
    if(id==='01')return {scene_blocks:[{scene_block_id:'S001',scene_name:'茶铺',event_ids:['E001','E002'],
      action_and_dialogue:[{type:'action',content:'小何抬起头。'},{type:'dialogue',speaker:'小何',line:'慢慢来。'}]}]}
    if(id==='02')return {overall_score:90,issues:[]}
    if(id==='03')return {characters:[{character_id:'C001',name:'小何',voice_profile:{timbre:'清亮',speaking_rate:'慢速'}}]}
    if(id==='04')return {shots:ids.map((shot_id,i)=>({shot_id,scene_id:'scene_1',duration_sec:4,beat_id:i?'E002':'E001',
      dialogue:i?'慢慢来。':'',audience_focus:'人物目光',info_change:'交代视线落点',edit_cue:'视线停住后切',
      sound_design:'静默等待回应',narrative_purpose:'抬头',shot_size_intent:'近景',action:'小何抬头',
      spatial_lock:{axis_id:'desk',camera_side:'A',camera_anchor:'工作台左角前方',camera_facing:'小何',
        cut_type:i?'match':'reestablish',match_in:i?'抬起头':'低头',match_out:i?'望向右侧':'抬起头',
        positions:[{character_id:'C001',screen_side:'left',facing:'右',gaze_target:'工作台'}],reference_ids:['C001']}}))}
    throw new Error('额外调用 '+id)
  }}
  try{
    const r=await runAutomatic({runId,text,selection,options:{concurrency:1,approvalMode:'checkpoints',maxRepairPasses}},{bridge,store})
    assert.equal(r.status,'paused')
    let result=await runAutomatic({runId,action:'resume'},{bridge,store})
    if(repeat && result.status==='paused')result=await runAutomatic({runId,action:'resume'},{bridge,store})
    return {result,state:store.read(runId),calls}
  }finally{store.close()}
}

test('两岗共用一轮预算，上游返工后重新经过人工检查点，未复核本岗不会入库',async()=>{
  const {state,result,calls}=await dispatch()
  assert.equal(result.status,'paused',result.error)
  assert.equal(result.approved,false)
  assert.equal(state.tickets.length,1)
  assert.deepEqual(state.tickets[0].targets,{'01':[[ids[0],'核对抬头与前后反应顺序']],'04':[[ids[1],'请核对机位是否遮住说话人']]})
  assert.deepEqual(state.pendingRepair['04'],state.tickets[0].targets['04'])
  assert.equal(state.outputs['01'].version,2)
  assert.equal(state.outputs['04'],undefined)
  assert.equal(calls.filter(id=>id==='04').length,1)
})

test('预算耗尽或上游无权修复时两岗都不重跑，重复请求不得获得新额度',async()=>{
  for(const opts of [{maxRepairPasses:0},{wrong:true},{repeat:true}]){
    const {state,result,calls}=await dispatch(opts)
    assert.equal(result.status,'blocked',result.error)
    assert.equal(result.approved,false)
    assert.equal(state.outputs['04'],undefined)
    assert.equal(state.tickets.length,opts.repeat?1:0)
    for(const owner of ['01','04'])assert.equal(calls.filter(id=>id===owner).length,opts.repeat?2:1)
    assert.ok(result.issues.some(i=>i.code===(opts.repeat?'repeat_repair':opts.wrong?'unwritable_route':'repair_limit')),result.error)
  }
})

test('同轮两岗重交标为返修，保留各自首次创作和未派单岗位的原计数',async()=>{
  const {state}=await dispatch({repeat:true})
  const created=id=>state.trace.filter(r=>r.kind==='request' && r.role_id===id && r.label?.startsWith('虚拟剧组 '))
  for(const id of ['01','04'])assert.deepEqual(created(id).map(r=>r.repair),[false,true],id)
  assert.ok(created('03').length>0)
  assert.ok(created('03').every(r=>!r.repair))
  assert.equal(state.trace.filter(r=>r.kind==='request').length,state.usage.requests)
  assert.ok(!state.trace.some(r=>r.kind==='request' && r.label?.startsWith('智能复核') && r.repair))
})
test('错误派单没有返修请求，未过检查点只计已执行的编剧重交',async()=>{
  for(const wrong of [true,false]){
    const {state}=await dispatch({wrong})
    assert.deepEqual(state.trace.filter(r=>r.kind==='request' && r.label?.startsWith('虚拟剧组 ') && r.repair).map(r=>r.role_id),wrong?[]:['01'])
  }
})
