import test from 'node:test'
import assert from 'node:assert/strict'
import {readAdaptation,storyReference} from '../src/story-adaptation.mjs'
import {sourceLayout} from '../src/production/source-layout.mjs'
import {parseSource} from '../src/production/source.mjs'
import {readSourceTime} from '../src/production/source-time.mjs'
import {checkEventAlignment,writeLockedStory} from '../src/production/locked-story.mjs'
import {stageMetrics} from '../src/production/stage-metrics.mjs'
import {LlmBridge} from '../src/llm.mjs'
import {runAutomatic,createRunStore} from '../src/production/automatic.mjs'

const lines=['模块一：视频故事类型反推','模块三：前期素材准备','1. 角色多视图设定资产',
  '每位角色均需准备：正面、背面。','角色 A：小方（少年，约 15 岁）','2. 场景空景参考图',
  '1. 门口（清晨）：街边。','2. 水井：老井。','3. 核心道具白底多视图','1. 旧钥匙：铜。','模块四：全片逐镜头（OII）',
  '共拆解为 4 个 核心叙事段落/镜头组','镜头 01','时间：00:00 至 00:02','画面描述：小方把旧钥匙放在门口。',
  '角色：小方手部钥匙、前景顾客手部','场景：门口','台词对白：无','剪辑：回忆蒙太奇',
  '镜头 02','时间：00:02 至 00:05.125','画面描述：井边小方再次伸手。','角色：小方、醉酒/路过路人',
  '场景：水井','台词对白：无','剪辑：硬切','结尾延展动作','编写一段广告']
const text=lines.join('\n')
const selection={provider:'offline',model:'test'}

test('场景编号、局部特写、匿名背景、总览冲突与实际时码分开记录',()=>{
  const doc=parseSource(text)
  assert.deepEqual(doc.characters.map(c=>c.name),['小方（少年，约 15 岁）'])
  assert.deepEqual(doc.scenes.map(s=>s.name),['门口（清晨）','水井'])
  assert.deepEqual(doc.shots.map(s=>s.oii.sceneId),['L001','L002'])
  assert.deepEqual(doc.shots[0].oii.castIds,['C001'])
  assert.deepEqual(doc.shots[1].oii.background,['醉酒/路过路人'])
  const layout=sourceLayout(doc)
  assert.equal(layout.inventory.length,4)
  assert.equal(layout.notes.length,1)
  assert.equal(layout.valid,true)
  assert.equal(sourceLayout(parseSource(text.replace('00:02 至','00:03 至'))).valid,false)
})

test('模型按镜头归组，时间取自原片，越界、伪造、漏镜不得通过',async()=>{
  const layout=sourceLayout(parseSource(text))
  const beats=[{fact:'放下钥匙',endShot:1,evidence:15,assets:['C001','P001']},{fact:'井边伸手',endShot:2,evidence:22,assets:['L002']}]
  const run=patch=>readAdaptation({layout,text,targetSec:10.25,repairLimit:0,bridge:{completeJson:async req=>{
    const p=JSON.parse(req.prompt)
    assert.equal(p.sheet.shots.length,2)
    assert.equal(p.reference.find(r=>r.line===19).text,lines[18])
    return {core:{fact:'还钥匙',quote:'旧钥匙'},beats:[beats[0],{...beats[1],...patch}]}
  }}})
  const r=await run({})
  assert.deepEqual(r.items.slice(1).map(x=>x.sourceSec),[[0,2],[2,5.125]])
  assert.deepEqual(r.items.slice(1).map(x=>x.targetSec),[[0,4],[4,10.25]])
  for(const bad of [{endShot:1},{endShot:4},{evidence:15},{evidence:21},{assets:['P900']}])
    await assert.rejects(run(bad),{code:'UPSTREAM_BLOCKED'})
})

