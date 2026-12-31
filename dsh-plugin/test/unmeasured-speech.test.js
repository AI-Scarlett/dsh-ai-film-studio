import test from 'node:test'
import assert from 'node:assert/strict'
import {checkTickets} from '../src/review-policy.mjs'
test('a missing measurement report differs from a measured missed ending',()=>{
 const check=message=>checkTickets({decision:'warn',patches:[],issues:[message],tickets:[
  {owner:'04',code:'speech_window',message,shot_ids:['CLIP_001']} ]},{role_id:'04'})
 const message='CLIP_001 的对白安排窗为 1.316 秒，需在自然语速下确认能完整收尾；当前未提供实测截词证据，不据此判定硬错误。'
 assert.equal(check(message).tickets[0].severity,'warning')
 assert.equal(check('对白预排余量偏紧但未有实测截词证据。').tickets[0].severity,'warning')
 assert.equal(check('对白需试读，未提供实测截词依据。').tickets[0].severity,'warning')
 assert.equal(check('对白需试读，未提供实测截词依据，但核听发现漏词。').error.code,'hard')
 for(const t of ['复测确认丢字。','实测出现截词。','台词缺失。','未提供实测截词，仍需核实。']){
   assert.equal(check(message+t).error.code,'hard')
 }
})

import {speechWindowBrief} from '../src/crew/speech-window.mjs'
test('spoken length is rounded up to milliseconds and retains a negative margin',()=>{
 const line=(id,dialogue,endSec)=>({shot_id:id,dialogue,staging:{speech:{startSec:0.25,endSec}}})
 const s=line('A','这么晚了，还在下。',2.093),rates=[['A',3.8],['B',3.8]]
 const t=speechWindowBrief([s,line('B','明早，孩子们有得玩了。',2.618)],rates)
 assert.ok(t.includes('["A",7,3.8,1843,1843,0]'))
 assert.ok(t.includes('["B",9,3.8,2369,2368,-1]'))
 assert.equal(speechWindowBrief([s],[...rates,['A',4]]),'')
 assert.equal(speechWindowBrief([line('A','今天3点。',2.093)],rates),'')
})

test('预排估算与实际剪辑限制分开反馈，同时遵守后续动作和短窗口',()=>{
 const s={shot_id:'A',dialogue:'请等一下。',edit_sec:2.6,staging:{speech:{startSec:0.25,endSec:1.25}}}
 const brief=()=>speechWindowBrief([s],[['A',4]])
 assert.match(brief(),/\["A",0.25,1.25,2.6\]/)
 s.staging.speech.limitSec=1.65
 assert.match(brief(),/\["A",0.25,1.25,1.65\]/)
 s.speechWindow={startSec:0.25,endSec:1.2}
 assert.match(brief(),/\["A",0.25,1.25,1.2\]/)
})

test('硬窗按真实剪辑点或顺序动作核算，负余量不归零',()=>{
 const s={shot_id:'A',dialogue:'请等一下。',edit_sec:2.6,staging:{speech:{startSec:0.25,endSec:1.25}}}
 const brief=()=>speechWindowBrief([s],[['A',4]])
 assert.ok(brief().includes('["A",2350,1350]'))
 s.staging.speech.limitSec=1.1
 assert.ok(brief().includes('["A",850,-150]'))
})
