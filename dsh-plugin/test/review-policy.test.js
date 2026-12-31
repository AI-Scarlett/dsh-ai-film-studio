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

test('ticket correction gets only bounded evidence, pinning issue text, owner direction and real shot IDs',async()=>{
  const answer=reply('接手位置冲突','handoff','04','route')
  const attempts=[],events=[]
  const run=()=>review(null,{role_id:'05',draft:{large:'x'.repeat(25000)},verifyLastRepair:true,
    ticketScope:{owners:['04'],ids:['CLIP_001']},onTicketError:e=>events.push(e),
    bridge:{stageReview:true,completeJson:async r=>{
      const t=structuredClone(answer),ticket=t.tickets[0]
      attempts.push(JSON.parse(r.prompt))
      if(attempts.length===1)ticket.owner='11'
      if(attempts.length===2)ticket.shot_ids=['BAD']
      if(attempts.length===3)ticket.message='sensitive raw text'
      return t
    }}})
  await assert.rejects(run(),e=>e.report.tickets[0].owner==='04' && e.report.attempts===4 && e.report.ticket_errors.length===3)
  assert.deepEqual(events.map(e=>e.field),['tickets[0].owner','tickets[0].shot_ids','tickets[0].message'])
  assert.doesNotMatch(JSON.stringify(events),/sensitive/)
  assert.ok(attempts.slice(1).every(p=>!p.draft && !p.source && p.correction.issues[0]===answer.issues[0]))
})
test('a bad route cannot disappear on the next pass, turn into advice or change its evidence',async()=>{
  for(const replacement of [{decision:'pass',issues:[],patches:[]},reply('对白气口需试读'),reply('新问题','continuity','02','route')]){
    let n=0
    await assert.rejects(review(null,{bridge:{stageReview:true,completeJson:async()=>n++?replacement:reply('对白气口需试读','bad','02','route')}}),
      e=>e.code==='STAGE_REVIEW_BLOCKED' && e.report.tickets.length===0 && e.report.ticket_errors[1].code==='changed')
  }
})

test('repairing the category cannot convert a scoped ticket into a whole-role retry',async()=>{
  const base=reply('原镜的光线方向冲突','camera','04','route')
  let round=0
  await assert.rejects(review(null,{role_id:'05',ticketScope:{owners:['04'],ids:['CLIP_001','CLIP_002']},bridge:{
    stageReview:true,completeJson:async req=>{
      const t=structuredClone(base)
      if(!round++)t.tickets[0].code='incorrect'
      else{
        assert.deepEqual(JSON.parse(req.prompt).correction.targets[0].ids,['CLIP_001'])
        t.tickets[0].shot_ids=round===2?[]:['CLIP_002']
      }
      return t
    }
  }}),e=>e.report.tickets.length===0 && e.report.ticket_errors.at(-1).code==='scope_changed')
})

test('a quantified risk of overrunning a speaking window is advisory only before measured clipping',async()=>{
  const msg='交接后才开口，剩余7.4秒需容纳两处完整读音、哽咽及停顿，存在超窗风险，尚未实测截词。'
  for(const code of ['speech_window','timing_estimate']){
    const res=await review(reply(msg,code))
    assert.equal(res.report.status,'warning')
    assert.equal(res.report.tickets[0].message,msg)
  }
  for(const invalid of [msg.replace('尚未实测','已实测'),msg.replace('7.4秒','时间'),msg.replace('超窗风险','不确定性'),
    '剩余7.4秒，推轨存在超窗风险。','尚未实测截词，但实测发现丢字。'+msg]){
    await assert.rejects(review(reply(invalid)),e=>e.code==='STAGE_REVIEW_BLOCKED')
  }
})

test('quantified requests to listen to the end of a line are advisory until clipping is observed',async()=>{
  const text='画内回答窗口为2.106秒，多个短分句需自然衔接。建议实测核听尾字是否完整，不加速或截词。'
  for(const msg of [text,'画内长句窗口为6.639秒，需核听分句换气及完整落音。若实测余量不足，由04调整取用窗口。']){
    const r=await review(reply(msg))
    assert.equal(r.report.status,'warning')
    assert.equal(r.report.attempts,1)
  }
  for(const msg of [text+'已实测核听发现尾字截断。',text+'核听确认尾音被截断。',text.replace('2.106秒','有限'),
    '窗口为2秒，需核听机械音。','窗口为2秒，需调整分句换气。']){
    await assert.rejects(review(reply(msg)),e=>e.code==='STAGE_REVIEW_BLOCKED')
  }
})

test('a negated trial or measurement is not an observed failure, including joined evidence phrases',async()=>{
 for(const message of ['对白预排语速为3.8字/秒，现有发声窗为1.316秒，估算余量偏紧；草稿未记录实测截词，不据此改动原句或时码。','对白估时偏紧，尚无同期试演或实测截词证据','对白需试读，没有实测截词证据','台词需试读，未见试读及实测截词']){
   assert.equal((await review(reply(message))).report.status,'warning')
 }
 for(const message of ['对白偏紧，草稿未记录实测截词，但复测确认漏词。','对白偏紧，草稿未记录实测截词吗？','对白已实测截词，仍需试读','未试演，但实测截词，建议试读','对白尚无同期试演或实测截词证据，复测确认漏词','台词已实测出现丢字，应试读'])
   await assert.rejects(review(reply(message)),e=>e.code==='STAGE_REVIEW_BLOCKED')
})