test('保留含糊时序必须由模型给出方案并引用原行通过独审，明确冲突继续阻断',async()=>{
  for(const variant of ['ok','reject','invent','missing','conflict']){
    const calls=[]
    const bridge={completeJson:async req=>{
      calls.push(req.label)
      const p=JSON.parse(req.prompt)
      for(const n of [13,14,15,16,17,19,20,21,22,24,26])assert.equal(p.source.find(s=>s.line===n).text,lines[n-1])
      assert.ok(!req.prompt.includes('一段广告'))
      const row={kind:'conflict',relation:'交接时间不明',evidence:[{line:15,quote:'放在门口'},{line:22,quote:'再次伸手'}]}
      const review={id:'R1',status:'PASS',reason:'可见动作符合',line:22,quote:'再次伸手'}
      if(calls.length===1)return {rows:[row]}
      if(calls.length===2)return {complete:true,checks:[review]}
      if(calls.length===3)return {plans:[{id:'R1',kind:variant==='conflict'?'conflict':'preserve',relation:'并置原画面，不新增交接',evidence:variant==='missing'?[15,19]:[15,19,22]}]}
      return {complete:true,checks:[{...review,quote:variant==='invent'?'再次丢失':'再次伸手',ambiguityOnly:true,unchanged:variant!=='reject'}]}
    }}
    const result=readSourceTime({text,bridge,limit:1})
    if(variant==='ok'){
      const r=await result
      assert.equal(r.rows[0].kind,'preserve')
      assert.equal(r.dispute.rows[0].kind,'conflict')
      assert.equal(calls.length,4)
    }else await assert.rejects(result,{code:'UPSTREAM_BLOCKED'})
  }
})

test('时序审核使用真实行号取证，不接受虚构、重号、拼接引文',async()=>{
  for(const refs of [[15,22],[15,15],[15,999]]){
    let n=0
    const task=readSourceTime({text,limit:0,bridge:{completeJson:async req=>{
      if(++n===1)return {rows:[{kind:'inferred',relation:'未说明准确时间',refs}]}
      assert.equal(JSON.parse(req.prompt).proposed[0].evidence[0].quote,lines[14])
      return {complete:true,checks:[{id:'R1',status:'PASS',reason:'可见行为',ref:22}]}
    }}})
    if(refs[1]===22)assert.equal((await task).checks[0].quote,lines[21])
    else await assert.rejects(task,{code:'UPSTREAM_BLOCKED'})
  }
})

test('审核给多行依据时逐条回读，不得忽略末项伪证',async()=>{
  for(const ref of [[15,19,22],[15,19,999],[15,15],[],[15,'22']]){
    let n=0
    const task=readSourceTime({text,limit:0,bridge:{completeJson:async()=>++n===1?
      {rows:[{kind:'explicit',relation:'倒叙出现',refs:[15,19]}]}:
      {complete:true,checks:[{id:'R1',status:'PASS',reason:'明确回忆',ref}]}}})
    if(ref[2]===22)assert.deepEqual((await task).checks[0].evidence.map(e=>e.line),ref)
    else await assert.rejects(task,{code:'UPSTREAM_BLOCKED'})
  }
})

test('剪辑师无法消解的顺序退回作者，仍须复核，不允许新增交付',async()=>{
  for(const allow of [true,false]){
    const calls=[]
    const result=readSourceTime({text,limit:2,bridge:{completeJson:async r=>{
      calls.push(r.label)
      if(calls.length===1)return {rows:[{kind:'ambiguity',relation:'时序不明',refs:[15,22]}]}
      if(calls.length===2)return {complete:true,checks:[{id:'R1',status:'PASS',reason:'未明示',ref:22}]}
      if(calls.length===3)return {plans:[{id:'R1',kind:'conflict',relation:'请作者核实',evidence:[15,22]}]}
      if(calls.length===4){
        assert.match(r.label,/作者/)
        return {plans:[{id:'R1',kind:'preserve',relation:'按原画面并置',evidence:[15,22]}]}
      }
      return {complete:true,checks:[{id:'R1',status:'PASS',ambiguityOnly:true,unchanged:allow,reason:'两场并列',ref:[15,22]}]}
    }}})
    if(allow)assert.equal((await result).dispute.attempts[1].role,'author')
    else await assert.rejects(result,{code:'UPSTREAM_BLOCKED'})
    assert.equal(calls.length,5)
  }
})

