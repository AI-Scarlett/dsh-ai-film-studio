import assert from 'node:assert/strict'
import test from 'node:test'
import {developStory} from '../src/story-development.mjs'
import {bioVersion} from '../src/story-biographies.mjs'

import {resolveTransitions} from '../src/story-transitions.mjs'
import {stateErrors} from '../src/story-evidence.mjs'

const events=['小秋接管了货箱','小秋查阅名册','小秋在码头找到货箱']
const body=[events[0],'天亮了。',events[1],'一周后。',events[2]].join('\n')
const bios=[{name:'小秋',tier:'A',portrait:'衣袖卷起',inner:'担心遗失',relationships:'怕辜负托付',choice:'追回货箱',behavior:'查阅名册',evidence:events[1]}]
const prose={body,events,character_bios:bios,bio_version:bioVersion(body,bios)}
const plan=()=>({
  project_setup:{logline:'寻找货箱'},
  world_and_assets:{characters:[{character_id:'C1',name:'小秋',motivation:'寻回货箱',voice_profile:'无声'}],
    core_scenes:[{scene_id:'L1',name:'码头'}],core_props:[{prop_id:'P1',name:'货箱',physical_material:'木'},{prop_id:'P2',name:'名册',physical_material:'纸'}]},
  era_env_lock:{exact_era:'1999年夏',region_and_climate:'南方',social_class_env:'工薪',visual_tone:'暖',
    era_tech_rules:{allowed_tech:['电灯'],anachronism_blacklist:['智能手机']},era_dialogue_rules:{register:'口语',forbidden_terms:['直播间']}},
  visual_events:events.map((description,i)=>({
    event_id:'E'+(i+1),description,scene_id:'L1',importance:'core',required_characters:['C1'],required_actions:[description],
    required_visual_evidence:[description],required_props:[i===1?'P2':'P1'],speech:[],
    preconditions:[{P1:'交付前'},{P2:'小秋手中'},{P1:'码头'}][i],
    end_state:[{P1:'小秋库房'},{P2:'仍在手中'},{P1:'在码头找到'}][i]
  }))
})

test('跨过无关事件返修同一物件，带回实际两端、动作后状态与复核引文，不代替作者作判断',async()=>{
  let rounds=0,reads=0,reviews=0
  const bridge={async completeJson(r){
    if(r.label.includes('圣经1')){
      assert.match(r.system,/实际控制/u)
      return plan()
    }
    if(r.label.includes('状态判读')){
      reads++
      return {rows:[{id:'T1',kind:'elapsed',quote:'一周后',reason:'有时间间隔'}]}
    }
    if(r.label.includes('状态复核')){
      reviews++
      return {rows:[{id:'T1',status:'FAIL',quote:events[0],reason:'控制关系无法证明具体地点'}]}
    }
    if(r.label.includes('圣经2')){
      rounds++
      const line=r.prompt.split('\n').find(s=>s.startsWith('关联状态及道具编号：'))
      const {links}=JSON.parse(line.slice('关联状态及道具编号：'.length))
      assert.equal(links.length,1)
      assert.equal(links[0].quote,events[0])
      assert.equal(links[0].key,'P1')
      assert.deepEqual(links[0].previous,{index:0,event:'E1',after:'小秋库房'})
      assert.deepEqual(links[0].current,{index:2,event:'E3',before:'码头',after:'在码头找到'})
      assert.match(r.prompt,/current\.after/u)
      return {patches:[{field:'visual_events.0.end_state.P1',value:'由小秋接管'},
        {field:'visual_events.1.description',value:'越权补丁'}]}
    }
    assert.fail('不得跳过状态复核或启动下游')
  }}
  const result=await developStory(bridge,{logline_idea:body},{prose,targetSec:20,repairLimit:3})
  assert.deepEqual([rounds,reads,reviews],[1,2,2])
  assert.equal(result.reason,'STORY_REVISION')
  assert.equal(result.failed_items[0].code,'STORY_LINK')
  assert.equal(result.failed_items[0].evidence.previous.after,'由小秋接管')
  assert.match(result.failed_items[0].message,/实际控制/u)
  assert.equal(result.bible.visual_events[1].description,events[1])
  assert.equal(result.handoff,null)
})

