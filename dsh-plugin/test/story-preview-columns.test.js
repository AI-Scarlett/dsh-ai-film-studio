import test from 'node:test'
import assert from 'node:assert/strict'
import {castTargets,storyCheckPlan} from '../src/literary-review.mjs'
import {reviewStage} from '../src/stage-review.mjs'
import {writeReadableStory} from '../src/ai.mjs'

const selection={provider:'test',model:'fixture'}
const bios=[
  {name:'阿芳',tier:'A',portrait:'围裙沾满粉笔灰',inner:'怕师父卖掉店铺',relationships:'瞒着师父攒钱',choice:'让出积蓄',behavior:'掏出存折',evidence:'阿芳递上存折'},
  {name:'邮差',tier:'C',behavior:'隔着门缝塞信',evidence:'邮差塞进一封信'},
  {name:'师父',tier:'B',choice:'退回卖店定金',behavior:'撕掉合同',evidence:'师父撕掉了合同'}
]
const draft={title:'存折',character_bios:bios,body:'阿芳递上存折，师父迟迟不肯接。邮差塞进一封信，师父读完把卖店的定金退还买家。师父撕掉了合同。',ending:'师父撕掉了合同。',events:bios.map(b=>b.evidence)}
const checks=[
  ['C1',bios[0].evidence,'只有暗中攒钱的学徒能递上这本存折','店铺即将易主，她为留店放弃了积蓄'],
  ['C2',bios[1].evidence,'店内的两人都无法从门外投递这封信'],
  ['C3',bios[2].evidence,'只有收了定金的店主能决定撤销合同','读信后退回定金，损失了卖店收入']
]
const pass=rows=>({decision:'pass',issues:[],patches:[],checks:rows})
const bad=[checks[0].slice(0,3),[...checks[1],'不应附加的判断'],checks[2].slice(0,3)]
const mock=completeJson=>({stageReview:true,completeJson})
const run=(reply,extra={})=>reviewStage({stage:'story_preview',selection,draft,storyEvents:true,verifyLastRepair:true,
  reviewTargets:v=>castTargets(v.character_bios),bridge:mock(({prompt,system})=>reply(JSON.parse(prompt),system)),...extra})

test('故事预览的 C3 是第三位人物，B 级仍交四列。首轮标逐人列数，第二轮一次纠正全表',async()=>{
  const calls=[]
  const bridge=mock(({label,prompt,system})=>{
    if(label.startsWith('故事首稿'))return structuredClone(draft)
    const input=JSON.parse(prompt)
    calls.push(input)
    assert.equal(input.stage,'story_preview')
    assert.deepEqual(input.check_columns,{C1:4,C2:3,C3:4})
    assert.deepEqual(input.review_targets,bios.map((b,i)=>['C'+(i+1),b.tier+' '+b.name,b.evidence]))
    assert.deepEqual(input.draft,draft)
    if(calls.length===1){
      assert.ok(system.includes(JSON.stringify(pass([['C1','','',''],['C2','',''],['C3','','','']]))))
      assert.match(system,/第4列独立判断/u)
      return pass(bad)
    }
    assert.match(system,/"id":"C3","quote":"","result":"","change":""/u)
    const feedback=input.feedback.join()
    assert.match(feedback,/C1 应为4列，实际3列.*C2 应为3列，实际4列.*C3 应为4列，实际3列/u)
    return pass(checks)
  })
  const result=await writeReadableStory(bridge,{seed:'学徒想保住老店。'},selection)
  assert.equal(calls.length,2)
  assert.deepEqual(result.stage_review.changes,[])
  assert.deepEqual(result.stage_review.checks.map(r=>r.change),[checks[0][3],undefined,checks[2][3]])
  assert.deepEqual(result.character_bios,bios)
})

test('反复漏列、合并判断、重复第3列、跨人引文和错位仍阻断，复核预算不增加',async()=>{
  for(const wrong of [checks[2].slice(0,3),['C3',checks[2][1],checks[2].slice(2).join('。')],
    [...checks[2].slice(0,3),checks[2][2]],['C3',checks[0][1],...checks[2].slice(2)],checks[0]]){
    let count=0
    await assert.rejects(run(()=>{count++;return pass([...checks.slice(0,2),wrong])}),{code:'STAGE_REVIEW_BLOCKED'})
    assert.equal(count,3)
  }
})