test('时序复核有据退回时只修异议与留白，终审还须完整覆盖原片',async()=>{
  for(const variant of ['ok','incomplete','veto','fake','duplicate','missing','invalid','full','extraFail','extraUnknown','extraFake','extraDuplicate']){
    let n=0
    const pass={id:'R1',status:'PASS',reason:'原文顺序',ref:15}
    const fail={id:'R2',status:'FAIL',reason:'先后不明',ref:[15,19,22]}
    const task=readSourceTime({text,limit:1,bridge:{completeJson:async req=>{
      const p=JSON.parse(req.prompt)
      if(++n===1)return {rows:[{kind:'explicit',relation:'门口原貌',refs:[15,16]},{kind:'inferred',relation:'放下之后',refs:[15,22]}]}
      if(n===2)return {complete:false,checks:variant==='duplicate'?[fail,fail]:variant==='missing'?[fail]:variant==='invalid'?[pass,{...fail,ref:999}]:[pass,fail]}
      if(['duplicate','missing','invalid'].includes(variant)){
        assert.ok(!p.issues)
        return {}
      }
      assert.deepEqual(p.issues.map(x=>x.id),['R2'])
      assert.equal(p.issues[0].objection,'先后不明')
      if(n===3){
        assert.match(req.label,/作者/)
        return {plans:[{id:'R2',kind:'preserve',relation:'原样呈现，不指明先后',additionalRefs:[variant==='fake'?999:19]}]}
      }
      assert.deepEqual(p.coverage.map(r=>r.id),['R1'])
      assert.deepEqual(p.decisions[0].evidence,[15,22,19])
      const checks=[{...fail,status:variant==='veto'?'FAIL':'PASS',ambiguityOnly:true,unchanged:true}]
      if(variant==='full' || variant.startsWith('extra')){
        const extra={...pass,reason:'复审意见',unchanged:true,ambiguityOnly:true}
        if(variant==='extraFail')extra.status='FAIL'
        if(variant==='extraUnknown')extra.id='R4'
        if(variant==='extraFake')extra.ref=999
        if(variant==='extraDuplicate')extra.id='R2'
        checks.push(extra)
      }
      return {complete:variant!=='incomplete',checks}
    }}})
    if(variant==='ok'||variant==='full'){
      const r=await task
      assert.equal(r.checks[0].reason,pass.reason)
      assert.equal(n,4)
      assert.equal(r.rows[0].relation,'门口原貌')
      assert.equal(r.rows[1].kind,'preserve')
      assert.equal(r.dispute.checks[1].status,'FAIL')
      assert.deepEqual(r.checks.map(c=>c.status),['PASS','PASS'])
    }else await assert.rejects(task,{code:'UPSTREAM_BLOCKED'})
  }
})

test('无模块标题的拉片也能定位倒叙引用',async()=>{
  const plain='拉片分析\n\n开窗。\n闪回，关窗。'
  const index=[]
  storyReference(plain,index,{editing:true})
  assert.deepEqual(index.map(r=>r.line),[1,3,4])
  let calls=0
  await assert.rejects(readSourceTime({text:plain,limit:0,bridge:{completeJson:async()=>{calls++;return {}}}}),{code:'UPSTREAM_BLOCKED'})
  assert.equal(calls,1)
})

test('自动编写收到明确断流时，按预算仅补全一次，未知失败不重发，残片不进入回执',async t=>{
  for(const scenario of ['ok','limit','uncertain','twice']){
    const store=createRunStore(':memory:')
    t.after(()=>store.close())
    let n=0
    const llm={async *stream(o){
      n++
      if(n===1||scenario==='twice'){
        yield {type:'text-delta',text:'{"title":"UNFINISHED_FRAGMENT"'}
        throw Error(scenario==='uncertain'?'gateway timeout':'stream disconnected before completion')
      }
      assert.match(o.system,/断流/)
      yield {type:'text-delta',text:'{"title":"夜色","body":"夜色。","events":[]}'}
      yield {type:'finish',reason:{kind:'stop'}}
    }}
    const bridge=new LlmBridge({llm,defaultSelection:()=>selection})
    const result=await runAutomatic({runId:'source-repair-0001',text:'雨停后父女相拥。',selection,options:{targetSec:20,maxRequests:scenario==='limit'?1:2}},{store,bridge})
    assert.equal(n,['limit','uncertain'].includes(scenario)?1:2)
    assert.equal(result.usage.requests,n)
    assert.equal(result.status,'blocked')
    assert.ok(!JSON.stringify(result).includes('UNFINISHED_FRAGMENT'))
    if(scenario==='ok')assert.equal(result.artifacts.find(a=>a.id==='stream-repairs').data[0].status,'returned')
  }
})

