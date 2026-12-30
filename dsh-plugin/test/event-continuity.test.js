import test from 'node:test'
import assert from 'node:assert/strict'
import {proseActionErrors,sourceChecks} from '../src/story-utterances.mjs'
import {resolveTransitions} from '../src/story-transitions.mjs'
import {scriptCastGuard} from '../src/production/script-cast.mjs'
import {checkExtraction} from '../src/story-evidence.mjs'

async function transition(mid){
 const quotes=['村民进门。','她整理衣领。']
 const body=quotes.join(mid),calls=[]
 const bible={world_and_assets:{core_props:[{prop_id:'P1',name:'青色长衣'}]},visual_events:quotes.map((q,i)=>({event_id:'V'+i,source_quote:q,preconditions:{P1:'穿着青色长衣'},end_state:{P1:'是否着衣未载'}}))}
 const bridge={async completeJson(r){
   calls.push(JSON.parse(r.prompt))
   return {rows:[{id:'T1',kind:'elapsed',status:'PASS',quote:'她整理衣领',reason:'经过一段时间'}]}
 }}
 const errors=[{transition:{key:'P1',from:0,to:1},message:'不符'}]
 await resolveTransitions({bridge,request:{},prose:{body},bible,errors,round:1,repairLimit:0,report:()=>{}})
 return calls
}
test('两个摘录之间确有穿着描述，场记和独审均看到原文，不能当作交接凭证',async()=>{
 const gap='她披着青色长衣。'
 const calls=await transition(gap)
 assert.equal(calls.length,2)
 for(const c of calls)assert.equal((c.changes||c.proposed)[0].wardrobeContext,gap)
})
test('不把对白、否定、其他物件或过长间隔标作衣着依据',async()=>{
 for(const s of ['她说：「披着青色长衣。」','她未披着青色长衣。','她披着外套。','雨'.repeat(180)+'她披着青色长衣。']){
  const calls=await transition(s)
  assert.ok(!calls[0].changes[0].wardrobeContext)
 }
})
const source='众议欲召之。客沮之。由是不果召。'
function issues(end,raw=source){
 const body='众人提议召回。客人阻止。'+end
 return proseActionErrors(raw,{body,events:['众人提议召回。','客人阻止。',end],ending:end,character_bios:[]}).join('')
}
test('未实施的召请仅是结果，不单列现场',()=>{
 assert.match(issues('由是，众人的召请终究没有成行。'),/未实施/u)
 assert.match(sourceChecks(source),/未实施/u)
})
test('有明确行为、真实对白、原文并无未召结论的均保留',()=>{
 for(const q of ['客人拦住使者，召请没有成行。','客人说：「召请没有成行。」','他们接到召请。'])assert.doesNotMatch(issues(q),/未实施/u)
 assert.doesNotMatch(issues('召请没有成行。','众人召之。'),/未实施/u)
})
const first='他令于堂中读《春秋》',second='将客人引到寺里礼拜'
function order(rows,source_quote=first+'，并'+second+'。'){
 const event={source_quote,event_id:'V1',required_actions:['令于堂中读《春秋》','引到寺里礼拜'],required_characters:[],speech:[]}
 const guard=scriptCastGuard({story:source_quote,original:source_quote,world:{characters:[],core_scenes:[],core_props:[]},events:[event]})
 return guard.orderIssue?.('V1',rows.map((text,i)=>({text,line:i+1,dialogueIds:[]})))
}
test('只在原句能定位两项操作时拦截剧本倒序',()=>{
 assert.match(order(['僧人引到寺里礼拜。','僧人令于堂中读《春秋》。'])||'',/次序/u)
})
test('不为并行动作、重复动作、正常次序或含糊改写强定次序',()=>{
 assert.ok(!order([first,second]))
 assert.ok(!order([second,first],first+'，同时'+second+'。'))
 assert.ok(!order([second,first],first+'，并'+second+'。'+first+'。'))
 assert.ok(!order(['带领来客参拜。',first]))
})
test('正文既有委派工匠也有多人扛物，首稿先核实人物覆盖',()=>{
 assert.match(sourceChecks('命匠人铸钟。常使三人扛之。'),/扛运/u)
 assert.doesNotMatch(sourceChecks('甲曰：「命匠人铸钟。常使三人扛之。」'),/扛运/u)
})
function gone(quote){
 const event={required_characters:['C1'],required_actions:['鬼患停止','大湖干涸'],speech:[]}
 const world_and_assets={characters:[{character_id:'C1',name:'群鬼',motivation:'未载'}],core_scenes:[{}]}
 return checkExtraction({world_and_assets,visual_events:[event]},{body:quote,events:[quote]})
}
test('灾患已绝不等于致害者现场出现，保留可见结果',()=>{
 assert.ok(gone('自此，鬼患便绝了；不久，湖也干涸。').some(x=>x.field==='visual_events.0.required_characters'))
 assert.ok(!gone('群鬼逃离，鬼患便绝了；不久，湖也干涸。').some(x=>x.field==='visual_events.0.required_characters'))
})
test('不能在损毁前的状态中附上本场随后发生的焚烧',()=>{
 const quote='众人来了，拔起篱笆烧掉；村民又布置如前。'
 const world_and_assets={characters:[],core_props:[{name:'篱笆',prop_id:'P1'}],core_scenes:[{}]}
 function check(start){
  const event={required_props:['P1'],preconditions:{P1:start},required_actions:['拔起篱笆'],speech:[]}
  return checkExtraction({world_and_assets,visual_events:[event]},{body:quote,events:[quote]})
 }
 assert.ok(check('围在田边；其后曾被村民拔起烧掉').some(e=>e.field.endsWith('preconditions.P1')))
 assert.deepEqual(check('围在田边；其后是否被拔起烧掉未载'),[])
})
