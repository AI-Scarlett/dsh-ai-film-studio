import test from 'node:test'
import assert from 'node:assert/strict'
import {castTargets,castOptions,selectCastQuotes,castQuoteTarget,checkLiteraryEvidence} from '../src/literary-review.mjs'
import {addRepair,freshRepairs,firstPassMetrics} from '../src/crew/first-pass.mjs'
import {cutFacts,elapsedEndpoints} from '../src/crew/cut-contract.mjs'
import {repairIdentity} from '../src/production/dispatch.mjs'
import {fitSpokenGroups} from '../src/production/timed-boundary.mjs'
import {reviewStage} from '../src/stage-review.mjs'
import {contentHash} from '../src/production-spec.mjs'

test('当版证据位置保留 UTF-16 偏移，不接受跨人、过期或拼接编号',()=>{
  const evidence='  🌧️她把伞给了小孩。\n自己跑向车站。 '
  const draft={character_bios:[{name:'小林',evidence},{name:'小周',evidence}]}
  const units=castTargets(draft.character_bios)
  const options=castOptions(units,draft)
  assert.equal(options.length,4)
  for(const {quote,start,end} of options)assert.equal(evidence.slice(start,end),quote)
  const row=['C1',options[0].ref,'换了小林就没有让伞的选择。']
  const accepted=selectCastQuotes([row],options)
  assert.equal(accepted.table[0][1],options[0].quote)
  assert.equal(row[1],options[0].ref)
  const next=castOptions(units,{...draft,body:'修订稿'})
  for(const [value,allowed] of [[row[1],next],[options[2].ref,options],[row[1]+row[1],options]]){
    const out=selectCastQuotes([['C1',value,row[2]]],allowed)
    assert.equal(out.table[0][1],'')
    assert.equal(out.selected.length,0)
  }
})
test('旧引文只在同一人的单对引号变化时允许补引，程序不替复核人修字',()=>{
  const draft=evidence=>({character_bios:[{name:'小林',tier:'C',evidence}]})
  const a=draft('她说雨停了。'),b=draft('她说「雨停了」。')
  const units=castTargets(b.character_bios)
  const table=[['C1','她说雨停了','小林对雨势的判断决定了何时收伞。']]
  const pass={decision:'pass',issues:[],patches:[]}
  assert.equal(castQuoteTarget(units,table,pass,a,b).id,'C1')
  assert.equal(castQuoteTarget(units,table,pass,draft('她说雨停了两次。'),b),undefined)
  assert.equal(typeof checkLiteraryEvidence(units,table),'string')
})
test('同镜旧问题与新问题分开派单，第二次已派完后仍执行原上限',()=>{
  const project={shots:[{shot_id:'S'}]},outputs={'05':{data:{shot_camera_specs:[{shot_id:'S',composition:'甲',focus_target:'乙'}]}}}
  const item=(msg,field)=>repairIdentity('05','S','camera',msg,project,outputs,field)
  const a=item('画面越轴','composition'),b=item('焦点错位','focus_target')
  const old={targets:{'05':[['S',a.message]]},identities:[a]}
  const tasks=new Map()
  for(const t of [a,b])addRepair(tasks,t.id,t.key,t.message)
  const result=freshRepairs(tasks,[old],[a,b])
  assert.equal(result.fresh.get('05').get('S'),b.message)
  assert.deepEqual(result.dispatched,[b])
  assert.equal(result.skipped[0].partial,true)
  assert.equal(freshRepairs(tasks,[old,old],[a,b]).fresh.size,0)
  outputs['05'].data.shot_camera_specs[0].focus_target='丙'
  assert.equal(item('构图异常','composition').hash,a.hash)
  assert.notEqual(item('焦点错位','focus_target').hash,b.hash)
})
test('同批复核回到已退回版本时不请求模型，也不复用通过结论',async()=>{
  const draft={shots:[{shot_id:'S'}]},version=(d,e)=>contentHash([d,e])
  const reviewState={version,returned:{version:version(draft,[]),remaining:['S 原问题']}}
  let calls=0
  await assert.rejects(reviewStage({draft,stage:'crew_director',role_id:'04',reviewState,selection:{},
    bridge:{stageReview:true,completeJson(){calls++;throw Error('不应调用')}}}),
    e=>e.code==='STAGE_REVIEW_BLOCKED' && e.report.unchangedReturn && e.report.remaining[0]==='S 原问题')
  assert.equal(calls,0)
})
test('内部重交复核数按岗位、运行和批次隔离',()=>{
  const trace=['audit','batch_repair','audit','audit','audit'].map((kind,i)=>({
    kind,role_id:'04',run_id:i===4?'other':'here',batch:i===3?2:1
  }))
  const {rows:[r]}=firstPassMetrics({trace,progress:[{id:'04'}],history:[]})
  assert.deepEqual([r.internal_resubmissions,r.audit_calls,r.post_repair_audits],[1,4,1])
})
test('省略时间中段未知，物件延长不直接推导人物移动，门扇两段保留',()=>{
  assert.deepEqual(elapsedEndpoints('嘱托；过了些时日，尚无结果。'),
    {before:'嘱托；',marker:'过了些时日',after:'，尚无结果。',interval:'unknown'})
  assert.equal(elapsedEndpoints('如果次日下雨'),undefined)
  const timeline=words=>words.map((cue,i)=>({kind:'prop',cue,startSec:i,endSec:i+1}))
  const row=(shot_id,action,words)=>({shot_id,action,staging:{timeline:timeline(words)}})
  const [a,b]=cutFacts([row('A','她打开门，扶门倾听。',['打开','扶门']),row('B','他把线延长。',['把线延长'])])
  assert.equal(a.opening_and_hold,true)
  assert.equal(a.beats.length,2)
  assert.equal(b.object_change,true)
  assert.equal(cutFacts([row('C','她打开门，扶门，然后再打开门。',['打开','扶门','打开'])]).length,0)
})
test('三镜时窗没有唯一发声归属时不试移边界',()=>{
  const rows=['他转头','她抬头','他开门']
  const opts={event:{startSec:0,endSec:4,dialogueIds:['A','B']},
    speech:{line:{mode:'on_screen',text:'你好'},dialogue:'你好'},limit:2,max:8}
  assert.equal(fitSpokenGroups(rows,opts),rows)
})
test('三镜只重划固定窗内部切点，末镜口播不可侵占前两镜',()=>{
  const rows=['小林挥手','转头','拿起书，放下伞。小林说']
  const opts={event:{startSec:7,endSec:18.5,dialogueIds:['A']},action:rows.join('，'),limit:2,max:5,cast:['小林'],
    speech:{line:{mode:'on_screen',speaker:'小林',text:'现在可以出发了'},dialogue:'现在可以出发了',clock:{measure:()=>2.5,bufferSec:0.5}},
    locate:parts=>({index:2,before:parts.at(-1).indexOf('。')+1,tail:''})}
  const result=fitSpokenGroups(rows,opts)
  assert.equal(result.length,3)
  assert.equal(result.at(-1),'放下伞。小林说')
  assert.equal(result.join('，'),opts.action)
  assert.equal(fitSpokenGroups(rows,{...opts,event:{...opts.event,endSec:9}}),rows)
})
