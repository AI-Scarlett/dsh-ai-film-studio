import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewStage} from '../src/stage-review.mjs'
import {generateStory} from '../src/story-batches.mjs'
import {LlmBridge} from '../src/llm.mjs'
const selection={provider:'m',model:'gpt-6.3-astra'}
const pass={decision:'pass',issues:[],patches:[]}
const repair=(...patches)=>({decision:'repair',issues:['动作不连续'],patches})
const patch=(path,value)=>({path,value,basis:'source'})
test('actual bridge enables independent checks, atomic repairs and rechecks with pinned model',async()=>{
 const bridge=new LlmBridge({}),calls=[]
 const draft={rows:[{action:'背包躺下',id:'1'}]}
 bridge.completeJson=async req=>{assert.deepEqual(req.selection,selection);calls.push(JSON.parse(req.prompt));return calls.length===1?repair(patch(['rows',0,'action'],'卸包躺下')):pass}
 const r=await reviewStage({stage:'action',selection,bridge,source:d=>({render:d.rows[0].action,api_key:'private'}),draft})
 assert.equal(calls.length,2);assert.deepEqual(calls[1].source,{render:'卸包躺下'});assert.equal(draft.rows[0].action,'背包躺下');assert.equal(r.report.changes.length,1);assert.equal(r.report.status,'passed')
})
test('invalid pass cannot override hard validation; missing fields can be repaired',async()=>{
 let n=0
 const bridge={stageReview:true,completeJson:async()=>++n===2?repair(patch(['world','era'],'当代')):pass}
 const result=await reviewStage({bridge,selection,stage:'story',draft:{world:{}},validate:d=>d.world.era?[]:['缺年代']})
 assert.equal(result.draft.world.era,'当代');assert.equal(n,3)
})
test('block edits to authority and prototype, reject entire mixed patch and bound calls',async()=>{
 for(const key of ['approved','status','id','provider','__proto__','constructor','shot_id','review_status','selection']){
 let n=0
 const bridge={stageReview:true,completeJson:async r=>{n++;assert.equal(JSON.parse(r.prompt).draft.text,'旧');return repair(patch(['text'],'新'),patch([key],'yes'))}}
 await assert.rejects(reviewStage({stage:'test',bridge,selection,draft:{text:'旧'}}),e=>e.code==='STAGE_REVIEW_BLOCKED' && e.report.repairs.at(-1).repeated);assert.equal(n,2)
 }
})
test('do not publish new defects, requests for confirmation, or results arriving after cancellation',async()=>{
 const opts={stage:'unit',selection,draft:{text:'原文'},validate:v=>v.text?[]:['空白']}
 const bridge={stageReview:true,completeJson:async()=>repair(patch(['text'],''))}
 await assert.rejects(reviewStage({...opts,bridge}),{code:'STAGE_REVIEW_BLOCKED'})
 bridge.completeJson=async()=>({decision:'clarify',issues:['结局冲突'],patches:[]})
 await assert.rejects(reviewStage({...opts,bridge}),{code:'STAGE_NEEDS_CONFIRMATION'})
 const controller=new AbortController();bridge.completeJson=async()=>{controller.abort();return pass}
 await assert.rejects(reviewStage({...opts,bridge,signal:controller.signal}),{name:'AbortError'})
})
test('story timeout splits into ordered smaller units without regenerating successful batches',async()=>{
 const calls=[];const bridge={completeJson:async req=>{
 assert.equal(req.selection,selection);calls.push(req.label)
 if([1,4].includes(calls.length))throw Object.assign(new Error(),{code:'LLM_TIMEOUT',not_dispatched:true})
 if(calls.length===2)return {body:'他来了。',ending:'来了。',timeline:[{}],characters:['甲','乙'],scenes:['家'],props:[]}
 if(calls.length===3)return {world:{era:'当代'}}
 const k=calls.length===7?'scenes':'characters';return {[k]:JSON.parse(req.prompt).names.map(name=>({name}))}
 }}
 const result=await generateStory(bridge,{selection,prompt:'故事',label:'正文'},'他来了')
 assert.equal(calls.length,7);assert.deepEqual(result.asset_bible.characters,[{name:'甲'},{name:'乙'}]);assert.deepEqual(result.asset_bible.scenes,[{name:'家'}])
})
test('do not retry model auth or budget errors',async()=>{
 let n=0;const bridge={completeJson:async()=>{n++;throw Object.assign(new Error(),{code:'LLM_AUTH_FAILED'})}}
 await assert.rejects(generateStory(bridge,{selection,prompt:'test'},'test'),{code:'LLM_AUTH_FAILED'});assert.equal(n,1)
})
