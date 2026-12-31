import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {appendCoverageReview} from '../src/production/coverage-appendix.mjs'
import {auditSystem,inspectAudit} from '../src/production/unattended-review.mjs'
import {canRestart,localAuditAtLimit} from '../src/production/unattended-restart.mjs'
import {checkResumeBudget} from '../src/production/automatic.mjs'
import {productionSnapshot} from '../src/production/production-evidence.mjs'

const hash=s=>createHash('sha256').update(s).digest('hex')
function fixture(){
  const original='海岸的雾灯亮起。值班员在画外说“到了。”灯光停在水面。'
  const t={id:'D1',eventId:'E1',speaker:'值班员',characterId:'C1',mode:'voice_over',text:'到了。'}
  const lit='海岸上的雾灯缓缓亮起。',still='水面上留着一道灯光。',voice='Off-screen voice of Keeper: "到了。"'
  const clips=[lit,still].map((text,i)=>({
    id:'S'+i,events:['E1'],bindings:['L1'],dialogueIds:i?[]:['D1'],
    copy_prompt:'References @COAST_SHORE\n@COAST_SHORE. '+text+(i?'':voice),
    cited:{['Q'+i]:text},auditRows:[{id:'L1',use:'direct'},{id:'P1',use:'tracked_prop',state:'灯亮'}]
  }))
  Object.assign(clips[0],{mode:t.mode,speaker:t.speaker,audio:{speechRoute:'native',speaker:t.speaker,dialogue:t.text,dialogueIds:['D1']}})
  clips[0].auditRows.push({id:'C1',use:'voice_only',speaker:t.speaker,dialogue:t.text})
  clips[0].cited.v=voice
  const markdown=clips.map(c=>c.copy_prompt).join('\n')
  const packet={original,sourceHash:hash(original),markdownHash:hash(markdown),source:[{id:'E1',dialogueIds:['D1']}],
    dialogues:[t],assets:[{id:'L1',kind:'scene'},{id:'C1',kind:'character',name:t.speaker},
      {id:'P1',kind:'prop',state_timeline:clips.map(c=>({shot_id:c.id}))}],clips}
  const raw={events:[{id:'E1',ids:['P1','C1','L1'],evidence:'雾灯和画外音'}],
    assets:clips.flatMap((c,i)=>c.auditRows.map(a=>({shot:c.id,id:a.id,use:a.use,quoteId:a.id==='C1'?'v':'Q'+i,basis:'核对'+a.id}))),
    shots:clips.map((c,i)=>({shot:c.id,dialogueIds:[...c.dialogueIds],direction:i?'水面灯光不动':'亮灯',speech:i?'无对白':'值班员画外音',quoteId:'Q'+i})),
    coverage_qc:{passed:true,missing_entities:[]}}
  return {packet,raw,markdown}
}

test('独立场记按本镜指针回填，保留原始响应和覆盖附录的摘要',()=>{
  const {packet,raw,markdown}=fixture(),before=structuredClone(raw)
  const review=inspectAudit(packet,raw)
  assert.deepEqual(review.missing,[])
  assert.equal(review.passed,true)
  assert.equal(review.packetHash,hash(JSON.stringify(packet)))
  assert.match(review.result.shots[1].quote,/水面/)
  assert.equal(review.result.assets[2].dialogue,'到了。')
  assert.equal(review.result.assets[1].state,'灯亮')
  assert.deepEqual(raw,before)
  assert.match(appendCoverageReview(markdown,review),/独立场记回溯/)
  assert.match(auditSystem,/auditRows.*quoteId/su)
})

