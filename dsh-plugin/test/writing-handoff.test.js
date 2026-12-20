import test from 'node:test'
import assert from 'node:assert/strict'
import {optimizeScreenplay,writeStorySynopsis} from '../src/ai.mjs'
import {generateStory,evidenceWindow} from '../src/story-batches.mjs'
const model={provider:'sample',model:'chosen'}
const pass={decision:'pass',patches:[],issues:[]}
const repair=(path,value)=>({decision:'repair',issues:['前一场已收纳'],patches:[{path,value,basis:'source'}]})
const body='第一场\n【状态锁】手持物：相机。\n动作：收起相机。\n第二场\n【状态锁】手持物：无。\n动作：举起相机。\n第三场\n动作：拍下合照。\n第四场\n动作：告别。'
const edit=[{scene_id:'SCENE_002',op:'replace',field:'action',field_value:'举起相机。',value:'双手举起相机。'}]
test('场次补丁只发一次正文；复核使用相邻场次，修订输出与补丁一致',async()=>{
 let calls=0
 const bridge={stageReview:true,completeJson:async req=>{
   assert.deepEqual(req.selection,model)
   calls++
   if(calls===1){assert.equal(req.prompt.split('收起相机。').length,2);return edit}
   const {source}=JSON.parse(req.prompt)
   assert.equal(source.original.length,3)
   assert.ok(JSON.stringify(source.original).includes('收起相机。'))
   assert.ok(!JSON.stringify(source.original).includes('告别。'))
   return calls===2?repair(['values',0],'从包中取出相机，再双手举起。'):pass
 }}
 const result=await optimizeScreenplay(bridge,{body,model})
 assert.equal(result.edit_mode,'scene_patch')
 assert.equal(result.stage_review.status,'passed')
 assert.match(result.body,/从包中取出相机/)
 assert.equal(result.patches[0].value,'从包中取出相机，再双手举起。')
 assert.equal(edit[0].value,'双手举起相机。')
})
test('复核遇到用户决策不得回退重写全文',async()=>{
 let calls=0
 const bridge={stageReview:true,completeJson:async()=>++calls===1?edit:{decision:'clarify',issues:['结局存在冲突'],patches:[]}}
 await assert.rejects(optimizeScreenplay(bridge,{body,model}),{code:'STAGE_NEEDS_CONFIRMATION'})
 assert.equal(calls,2)
})
test('概要可定向补标题，首轮整篇，复验压缩且保留明确要求',async()=>{
 const seed='前文\n'+'环境描写\n'.repeat(1600)+'必须保留冬季。\n结尾',synopsis='北方小镇的冬日，小女孩约摄影师去找妈妈拍照。她用白色粉笔画出妈妈，在怀里蜷起了双腿。'
 let n=0
 const bridge={stageReview:true,complete:async()=>JSON.stringify({synopsis}),completeJson:async req=>{
   const {source}=JSON.parse(req.prompt)
   if(++n===1){assert.equal(source.seed,seed);return repair(['title'],'合照')}
   assert.ok(source.seed.length<5600);assert.match(source.seed,/必须保留冬季/);return pass
 }}
 const result=await writeStorySynopsis(bridge,{model,seed});assert.equal(result.title,'合照');assert.equal(result.synopsis,synopsis)
})
test('分批恢复按角色和场次继承状态及证据，不重复全套模板',async()=>{
 const seed='原文。\n'+'背景。\n'.repeat(2000)+'小妹妹把相机交给父亲。\n结局。'
 assert.match(evidenceWindow(seed,['小妹妹']),/小妹妹把相机/)
 const bridge={completeJson:async req=>{
   if(!req.label)throw Object.assign(new Error(),{code:'LLM_TIMEOUT',not_dispatched:true})
   const input=JSON.parse(req.prompt)
   if(req.label.includes('正文'))return {body:'小妹妹把相机交给父亲。',ending:'交给父亲。',timeline:[{characters:['小妹妹'],scene:'车站',props:['相机']}],characters:['小妹妹'],scenes:['车站'],props:['相机']}
   assert.ok(input.seed.length<seed.length)
   if(req.label.includes('世界'))return {world:{era:'冬日'}}
   if(req.label.includes('characters'))return {characters:[{name:'小妹妹',costume:'红袄'}]}
   assert.equal(input.inherited[0].costume,'红袄')
   if(req.label.includes('scenes'))return {scenes:[{name:'车站'}]}
   assert.ok(!req.system.includes('"characters":['));assert.match(input.seed,/小妹妹把相机/)
   return {props:[{name:'相机'}]}
 }}
 const result=await generateStory(bridge,{prompt:'故事',selection:model},seed)
 assert.equal(result.asset_bible.props[0].name,'相机')
})