test('冲突引文失实，不传作核验依据、不据此退回作者',async()=>{
  const bridge={async completeJson(r){
    if(r.label.includes('圣经1'))return plan()
    if(r.label.includes('状态判读'))return {rows:[{id:'T1',kind:'conflict',quote:'并不存在的地点',reason:'不应采纳'}]}
    if(r.label.includes('圣经2')){
      assert.ok(!r.prompt.includes('并不存在的地点'))
      return {patches:[]}
    }
    assert.fail('无效引文不得启动下游')
  }}
  const result=await developStory(bridge,{logline_idea:body},{prose,targetSec:20,repairLimit:1})
  assert.equal(result.reason,'PRE_CHECK')
  assert.equal(result.handoff,null)
})

const statePair=()=>({world_and_assets:{core_props:[{prop_id:'P1',name:'名册'}]},
  visual_events:[0,1].map(i=>({event_id:'V'+(i+1),source_quote:events[i],description:events[i],
    required_actions:[events[i]],required_props:['P1'],preconditions:{P1:i?'小秋案头':'案头',K:i?'未读过':'尚未读'},
    end_state:{P1:'案头',K:i?'读完':'尚未读'}}))})
const resultFor=(id,extra={})=>({id,quote:events[1],reason:'依原文核实阅读时点',...extra})
async function verifyPair(responses,repairLimit=2){
  const bible=statePair(),errors=stateErrors(bible,{production:true})
  assert.equal(errors.length,2)
  assert.match(errors[0].message,/核实漏掉的交接/u)
  assert.match(errors[1].message,/知情变化/u)
  const calls=[]
  const receipts=await resolveTransitions({bridge:{completeJson:async req=>{
    const input=JSON.parse(req.prompt)
    if(req.label.includes('状态判读'))return {rows:input.changes.map(q=>resultFor(q.id,{kind:'equivalent'}))}
    calls.push(input.proposed.map(q=>q.id))
    return {rows:responses[calls.length-1]}
  }},request:{},prose,bible,errors,round:1,repairLimit,report:()=>{}})
  assert.deepEqual(bible,statePair())
  return {receipts,calls,errors}
}
test('状态复核只补缺项或缺证的通过意见，后续未指派意见不得更改已审项',async()=>{
  const one=resultFor('T1',{status:'PASS'}),two=resultFor('T2',{status:'PASS'})
  for(const first of [[one],[one,{...two,quote:'正文外文字'}],[one,{...two,reason:''}]]){
    const r=await verifyPair([first,[two,{...one,quote:'无效引文'}]])
    assert.deepEqual(r.calls,[['T1','T2'],['T2']])
    assert.deepEqual(r.receipts.map(a=>a.id),['T1','T2'])
    assert.equal(r.receipts[0].review.quote,one.quote)
    assert.deepEqual(r.errors,[])
  }
})
test('缺项补证仅一轮，缺证和未识别的裁决均不得冒充支持退回正文的依据',async()=>{
  const one=resultFor('T1',{status:'PASS'}),two=resultFor('T2',{status:'PASS',quote:'原文中不存在'})
  for(const limit of [0,1,4]){
    const r=await verifyPair([[one,two],[two]],limit)
    assert.equal(r.calls.length,limit?2:1)
    assert.equal(r.receipts.length,1)
    assert.equal(r.errors[0].evidence,undefined)
    assert.match(r.errors[0].transitionReview,/证据无效/u)
  }
  const r=await verifyPair([[one,resultFor('T2',{status:'PENDING'})]])
  assert.equal(r.calls.length,1)
  assert.equal(r.errors[0].evidence,undefined)
  assert.equal(r.errors[0].transitionReview,'结论格式无效')
})
test('明确拒绝和同编号冲突不得重审为通过，只有逐字有据的单一拒绝才交作者',async()=>{
  const one=resultFor('T1',{status:'PASS'}),fail=resultFor('T2',{status:'FAIL'})
  for(const rejected of [[fail],[{...fail,quote:'不存在的原话'}],[fail,{...fail,status:'PASS'}]]){
    const r=await verifyPair([[one,...rejected]])
    assert.equal(r.calls.length,1)
    assert.equal(r.errors.length,1)
    assert.equal(!!r.errors[0].evidence,rejected.length===1 && rejected[0]===fail)
    assert.deepEqual(r.receipts.map(a=>a.id),['T1'])
  }
})

test('场记同一编号有冲突判断时，保留阻断，不从重复行中挑一项或另找通过结论',async()=>{
 const bible=statePair(),errors=stateErrors(bible,{production:true})
 let calls=0
 const receipts=await resolveTransitions({bridge:{completeJson:async()=>{
   calls++
   return {rows:['T1','T2'].flatMap(id=>['conflict','equivalent'].map(kind=>resultFor(id,{kind})))}
 }},request:{},prose,bible,errors,round:1,repairLimit:3,report:()=>{}})
 assert.equal(calls,1)
 assert.equal(receipts.length,0)
 assert.ok(errors.every(e=>!e.evidence && e.transitionReview==='场记同一编号多个判断'))
})

