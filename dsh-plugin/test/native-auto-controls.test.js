import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {webcrypto as crypto} from 'node:crypto'
import {zh,en} from '../client-src/client-copy.mjs'
const template=readFileSync(new URL('../src/client.js',import.meta.url),'utf8')
const desk=template.slice(template.indexOf('const PLAN_STAGES ='),template.indexOf('const PREP_STAGES ='))
const h=(type,props,...children)=>({type,props:props||{},children:children.flat(Infinity)})
function nodes(root){return root?.children?[root,...root.children.flatMap(nodes)]:[root]}
function harness(copy,respond){
  const calls=[],downloads=[],slots=[]
  let index=0
  const kit=vm.runInNewContext(desk+'\n;({readPlanningFile,draftLimits,planningPayload,newPlanningDraft,AutoProduction})',{
    h,TextDecoder,crypto,Btn:'Btn',Pre:'Pre',Field:'Field',Spinner:'Spinner',Badge:'Badge',
    useRef:current=>slots[index++]??={current},useEffect:()=>{},useState:value=>{const i=index++;slots[i]??={v:typeof value==='function'?value():value};return [slots[i].v,v=>{slots[i].v=v}]},
    localStorage:{setItem(){},getItem(){return null}},selectionKey:v=>v?`${v.provider}/${v.model}`:'',
    downloadText:(...args)=>{downloads.push(args);return true},downloadDraftZip:job=>{downloads.push(job);return true},
    postStoryboard:async(path,r)=>{
      calls.push(r)
      if(respond)return respond(r)
      return {runId:r.runId,status:r.action==='resume'?'running':'blocked',limits:{maxRequests:7,maxRepairPasses:0},
        timing:{totalSec:90,targetSec:60,deltaSec:30,speechRisks:3,riskCount:4},
        summary:{first_blocker:'01',fallback_clips:7,skipped_roles:['02','03']},
        usage:{requests:7,observedInputTokens:132,observedOutputTokens:65,outputLimitExceeded:1,byRole:{'01':{generation:{requests:4,observedTokens:125},review:{requests:3,observedTokens:72}}}},progress:[{id:'01',name:'Writer',status:'blocked',detail:'Hit cap'}],checkpointSummary:[{role_id:'01',completed:2,total:5}],artifacts:[{id:'screenplay-md',data:'# Draft'}]}
    },
  })
  let state={...kit.newPlanningDraft(),text:'source'}
  const studio={project:{name:'A',project_id:'p1'},t:k=>copy[k],modelCatalog:{default:{provider:'m',model:'test'}}}
  const render=()=>{index=0;return nodes(kit.AutoProduction({studio,state,models:[],sourceText:'project',linked:false,patch:values=>state={...state,...values}}))}
  const button=k=>render().find(n=>n?.type==='Btn'&&n.children[0]===copy['planning.'+k]).props
  const change=(k,value)=>render().find(n=>n?.props?.['aria-label']===copy['planning.'+k]).props.onChange({target:{value}})
  return {kit,render,button,change,calls,downloads}
}
test('local methods are searchable without a model or job, and diagnosis shows provenance separately',async()=>{
  const {render,change,button,calls}=harness(zh,r=>({runId:r.runId,status:'blocked',artifacts:[
    {id:'case-methods',data:{entries:[{id:'sample',planning:1,diagnosis:2,open:['speech_window'],card:{symptom:'本轮提示',source:{repo:'fixture/repo'}}}]}}
  ]}))
  const panel=render().find(n=>n?.type==='details' && n.props.onToggle)
  panel.props.onToggle({currentTarget:{open:true}})
  change('methodStage','shot')
  change('methodSearch','发声窗口')
  assert.match(render().filter(v=>typeof v==='string').join(' '),/不能删减锁定对白/u)
  change('methodSearch','NO-SUCH-ID')
  assert.ok(render().includes(zh['planning.methodNoResults']))
  assert.equal(calls.length,0)
  await button('autoSource').onClick()
  const text=render().filter(v=>typeof v==='string').join(' ')
  assert.match(text,/本轮提示.*speech_window.*fixture\/repo/u)
})
test('strict local text import rejects binary bytes, damaged UTF-8, excess size and blank input',async()=>{
  const {kit}=harness(zh)
  const load=(name,content)=>kit.readPlanningFile(new File([content],name),20,'invalid')
  for(const suffix of ['MD','txt','srt','csv','tsv','vtt','json','fountain'])assert.equal(await load('source.'+suffix,'故事正文'),'故事正文')
  for(const args of [['a.pdf','a'],['a.md','\x00'],['a.md',new Uint8Array([255])],['a.txt','A'.repeat(21)],['a.md','   ']])await assert.rejects(load(...args),/invalid/)
})
for(const copy of [zh,en])test(`${copy['planning.autoTitle']} limits, explicit budget raise, progress and local downloads`,async()=>{
  const {kit,render,button,change,calls,downloads}=harness(copy)
  assert.equal(kit.draftLimits('',undefined).maxRepairPasses,4)
  assert.ok(!('maxRequests' in kit.draftLimits('',4)))
  for(const n of ['0','-1','2.5','1e2','1001',' ']){change('autoMaxRequests',n);assert.ok(button('autoSource').disabled);assert.ok(button('autoProject').disabled)}
  change('autoMaxRequests','7');change('autoPasses','0');assert.equal(calls.length,0)
  await button('autoProject').onClick();assert.equal(calls[0].options.maxRequests,7);assert.equal(calls[0].options.maxRepairPasses,0)
  const text=render().filter(n=>typeof n==='string').join(' ')
  for(const value of ['132 / 65','90 / 60','+30s','02, 03',copy['planning.autoOverLimit'],copy['planning.autoFallback'],copy['planning.autoFirstBlock']])assert.ok(text.includes(value),value)
  for(const value of ['01 · 2 / 5','Hit cap','Tokens 125','Tokens 72',copy['planning.autoPhase.review']])assert.ok(text.includes(value),value)
  button('autoScript').onClick();button('autoZip').onClick();assert.equal(downloads[0][1],'# Draft');assert.equal(downloads[1].runId,calls[0].runId)
  assert.ok(button('autoResume').disabled);change('autoRaise','7');assert.ok(button('autoResume').disabled)
  change('autoRaise','8');assert.equal(calls.length,2);await button('autoResume').onClick();assert.equal(calls[2].action,'resume');assert.equal(calls[2].options.maxRequests,8);assert.equal(calls[2].selection,undefined)
})

