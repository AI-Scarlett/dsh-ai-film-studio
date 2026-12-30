import test from 'node:test'
import assert from 'node:assert/strict'
import {resolveTransitions} from '../src/story-transitions.mjs'

const quotes=['老马跑到了河边。','村人纷纷让路。','他们把老马迁到西院。']
const initial=()=>({
  world_and_assets:{core_props:[],characters:[{character_id:'C1',name:'老马'}]},
  visual_events:quotes.map((source_quote,i)=>({source_quote,event_id:'V'+i,
    required_characters:i===1?['C2']:['C1'],
    preconditions:{C1:'此前最近一次明确位置为河边，具体起点未载。'},
    end_state:{C1:'此后具体位置未载。'}}))
})
async function check(bible,conflict=false){
 const calls=[],errors=[{message:'核实',transition:{key:'C1',from:1,to:2}}]
 const before=structuredClone(bible)
 const accepted=await resolveTransitions({request:{},prose:{body:quotes.join('')},bible,errors,report(){},round:2,repairLimit:1,
 bridge:{async completeJson(r){
   calls.push(r)
   return {rows:[{id:'T1',quote:quotes.slice(1).join(''),reason:'迁移前位置有争议',...(calls.length===1?{kind:conflict?'conflict':'equivalent'}:{status:'FAIL'})}]}
 }}})
 assert.deepEqual(bible,before)
 assert.equal(accepted.length,0)
 assert.equal(errors.length,1)
 assert.equal(calls.length,conflict?1:2)
 return calls
}
test('迁移前只有旁人活动时两名审稿者核对更早原句，不取消独立退回',async()=>{
 for(const r of await check(initial())){
   const data=JSON.parse(r.prompt)
   assert.equal((data.changes||data.proposed)[0].earlierExcerpt,quotes[0])
   assert.match(r.system,/历史位置.*迁移起点.*conflict/u)
 }
})
test('不向当场有本人的、缺少历史回顾的或原句不符的接点挂接历史引文',async()=>{
 for(const edit of [e=>e[1].required_characters.push('C1'),e=>e[2].preconditions.C1='已经在河边',e=>e[0].source_quote='改写的句子。']){
   const bible=initial()
   edit(bible.visual_events)
   const [r]=await check(bible,true)
   assert.equal(JSON.parse(r.prompt).changes[0].earlierExcerpt,undefined)
 }
})

import {localFinding} from '../src/crew/doctor-citations.mjs'
test('数字开头的复合文学意见编号须唯一、逐字且所列场次全部有引文',()=>{
 const msg='01-E001-01：标题能否让观众看到身份？'
 const issue={issue_id:'01-E001-01',location:'E001',severity:'C',evidence:'正文',citations:[{scene:'E001',quote:'他进门。'}]}
 const answer={decision:'route',issues:[msg],patches:[],tickets:[{owner:'02',code:'source_conflict',message:msg,shot_ids:['E001']}]}
 const draft={issues:[issue]}
 const task=localFinding(draft,answer,{title:'进门'})
 assert.equal(task.id,issue.issue_id)
 assert.match(task.input.field_definitions,/标题.*不证明/u)
 assert.equal(localFinding({issues:[issue,issue]},answer),undefined)
 for(const id of ['01-E001','01-E001-010','01-E001-01x','01-E001-01-2']){
  const message=id+'：标题能否让观众看到身份？'
  assert.equal(localFinding(draft,{...answer,issues:[message],tickets:[{...answer.tickets[0],message}]}),undefined)
 }
 assert.equal(localFinding(draft,{...answer,tickets:[{...answer.tickets[0],shot_ids:['E002']}]}),undefined)
 assert.equal(task.apply({issue_id:issue.issue_id,severity:'A',problem:'问题',suggestion:'建议',revised_content:'改法'}),undefined)
})

import {reviewCard} from '../src/production/narrative-card.mjs'
test('责编只能收到锚点与已审原文一致的后期字幕，不携带额外字段',()=>{
 const anchor='他走出院门。',quote='听说他第二天就出名了。'
 const s={events:[anchor],body:anchor+quote,stage_review:{status:'passed'},
  narrativeCard:{index:1,anchor,quote,start:anchor.length,end:anchor.length+quote.length,extra:'ignore'}}
 const rows=[{source_quote:anchor,event_id:'V1'}]
 assert.deepEqual(reviewCard(s,rows),{after_event:'V1',anchor,quote})
 for(const alt of [{stage_review:null},{events:[quote]},{body:s.body+quote},{narrativeCard:{...s.narrativeCard,start:0}}])
  assert.equal(reviewCard({...s,...alt},rows),undefined)
 assert.equal(reviewCard(s,[{...rows[0],source_quote:'错句'}]),undefined)
})

import {speechPropDelta} from '../src/story-development.mjs'
test('复审只展示同一原句已变动的发言道具表，不附带原裁决',()=>{
 const row={event_id:'V1',source_quote:'他问：「何用？」',speech:[{text:'何用？'}],required_props:[]}
 const changed={...row,required_props:['P1']}
 const review={checks:[{status:'FAIL',rule_id:'AI_MATERIAL_LOGIC_ERR',related:[{field:'visual_events[0].required_props'}]}]}
 assert.deepEqual(speechPropDelta(review,[row],[changed]),[['V1',[],['P1']]])
 for(const b of [row,{...changed,event_id:'V2'},{...changed,speech:[]},{...changed,source_quote:'其他'}])
  assert.deepEqual(speechPropDelta(review,[row],[b]),[])
})