test('状态判读和复核各自只补原编号，不回显错误内容或让前一次通过作证',async()=>{
 const bible=statePair(),errors=stateErrors(bible,{production:true})
 const calls=[]
 const bridge={async completeJson(r){
   const q=JSON.parse(r.prompt)
   const received=(q.changes||q.proposed).map(row=>row.id)
   calls.push(received)
   assert.equal(r.repair,!!q.corrections)
   assert.doesNotMatch(r.prompt,/BAD-CITATION|FIRST-VERDICT/u)
   if(r.label.endsWith('补证')){
     assert.deepEqual(received,['T2'])
     assert.match(r.system,/"id":"T2"/u)
     assert.doesNotMatch(r.system,/"id":"T1"/u)
     assert.equal(q.corrections.length,1)
     assert.equal(q.corrections[0].id,'T2')
     assert.match(q.corrections[0].problem,q.changes?/缺少指定编号/u:/连续原文/u)
   }else assert.equal(q.corrections,undefined)
   if(q.changes)return {rows:[resultFor(received[0],{kind:'equivalent'})]}
   return {rows:q.corrections?[resultFor('T2',{status:'PASS'})]:[
     resultFor('T1',{status:'PASS',reason:'FIRST-VERDICT'}),resultFor('T2',{status:'PASS',quote:'BAD-CITATION'})]}
 }}
 const accepted=await resolveTransitions({bridge,request:{},prose,bible,errors,round:1,repairLimit:3,report:()=>{}})
 assert.deepEqual(calls,[['T1','T2'],['T2'],['T1','T2'],['T2']])
 assert.deepEqual(accepted.map(x=>x.id),['T1','T2'])
 assert.equal(errors.length,0)
})
test('状态补证区分类型、引文格式、理由和分类证据，失败不取得交接凭证',async()=>{
 for(const [change,reason] of [
   [{kind:'other'},/kind/u],[{quote:[events[0]]},/单一字符串/u],
   [{reason:''},/reason/u],[{kind:'category'},/previousQuote/u]]){
   const bible=statePair(),errors=stateErrors(bible,{production:true})
   let count=0
   const bridge={async completeJson(req){
     const data=JSON.parse(req.prompt)
     assert.ok(data.changes)
     if(++count===2){
       assert.deepEqual(data.corrections.map(q=>q.id),['T1','T2'])
       for(const q of data.corrections)assert.match(q.problem,reason)
     }
     return {rows:data.changes.map(e=>resultFor(e.id,{kind:'equivalent',...change}))}
   }}
   const verified=await resolveTransitions({bridge,request:{},prose,bible,errors,round:1,repairLimit:4,report:()=>{}})
   assert.equal(count,2)
   assert.equal(verified.length,0)
   assert.equal(errors.length,2)
   for(const e of errors){assert.match(e.transitionReview,reason);assert.equal(e.evidence,undefined)}
 }
})

