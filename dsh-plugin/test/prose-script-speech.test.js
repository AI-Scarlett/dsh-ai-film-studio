import assert from 'node:assert/strict'
import test from 'node:test'
import {prepareStory,storyRoute,scriptDraft,checkStoryCut} from '../src/production/story-first.mjs'
import {validateStoryBible} from '../src/story-development.mjs'
import {GATE0_RULES} from '../src/production/story-acts.mjs'
import {contentHash} from '../src/production-spec.mjs'
import {reviewPass} from './fixtures/review.mjs'

const signal=new AbortController().signal,noop=()=>{}
const speech=[
  {speaker:'小罗',text:'别关门。等一等。',mode:'voice_over'},
  {speaker:'小燕',text:'快进来。'}
]
const rows=[
  {event_id:'V1',lines:['小罗停在门外。','小罗（画外音）：“别关门。等一等。”']},
  {event_id:'V2',lines:['小燕打开院门。','小燕：“快进来。”']}
]
async function fixture({silent=false,conflict=false,onStory}={}){
  const text='门上书「来客止步」。小罗停在门外，'+(silent?'':'喊道「别关门。等一等。」')+'小燕听见脚步，打开院门'+(silent?'。':'说「快进来。」')
  const events=['小罗停在门外','小燕打开院门']
  const body=['门上有字〈来客止步〉。','小罗停在门外。'+(silent?'':'「别关门。等一等。」'),'小燕  听见门外的脚步声。','小燕打开院门。',silent?'院门敞开。':'小燕说「快进来。」']
  const story={title:'门',body:body.join('\r\n  \r\n\r\n'),ending:body[4],events,character_bios:[
    {name:'小罗',tier:'A',portrait:'门外的来客',inner:'盼着进门',relationships:'等待小燕开门',choice:'等在门外',behavior:'停步',evidence:events[0]},
    {name:'小燕',tier:'B',inner:'等待小罗',behavior:'开门',evidence:events[1]}]}
  const bible={project_setup:{logline:'小燕为小罗开门'},world_and_assets:{
    characters:story.character_bios.map(({name,tier,inner},i)=>({name,tier,character_id:'C'+i,motivation:inner,voice_profile:'平稳'})),
    core_scenes:[{scene_id:'L1',name:'小院'}],core_props:[]},
    era_env_lock:{exact_era:'1998年冬',region_and_climate:'北方',social_class_env:'街坊',visual_tone:'暖光',
      era_tech_rules:{allowed_tech:['电灯'],anachronism_blacklist:['智能手机']},era_dialogue_rules:{register:'口语',forbidden_terms:['直播间']}},
    visual_events:events.map((description,i)=>({event_id:'V'+(i+1),scene_id:'L1',description,importance:'core',required_actions:[description],
      required_visual_evidence:[description],preconditions:{},end_state:{},required_props:[],required_characters:['C'+i],
      speech:silent?[]:i?[{...speech[1],direction:'轻声'}]:[
        {speaker:'小罗',text:'别关门。',direction:'画外音，轻声'},
        {speaker:'小罗',text:'等一等。',...(conflict?{mode:'on_screen'}:{})}]}))}
  const structure={episode_outlines:[{episode_no:1,summary:'开门'}],beat_sheet:events.map((key_event,i)=>({
    beat_id:'B'+i,episode_no:1,key_event,event_ids:['V'+(i+1)],involved_scene_id:'L1',involved_prop_ids:[],duration_sec:10,resolution:'开门'}))}
  const options={storyMode:'faithful',inputKind:'prose',targetSec:20,maxRepairPasses:1}
  const state={text,options,storyFlow:storyRoute({text},options),selection:{provider:'offline',model:'fixture'}}
  const bridge={completeJson:async req=>{
    if(req.label.startsWith('故事首稿')){onStory?.(req);return structuredClone(story)}
    if(req.label.includes('story_preview'))return reviewPass(req)
    if(req.label.startsWith('故事策划师 · 圣经'))return structuredClone(bible)
    if(req.label.startsWith('故事责编'))return {checks:GATE0_RULES.map((rule_id,i)=>({rule_id,status:'PASS',evidence:i===3?body[4]:body[0]}))}
    if(req.label.startsWith('故事策划师 · 节拍'))return structuredClone(structure)
    throw Error(req.label)
  }}
  await prepareStory(state,bridge,signal,noop,noop)
  return state
}

test('原文五段过滤纯空白行与 CRLF，段内空格、标点和文字保持原样',async()=>{
  const {storyFlow:{story,development}}=await fixture()
  const {bible,input}=development
  assert.equal(bible.five_act_narrative.act_3_twist,'小燕  听见门外的脚步声。')
  assert.equal(validateStoryBible(bible,input,{prose:story}).ok,true)
  for(const replacement of ['小燕 听见门外的脚步声。','小燕  听见门外的脚步声！','小燕  听见院里的脚步声。']){
    const changed=structuredClone(bible)
    changed.five_act_narrative.act_3_twist=replacement
    assert.ok(validateStoryBible(changed,input,{prose:story}).errors.some(e=>e.code==='STORY_CHANGED'))
  }
})