for(const copy of [zh,en])test(copy['planning.reviseStage']+' selects an exact stage, creates a child, and never resubmits a paid request',async()=>{
 let child,parent
 const {button,calls,change,render}=harness(copy,r=>{
   if(r.action==='start')parent=r.runId
   if(r.action==='revise')child=r.runId
   const local=child===r.runId && r.action!=='resume'
   return {runId:r.runId,status:local?'paused':'draft',updatedAt:'2026-01-01',usage:{requests:2},
     ...(local?{revision:{parentRunId:parent,roleId:'04',mode:'local',pending:true,priorRequests:2}}:
       {revisionTargets:[{id:'04',version:1,name:'Director',fields:[{label:'CLIP_001',token:'field1',field:'camera',value:'平视'},{label:'CLIP_002',token:'field2',field:'camera',value:'俯视'}]}]})}
 })
 await button('autoSource').onClick()
 assert.equal(button('reviseSave').disabled,true)
 change('reviseField','field2');change('reviseText','从上往下')
 await button('reviseSave').onClick()
 assert.equal(calls.length,4);assert.equal(calls[2].action,'revise')
 const saved=calls[2]
 assert.equal(saved.mode,'local');assert.equal(saved.fieldToken,'field2');assert.equal(saved.roleId,'04')
 assert.equal(saved.instruction,'从上往下');assert.notEqual(saved.runId,saved.parentRunId)
 assert.equal(saved.expectedUpdatedAt,'2026-01-01');assert.equal(saved.roleVersion,1)
 assert.ok(render().includes(copy['planning.reviseWait']));assert.ok(button('reviseReview'))
 await button('reviseParent').onClick()
 assert.equal(calls.at(-1).runId,parent);assert.equal(button('reviseSave').disabled,true)
 change('reviseMode','model');change('reviseField','');change('reviseInstruction','明确主光方向')
 await button('reviseRun').onClick()
 assert.equal(calls.at(-2).mode,'model');assert.equal(calls.at(-2).fieldToken,undefined)
 assert.equal(calls.at(-2).parentRunId,parent);assert.equal(calls.filter(c=>c.action==='revise').length,2)
 assert.equal(calls.filter(c=>c.action==='resume').length,0)
})