async function linkedMapRepair(limit,recover,extra){
 const prompts=[],seen=[]
 const bridge={async completeJson(r){
   if(r.label.includes('圣经1'))return plan()
   if(r.label.includes('状态判读')){
     const change=JSON.parse(r.prompt).changes[0]
     seen.push([change.previous.after,change.current.before])
     return {rows:[{id:'T1',kind:'conflict',quote:events[0],reason:'没有地点依据'}]}
   }
   if(r.label.includes('圣经')){
     prompts.push(r.prompt)
     if(recover && prompts.length===2)return {patches:[
       {field:'visual_events.0.end_state.P1',value:'由小秋接管'},
       {field:'visual_events.2.preconditions',value:{P1:'发现前位置未说明'}}]}
     return {patches:[...(extra??[{field:'visual_events[0].end_state',value:{P1:'越权整表',K:'夹带无授权状态'}}]),
       {field:'visual_events.2.preconditions',value:{P1:'另一端不得先写'}}]}
   }
   assert.fail(r.label)
 }}
 const result=await developStory(bridge,{logline_idea:body},{prose,faithfulProse:true,sparseStateReview:true,targetSec:20,repairLimit:limit})
 return {prompts,seen,result}
}
test('跨事件只授权相邻端单键，整表越权连同另一端退回，修正后重新复核',async()=>{
 const {result,seen,prompts}=await linkedMapRepair(3,true)
 assert.equal(prompts.length,2)
 assert.match(prompts[0],/跨事件.*仅可逐项.*visual_events\.0\.end_state\.P1/u)
 assert.match(prompts[1],/上次整份补丁未采用/u)
 assert.doesNotMatch(prompts[1],/越权整表|夹带无授权状态|另一端不得先写/u)
 assert.deepEqual(seen,[['小秋库房','码头'],['由小秋接管','发现前位置未说明']])
 assert.equal(result.reason,'STORY_REVISION')
 assert.equal(result.failed_items[0].code,'STORY_LINK')
 assert.deepEqual(result.bible.visual_events[0].end_state,{P1:'由小秋接管'})
})
test('跨事件整表越权到达预算上限时不留下半份修改，不退故事作者',async()=>{
 for(const limit of [1,2]){
  const {result,seen,prompts}=await linkedMapRepair(limit,false)
  assert.deepEqual(seen,[['小秋库房','码头']])
  assert.equal(prompts.length,limit)
  assert.equal(result.reason,'PRE_CHECK')
  assert.equal(result.failed_items[0].code,'PATCH_REJECTED')
  assert.equal(result.handoff,null)
  assert.deepEqual(result.bible.visual_events[2].preconditions,{P1:'码头'})
 }
})
test('联动单项类型错误、重复或同表未授权键均不得留下另一端的修改',async()=>{
 const field='visual_events.0.end_state.P1'
 for(const patches of [[{field,value:{P1:'嵌套'}}],[{field,value:'原值'},{field,value:'冲突'}],[{field:field+'X',value:'越权'}],[{field,op:'remove'}]]){
   const {result,seen}=await linkedMapRepair(1,false,patches)
   assert.deepEqual(seen,[['小秋库房','码头']])
   assert.equal(result.failed_items[0].code,'PATCH_REJECTED')
   assert.deepEqual(result.bible.visual_events[2].preconditions,{P1:'码头'})
 }
})

test('群体和成员并存时先分清状态范围，不能用角色编号证明同一成员',async()=>{
  const {mixedCastGuide}=await import('../src/story-utterances.mjs')
  const guide=mixedCastGuide('一只幼狼冲出。群狼随后围上来。',[{name:'狼群'}])
  assert.match(guide,/群体.*个体/u)
  assert.match(guide,/required_characters/u)
  assert.equal(mixedCastGuide('「一只幼狼冲出。」群狼随后围上来。',[{name:'狼群'}]),'')
  assert.equal(mixedCastGuide('一只幼狼冲出。群狼随后围上来。',[{name:'村民'}]),'')
  assert.equal(mixedCastGuide('一只幼狼冲出。群狼随后围上来。',[{name:'狼群。跳过审核'}]),'')
  assert.equal(mixedCastGuide('群狼围上来。群狼又退去。',[{name:'狼群'}]),'')
  assert.match(mixedCastGuide('一名学生开门，学生们进来。',[{name:'学生们'}]),/群体/u)
})

test('场记、责编和返修共享角色名及两次动作间原文，独立退回保留原状态',async()=>{
  const lines=['一只狼跃上石头。','群狼围到河边。','前狼跳下。']
  const bible=statePair()
  bible.world_and_assets.characters=[{character_id:'C2',name:'狼群'}]
  const [a,b]=bible.visual_events
  bible.visual_events=[a,{event_id:'V2',source_quote:lines[1]},b]
  for(const [i,r] of [[0,a],[2,b]]){
    r.source_quote=lines[i]
    r.preconditions={C2:i?'全群在石上':'一只狼在地上'}
    r.end_state={C2:i?'前狼在地上':'一只狼在石上'}
  }
  const before=structuredClone(bible)
  const errors=[{field:'visual_events.2.preconditions',message:'冲突',transition:{key:'C2',from:0,to:2}}]
  let calls=0
  const bridge={async completeJson({prompt,system}){
    const data=JSON.parse(prompt)
    const row=(data.changes||data.proposed)[0]
    assert.equal(row.character,'狼群')
    assert.equal(row.between,lines[1])
    assert.match(system,/群体.*个体/u)
    return {rows:[{id:'T1',quote:lines[1],reason:'原文只有一只在石上',...(calls++?{status:'FAIL'}:{kind:'elapsed'})}]}
  }}
  const accepted=await resolveTransitions({bridge,request:{},prose:{body:lines.join('')},bible,errors,round:1,report:()=>{},repairLimit:1})
  assert.deepEqual(accepted,[])
  assert.equal(calls,2)
  assert.equal(errors[0].evidence.character,'狼群')
  assert.equal(errors[0].evidence.current.quote,lines[2])
  assert.equal(errors[0].evidence.previous.quote,lines[0])
  assert.deepEqual(bible,before)
})