test('人物调整后按本轮层级重建列数，逐人判断通过后仍须核验原作对齐',async()=>{
  let verified=0
  const result=await run(({check_columns,draft:v})=>{
    if(v.character_bios[1].tier==='C'){
      assert.equal(check_columns.C2,3)
      return {decision:'repair',issues:['补核重要配角的取舍'],patches:[{path:['character_bios',1,'tier'],value:'B',basis:'source'}]}
    }
    assert.equal(check_columns.C2,4)
    const rows=structuredClone(checks)
    rows[1].push('赶路时仍停下来亲手投信，耽误了送件')
    return {...pass(rows),alignment:['本轮依据']}
  },{verifyPass:(_,answer)=>{verified++;return {evidence:answer.alignment}}})
  assert.equal(verified,1)
  assert.deepEqual(result.report.alignment,['本轮依据'])
  assert.equal(result.report.attempts,2)
  assert.ok(result.report.checks[1].change)
  assert.equal(draft.character_bios[1].tier,'C')
})

test('多人表不示范空 checks，正式故事和预览使用相同的小传列数',async()=>{
  const units=castTargets(Array.from({length:120},(_,i)=>({...bios[i%3],name:'人物'+i})))
  const plan=storyCheckPlan(units)
  assert.equal(Object.keys(plan.columns).length,120)
  assert.equal(plan.columns.C120,4)
  assert.ok(plan.pass.length<100)
  assert.match(plan.pass,/完整 120 行 checks/u)
  assert.doesNotMatch(plan.pass,/"checks":\[\]/u)
  const result=await run(({check_columns},system)=>{
    assert.deepEqual(check_columns,{C1:4,C2:3,C3:4})
    assert.match(system,/check_columns.*character_bios 的 evidence/u)
    assert.doesNotMatch(system,/voice_profile/u)
    return pass(checks)
  },{stage:'story'})
  assert.equal(result.report.status,'passed')
})

test('同组整表与局部、两次整表均原子退回，按草稿重交才记录有效字段',async()=>{
  const all=(root,value)=>({path:[root],value,basis:'format'})
  const leaf=(root,...path)=>({path:[root,...path],value:'补充描述',basis:'source'})
  for(const [stage,root,edit] of [
    ['story','character_bios',leaf('character_bios',1,'behavior')],
    ['story_preview','character_bios',leaf('character_bios',1,'behavior')],
    ['story_preview','events',leaf('events',1)]
  ]){
    const whole=all(root,structuredClone(draft[root]))
    for(const patches of [[edit,whole],[whole,edit],[whole,whole]]){
      let calls=0
      const result=await run(({feedback,draft:current})=>{
        if(++calls===1)return {decision:'repair',issues:['修复本组'],patches}
        if(calls===2){
          assert.deepEqual(current,draft)
          assert.match(feedback.join(),new RegExp(root+'.*冲突.*整批未应用','u'))
          return {decision:'repair',issues:['只修局部'],patches:[edit]}
        }
        assert.equal(edit.path.reduce((o,k)=>o[k],current),edit.value)
        return pass(checks)
      },{stage,allowPatch:()=>true})
      assert.equal(calls,3)
      assert.deepEqual(result.report.changes,[{round:2,fields:[{path:edit.path,basis:'source'}]}])
    }
  }
})