test('独立否决与反馈不能被结构完整或其他字段覆盖',()=>{
  const {packet,raw}=fixture()
  for(const passed of [false,true,'true']){
    raw.coverage_qc={passed,missing_entities:['雾灯状态冲突']}
    const r=inspectAudit(packet,raw)
    assert.equal(r.passed,false)
    assert.ok(r.missing.includes('雾灯状态冲突'))
    assert.deepEqual(r.result.coverage_qc,raw.coverage_qc)
  }
  for(const bad of [{passed:false,missing_entities:[]},{passed:'true',missing_entities:[]},{passed:true},undefined]){
    raw.coverage_qc=bad
    assert.equal(inspectAudit(packet,raw).passed,false)
  }
  for(const v of [null,{},false,{events:[null],shots:[{}],assets:[42]}])assert.equal(inspectAudit(packet,v).passed,false)
})

test('漏核、重复、错镜、非正文引文以及互相矛盾的证据均不能放行',()=>{
  for(const change of [
    r=>r.events[0].ids.pop(),r=>r.events[0].ids.push('P1'),r=>r.events[0].evidence='',
    r=>r.events.push(r.events[0]),r=>r.shots.pop(),r=>r.shots[1].shot='S0',
    r=>r.shots[1].direction=' ',r=>delete r.shots[1].speech,r=>r.shots[1].quoteId='Q0',
    r=>r.shots[0].dialogueIds=[],r=>r.shots[1].dialogueIds=['D1'],
    r=>r.assets.pop(),r=>r.assets.splice(2,1),r=>r.assets.push(r.assets[0]),
    r=>r.assets[3].shot='S0',r=>r.assets[1].use='single_prop',r=>r.assets[0].basis='',
    r=>r.assets[2].quoteId='Q0',r=>r.assets[0].quoteId='constructor',
    r=>r.assets[1].quote='自行补写的灯光依据',r=>r.assets[1].state='灯灭',
    r=>r.assets[2].speaker='船长',r=>r.assets[2].dialogue='还没到。'
  ]){
    const {packet,raw}=fixture()
    change(raw)
    assert.equal(inspectAudit(packet,raw).passed,false,String(change))
  }
})

test('送审事件、原文、音轨、台账和引文来源同步核实，不能只信模型结论',()=>{
  for(const change of [
    p=>p.original+='改动',p=>p.source[0].dialogueIds=[],p=>p.dialogues.push(p.dialogues[0]),
    p=>p.source[0].dialogues=[{id:'D1',speaker:'船长'}],p=>p.clips[0].audio.clipId='S1',
    p=>p.clips[0].audio.sourceMode='on_screen',
    p=>p.dialogues[0].text='船到了。',p=>p.clips[0].speaker='司机',p=>p.clips[0].audio.dialogue='走吧。',
    p=>p.clips[0].cited.Q0='References @COAST_SHORE',p=>p.clips[0].cited.Q0='@COAST_SHORE',
    p=>p.clips[0].cited.Q0='另一镜中并不存在的文字',p=>p.clips[0].bindings=[],
    p=>p.clips[1].auditRows.pop(),p=>p.clips[0].auditRows[1].state='',
    p=>p.assets[2].state_timeline[1].shot_id='S0',p=>p.assets.push({id:'EXTRA'})
  ]){
    const {packet,raw}=fixture()
    change(packet)
    assert.equal(inspectAudit(packet,raw).passed,false,String(change))
  }
})

test('单镜道具允许独立于挂图核对，仍须出现在该镜的状态表和审查记录',()=>{
  const {packet,raw}=fixture()
  packet.clips.pop()
  packet.assets[2].state_timeline.pop()
  packet.clips[0].auditRows[1].use='single_prop'
  raw.shots.pop()
  raw.assets.splice(3)
  raw.assets[1].use='single_prop'
  assert.deepEqual(inspectAudit(packet,raw).missing,[])
  packet.assets[2].state_timeline[0].shot_id='OTHER'
  assert.equal(inspectAudit(packet,raw).passed,false)
})