for(const copy of [zh,en])test(copy['planning.storyMode']+' sends story options and exports reviewed drafts',async()=>{
  const {button,calls,change,render,downloads}=harness(copy,r=>({
    runId:r.runId,status:'paused',summary:{story:{mode:'original',gate0:true,beats:7,storyRevisions:1,scriptRevisions:2}},
    artifacts:[{id:'story',data:{title:'T',body:'B'}},{id:'story-bible',data:{approved:false}}]
  }))
  change('storyMode','direct')
  assert.ok(render().includes(copy['planning.directHint']))
  change('storyMode','original')
  change('targetSec','75.5')
  await button('autoSource').onClick()
  assert.equal(calls[0].options.storyMode,'original')
  assert.equal(calls[0].options.targetSec,75.5)
  const notes=render().filter(x=>typeof x==='string').join(' ')
  for(const value of ['Gate 0 '+copy['planning.storyPass'],copy['planning.storyBeats']+' 7','1 / 2'])assert.ok(notes.includes(value),value)
  button('autoStory').onClick()
  button('autoBible').onClick()
  assert.equal(downloads[0][1],'# T\n\nB')
  assert.equal(JSON.parse(downloads[1][1]).approved,false)
})

test('whole-shot model option retains the exact shot during typing and does not pass a field token',async()=>{
 const {button,change,calls}=harness(zh,r=>({runId:r.runId,status:'draft',updatedAt:'v1',usage:{requests:2},
   revisionTargets:[{id:'10',version:2,name:'Image',fields:[{label:'K',shotId:'K',token:'t',field:'prompt',value:'甲'}]}]}))
 await button('autoSource').onClick()
 change('reviseMode','model');change('reviseField','shot/K');change('reviseInstruction','核对参考图')
 await button('reviseRun').onClick()
 assert.equal(calls.at(-2).action,'revise')
 assert.equal(calls.at(-2).shotId,'K')
 assert.equal(calls.at(-2).fieldToken,undefined)
})

for(const copy of [zh,en])test(copy['planning.unattended']+' is opt-in, has a finite cap, and reports text review separately',async()=>{
  const tr=k=>copy['planning.'+k]
  let phase='production',passed=false
  const {kit,render,change,button,calls,downloads}=harness(copy,r=>({
    runId:r.runId,status:phase==='passed'?'draft':'running',approvalMode:'unattended',
    summary:{clips:2,copyable_clips:passed?2:0,unattended:{phase,passed,restarts:1}},
    limits:{maxRequests:105,maxRepairPasses:4},usage:{requests:55},
    artifacts:[{id:'independent-review',data:{attempts:[{passed}]}},{id:'pre-audit',data:'# Before'}]
  }))
  const text=()=>render().filter(v=>typeof v==='string').join(' ')
  const form=kit.newPlanningDraft()
  assert.equal(form.options.approvalMode,'automatic')
  form.options.approvalMode='unattended'
  assert.equal(kit.planningPayload(form).options.approvalMode,'automatic')
  assert.ok(render().some(n=>n?.type==='option' && n.props.value==='unattended' && n.children.includes(tr('unattended'))))
  change('approvalMode','unattended')
  for(const key of ['unattendedBudget','unattendedResume','unattendedScope','unattendedHint'])assert.ok(text().includes(tr(key)),key)
  assert.ok(!text().includes(tr('autoKeepId')))
  change('unattendedMaxRequests','0')
  assert.ok(button('autoSource').disabled)
  change('unattendedMaxRequests','')
  assert.equal(calls.length,0)
  await button('autoSource').onClick()
  assert.equal(calls[0].options.approvalMode,'unattended')
  assert.equal(calls[0].options.maxRequests,105)
  assert.ok(text().includes(tr('unattended.production')))
  assert.ok(text().includes(tr('unattendedRestarts')+' 1 / 2'))
  assert.ok(text().includes('55 / 105'))
  phase='audit'
  await button('autoCheck').onClick()
  assert.ok(text().includes(tr('unattended.audit')))
  phase='passed'
  await button('autoCheck').onClick()
  assert.ok(!text().includes(tr('unattended.passed')))
  passed=true
  await button('autoCheck').onClick()
  assert.ok(text().includes(tr('unattended.passed')))
  assert.ok(text().includes(tr('autoUnapproved')))
  button('unattendedReview').onClick()
  button('unattendedOriginal').onClick()
  assert.deepEqual(JSON.parse(downloads[0][1]),{attempts:[{passed:true}]})
  assert.equal(downloads[1][1],'# Before')
  button('autoNew').onClick()
  assert.ok(render().includes(tr('automaticHint')))
  assert.ok(calls.slice(1).every(c=>c.action==='status'))
})

