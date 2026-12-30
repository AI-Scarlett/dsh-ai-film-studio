import assert from 'node:assert/strict'
import test from 'node:test'
import {developStory} from '../src/story-development.mjs'
import {bioVersion} from '../src/story-biographies.mjs'
import {GATE0_RULES} from '../src/production/story-acts.mjs'
import {extractionRetry} from '../src/story-transitions.mjs'
import * as cards from '../src/production/narrative-card.mjs'
import {prose,plan} from './fixtures/gate-evidence.mjs'

const anchor='他合上笔记。',quote='据说种子也能发芽。'
const story={title:'记事',body:anchor+quote,events:[anchor],ending:quote,stage_review:{status:'passed'},
 character_bios:[],narrativeCard:{anchor,quote,index:1,start:anchor.length,end:anchor.length+quote.length}}
const {narrativeCard,...draft}=story
test('小传定向返修只继承一致的已审字幕和原文',()=>{
 const next={...draft,character_bios:[{name:'村人'}]}
 const kept=cards.retainCard(story,next)
 assert.deepEqual(kept.narrativeCard,narrativeCard)
 assert.notEqual(kept.narrativeCard,narrativeCard)
 assert.deepEqual(kept.character_bios,next.character_bios)
 assert.ok(!next.narrativeCard)
})
test('改动正文、摘录、结局、标题、签收或锚点均阻断字幕继承',()=>{
 for(const change of [{title:'标题'},{body:story.body+'。'},{events:[anchor,'。']},{ending:anchor},{stage_review:{status:'failed'}}])
  assert.throws(()=>cards.retainCard(story,{...draft,...change}),/字幕/u)
 assert.throws(()=>cards.retainCard({...story,narrativeCard:{...narrativeCard,start:0}},draft),/字幕/u)
})

const a='她吩咐助手：「请买一盏灯。」',b='入夜，她拿起台灯。'
const pair={body:a+b,events:[a,b]}
const link={code:'STORY_LINK',transition:{key:'P2',from:0,to:1},evidence:{key:'P2',asset:'台灯',quote:b,
 previous:{index:0,quote:a,after:'原文未交代是否买成、持有人或位置'},
 current:{index:1,quote:b,before:'台灯的持有人及位置未交代',after:'她拿着台灯'}}}
