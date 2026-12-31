import test from 'node:test'
import assert from 'node:assert/strict'
import {developStory} from '../src/story-development.mjs'
import {retainLinkedPropIndex} from '../src/story-transitions.mjs'
import {stateErrors} from '../src/story-evidence.mjs'
import {events,body,prose,plan} from './fixtures/gate-evidence.mjs'

const fields=['required_props','preconditions','end_state']
const keys=s=>s.replace(/\[(\d+)\]/gu,'.$1').split('.')
const paths=fields.map(key=>keys('visual_events.2.'+key))
const links=[{key:'P1',asset:'货箱',current:{event:'E3',index:2}}]
const gap='位置与状态未说明'
const indexPatch={field:'visual_events[2].required_props',value:[]}
const patches=[indexPatch,...fields.slice(1).map(key=>({field:'visual_events.2.'+key,value:{P1:gap}}))]
const candidate=()=>{
 const b=plan()
 Object.assign(b.visual_events[2],{required_props:[],preconditions:{P1:gap},end_state:{P1:gap}})
 return b
}

test('属性说明一致的叶子修订进入独立责编，不能自行签发交接',async()=>{
 const marker=new Error('独立复核尚未给出结论')
 const value='具体位置未说明；使用状态未说明'
 const request=developStory({completeJson:async r=>{
  if(r.label.includes('圣经1')){
   const b=plan()
   b.visual_events[2].preconditions.P1=value
   return b
  }
  if(r.label.includes('状态判读'))
   return {rows:[{id:'T1',kind:'conflict',quote:events[2],reason:'货箱的确切位置没有依据'}]}
  if(r.label.includes('圣经2'))return {patches:[
   {field:'visual_events.0.end_state.P1',value},indexPatch,{field:'visual_events.2.end_state.P1',value}
  ]}
  if(r.label.includes('Gate0'))throw marker
  assert.fail(r.label)
 }},{logline_idea:body},{prose,targetSec:25,repairLimit:1})
 await assert.rejects(request,e=>e===marker)
})

test('联动修订只改未知属性时保留原登记，两种读稿入口均须再审衔接',async()=>{
 for(const sparseStateReview of [false,true]){
  let reads=0,repairs=0
  const result=await developStory({completeJson:async r=>{
   if(r.label.includes('圣经1'))return plan()
   if(r.label.includes('状态判读')){
    reads++
    return {rows:[{id:'T1',kind:'conflict',quote:events[2],reason:'前后货箱位置无可靠交接依据'}]}
   }
   if(r.label.includes('圣经2')){
    repairs++
    assert.match(r.prompt,/只纠正位置或状态属性时免交 required_props/u)
    return {patches:structuredClone(patches)}
   }
   assert.fail(r.label)
  }},{logline_idea:body},{prose,targetSec:25,repairLimit:1,faithfulProse:true,sparseStateReview})
  assert.equal(repairs,1)
  assert.equal(reads,2)
  assert.deepEqual(result.bible.visual_events[2].required_props,['P1'])
  assert.equal(result.bible.visual_events[2].preconditions.P1,gap)
  assert.equal(result.status,'ABORTED')
  assert.equal(result.handoff,null)
 }
})

test('属性未知与实物缺席不同，不新增登记，不推定实物位置，保持原编号顺序',()=>{
 const original=plan(),next=candidate()
 const prior=original.visual_events[2],edited=next.visual_events[2]
 prior.required_props=['P1','P2']
 edited.required_props=['P2']
 for(const side of fields.slice(1)){
  prior[side].P2=edited[side].P2='夹在名册中'
  edited[side].P1='位置与屏幕状态未说明'
 }
 const initial=structuredClone(original)
 const errors=()=>stateErrors(next,{production:true}).filter(e=>!e.transition)
 assert.equal(errors().length,1)
 retainLinkedPropIndex(original,next,links,paths,[{...indexPatch,value:['P2']},...patches.slice(1)],keys)
 assert.deepEqual(errors(),[])
 assert.deepEqual(edited.required_props,['P1','P2'])
 assert.equal(edited.end_state.P1,'位置与屏幕状态未说明')
 assert.deepEqual(original,initial)
})

test('缺少授权、明确撤销、单端、具体断言、重复写或证据冲突时不替作者选择',()=>{
 for(const change of [
  v=>{v.paths=paths.slice(1)},v=>{v.links=[]},
  v=>{v.links[0].key='P3'},v=>{v.links[0].current.event='E2'},
  v=>{v.prior.visual_events[2].required_props=[]},
  v=>{v.patches.push(indexPatch)},v=>{v.patches[0].op='remove'},
  v=>{delete v.row.end_state.P1},
  v=>{delete v.row.end_state.P1;delete v.row.preconditions.P1},
  v=>{v.row.end_state.P1='已交还'},
  v=>{v.row.end_state.P1=v.row.preconditions.P1='确在手中，位置与状态未说明'},
  v=>{v.row.end_state.P1=v.row.preconditions.P1='是否在场未说明'}
 ]){
  const next=candidate()
  const v={...structuredClone({paths,links,patches}),row:next.visual_events[2],prior:plan()}
  change(v)
  const initial=structuredClone(next)
  retainLinkedPropIndex(v.prior,next,v.links,v.paths,v.patches,keys)
  assert.deepEqual(next,initial)
 }
})