test('多行原片依据及节拍选取有效动作，故事复核只认当前事件和正确段落',async()=>{
  const layout=sourceLayout(parseSource(text))
  const bridge={completeJson:async()=>({core:{fact:'物归原主',evidence:[15,22]},
    beats:[{fact:'还钥匙',endShot:1,evidence:[14,15],assets:['P001']},{fact:'井边伸手',endShot:2,evidence:[22],assets:['C001']}]})}
  const adaptation=await readAdaptation({layout,text,targetSec:10,repairLimit:0,bridge})
  assert.deepEqual(adaptation.items[0].refs,[15,22])
  assert.equal(adaptation.items[1].evidence,15)
  const events=['失主来了。','他伸手。','天亮了。','他跑向井边。','人群欢呼。']
  const story={body:events.join('\n'),events}
  const rows=adaptation.items.map((r,i)=>({id:r.id,eventIndex:[2,0,4][i],why:'动作对应'}))
  assert.equal(checkEventAlignment(adaptation,story,rows).evidence.at(-1).quote,events[4])
  for(const bad of [{eventIndex:3},{eventIndex:5},{eventIndex:-1},{quote:'虚构的原文'}])
    assert.ok(checkEventAlignment(adaptation,story,[...rows.slice(0,2),{...rows.at(-1),...bad}]).error)
})

test('故事对同一事件反复修辞时只裁决一次，仍须凭原稿复核完整正文',async()=>{
  for(const variant of ['current','proposed','conflict','invent','veto','loop']){
    const events=['1|小方在门口。','2|他找到钥匙。','3|他伸手。','4|小方握住钥匙。','5|天亮了。']
    const adaptation={items:[{id:'core'},{id:'B1'},{id:'B2'}],inventory:[],
      chronology:{rows:[{kind:'preserve',relation:'仍按原稿顺序呈现',evidence:[{line:15},{line:19},{line:22}]}]}}
    let reviews=0,choices=0
    const result=writeLockedStory({selection,seed:text,adaptation,constraints:{locked:[]},validate:()=>[],repairLimit:4,bridge:{completeJson:async req=>{
      const p=JSON.parse(req.prompt)
      if(req.label.startsWith('故事首稿'))return {title:'钥匙',events}
      if(req.label.includes('分歧复核')){
        choices++
        assert.equal(p.evidence.find(e=>e.line===19).text,lines[18])
        assert.equal(p.current,'小方再次伸手。')
        return {choice:variant==='proposed'||variant==='conflict'?variant:'current',refs:[variant==='invent'?999:22],reason:'原文只见再次伸手'}
      }
      reviews++
      if(reviews===2)assert.doesNotMatch(JSON.stringify(p.feedback),/先前意见/)
      if(reviews<3 || variant==='loop')return {decision:'repair',issues:['先前意见'],patches:[
        {path:['events',2],basis:'source',value:reviews===1?'3|小方再次伸手。':'3|小方又伸手。'}]}
      return {decision:'pass',issues:[],patches:[],alignment:variant==='veto'?[]:adaptation.items.map(({id},i)=>({id,eventIndex:[2,0,4][i],why:'原作对应'}))}
    }}})
    if(['current','proposed'].includes(variant)){
      const {draft,report}=await result
      assert.equal(draft.events[2],variant==='current'?'小方再次伸手。':'小方又伸手。')
      assert.equal(report.status,'passed')
      assert.equal(report.adjudications[0].choice,variant)
      assert.equal(reviews,3)
    }else await assert.rejects(result,{code:'STAGE_REVIEW_BLOCKED'})
    assert.equal(choices,1)
  }
})

test('阶段耗时合并并发请求，缺失用量单独显示',()=>{
  const trace=[0,40].map((n,i)=>({kind:'request',stage:'scope',status:i?'failed':'returned',elapsed_ms:50,at:new Date(100+n).toISOString(),usage:i?{missingTokenReports:1}:{observedTokens:90}}))
  const [r]=stageMetrics({trace,progress:[],storyFlow:{stage:'scope'},status:'blocked'})
  assert.equal(r.activeMs,90)
  assert.equal(r.observedTokens,90)
  assert.equal(r.missingReports,1)
  assert.equal(r.transportSuccess,0.5)
  assert.equal(r.result,'blocked')
})