test('独立数组可分别替换，同组不同叶字段和其他字段仍可联合修订',async()=>{
  const updated=structuredClone(bios)
  updated[1].behavior='信递进门缝'
  for(const patches of [
    [{path:['events'],value:[...draft.events,'合同撕开']},{path:['character_bios'],value:updated}],
    [{path:['events'],value:[...draft.events,'合同撕开']},{path:['character_bios',1,'behavior'],value:updated[1].behavior},
      {path:['character_bios',1,'inner'],value:'怕耽误投递'}]
  ]){
    let calls=0
    const r=await run(()=>++calls===1?{decision:'repair',issues:['补充事件和人物'],patches:patches.map(p=>({...p,basis:'source'}))}:pass(checks),
      {allowPatch:()=>true})
    assert.equal(calls,2)
    assert.equal(r.draft.events.length,4)
    assert.equal(r.draft.character_bios[1].behavior,updated[1].behavior)
    assert.equal(r.report.changes[0].fields.length,patches.length)
  }
})

test('故事复审逐项指出引文依据的路径，不能以另一人的材料或本人的其他字段替代',async()=>{
  let attempts=0
  await run(input=>{
    if(attempts++===0)return pass(checks.map((r,i)=>i===1?r:[r[0],bios[1].evidence,...r.slice(2)]))
    const feedback=input.feedback.join()
    assert.match(feedback,/C1 对应 character_bios\[0\]\.evidence；C3 对应 character_bios\[2\]\.evidence/u)
    return pass(checks)
  })
  assert.equal(attempts,2)
})
test('短引按 Unicode 码点截断提示，生僻字算一个字，超过32字仍拦截',async()=>{
  const {checkLiteraryEvidence}=await import('../src/literary-review.mjs')
  const exact='甲'.repeat(15)+'𧟌'+'乙'.repeat(16)
  const b={...bios[0],evidence:exact+'丙'}
  const targets=castTargets([b])
  const row=[checks[0][0],exact,...checks[0].slice(2)]
  assert(Array.isArray(checkLiteraryEvidence(targets,[row])))
  assert.equal(typeof checkLiteraryEvidence(targets,[[row[0],b.evidence,...row.slice(2)]]),'string')
  await run(input=>{
    assert.equal(input.review_targets[0][2],'甲'.repeat(15)+'𧟌')
    return pass([row])
  },{draft:{...draft,character_bios:[b]}})
})

const named=checks.map(([id,quote,result,change])=>({id,quote,result,...(change?{change}:{})}))
test('预览返修后使用当版逐人具名表格，每人需独立作判断，仍回读成同一证据记录',async()=>{
  let calls=0
  const r=await run(({draft:v},system)=>{
    if(!calls++)return {decision:'repair',issues:['按原稿核实递信动作'],patches:[{path:['character_bios',1,'behavior'],value:'塞信',basis:'source'}]}
    assert.equal(v.character_bios[1].behavior,'塞信')
    const form=named.map(({id,change})=>({id,quote:'',result:'',...(change?{change:''}:{})}))
    assert.ok(system.includes(JSON.stringify(pass(form))))
    assert.match(system,/change.*观众/u)
    return pass(named)
  },{allowPatch:()=>true})
  assert.equal(calls,2)
  assert.deepEqual(r.report.checks.map(({label,...row})=>row),named)
  assert.equal(r.report.status,'passed')
})

test('漏列重审整表，具名行不许混排、错位、跨人引用、漏写、多写或复用判断',async()=>{
  for(const wrong of [checks[2],named[1],{...named[2],quote:checks[0][1]}, {...named[2],change:undefined},
    {...named[2],change:named[2].result},{...named[2],note:'另有一项异议'}, {...named[2],result:'通过'}]){
    let count=0
    await assert.rejects(run(()=>pass(++count===1?bad:[...named.slice(0,2),wrong])),{code:'STAGE_REVIEW_BLOCKED'})
    assert.equal(count,3)
  }
  let attempts=0
  const r=await run(()=>pass(++attempts===1?bad:named))
  assert.equal(r.report.attempts,2)
  assert.equal(r.report.checks[2].change,named[2].change)
})

test('具名审校表不覆盖原作核对或其他阻断意见',async()=>{
  for(const extra of [{issues:['未覆盖结尾']},{tickets:[{message:'不符'}]}, {patches:[{}]},{}]){
    let count=0
    await assert.rejects(run(()=>++count===1?pass(bad):{...pass(named),...extra},
      {verifyPass:()=>({error:'不符合原稿'})}),{code:'STAGE_REVIEW_BLOCKED'})
    assert.equal(count,3)
  }
})