test('指令与首次实际使用分开重提一次，不能推定完成交接',()=>{
 assert.match(extractionRetry([link],pair,[]),/指令.*交接/u)
 for(const mutate of [e=>e.previous.after='已经交付',e=>e.current.before='在助手手中',e=>e.quote='不存在',e=>e.asset='另一盏灯',e=>e.previous.quote='已买成。']){
  const r=structuredClone(link)
  mutate(r.evidence)
  assert.equal(extractionRetry([r],pair,[]),'')
 }
 assert.equal(extractionRetry([link],pair,[{extractionOnly:true}]),'')
 assert.equal(extractionRetry([link,{code:'OTHER'}],pair,[]),'')
})
const key='AI_BUDGET_EXCEEDED'
const note='按实际需呈现的五幕正文核准字符数，并在不改动明示对白的前提下调整非对白篇幅与镜头节奏，使成片不超过25秒。'
const failure={rule_id:key,status:'FAIL',field:'five_act_narrative.total_char_count',fix_instruction:note,evidence:prose.events[0]}
const passed={rule_id:key,status:'PASS',evidence:prose.events[0]}
async function audit(first,second=[],requirement=''){
 const speech={speaker:'小秋',direction:'当面说',text:'找到了。'}
 const line=prose.events[0]+'，小秋说：「找到了。」'
 const body=prose.body.replace(prose.events[0],line)
 const text={...prose,body,events:[line,...prose.events.slice(1)],bio_version:bioVersion(body,prose.character_bios)}
 const bible=plan(),calls=[]
 bible.visual_events[2].preconditions.P1='小秋库房'
 Object.assign(bible.visual_events[0],{description:line,speech:[speech]})
 const out=await developStory({completeJson:async r=>{
  if(r.label.includes('圣经1'))return bible
  if(!r.label.includes('Gate0'))return {}
  calls.push(r)
  if(r.repair)return {checks:second}
  return {checks:[...GATE0_RULES.filter(id=>id!==key).map(rule_id=>({rule_id,status:'PASS',evidence:rule_id==='DRAMA_FLAT_ENDING'?prose.events[2]:prose.events[0]})), ...first.map(row=>row.evidence==='auto-total'?
    {...row,evidence:String(JSON.parse(r.prompt.split('\n').at(-1)).five_act_narrative.total_char_count)}:row)]}
 }},{logline_idea:body,requirement},{prose:text,originalProse:body,faithfulProse:true,targetSec:25,repairLimit:0,sparseStateReview:true})
 return {out,calls}
}
test('引用正文仅复述成片上限时单独补证，给出发言和逐项实算下限',async()=>{
 const {out,calls}=await audit([failure,passed],[passed])
 assert.equal(calls.length,2)
 assert.match(calls[1].system,/登记发言.*逐事件.*下限.*合计/u)
 assert.equal(out.review.passed,true)
})
test('补证仍然无依据时不放行，真实超时维持原否决',async()=>{
 for(const second of [[],[failure],[passed,failure]]){
  const {out}=await audit([failure],second)
  assert.equal(out.reason,'GATE0')
  assert.equal(out.handoff,null)
 }
 const real={...failure,fix_instruction:'动作与发言至少需要32秒。'}
 for(const first of [[failure,real],[real,failure],[failure]]){
  const {out}=await audit(first,[real])
  assert.equal(out.failed_items[0].fix_instruction,real.fix_instruction)
 }
})
test('实测秒数、限字、全文朗读与真实阅读时间不能被补证覆盖',async()=>{
 for(const [extra,requirement] of [['实测30秒'],['字幕阅读超时'],['实际动作超时'],['','全文朗读'],['','正文限100字'],['','全片口播']]){
  const {out,calls}=await audit([{...failure,fix_instruction:note+extra}],[passed],requirement)
  assert.equal(calls.length,1)
  assert.equal(out.reason,'STORY_REVISION')
 }
})
import {openingCutGuide} from '../src/crew/semantic-review.mjs'
import {relocationGuide} from '../src/story-transitions.mjs'
import {splitReminder} from '../src/production/event-scope.mjs'
test('首镜建轴按全片顺序核定，批次首镜和中段单独补镜不豁免过渡',()=>{
 const [a,b]=[1,2].map(n=>({shot_id:'CLIP_00'+n,spatial_lock:{cut_type:'reestablish'}}))
 assert.match(openingCutGuide([a],[a,b],{shots:[a]}),/CLIP_001.*无前场/u)
 assert.equal(openingCutGuide([b],[a,b],{shots:[b]}),'')
 assert.equal(openingCutGuide([a],[a,a],{shots:[a]}),'')
 assert.equal(openingCutGuide([a],[a,b],{shots:[{...a,spatial_lock:{cut_type:'match'}}]}),'')
})
test('迁移前具体地点未载时两次判读须核对时间证据，不替模型裁决',()=>{
 const row={id:'T4',character:'老马',between:'人群散去。',current:{before:'具体地点未载。',quote:'老马迁到新居。'}}
 assert.match(relocationGuide([row]),/T4.*时间省略.*conflict/u)
 for(const change of [{between:''},{character:''},{current:{...row.current,before:'在旧家。'}}])
  assert.equal(relocationGuide([{...row,...change}]),'')
})
test('后续重写仅提示原文已核对过的跨场拆分',()=>{
 const parts=['他离开城西，','到了码头。'],body=parts.join('')
 const old={sceneSplit:true,eventScope:[0],story:{body,events:[body]}}
 const checked={story:{stage_review:{status:'passed'},body,events:parts}}
 assert.ok(splitReminder([old,checked]).includes(JSON.stringify(parts)))
 assert.equal(splitReminder([old]),'')
 assert.equal(splitReminder([old,{story:{...checked.story,events:[parts[1],parts[0]]}}]),'')
})
test('时长争议仅在本次复审解引用模型所选的真实事件，拒绝纯数字及越界序号',async()=>{
 const {out,calls}=await audit([failure],[{...passed,evidence:'event:1'}])
 const data=JSON.parse(calls[1].prompt.split('\n').at(-1))
 assert.equal(out.review.checks.find(c=>c.rule_id===key).evidence,data.timing_sources['event:1'])
 assert.ok(out.review.passed)
 for(const evidence of ['132','event:99','event:0']){
  const result=await audit([failure],[{...passed,evidence}])
  assert.equal(result.out.reason,'GATE0')
 }
})
test('整篇按总字数退回时复审也要交代逐事件时间和超时依据',async()=>{
 const first={...failure,field:'five_act_narrative',fix_instruction:'将正文压至25秒内可呈现。',evidence:'auto-total'}
 const {calls,out}=await audit([first],[passed])
 assert.equal(calls.length,2)
 assert.match(calls[1].system,/上次仅引用正文总字数.*逐事件.*合计.*实际估时/u)
 assert.equal(out.review.passed,true)
})
