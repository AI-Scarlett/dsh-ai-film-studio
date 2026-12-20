import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewStage} from '../src/stage-review.mjs'
import {proposeEditWindows} from '../src/production/audio.mjs'
import {prepareMaterials} from '../src/preparation.mjs'
const reply=(message,code='speech_window',owner='04',decision='warn')=>({decision,issues:[message],patches:[],tickets:[{owner,code,message,shot_ids:['CLIP_001']}]})
const review=(answer,extra={})=>reviewStage({bridge:{stageReview:true,completeJson:async()=>answer},role_id:'04',selection:{provider:'m',model:'gpt-6.3-astra'},stage:'crew_director',draft:{shots:[{shot_id:'CLIP_001'}]},...extra})
test('director: a natural reading estimate stays a warning; no verdict or source edits',async()=>{
 const r=await review(reply('7字对白需约1.94秒，2秒窗口建议同步开口，等待试读'))
 assert.equal(r.report.status,'warning');assert.equal(r.report.tickets[0].severity,'warning');assert.equal(r.report.attempts,1);assert.ok(r.report.input_chars>0);assert.equal(r.draft.shots[0].shot_id,'CLIP_001')
})
test('hard failures, conflicting decisions, self-routes and malformed tickets are never downgraded',async()=>{
 const w=reply('对白气口需试读')
 for(const proposal of [reply('台词缺失，需试读'),reply('缺少核心道具','continuity'),{...w,tickets:[]},{...w,decision:'pass',issues:[]},reply('道具消失','continuity','04','route'),{...w,patches:[{}]}])await assert.rejects(review(proposal),e=>e.code==='STAGE_REVIEW_BLOCKED'&&!e.report.tickets.length)
 await assert.rejects(review(w,{validate:()=>['缺少镜号']}),e=>e.report.attempts===3&&!e.report.tickets.length)
})
test('confirmed upstream defect forwards only whitelisted ticket data',async()=>{
 const answer=reply('相机已收起却无取出动作','continuity','01','route');answer.tickets[0].approval=true
 await assert.rejects(review(answer),e=>e.report.tickets[0].owner==='01'&&e.report.tickets[0].severity==='error'&&!('approval' in e.report.tickets[0])&&e.report.attempts===1)
})
test('independent input propagates review cautions without marking approval',async()=>{
 const bridge={stageReview:true,current:()=>({provider:'demo',model:'demo'}),completeJson:async r=>r.label==='外部分镜解析'?{shots:[{shot_id:'CLIP_001',action:'抬头。',duration_sec:4}]}:reply('本批风格建议','style_note')}
 const r=await prepareMaterials({bridge,request:{stage:'plan',input:'抬头。'}});assert.equal(r.status,'draft');assert.equal(r.stage_warnings.length,1);assert.match(r.markdown,/未批准/)
})
test('recut only borrows an actual contiguous same-scene surplus; preserves original time and approvals',()=>{
 const clips=[0,1].map(i=>({id:`C${i}`,startSec:i*2,endSec:i*2+2,durationSec:4,editSec:2,spatial:{sceneId:'room'},clocks:{spokenSec:i?1:2.4,actionSec:1,bufferSec:.1}}))
 const tracks=()=>clips.map(()=>({speechReview:{},speechRoute:'native',sourceMode:'on_screen'}));const original=structuredClone(clips)
 const t=tracks();proposeEditWindows(clips,t,false);assert.deepEqual(clips,original);assert.equal(t[0].recut.endSec,2.5);assert.equal(t[1].recut.startSec,2.5);assert.equal(t[1].recut.endSec,4);assert.equal(t[0].recut.approved,false)
 for(const lock of [true,false]){const v=tracks();if(!lock)clips[1].spatial.sceneId='street';proposeEditWindows(clips,v,lock);assert.ok(!v[0].recut)}
})