test('同人切句拼回整句，保留已审声源，不猜另一句的声源。复核删词须撤回，复用旧稿再次核对',async()=>{
  const state=await fixture(),flow=state.storyFlow
  let reviews=0
  const bridge={completeJson:async req=>{
    const p=JSON.parse(req.prompt)
    if(req.label.startsWith('编剧')){
      assert.deepEqual(p.locked,speech)
      return {events:structuredClone(rows)}
    }
    assert.deepEqual(p.source.locked,speech)
    assert.match(req.system,/原文对白与数量不可改/u)
    assert.match(p.source.body,/别关门。等一等。/u)
    if(++reviews===1)return {decision:'repair',issues:['删句'],patches:[{path:['events',0,'lines',1],basis:'creative',value:''}]}
    assert.match(p.feedback.join(),/已审发言/u)
    return reviewPass(req)
  }}
  const body=await scriptDraft(state,bridge,signal,noop,noop)
  assert.equal(reviews,2)
  assert.deepEqual(flow.locked,[])
  assert.deepEqual(flow.script.rows,rows)
  assert.equal(await scriptDraft(state,{},signal,noop,noop),body)
  const errors=checkStoryCut(flow,{totalSec:21,clips:[]})
  assert.match(errors.join(),/不得删改已审发言/u)
  assert.doesNotMatch(errors.join(),/精简非锁定台词/u)
  flow.script.body=body.replace('等一等。','')
  flow.script.key=contentHash([flow.stamp,flow.script.body,flow.script.links])
  await assert.rejects(scriptDraft(state,{},signal,noop,noop),/须保留已审发言人/u)
})

test('逐条拒绝增删、换人、改词、声源冲突、拆分及错序，重交仍用原表',async()=>{
  const base=await fixture()
  for(const alter of [
    rs=>rs[1].lines.push('小燕：“小心。”'),rs=>rs[0].lines.pop(),rs=>rs[1].lines[1]='小罗：“快进来。”',
    rs=>rs[0].lines[1]='小罗（画外音）：“稍等。”',rs=>rs[0].lines[1]='小罗：“别关门。等一等。”',
    rs=>rs[0].lines.splice(1,1,'小罗（画外音）：“别关门。”','小罗（画外音）：“等一等。”'),
    rs=>{[rs[0].lines[1],rs[1].lines[1]]=[rs[1].lines[1],rs[0].lines[1]]}
  ]){
    const state=structuredClone(base),bad=structuredClone(rows)
    alter(bad)
    let calls=0
    const bridge={completeJson:async req=>{
      if(!req.label.startsWith('编剧'))return reviewPass(req)
      const p=JSON.parse(req.prompt)
      assert.deepEqual(p.locked,speech)
      if(++calls===1)return {events:bad}
      assert.match(p.errors.join(),/已审发言/u)
      return {events:rows}
    }}
    await scriptDraft(state,bridge,signal,noop,noop)
    assert.equal(calls,2)
    assert.deepEqual(state.storyFlow.script.rows,rows)
  }
})

test('题字与静默故事不生成旁白，已审同句声源冲突不得自行决定',async()=>{
  const state=await fixture({silent:true})
  const bridge={completeJson:async req=>{
    assert.ok(req.label.startsWith('编剧'))
    assert.deepEqual(JSON.parse(req.prompt).locked,[])
    return {events:rows}
  }}
  await assert.rejects(scriptDraft(state,bridge,signal,noop,noop),/应有 0 条已审发言/u)
  assert.equal(state.storyFlow.script,undefined)
  const conflict=await fixture({conflict:true})
  await assert.rejects(scriptDraft(conflict,{},signal,noop,noop),/已审声源相互冲突/u)
})

test('保真动作新增未登记的群体，锁稿前按原预算退回，独审仍核对所需人物',async()=>{
  for(const term of ['楚人','村民','围观者','路人']){
    const state=await fixture(),first=structuredClone(rows)
    first[0].lines.push(term+'上前拉住小罗。')
    let generation=0,checks=0
    const bridge={completeJson:async req=>{
      const p=JSON.parse(req.prompt)
      if(req.label.startsWith('编剧')){
        if(++generation===1)return {events:first}
        assert.equal(req.repair,true)
        assert.match(p.errors.join(),/V1.*未登记动作主体/u)
        assert.deepEqual(p.locked,speech)
        return {events:structuredClone(rows)}
      }
      checks++
      assert.deepEqual(p.source.event_cast,[['V1',['小罗']],['V2',['小燕']]])
      return reviewPass(req)
    }}
    await scriptDraft(state,bridge,signal,noop,noop)
    assert.equal(generation,2)
    assert.equal(checks,1)
    assert.deepEqual(state.storyFlow.script.rows,rows)
  }
})
test('独审补丁引入新行动者也不得落稿，重复错误不能突破返修上限',async()=>{
  const state=await fixture()
  let checks=0
  const bridge={completeJson:async req=>{
    if(req.label.startsWith('编剧'))return {events:structuredClone(rows)}
    if(++checks===1)return {decision:'repair',issues:['重写动作'],patches:[{path:['events',0,'lines',0],basis:'creative',value:'楚人上前拦住小罗。'}]}
    assert.match(JSON.parse(req.prompt).feedback.join(),/未登记动作主体/u)
    return reviewPass(req)
  }}
  await scriptDraft(state,bridge,signal,noop,noop)
  assert.equal(checks,2)
  assert.deepEqual(state.storyFlow.script.rows,rows)
  const next=await fixture(),bad=structuredClone(rows)
  bad[0].lines.push('路人上前敲门。')
  let calls=0
  await assert.rejects(scriptDraft(next,{completeJson:async req=>{
    assert.ok(req.label.startsWith('编剧'))
    calls++
    return {events:structuredClone(bad)}
  }},signal,noop,noop),/未登记动作主体/u)
  assert.equal(calls,2)
  assert.ok(!next.storyFlow.script)
})

test('保真原文在创作正文时先核对无台词的行动者，保留群体范围和同人称谓',async()=>{
  for(const silent of [true,false]){
    let called=0
    await fixture({silent,onStory:req=>{
      called++
      const p=JSON.parse(req.prompt)
      assert.match(p.constraints.requirement,/无台词.*行动者/u)
      assert.match(p.constraints.requirement,/同一人物.*群体.*不得/u)
    }})
    assert.equal(called,1)
  }
})