test('a direct voice-over warning can cite the adjacent silent clip without assigning dialogue to it',async()=>{
 const message='CLIP_068收费员画外音取用窗按常态语速估算偏紧，预留向CLIP_069无对白区间延续原句的方案，须试读确认。'
 const answer=reply(message)
 answer.tickets[0].shot_ids=['CLIP_068','CLIP_069']
 const clips=[{shot_id:'CLIP_068',dialogue_ids:['D021'],dialogue_mode:'voice_over'},{shot_id:'CLIP_069',dialogue_ids:[],dialogue_mode:'none'}]
 const ticketScope={clips,ids:clips.map(c=>c.shot_id),owners:['01','02','03']}
 const r=await review(answer,{ticketScope})
 assert.equal(r.report.status,'warning')
 assert.deepEqual(r.report.tickets[0].shot_ids,['CLIP_068'])
 const {ticketTargets}=await import('../src/review-policy.mjs')
 const get=()=>ticketTargets(answer.tickets[0],ticketScope)
 const named={...answer.tickets[0],message:'CLIP_068：D021预排声窗为7.023秒，按语速估算可能超窗。向CLIP_069无对白前段延声，尚无实测截词证据，需试读确认。'}
 assert.deepEqual(ticketTargets(named,ticketScope).ids,['CLIP_068'])
 const adjacent={...named,message:'CLIP_068：金额读数的发声窗口可能偏紧，已预留相邻镜头空窗承接方案，需按原句试读。'}
 assert.deepEqual(ticketTargets(adjacent,ticketScope).ids,['CLIP_068'])
 for(const msg of ['CLIP_068核对相邻镜头，需试读','CLIP_069：预留相邻镜头空窗，需试读','CLIP_068：改用前一镜空窗承接，需试读'])
   assert.equal(ticketTargets({...adjacent,message:msg},ticketScope),null)
 assert.equal(ticketTargets(adjacent,{...ticketScope,ids:['CLIP_068']}),null)
 assert.equal(ticketTargets({...named,message:named.message.replace('D021','D022')},ticketScope),null)
 assert.equal(ticketTargets({...named,message:'E099 '+named.message},ticketScope),null)
 assert.equal(ticketTargets(named,{...ticketScope,clips:[...clips,{shot_id:'CLIP_070',dialogue_ids:['D021']}]}),null)
 clips[0].dialogue_mode='on_screen';assert.equal(get(),null)
 clips[0].dialogue_mode='voice_over'
 clips.splice(1,0,{shot_id:'CLIP_068A',dialogue_ids:[],dialogue_mode:'none'})
 assert.equal(get(),null)
 clips.splice(1,1)
 ticketScope.ids.pop()
 assert.equal(get(),null)
})

test('画内文字阅读只有定量未测建议能作估时提醒，不准同时隐藏原文遗漏或实测失败',async()=>{
 const message='在诗稿上展示全文，要求9秒内有效阅读，时长可行性尚未经实测。'
 const res=await review(reply(message,'timing_estimate'))
 assert.equal(res.report.status,'warning')
 assert.equal(res.report.tickets[0].message,message)
 for(const note of [
   message.replace('9秒','窗口'),message.replace('9秒','0秒'),message.replace('尚未经实测','待讨论'),
   '第3场未呈现赠诗原文。'+message,'实测无法读完。'+message,'原作文字缺失。'+message,
   '小道具凭空出现。'+message,'已超窗。'+message
 ])await assert.rejects(review(reply(note,'timing_estimate')),e=>e.code==='STAGE_REVIEW_BLOCKED',note)
 await assert.rejects(review(reply(message,'speech_window')),e=>e.code==='STAGE_REVIEW_BLOCKED')
})

test('阅读风险不得吞掉并列的实际问题，也不得错配为发声或风格提醒',async()=>{
 const {checkTickets}=await import('../src/review-policy.mjs')
 const issue='将全文置于诗稿并要求9秒内有效阅读，时长可行性尚未经实测。'
 const check=(m,c='timing_estimate')=>checkTickets(reply(m,c),{role_id:'04'})
 const mixed='第3场未呈现赠诗原文；但'+issue
 assert.match(check(mixed).error.hint,/原文缺漏.*route.*clarify/u)
 for(const prefix of ['看不清画面，','实拍表明读不完，','镜头少拍一个，','赠诗写错，','漏掉镜头，','台词已经丢了，','画面没有原诗，','-','门外有人，']){
   assert.ok(check(prefix+issue).error,prefix)
 }
 for(const code of ['speech_window','batch_note','style_note'])assert.ok(check(issue,code).error)
 assert.equal(check(issue).tickets[0].message,issue)
 assert.ok(check(issue.replace('9秒','-9秒')).error)
})
