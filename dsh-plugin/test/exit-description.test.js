import test from 'node:test'
import assert from 'node:assert/strict'
import {actionDemand,stagingDefects} from '../src/storyboard/staging.mjs'
const cue='离开会场而归'
const plan={windowSec:3.124,limit:1,timeline:[{kind:'travel',cue}]}
const text='甲受屈，离开会场而归；画面仅记录他从原位离开并走出取景，不显示归处。'
test('原文在前、镜内出画说明在后时保留同一次连续离场的位移预算',()=>{
 for(const action of [text,text.replace('记录他','呈现她').replace('取景','画外'),text.replace('；','，').replace('取景','画面')]){
   assert.deepEqual(stagingDefects(plan,{action}),[])
   assert.deepEqual(actionDemand(plan,action).beats.map(b=>[b.verb,b.ms]),[[cue,2200]])
   assert.ok(stagingDefects({...plan,windowSec:2.7},{action}).length)
 }
})
test('独立行程、另一个人、后续动作与多次预排不得按说明合并',()=>{
 for(const action of [text.replace('记录他','记录乙'),text.replace('他从','他随后从'),text.replace('取景','院门'),
    text.replace('画面仅记录','随后'),text.replace('走出','再次走出'),text+'然后坐下。',text.replace('他从原位','他们从原位')]){
   assert.ok(stagingDefects(plan,{action}).length,action)
 }
 assert.ok(stagingDefects({...plan,timeline:[...plan.timeline,{kind:'travel',cue:'走出'}]},{action:text}).length)
})
