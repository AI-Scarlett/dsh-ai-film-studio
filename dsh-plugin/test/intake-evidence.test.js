import test from 'node:test'
import assert from 'node:assert/strict'
import {turnEvidence} from '../src/production/turn-evidence.mjs'
import {timeLayers,repairStateContext,stateMemory,storyLedger,disputedFacts} from '../src/production/story-ledger.mjs'
import {stateMergeOptions,expandStateMerges} from '../src/story-transitions.mjs'
import {checkExtraction} from '../src/story-evidence.mjs'
import {intakeBlocker} from '../src/crew/first-pass.mjs'

const names=['小方','小宋']
const cast=names.map((name,i)=>({name,character_id:'C'+i,motivation:'确认归还时间'}))
const world={characters:cast,core_scenes:[{scene_id:'S1'}],core_props:[{prop_id:'P1',name:'纸箱'}]}
const fixture=()=>{
  const events=['小方说：「明天见。」','门外传来铃声。','小宋答：“明天见。”']
  const story={events,body:events.join('\n'),character_bios:cast}
  const bible={world_and_assets:world,visual_events:events.map((source_quote,i)=>({
    event_id:'V'+i,source_quote,speech:i===1?[]:[{speaker:i?names[1]:names[0],text:'明天见。'}]
  }))}
  return {story,bible}
}
test('相同发言按当前原句位置区分，有据的错人只退 speaker',()=>{
  const {story,bible}=fixture()
  const addresses=turnEvidence(story,cast,bible.visual_events)
  assert.deepEqual(addresses.map(r=>[r.event,r.name]),[[0,'小方'],[2,'小宋']])
  bible.visual_events[2].speech[0].speaker='小方'
  assert.deepEqual(checkExtraction(bible,story).map(r=>r.field),['visual_events.2.speech.0.speaker'])
  assert.equal(bible.visual_events[2].speech[0].speaker,'小方')
})
test('有锁、重名、别名冲突、同句多处和改动摘录均不能猜测',()=>{
  const {story,bible}=fixture()
  for(const extra of [{name:'小方'},{name:'老方',aliases:['小方']}]){
    assert.equal(turnEvidence(story,[...cast,extra])[0].name,undefined)
  }
  assert.equal(turnEvidence({...story,locked:[{}]},cast),undefined)
  assert.equal(turnEvidence({...story,body:story.body+story.events[0]},cast),undefined)
  bible.visual_events[2].source_quote='别的段落'
  assert.equal(turnEvidence(story,cast,bible.visual_events),undefined)
})
test('具名原话全部漏提时仅修有原话的事件，移到别的事件仍要退回',()=>{
  const {story,bible}=fixture()
  const fields=()=>checkExtraction(bible,story).map(r=>r.field)
  const [a,b,c]=bible.visual_events
  b.speech=a.speech.splice(0)
  assert.deepEqual(fields(),['visual_events.0.speech','visual_events.1.speech'])
  b.speech=[];c.speech=[]
  assert.deepEqual(fields(),['visual_events.0.speech','visual_events.2.speech'])
})
test('跨事件的跳时分段，台词和题字中的跳时不拆分',()=>{
  const events=['他取出纸箱。','他还箱。']
  for(const [gap,change] of [['次日，',true],['她写下〈次日〉。',false],['她说：「次日。」',false]]){
    const [a,b]=timeLayers(events.join(gap),events)
    assert.equal(a.cache!==b.cache,change)
    assert.equal(!!b.gap,change)
  }
})
test('状态按键查最近出现，缺失侧和时间边界均不得越过',()=>{
  const {story,bible}=fixture()
  const [a,b,c]=bible.visual_events
  a.end_state={P1:'纸箱在柜边'}
  b.end_state={P2:'无关物件'}
  c.preconditions={P1:'已在门边'}
  const prev=()=>repairStateContext(story,bible,[['visual_events','2','preconditions','P1']])[0].uses[0].previous
  assert.equal(prev().event,a.event_id)
  b.required_props=['P1']
  assert.equal(prev(),null)
  b.required_props=[]
  story.body=story.events.join('次日，')
  assert.equal(prev(),null)
})
test('指令、未载、获知保留在单独记录，不能变成上一物理落点',()=>{
  const states=new Map([['P1',{at:'V2',value:'小宋要求交还纸箱；地点未载'}],['P2',{at:'V2',value:'灯在桌上'}]])
  const {last,last_reports}=stateMemory(states,{P1:'纸箱',P2:'灯'})
  assert.deepEqual(Object.keys(last),['P2'])
  assert.deepEqual(last_reports.P1.facts.instruction,['小宋要求交还纸箱'])
  assert.equal(last_reports.P1.value,states.get('P1').value)
})
test('梦醒时保留现实中的上次记录，不能拿梦中交接证明实际归还',()=>{
  const events=['纸箱在门边。','他梦见小宋拿走纸箱。','他醒来。']
  const bible={world_and_assets:world,visual_events:events.map((source_quote,i)=>({
    event_id:'V'+i,source_quote,preconditions:{P1:'待核'},end_state:{P1:source_quote}
  }))}
  const ledger=storyLedger({body:events.join('')},bible)
  const [fact]=disputedFacts(ledger,[{change:{id:'T1'},error:{transition:{from:1,to:2,key:'P1'}}}])
  assert.equal(fact.sameTimeContext,false)
  assert.equal(fact.lastInLayerEvidence.event,'V0')
})
test('只有明确选择合并且已授权的整表可保留其他键，拒绝新增、越权和混交',()=>{
  const original={P1:'桌上',P2:'箱中'}
  const field='visual_events.0.end_state',keys=s=>s.split('.')
  const options=stateMergeOptions([keys(field)],{visual_events:[{end_state:original}]})
  const patch={field,op:'merge',value:{P1:'柜中'}}
  const expand=(...patches)=>expandStateMerges({patches},options,keys)
  assert.deepEqual(expand(patch).patches[0].value,{P1:'柜中',P2:'箱中'})
  assert.equal(original.P1,'桌上')
  assert.equal(expand({...patch,value:{P3:'未知'}}),undefined)
  assert.equal(expand({...patch,field:field+'.P1'}),undefined)
  assert.equal(expand(patch,{field:field+'.P1',value:'门边'}),undefined)
  assert.equal(expand(patch,{field:'visual_events.0.required_props',value:[]}),undefined)
  assert.deepEqual(expand({field,value:{P1:'柜中'}}).patches[0].value,{P1:'柜中'})
})
test('调用中断与资料问题区分，按任务记录错误项及事件下标',()=>{
  const storyFlow={stage:'TRANSITIONS',development:{status:'ABORTED',reason:'PRE_CHECK',bible:{visual_events:[{}]},
    failed_items:[{field:'visual_events.0.preconditions',code:'EVENT_STATE'},{field:'visual_events[0].end_state',code:'EVENT_STATE'}]}}
  const why=code=>intakeBlocker({storyFlow,issues:[{severity:'error',code}]})
  assert.equal(why('LLM_IDLE_TIMEOUT').reason,'model_call')
  assert.equal(why('LLM_IDLE_TIMEOUT').findings,undefined)
  assert.deepEqual(why('UPSTREAM_BLOCKED').rules,['EVENT_STATE'])
  assert.deepEqual(why('UPSTREAM_BLOCKED').event_indices,[0])
  assert.equal(why('UPSTREAM_BLOCKED').findings,2)
})
