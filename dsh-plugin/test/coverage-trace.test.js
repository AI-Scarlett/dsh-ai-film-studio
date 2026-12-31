import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {appendCoverageReview,nativeCoverage} from '../src/production/coverage-appendix.mjs'
import {productionTables} from '../src/production/production-tables.mjs'

function sample(){
  const text='夜里，窗外的台灯持续亮着。'
  const clips=[1,2].map(n=>({id:'CLIP_00'+n,sourceKind:'crew',bindings:[],
    shotIR:{video:{action_sequence:{start:'单手托住',end:'仍然托住'}}},copy_prompt:text}))
  Object.assign(clips[0],{mode:'voice_over',dialogueIds:['D1'],dialogue:'别关灯。',speaker:'母亲',
    audio:{speechRoute:'native'},copy_prompt:text+'Off-screen voice of Mother: “别关灯。”'})
  const source={dialogues:[{id:'D1',mode:'voice_over',speaker:'母亲',text:'别关灯。',characterId:'C'}]}
  const propRecords=[{prop_id:'P',state_timeline:clips.map(c=>({shot_id:c.id,condition:'台灯亮着'}))}]
  const tables=productionTables({assets:[],clips,propRecords,source})
  const body=['### 角色','#### 母亲（主资产 · 未直接挂图） \x60C\x60','### 道具','#### 台灯（主资产 · 未直接挂图） \x60P\x60',
    ...tables,'### 事件台账 · 分配 2/2','- E1 原稿 → CLIP_001','- E2 原稿 → CLIP_002',''].join('\n')
  const result={coverage_qc:{passed:true,missing_entities:[]},
    events:[{id:'E1',ids:['C','P'],evidence:'画外音'},{id:'E2',ids:['P'],evidence:'道具承接'}],
    assets:[{id:'C',use:'voice_only',shot:'CLIP_001',quote:'Off-screen voice of Mother',speaker:'母亲',dialogue:'别关灯。',basis:'原声'},
      ...clips.map(c=>({id:'P',shot:c.id,use:'tracked_prop',quote:text,state:'台灯亮着',basis:'台灯状态连续'}))]}
  return {body,clips,result}
}
function check({body,clips,result}){
  const reg={nativeIds:new Map([['C','C'],['P','P']]),used:new Set(),warn(m){this.reason=m}}
  const md=appendCoverageReview(body,{passed:true,missing:[],result,markdownHash:createHash('sha256').update(body).digest('hex')})
  const verified=nativeCoverage(reg,md,clips)
  return {reg,verified}
}
test('跨镜道具、仅画外人物须以逐镜台账、原声和独立正文引文核实',()=>{
  const {reg,verified}=check(sample())
  assert.equal(reg.evidence,true,reg.reason)
  assert.deepEqual(verified,['C','P'])
  for(const mutate of [
    v=>v.result.assets.pop(),v=>v.result.assets.push(v.result.assets[1]),
    v=>v.result.assets[2].quote='不存在的正文引用',v=>v.result.assets[1].state='台灯熄灭',
    v=>v.result.assets[1].use='single_prop',v=>v.result.assets[0].speaker='阿姨',
    v=>v.result.assets[0].quote='夜里，窗外的台灯持续亮着。',v=>v.clips[0].mode='on_screen',
    v=>v.body=v.body.replace('道具登记，未直接挂图','画外登记'),
    v=>v.body=v.body.replace('母亲 | 别关灯。','母亲 | 我回来了。'),
    v=>v.body=v.body.replace('CLIP_002 | P','CLIP_001 | P')
  ]){
    const input=sample()
    mutate(input)
    assert.equal(check(input).reg.negative,true,String(mutate))
  }
})

test('普通道具直挂和后镜画外单独核对，不能用前镜挂图或改写登记代替本镜依据',()=>{
 const input=sample()
 const {clips,result}=input
 clips[0].bindings=[{id:'P',kind:'prop',name:'台灯'}]
 clips[0].copy_prompt+=' @PROP_P_台灯'
 input.body=input.body.replace('道具登记，未直接挂图','道具参考').replace('道具登记，未直接挂图','画外登记')
 Object.assign(result.assets[1],{use:'direct',quoteId:'Q1'})
 Object.assign(result.assets[2],{offscreen:true,quoteId:'Q2'})
 function read({body,clips,result}){
   const reg={nativeIds:new Map([['C','C'],['P','PROP_P_台灯']]),used:new Set(['PROP_P_台灯']),warn(m){this.reason=m}}
   const md=appendCoverageReview(body,{passed:true,missing:[],result,markdownHash:createHash('sha256').update(body).digest('hex')})
   nativeCoverage(reg,md,clips)
   return reg
 }
 assert.equal(read(input).evidence,true,read(input).reason)
 for(const mutate of [
   v=>v.result.assets[2].offscreen=false,v=>v.clips[0].bindings=[],v=>v.clips[1].bindings=v.clips[0].bindings,
   v=>v.result.assets[1].state='熄灭',v=>v.result.assets.pop(),v=>v.result.assets[2].quoteId='Q1',
   v=>v.body=v.body.replace('画外登记','道具参考')
 ]){
   const copy=structuredClone(input)
   mutate(copy)
   assert.equal(read(copy).negative,true,String(mutate))
 }
})