test('格式退回之后，最后一次有效修订仍须整稿复验，不能另获一次改稿机会',async()=>{
  for(const verdict of ['pass','blocked','unchanged','cycle','malformed','invalid','capped','off']){
    let count=0
    const edit=value=>({decision:'repair',issues:['核实当前动作'],patches:[{path:['character_bios',1,'behavior'],value,basis:'source'}]})
    const promise=run(({draft:v,remaining})=>{
      count++
      if(count<=2 || verdict==='capped' && count<=4)return edit('塞入第'+count+'封信')
      if(count<=4)return pass(bad)
      if(count===5){
        if(verdict==='malformed')return pass(bad)
        if(verdict==='unchanged')return edit(v.character_bios[1].behavior)
        if(verdict==='cycle')return edit('塞入第1封信')
        if(verdict==='invalid')return edit('错')
        return edit('递信时收起车票')
      }
      assert.equal(remaining,0)
      assert.equal(v.character_bios[1].behavior,'递信时收起车票')
      return verdict==='pass'?pass(named):edit('又拿出车票')
    },{allowPatch:()=>true,repairLimit:4,proseRecheck:verdict!=='off',validate:v=>v.character_bios[1].behavior==='错'?['无依据']:[]})
    if(verdict==='pass'){
      const result=await promise
      assert.deepEqual(result.report.changes.map(c=>c.round),[1,2,5])
      assert.equal(result.report.proseRecheck,true)
    }else await assert.rejects(promise,{code:'STAGE_REVIEW_BLOCKED'})
    assert.equal(count,['pass','blocked'].includes(verdict)?6:5,verdict)
  }
})

test('空事件表与增补人物分别交整组，拒绝越界时须明示正确路径，原子回滚且不留补丁内容',async()=>{
  const initial={...draft,events:[],character_bios:bios.slice(0,2)}
  const calls=[]
  const repair=patches=>({decision:'repair',issues:['核实缺失项'],patches:patches.map(p=>({...p,basis:'source'}))})
  const r=await run((input,system)=>{
    calls.push({input,system})
    switch(calls.length){
      case 1:return repair([{path:['title'],value:'不应写入'}, {path:['events',0],value:'敏感值'}])
      case 2:return repair([{path:['character_bios',2],value:bios[2]}])
      case 3:return repair([{path:['events'],value:draft.events},{path:['character_bios'],value:bios}])
      default:return pass(named)
    }
  },{draft:initial,allowPatch:()=>true,repairLimit:4,proseRecheck:true,validate:v=>v.events.length?[]:['缺少关键事件']})
  assert.match(calls[0].system,/events 为空.*path:\["events"\].*非空/u)
  assert.doesNotMatch(calls[0].system,/唯一例外|不整段替换对象或数组/u)
  assert.match(calls[1].input.feedback.join(),/补丁2.*整批未应用.*path:\["events"\]/u)
  assert.match(calls[2].input.feedback.join(),/path:\["character_bios"\]/u)
  assert.deepEqual(calls[2].input.draft,initial)
  assert.deepEqual(r.draft,draft)
  assert.deepEqual(r.report.repairRejections,[
    {round:1,reason:'patch',field:'events',patch:2},{round:2,reason:'patch',field:'character_bios',patch:1}])
  assert.doesNotMatch(calls[3].system,/events 为空/u)
  assert.match(calls[3].system,/C1.*character_bios\[0\]\.evidence/u)
})