test('unattended project starts honor explicit budgets and show the server stop without retrying',async()=>{
  const {render,change,button,calls}=harness(zh,r=>({
    runId:r.runId,approvalMode:'unattended',status:'blocked',limits:{maxRequests:12},usage:{requests:12},
    summary:{unattended:{phase:'stopped',passed:false,reason:'计费状态待核对',restarts:2}},
    revisionTargets:[{id:'04',version:1,name:'Director',fields:[]}]
  }))
  change('approvalMode','unattended')
  change('unattendedMaxRequests','12')
  await button('autoProject').onClick()
  assert.equal(calls[0].options.maxRequests,12)
  assert.equal(calls[0].options.approvalMode,'unattended')
  const text=render().filter(v=>typeof v==='string').join(' ')
  for(const key of ['unattended.stopped','unattendedResume','unattendedRevision'])assert.ok(text.includes(zh['planning.'+key]),key)
  assert.ok(text.includes('计费状态待核对'))
  assert.ok(!text.includes(zh['planning.unattended.passed']))
  assert.ok(button('autoResume').disabled)
  change('autoRaise','15')
  assert.ok(!button('autoResume').disabled)
  assert.deepEqual(calls.map(c=>c.action),['start','status'])
  await button('autoResume').onClick()
  assert.equal(calls[2].options.maxRequests,15)
  assert.equal(calls[2].runId,calls[0].runId)
})

test('费用未明时即使缓存仍有修订候选，也不展示改稿或复核修订入口',async()=>{
  const {render,change,button}=harness(zh,r=>({
    runId:r.runId,approvalMode:'unattended',status:'blocked',usage:{requests:1},
    summary:{unattended:{phase:'stopped',passed:false,uncertain:true,reason:'存在未结算请求'}},
    revisionTargets:[{id:'04',version:1,name:'Director',fields:[]}],
    reviewRevision:{roleId:'04',shotIds:['CLIP_001'],instruction:'旧审校意见'}
  }))
  change('approvalMode','unattended')
  await button('autoProject').onClick()
  const text=render().filter(v=>typeof v==='string').join(' ')
  assert.ok(text.includes('存在未结算请求'))
  assert.ok(!text.includes('旧审校意见'))
  assert.ok(!text.includes(zh['planning.unattendedRevision']))
  assert.ok(button('autoResume').disabled)
})

test('仅本地收尾使用原编号，达到最高请求上限时无须追加预算',async()=>{
  const {change,button,calls}=harness(zh,r=>({
    runId:r.runId,approvalMode:'unattended',status:'paused',limits:{maxRequests:1000},usage:{requests:1000},
    summary:{unattended:{phase:'audit',passed:false,localFinalize:true}}
  }))
  change('approvalMode','unattended')
  await button('autoProject').onClick()
  assert.equal(button('autoResume').disabled,false)
  await button('autoResume').onClick()
  assert.equal(calls[2].action,'resume')
  assert.equal(calls[2].runId,calls[0].runId)
  assert.equal(calls[2].options,undefined)
})
