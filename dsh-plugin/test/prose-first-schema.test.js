import test from 'node:test'
import assert from 'node:assert/strict'
import {runAutomatic,createRunStore} from '../src/production/automatic.mjs'
import {bioSchema} from '../src/story-biographies.mjs'
import {storyAnchors} from '../src/story-evidence.mjs'

async function draft(t,provider,model,approvalMode='unattended'){
 const store=createRunStore(':memory:'),calls=[]
 t.after(()=>store.close())
 const bridge={async completeJson(r){
  calls.push(r)
  return {title:'归来',character_bios:[],body:'回到老宅时，门开着。'}
 }}
 const runId='prose-structure-contract'
 await runAutomatic({runId,selection:{provider,model},text:'他推开了门。院子里的灯还亮着。家人放下碗筷，看见他走进来，纷纷起身。',options:{
  storyMode:'faithful',inputKind:'prose',approvalMode,maxRequests:2,targetSec:30}},{bridge,store})
 assert.equal(calls[0].label,'故事首稿 · 正文与事件')
 return {calls,state:store.read(runId)}
}
test('无人值守原文首稿使用五字段合约，提供方违约时本地审核继续拦截',async t=>{
 const {calls,state}=await draft(t,'local-model-pool','gpt-6-luna')
 assert.equal(calls[0].responseFormat?.type,'json_schema')
 const {strict,schema}=calls[0].responseFormat.json_schema
 assert.equal(strict,true)
 assert.equal(schema.additionalProperties,false)
 const order=['title','body','ending','events','character_bios']
 assert.deepEqual(schema.required,order)
 assert.deepEqual(Object.keys(schema.properties),order)
 const template=JSON.parse(calls[0].system.split('\n').at(-1))
 assert.deepEqual(Object.keys(template),order)
 assert.ok(template.body.includes(template.character_bios[0].evidence))
 assert.match(calls[0].system,/先输出.*body.*最后.*character_bios/u)
 const rows=schema.properties.character_bios.items.anyOf
 for(const row of rows){
  assert.deepEqual(row.required,bioSchema.items.required)
  assert.equal(row.additionalProperties,false)
  assert.deepEqual(Object.keys(row.properties),Object.keys(bioSchema.items.properties))
  assert.equal(row.properties.behavior.minLength,1)
  assert.equal(row.properties.evidence.minLength,2)
  assert.equal(row.properties.evidence.maxLength,120)
 }
 const requirements=rows.map(({properties:p})=>[p.tier.enum[0],!!p.inner.minLength,!!p.choice.minLength])
 assert.deepEqual(requirements,[['A',true,true],['B',true,false],['B',false,true],['C',false,false]])
 const five=new RegExp(schema.properties.body.pattern,'u')
 assert.ok(five.test(template.body))
 for(const bad of [template.body+'\n重复。',template.body.split('\n').slice(1).join('\n'),template.body.replace('转折动作。','   ')])
  assert.equal(five.test(bad),false)
 assert.deepEqual(bioSchema.items.properties.behavior,{type:'string'})
 assert.equal(schema.properties.events.minItems,1)
 assert.equal(schema.properties.ending.minLength,1)
 assert.equal(calls.length,2)
 assert.match(calls[1].label,/story_preview/u)
 assert.notEqual(calls[1].responseFormat?.type,'json_schema')
 assert.match(JSON.parse(calls[1].prompt).errors.join(),/ending.*缺少关键事件/u)
 assert.equal(state.status,'blocked')
 assert.ok(state.storyFlow.draftSchema)
})
test('非目标路由和交互工作流保留原请求格式',async t=>{
 for(const args of [['offline','gpt-6-luna'],['local-model-pool','other'],['local-model-pool','gpt-6-luna','checkpoints']]){
  const {calls,state}=await draft(t,...args)
  assert.equal(calls[0].responseFormat,undefined)
  assert.deepEqual(Object.keys(JSON.parse(calls[0].system.split('\n').at(-1))),['title','character_bios','body','ending','events'])
  assert.equal(state.storyFlow.draftSchema,undefined)
 }
})
test('跨段拼接定位到唯一换行，提醒保留两侧动作，不改引文和校验结果',()=>{
 const a='他把信封放在桌上。',b='他转身回到街上。',q=a+b
 const hints=body=>storyAnchors(body,[q],{locate:true})
 for(const br of ['\n','\r\n','\n\n']){
  const body=a+br+b
  assert.match(hints(body)[0],/跨段.*第9字.*两侧/u)
  assert.doesNotMatch(storyAnchors(body,[q])[0],/跨段/u)
  assert.deepEqual(storyAnchors(body,[a,b],{locate:true}),[])
  assert.doesNotMatch(hints(body+'。'+body)[0],/跨段/u)
 }
 assert.doesNotMatch(hints(a+'他坐了下来。\n'+b)[0],/跨段/u)
 assert.deepEqual(hints(q),[])
 assert.doesNotMatch(hints(a+'\n'+b.slice(0,3)+'\n'+b.slice(3))[0],/跨段/u)
 assert.match(hints('起始。\n'+a+'\n'+b)[0],/跨段.*第9字/u)
 assert.doesNotMatch(storyAnchors(a+'\n'+b,[a,q],{locate:true})[0],/跨段/u)
})