test('整组混交、引入无效摘录、无变化、改写越权各留一次原因，最终阻断且不回显任意路径值',async()=>{
  const badPatch=[
    [{path:['events'],value:draft.events},{path:['events',0],value:'漏'}],
    [{path:['events'],value:['错序']}],
    [{path:['events'],value:draft.events}],
    [{path:['不可记录的路径'],value:'不可记录的内容'}],
    [{path:['title'],value:'第五轮'}]
  ]
  const seen=[]
  await assert.rejects(run(({feedback})=>{
    const patches=badPatch[seen.length].map(p=>({...p,basis:'source'}))
    seen.push(feedback)
    return {decision:'repair',issues:['核实遗漏'],patches}
  },{repairLimit:4,proseRecheck:true,allowPatch:()=>false,
    validate:v=>v.events[0]==='错序'?['events[0] 须按正文顺序逐字摘录']:[]}),e=>{
    assert.equal(e.code,'STAGE_REVIEW_BLOCKED')
    assert.deepEqual(e.report.changes,[])
    assert.deepEqual(e.report.repairRejections.map(x=>x.reason),['conflict','validation','unchanged','patch','limit'])
    assert.doesNotMatch(JSON.stringify(e.report.repairRejections),/不可记录/u)
    return true
  })
  assert.match(seen[2].join(),/撤回.*下标.*当前/u)
  assert.equal(seen.length,5)
})

test('定向返修被拒不能提示整组事件覆盖或授权另一组，锁定事件稿不能按逐字正文处理',async()=>{
  for(const scope of [{storyExcerptOnly:true},{storyCastOnly:true},{verifyPass:()=>({}),draft:{events:['1|事件。'],character_bios:bios}}]){
    let calls=0
    await assert.rejects(run(({feedback},system)=>{
      assert.doesNotMatch(system+feedback.join(),/events 为空|逐字摘录本轮 body/u)
      if(scope.storyExcerptOnly || scope.storyCastOnly)assert.doesNotMatch(system+feedback.join(),/path:\["events"\]/u)
      calls++
      return {decision:'repair',issues:['核对'],patches:[{path:['events',90],value:'越界',basis:'source'}]}
    },{...scope,allowPatch:()=>false,repairLimit:4,proseRecheck:true}),{code:'STAGE_REVIEW_BLOCKED'})
    assert.equal(calls,2)
  }
})

test('原文事件整组更新只提示核实当前摘录，不把上轮下标当作新缺陷，仍须独立审校',async()=>{
  let attempts=0
  const prior='events[2] 缺了动作，请重列'
  const next=['阿芳递上存折，师父迟迟不肯接。','邮差塞进一封信','师父读完把卖店的定金退还买家。','师父撕掉了合同。']
  const result=await run(({draft:v,feedback})=>{
    if(!attempts++)return {decision:'repair',issues:[prior],patches:[{path:['events'],value:next,basis:'source'}]}
    assert.equal(attempts,2)
    assert.deepEqual(v.events,next)
    assert.match(feedback.join(),/事件摘录已更新.*旧下标.*当前正文.*漏项/u)
    assert.ok(!feedback.includes(prior))
    return pass(named)
  },{repairLimit:4,proseRecheck:true})
  assert.equal(result.report.checks.length,3)
  assert.equal(result.report.changes.length,1)
})

test('更新事件后仍保留混合意见中的每条问题，不能用另一组摘录清空原文冲突',async()=>{
  let attempts=0
  const issues=['events[2] 顺序与正文不符','角色行动与原文冲突']
  await run(({feedback})=>{
    if(!attempts++)return {decision:'repair',issues,patches:[{path:['events'],value:[draft.events[0],draft.events[2]],basis:'source'}]}
    assert.ok(issues.every(row=>feedback.includes(row)))
    return pass(named)
  },{repairLimit:4,proseRecheck:true})
  assert.equal(attempts,2)
})

test('小传引文退回时只标出错行和长度，复核仍需本人连续引文，错误不能自动通过',async()=>{
 const seen=[]
 const rows=checks.map(([id,q,...rest],i)=>[id,i===1?bios[0].evidence:i===2?'字'.repeat(33):q,...rest])
 await assert.rejects(run(input=>{seen.push(input);return pass(rows)},{repairLimit:1}),e=>e.code==='STAGE_REVIEW_BLOCKED')
 assert.equal(seen.length,3)
 const feedback=seen[1].feedback.join()
 assert.match(feedback,/C2.*非本人本版引文.*C3.*33字/u)
 assert.doesNotMatch(feedback,/C1 对应|阿芳递上存折/u)
 assert.deepEqual(seen[0].draft,seen[1].draft)
})