test('已签收的末次独审允许在请求上限内仅做本地收尾，未结算、超额或未通过均不能放行',()=>{
  const {packet,raw,markdown}=fixture(),review=inspectAudit(packet,raw)
  const selection={provider:'fixture',model:'offline'}
  const options={approvalMode:'automatic',vendor:'veo31@gateway',maxRequests:1000}
  const state={runId:'audit-at-cap-00001',status:'running',approvalMode:'automatic',options,selection,
    text:packet.original,markdown,snapshot:productionSnapshot(packet.original,options,selection),
    usage:{requests:1000},trace:Array.from({length:1000},()=>({kind:'request',status:'returned'})),
    unattended:{enabled:true,phase:'audit',restartSafe:true,restarts:1},
    independentReview:{original:markdown,markdownHash:review.markdownHash,packetHash:review.packetHash,attempts:[review]}}
  assert.equal(canRestart(state),true)
  assert.equal(checkResumeBudget(state,{}),1000)
  assert.equal(localAuditAtLimit({...state,status:'paused'}),true)
  assert.equal(canRestart({...state,unattended:{...state.unattended,restarts:2}}),false)
  for(const mutate of [
    s=>s.unattended.uncertain=true,s=>s.trace.pop(),s=>s.unattended.restartSafe=false,
    s=>s.options.maxRequests=999,s=>s.unattended.phase='production',s=>s.markdown+='改',
    s=>s.independentReview.attempts=[],s=>s.independentReview.attempts[0].passed=false,
    s=>s.independentReview.attempts[0].result.coverage_qc.passed=false,s=>s.independentReview.packetHash=hash('改')
  ]){
    const s=structuredClone(state)
    mutate(s)
    assert.equal(localAuditAtLimit(s),false,String(mutate))
    assert.equal(canRestart(s),false,String(mutate))
    assert.throws(()=>checkResumeBudget(s,{}),/未结算|上限/u)
  }
  assert.equal(localAuditAtLimit({...state,pendingTasks:{x:{}}}),false)
  assert.equal(localAuditAtLimit({...state,recoveredTasks:{x:{}}}),false)
})

test('普通道具跨镜直挂、只登记和画外允许切换，逐镜引文、用途、可见性与登记必须一致',()=>{
 const {packet,raw}=fixture()
 packet.clips[0].bindings.push('P1')
 packet.clips[0].auditRows[1].use=raw.assets[1].use='direct'
 packet.clips[1].auditRows[1].offscreen=true
 const prop=packet.assets[2]
 prop.state_timeline[1].offscreen=true
 const check=()=>inspectAudit(packet,raw)
 assert.deepEqual(check().missing,[])
 assert.equal(check().result.assets.at(-1).offscreen,true)
 for(const [obj,k,v] of [[packet.clips[0].auditRows[1],'state',''],[prop.state_timeline[0],'offscreen',true],
   [prop.state_timeline[1],'offscreen',false],[raw.assets.at(-1),'offscreen',false],[raw.assets[1],'use','tracked_prop'],
   [packet.clips[0],'bindings',['L1']],[raw.assets.at(-1),'quoteId','Q0']]){
    const saved=obj[k];obj[k]=v
    assert.equal(check().passed,false,k)
    if(saved===undefined)delete obj[k];else obj[k]=saved
 }
})

test('同一物件每镜直接挂图时也不得掩盖画外、零可见或收纳冲突',()=>{
 const {packet,raw}=fixture()
 for(const c of packet.clips){
   c.bindings.push('P1')
   c.auditRows[1].use='direct'
   raw.assets.find(a=>a.id==='P1' && a.shot===c.id).use='direct'
 }
 const t=packet.assets[2].state_timeline[1]
 assert.deepEqual(inspectAudit(packet,raw).missing,[])
 for(const edit of [{offscreen:true},{visibleQuantity:0},{position:'衣袋内；尚未取出。',condition:'外观未展示。'}]){
   packet.assets[2].state_timeline[1]={...t,...edit}
   assert.match(inspectAudit(packet,raw).missing.join(''),/直挂道具/)
 }
})
