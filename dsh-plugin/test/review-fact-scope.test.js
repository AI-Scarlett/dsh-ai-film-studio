import assert from 'node:assert/strict'
import test from 'node:test'
import {checkExtraction} from '../src/story-evidence.mjs'
import {proseActionErrors} from '../src/story-utterances.mjs'
import {reviewStage} from '../src/stage-review.mjs'

test('五段稿被错数时禁止仅按错误数字重排，实质意见与补丁仍独立核实',async()=>{
 const body='门开。灯灭。\n风起。\n雨落。\n人走。\n门关。'
 const next='门开。\n灯灭。\n风起。雨落。\n人走。\n门关。'
 for(const [note,blocked] of [
  ['body 目前只有3个非空自然段，阶段要求为5段。',true],['正文有七个非空自然段，重新分段。',true],
  ['正文目前只有五个非空自然段，第三段应突出冲突。',false],
  ['body 当前为6个自然段，要求五段。',true],['正文目前只有四个自然段，未满足五段结构要求。',true],
  ['当前五个自然段。应把人物离场放到收束段。',false],['第4段和第5段时序不清。',false]
 ]){
  let seen=0
  await assert.rejects(reviewStage({draft:{body,events:['门开。']},stage:'story_preview',storyEvents:true,proseRecheck:true,verifyLastRepair:true,repairLimit:4,
   selection:{provider:'offline',model:'fixture'},validate:()=>[],allowPatch:()=>true,bridge:{stageReview:true,completeJson:async r=>{
    if(!seen++)return {decision:'repair',issues:[note],patches:[{path:['body'],basis:'format',value:next}]}
    const p=JSON.parse(r.prompt)
    assert.equal(p.draft.body,blocked?body:next)
    if(blocked)assert.match(p.feedback.join(),/实测.*5.*未应用/u)
    throw Error('stop')
   }}}),/^Error: stop$/u)
 }
})
test('叙述中追问者与被问者不因代词合并，原文未定时保留歧义',()=>{
 const source='后有人持物而行，人讶诘之，始大惊，倾诸地上。'
 const check=body=>proseActionErrors(source,{body,events:[],character_bios:[]}).join()
 assert.match(check('那人惊讶地追问，随即大惊，把物品倒出。'),/诘之.*追问者/u)
 for(const s of ['旁人追问他，他大惊。','那人受到追问，随即大惊。','他道：「那人惊讶地追问，随即大惊。」'])
   assert.doesNotMatch(check(s),/诘之/u)
})
test('语境中的屏当不能凭字面增设屏风道具',()=>{
 const check=(s,body)=>proseActionErrors(s,{body,events:[],character_bios:[]}).join()
 for(const word of ['屛当','屏当','屏當']){
  const s='客至，'+word+'未尽，余两小簏。'
  assert.match(check(s,'客人来了，屏风还没摆完。'),/屏风/u)
  assert.doesNotMatch(check(s,'东西还没收拾完。'),/屏风/u)
  assert.doesNotMatch(check('室有屏风。'+s,'屏风还没摆完。'),/屏风/u)
 }
})
test('多处仅漏句号且逐场唯一对齐，只退错句的text，不能换人或解锁其他事件',()=>{
 const events=['甲喊：「快回来。」','乙后退。','乙说：「我等你。」','甲说：「好！」']
 const story={body:events.join(''),events}
 const bible={world_and_assets:{core_scenes:[{}],characters:['甲','乙'].map(name=>({name,motivation:'回家'}))},visual_events:events.map((source_quote,i)=>({
   source_quote,required_visual_evidence:[source_quote],speech:i===1?[]:[{speaker:i===2?'乙':'甲',text:['快回来','','我等你','好！'][i]}]
 }))}
 const fields=(b,s=story)=>checkExtraction(b,s).map(r=>r.field)
 assert.deepEqual(fields(bible),['visual_events.0.speech.0.text','visual_events.2.speech.0.text'])
 for(const modify of [b=>b.visual_events[0].speech[0].text='改了',b=>b.visual_events[0].speech[0].speaker='丙',b=>b.visual_events[2].source_quote='无关句子',b=>b.visual_events[1].speech.push(...b.visual_events[0].speech.splice(0))]){
  const b=structuredClone(bible)
  modify(b)
  assert.ok(fields(b).includes('visual_events.1.speech'))
 }
 assert.ok(fields(bible,{...story,locked:[{speaker:'甲',text:'快回来。'}]}).includes('visual_events.1.speech'))
})

import {stateErrors} from '../src/story-evidence.mjs'
test('相同的未知占位不能单凭两端同名推断实物参与，已知持有与单端缺失仍按原规则',()=>{
 const check=(a,b=a)=>stateErrors({world_and_assets:{core_props:[{prop_id:'P2'}]},visual_events:[{
  required_props:[],preconditions:{P2:a},end_state:{P2:b}
 }]},{production:true}).map(e=>e.message).join()
 for(const a of ['打开后的具体位置及状态原文未交代。','树孔及纸片的具体状态原文未交代。']){
  assert.match(check(a),/核实本次.*占位/u)
  assert.doesNotMatch(check(a,'仍由甲持有'),/占位/u)
 }
 for(const a of ['在甲手中，具体位置原文未交代。','纸包已交给甲的具体状态原文未交代。','纸包的颜色未载。'])
   assert.doesNotMatch(check(a),/占位/u)
})
test('原作与正文双重明示的群体说笑和听者反应均须在事件中保留，区分引语与实况',()=>{
 const src='伫立闲谈。互有谐谑。顷之丞相遽出。闻之者莫不心寒股慓。'
 const a='众人站着闲谈，彼此说笑。',b='丞相走出。',c='听见这话的人，没有不心惊胆战的。'
 const check=(events,source=src,body=a+b+c)=>proseActionErrors(source,{body,events}).join()
 assert.match(check([b]),/说笑.*听者反应/u)
 assert.doesNotMatch(check([a,b,c]),/说笑|听者反应/u)
 assert.doesNotMatch(check([a,b]),/说笑/u)
 assert.match(check([a,b]),/听者反应/u)
 assert.doesNotMatch(check([b],src,'他说：「'+a+c+'」'+b),/说笑|听者反应/u)
 assert.doesNotMatch(check([b],'众人离开。'),/说笑|听者反应/u)
 assert.match(check([b,'他说：「'+a+c+'」']),/说笑.*听者反应/u)
})
import {stateIndexGuide} from '../src/review-boundaries.mjs'
test('跨多项状态返修按授权下标列出只读事件号与动作，不把事件号当成下标',()=>{
 const events=['打开纸包','腹部鼓起','放下','回家'].map((source_quote,i)=>({event_id:'V'+(i+1),source_quote}))
 const paths=[3,1,2,1].map(n=>['visual_events',String(n),'preconditions','P1'])
 paths.push(['visual_events','0','speech'])
 const rows=stateIndexGuide(paths,events)
 assert.deepEqual(rows,[[1,'V2','腹部鼓起'],[2,'V3','放下'],[3,'V4','回家']])
 assert.deepEqual(stateIndexGuide(paths.slice(1),events),[])
})