test('独立原文末句完整性在首轮核实，不截半句或把整段当末句，不代改引语',async()=>{
 const body='阿芳递上存折，师父迟迟不肯接。\n邮差塞进一封信。\n师父读完信。\n师父退回卖店的定金。\n'
 const plain='门外雨停了。师父撕掉了合同，推开店门。'
 for(const [tail,ending,flag] of [
  [plain,plain,true],[plain,'推开店门。',true],[plain,'师父撕掉了合同，推开店门。',false],
  ['门外下起雨来？！师父撕掉了合同。','师父撕掉了合同。',false],
  ['门外雨停了。师父撕掉了合同。','师父撕掉了合同',true],
  ['师父撕掉了合同，问：「下雨了？伞呢？」','「下雨了？伞呢？」',false],
  ['门牌写着〈旧店。重开。〉','〈旧店。重开。〉',false],
  ['师父撕掉了合同，吟道：「岁岁雨。年年春。」','师父撕掉了合同，吟道：「岁岁雨。年年春。」',false]
 ]){
  const seen=[]
  const bridge=mock(({label,prompt})=>{
   if(label.startsWith('故事首稿'))return {...draft,body:body+tail,ending}
   seen.push(JSON.parse(prompt))
   throw Error('stop at review')
  })
  await assert.rejects(writeReadableStory(bridge,{mode:'use',seed:'师徒保店',inputKind:'prose',duration:'30秒'},selection,{production:true}))
  assert.ok(seen.length)
  assert.equal(seen[0].draft.ending,ending)
  assert.equal(seen[0].draft.body,body+tail)
  assert.equal(seen[0].errors.some(s=>s.includes('ending')),flag,ending)
 }
})

test('原文小传返修按非空行报告正文段数，空行不计，复核不能据此绕过正文冲突',async()=>{
 for(const [body,count] of [['甲\r\n乙\n \n丙\n丁\n戊',5],['甲\n\n乙\n丙\n丁',4]]){
   const seen=[]
   await assert.rejects(run((input,system)=>{
     seen.push({input,system})
     return {decision:'repair',issues:['结局与原文冲突'],patches:[{path:['body'],value:'擅改正文',basis:'source'}]}
   },{draft:{...draft,body},storyCastOnly:true,proseRecheck:true}),{code:'STAGE_REVIEW_BLOCKED'})
   assert.ok(seen.length>1)
   for(const {input,system} of seen){
     assert.equal(input.draft.body,body)
     assert.ok(system.includes('正文有'+count+'个非空行'))
     assert.match(system,/单次换行.*仍须/u)
   }
 }
})

test('具名 checks 只属于复核答复，人物小传禁止增写 change，首轮非小传任务不显示段数',async()=>{
 const seen=[]
 await run((input,system)=>{
   seen.push(system)
   return pass(seen.length===1?bad:checks)
 },{proseRecheck:true})
 assert.equal(seen.length,2)
 assert.doesNotMatch(seen[0],/正文有\d+个非空行/u)
 assert.match(seen[1],/quote、result、change 只属于复核答复.*不得.*character_bios/u)
})

test('忠实原文两处已保留细节之间失去整句，首审收到只读核对提示，改稿后重新计算，提示不能代改或决定通过',async()=>{
 const middle='仓库顶层危楼耸立，铜铃足有十三枚。'
 const left='师父迟迟不肯接。',right='邮差塞进一封信和十三张票。'
 const seed='阿芳递上存折，'+left+middle+right+'师父读完信。卖店定金退给买家。师父撕掉了合同。'
 const body='阿芳递上存折，'+left+'\n'+right+'\n师父读完信。\n师父退回卖店的定金。\n师父撕掉了合同。'
 const seen=[]
 const bridge=mock(({label,prompt,system})=>{
   if(label.startsWith('故事首稿'))return {...draft,body}
   const input=JSON.parse(prompt)
   seen.push({input,system})
   if(seen.length===1)return {decision:'repair',issues:['核对遗漏的仓库描写'],patches:[{path:['body'],basis:'source',value:body.replace(left,left+middle)}]}
   throw Error('end after repair')
 })
 await assert.rejects(writeReadableStory(bridge,{mode:'use',seed,inputKind:'prose',duration:'30秒'},selection,{production:true}),/end after repair/u)
 assert.equal(seen.length,2)
 assert.equal(seen[0].input.draft.body,body)
 assert.deepEqual(seen[0].input.source.compare_passages,[{sentence:2,text:middle.slice(0,-1)}])
 assert.match(seen[0].system,/等义转写.*不能据此判定遗漏/u)
 assert.equal(seen[1].input.source.compare_passages,undefined)
 assert.equal(seen[1].input.draft.body,body.replace(left,left+middle))
})

