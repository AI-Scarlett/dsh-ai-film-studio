import test from 'node:test'
import assert from 'node:assert/strict'
import {consultMethods,methodReceipt} from '../src/knowledge/methods.mjs'

const card='story-ending-setup'
const body='他拾起信。\n他来敲门。\n门开了。\n她看了一眼。\n她把信收进抽屉。'
const issue={rule_id:'DRAMA_FLAT_ENDING',status:'FAIL',field:'five_act_narrative.act_5_resolution',evidence:'她把信收进抽屉',fix_instruction:'核对原稿。'}
function make(){
  const feedback={previous:body,actReview:{targets:[5],repeated:[]},issues:[{...issue}]}
  const storyFlow={stage:'story',mode:'faithful',inputKind:'prose',feedback}
  return {state:{storyFlow,text:'旧信。她把信收进抽屉。'},request:{role_id:'00',repair:true,label:'故事首稿 · 正文与事件',prompt:JSON.stringify({seed:'旧信。她把信收进抽屉。'})}}
}
function ask({state,request},stage='story'){
  return consultMethods(state,{methodProblem:JSON.stringify(state.storyFlow.feedback),...request},stage)
}
const selected=hit=>hit?.record.ids.includes(card)??false

test('只在保真作者修订有第五幕原句依据的结尾时倒查铺垫，保留正常返修限额和回执',()=>{
  const input=make()
  const hit=ask(input)
  assert.ok(selected(hit))
  assert.equal(hit.record.mode,'diagnosis')
  assert.ok(hit.record.ids.length<=2)
  assert.match(hit.advice,/原作|原文/u)
  assert.doesNotMatch(hit.advice,/抽屉|旧信|github/u)
  assert.match(methodReceipt([{methods:hit.record}]).entries.find(r=>r.id===card).card.source.url,/directing-end-before-begin/u)
  input.state.options={methodAdvice:false}
  assert.equal(ask(input),undefined)
})

test('同名规则的事件提取、前四幕引文、无效证据及非本轮反馈不触发结尾建议',()=>{
  for(const patch of [{field:'visual_events[1].description'},{field:'five_act_narrative.act_1_setup'},{rule_id:'AI_MATERIAL_LOGIC_ERR'},
    {status:'PASS'},{evidence:'他拾起信'},{evidence:'　'},{evidence:'没写过的句子'},{evidence:undefined}]){
    const a=make()
    Object.assign(a.state.storyFlow.feedback.issues[0],patch)
    assert.equal(selected(ask(a)),false)
  }
  for(const patch of [{bioOnly:true},{actReview:{targets:[1]}},{previous:body+'\n第六段。'},{previous:''}]){
    const a=make()
    Object.assign(a.state.storyFlow.feedback,patch)
    assert.equal(selected(ask(a)),false)
  }
  const stale=make()
  stale.request.methodProblem=JSON.stringify(stale.state.storyFlow.feedback)
  delete stale.state.storyFlow.feedback
  assert.equal(selected(ask(stale)),false)
})

test('结尾核对不得被原稿关键词、审稿、探索写作、开放式结局或小传单独触发',()=>{
  for(const patch of [{mode:'original'},{scope:'只调整对白'},{inputKind:'script'},{stage:'GATE0_REVIEW'}]){
    const a=make()
    Object.assign(a.state.storyFlow,patch)
    assert.equal(selected(ask(a)),false)
  }
  for(const patch of [{role_id:'01'},{repair:false},{label:'故事首稿 · 人物小传返修'},{label:'故事责编 · Gate0 第1轮'},{role_id:'02'},{role_id:'12'}]){
    const a=make()
    Object.assign(a.request,patch)
    assert.equal(selected(ask(a)),false)
  }
  for(const text of ['开放式结局','结局留白','意识流','探索式写作']){
    const a=make()
    a.state.text=text
    assert.equal(selected(ask(a)),false)
  }
  const a=make()
  a.request.methodProblem='结尾倒推 终局回查 DRAMA_FLAT_ENDING'
  assert.equal(selected(ask(a)),false)
  assert.equal(selected(ask(make(),'script')),false)
})

test('混合意见仍逐项交付并保留动机留白，方法总数不超过两条',()=>{
  const a=make()
  a.state.storyFlow.feedback.issues.push({field:'five_act_narrative.act_2_conflict',fix_instruction:'动机有两种解读，需保留。'})
  const snapshot=structuredClone(a)
  const hit=ask(a)
  assert.deepEqual(new Set(hit.record.ids),new Set([card,'story-interpretation']))
  assert.deepEqual(a,snapshot)
})

test('保真结尾的揭示时机不能触发人物到场和关系揭示，独立关系问题仍可调用',()=>{
  for(const fix of ['保持结尾揭示的时机，核实两段如何呼应。','不能提前揭示结果。']){
    const a=make()
    a.state.storyFlow.feedback.issues[0].fix_instruction=fix
    const hit=ask(a)
    assert.ok(selected(hit))
    assert.ok(!hit.record.ids.includes('script-delayed-family-reveal'))
    assert.doesNotMatch(hit.advice,/关键人物到场/u)
    a.state.storyFlow.feedback.issues.push({field:'five_act_narrative.act_2_escalation',rule_id:'AI_MATERIAL_LOGIC_ERR',
      status:'FAIL',fix_instruction:'核实两人关系事实的揭示顺序，保留母女关系。'})
    assert.ok(ask(a).record.ids.includes('script-delayed-family-reveal'))
  }
})

test('结尾工单泛称揭示时机及回收，不自动派生物件或人物关系建议',()=>{
  const a=make()
  a.state.storyFlow.feedback.issues[0].fix_instruction='保留结尾揭示时机，补足前后的有据回收。'
  assert.deepEqual(ask(a).record.ids,[card])
  a.state.storyFlow.feedback.issues.push({status:'FAIL',field:'five_act_narrative.act_1_setup',rule_id:'DRAMA_SLOW_OPENING',
    fix_instruction:'依原文调整开场钩子。'})
  assert.deepEqual(ask(a).record.ids,[card,'script-physical-hook'])
})

test('同一结尾明确要求核实物件时保留道具方法，否定或只有原文物件仍不加建议',()=>{
  for(const [issue,expected] of [
    ['核实结尾道具回收，依据原文。',true],
    ['核实信件这一物件的首尾映照。',true],
    ['不要补写道具回收。',false],
    ['核实结尾回收。',false]
  ]){
    const a=make()
    a.state.storyFlow.feedback.issues[0].fix_instruction=issue
    assert.equal(ask(a).record.ids.includes('script-ending-object-echo'),expected,issue)
  }
})

test('另一幕只要求核实原文伏笔时仍不能据此推荐道具回收',()=>{
  const a=make()
  a.state.storyFlow.feedback.issues[0].fix_instruction='保留原判，结尾回收。'
  a.state.storyFlow.feedback.issues.push({status:'FAIL',field:'five_act_narrative.act_2_escalation',
    rule_id:'DRAMA_NO_FORESHADOW',fix_instruction:'核实第二幕伏笔是否来自原文。'})
  assert.deepEqual(ask(a).record.ids,[card])
})