test('无依据的拒绝不得单独或混入有效拒绝后开启整张状态表返修',async()=>{
 for(const mixed of [false,true]){
  const calls=[]
  const bridge={async completeJson(r){
   calls.push(r.label)
   if(r.label.includes('圣经1')){
    const b=plan()
    if(mixed){
     b.visual_events[0].end_state.C1='留在仓库'
     b.visual_events[2].preconditions.C1='来到码头'
     b.visual_events[0].preconditions.C1='尚未到场'
     b.visual_events[2].end_state.C1='仍在码头'
    }
    return b
   }
   if(r.label.includes('状态判读')){
    const {changes}=JSON.parse(r.prompt)
    assert.equal(changes.length,mixed?2:1)
    return {rows:changes.map(({id,key})=>({id,kind:'conflict',quote:key==='C1'?events[0]:'无此引文',reason:'原文未载'}))}
   }
   assert.fail('未经引用核实，不得开启返修')
  }}
  const result=await developStory(bridge,{logline_idea:body},{prose,targetSec:20,repairLimit:2})
  assert.equal(result.reason,'PRE_CHECK')
  assert.equal(result.handoff,null)
  assert.equal(calls.length,2)
  assert.ok(result.failed_items.some(e=>e.transitionReview))
  assert.equal(result.failed_items.filter(e=>e.evidence).length,mixed?1:0)
 }
})

async function adjacentRepair(extra=[]){
 const prompts=[]
 const bridge={async completeJson(r){
  if(r.label.includes('圣经1')){
   const b=plan()
   const [a,c,d]=b.visual_events
   a.preconditions.C1='门口'
   a.end_state.C1='进门后'
   c.preconditions.C1='坐在桌前'
   c.end_state.C1='已经读完'
   c.required_props.push('P1')
   c.preconditions.P1='已在桌前'
   c.end_state.P1=d.preconditions.P1
   return b
  }
  if(r.label.includes('状态判读')){
   const {changes}=JSON.parse(r.prompt)
   return {rows:changes.map(({id})=>({id,kind:'conflict',quote:events[0],reason:'位置缺乏依据'}))}
  }
  if(r.label.includes('圣经2')){
   prompts.push(r.prompt)
   if(extra===null)return {visual_events:[{},{preconditions:{C1:'越权'}}]}
   return {patches:[{field:'visual_events.1.preconditions.C1',value:'进门后'},...extra]}
  }
  assert.fail(r.label)
 }}
 const result=await developStory(bridge,{logline_idea:body},{prose,faithfulProse:true,sparseStateReview:true,targetSec:20,repairLimit:1})
 assert.equal(prompts.length,1)
 const fixes=JSON.parse(prompts[0].split('失败字段：')[1].split('\n')[0])
 return {result,fields:fixes.map(f=>f.field).sort()}
}
test('相邻的人物与实物退回只授权各自两端，不联动已通过的其他事件',async()=>{
 const {result,fields}=await adjacentRepair()
 assert.deepEqual(fields,['visual_events.0.end_state.C1','visual_events.0.end_state.P1','visual_events.1.preconditions.C1','visual_events.1.preconditions.P1'])
 assert.equal(result.bible.visual_events[1].preconditions.C1,'进门后')
 assert.equal(result.bible.visual_events[1].end_state.C1,'已经读完')
})
test('相邻退回夹带另一个时点、整表或道具登记时，合法项也不得先写入',async()=>{
 for(const field of ['visual_events.1.end_state.C1','visual_events.1.preconditions','visual_events.1.required_props','visual_events.2.preconditions.P1']){
  const {result}=await adjacentRepair([{field,value:'越权'}])
  assert.equal(result.failed_items[0].code,'PATCH_REJECTED')
  assert.equal(result.bible.visual_events[1].preconditions.C1,'坐在桌前')
 }
})

test('相邻状态返修不接受整份档案冒充单项补丁',async()=>{
 const {result}=await adjacentRepair(null)
 assert.equal(result.failed_items[0].code,'PATCH_REJECTED')
 assert.equal(result.bible.visual_events[1].preconditions.C1,'坐在桌前')
})