test('不把引文、缺少前后文或已换序保留的原句标为无重合',async()=>{
 const a='阿芳递上存折，师父迟迟不肯接。',b='邮差塞进一封信。',extra='山顶庙宇四面悬挂黄铜铃铛。'
 for(const [seed,body] of [[a+extra+b,a+extra+b],[extra+b,b],[a+extra,a],[a+'「山顶庙宇四面悬挂黄铜铃铛。」'+b,a+b],[a+extra+b,b+a],[a+extra+b,a+b+extra],['「'+a+extra+b+'」',a+b]]){
   let input
   const bridge=mock(({label,prompt})=>{
     if(label.startsWith('故事首稿'))return {...draft,body}
     input=JSON.parse(prompt)
     throw Error('stop')
   })
   await assert.rejects(writeReadableStory(bridge,{mode:'use',seed,inputKind:'prose',duration:'30秒'},selection,{production:true}),/stop/u)
   assert.equal(input.source.compare_passages,undefined)
 }
})

test('具名人物表一次指出受影响的行和字段，拒收内容与陌生键名不回显',async()=>{
 let n=0
 const wrong=named.map(r=>({...r}))
 delete wrong[0].change
 wrong[1].change='私密内容'
 wrong[2].ignoredSensitiveKey='不要转发'
 const r=await run(input=>{
   n++
   if(n===1)return pass(bad)
   if(n===2)return pass(wrong)
   const hint=input.feedback.join()
   assert.match(hint,/C1.*缺少 change.*C2.*不应提交 change.*C3.*额外字段/u)
   assert.doesNotMatch(hint,/私密内容|ignoredSensitiveKey|不要转发/u)
   return pass(named)
 })
 assert.equal(r.report.attempts,3)
 assert.match(JSON.stringify(r.report.checkShapeErrors),/C1.*change.*C2.*change.*C3/)
 assert.doesNotMatch(JSON.stringify(r.report.checkShapeErrors),/私密内容|ignoredSensitiveKey|不要转发/u)
 assert.deepEqual(r.draft,draft)
})

test('末轮人物字段不合格仍阻断，保留错误位置且不得多请求',async()=>{
 let n=0
 await assert.rejects(run(()=>pass(++n===1?bad:[{...named[0],quote:5},checks[1],named[1]])),e=>{
   assert.equal(e.code,'STAGE_REVIEW_BLOCKED')
   assert.match(e.message,/C1.*quote.*字符串.*C2.*对象.*C3.*编号/u)
   return true
 })
 assert.equal(n,3)
})

test('整表修复确认新增摘录位置，中文漏列意见无须空格，混合意见仍保留',async()=>{
 for(const prior of ['events漏列了关键知情变化：原文有据。','events漏列答话，且正文仍有虚构。']){
  let attempts=0
  const next=['阿芳递上存折，师父迟迟不肯接。','邮差塞进一封信','师父读完把卖店的定金退还买家。','师父撕掉了合同。']
  await run(({feedback})=>{
    if(!attempts++)return {decision:'repair',issues:[prior],patches:[{path:['events'],value:next,basis:'source'}]}
    assert.match(feedback.join(),/事件摘录已更新/)
    assert.equal(feedback.join().includes('正文仍有虚构'),prior.includes('正文仍有虚构'))
    return pass(named)
  },{repairLimit:4,proseRecheck:true})
 }
})
