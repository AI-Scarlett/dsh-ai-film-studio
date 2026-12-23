import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewStage} from '../src/stage-review.mjs'
import {checkTickets} from '../src/review-policy.mjs'
import {resolveCitations,doctorProjection,localFinding} from '../src/crew/doctor-citations.mjs'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {ROLES,buildCrewPrompt} from '../src/crew/roles.mjs'
import {auditDelivery} from '../src/production/audit.mjs'

const selection={provider:'local',model:'test'}
const clips=['S01','S02','S02','S03','S04'].map((source_shot_id,i)=>({
  shot_id:'C'+i,source_shot_id,dialogue_ids:['D0'+(i+1)],event_ids:['E0'+(i+1)]}))
const scope={clips,ids:clips.map(c=>c.shot_id),owners:[]}
const note=(message='S01至S03 的 D01至D04 需试读',shot_ids=['S01','S02','S03'])=>({
  decision:'warn',issues:[message],patches:[],tickets:[{message,owner:'04',code:'speech_window',shot_ids}]})
const check=(a,s=scope)=>checkTickets(a,{scope:s,role_id:'01'})
test('speech ranges resolve every in-scope utterance once, without paid ticket correction',async()=>{
  let calls=0
  const r=await reviewStage({selection,stage:'crew_screenwriter',role_id:'01',ticketScope:scope,draft:{},
    bridge:{stageReview:true,completeJson:async()=>{calls++;return note()}}})
  assert.equal(calls,1)
  assert.equal(r.report.status,'warning')
  assert.deepEqual(r.report.tickets[0].shot_ids,['C0','C1','C2','C3'])
  for(const raw of [['C0','C1','C3'],['C0','C1','C2','C3','C4'],[],['S01','S03']]){
    assert.equal(check(note(undefined,raw)).error.code,'unknown_shot')
  }
  for(const msg of ['D04至D01 试读','S01至S05 试读','D01至D999999 试读','S01至S03 的 D01至D05 试读']){
    assert.equal(check(note(msg)).error.code,'unknown_shot')
  }
  assert.equal(check(note(),{...scope,ids:['C0','C1','C3']}).error.code,'unknown_shot')
  assert.equal(check(note('S01至S03 的 D01至D04 已遗漏对白')).error.code,'hard')
  assert.equal(check(note('S01至S03 的 D01至D04 待试读，尚未实测截词。')).tickets.length,1)
  assert.equal(check(note('S01至S03 的 D01至D04 试读，尚未实测截词。后续实测发现截词。')).error.code,'hard')
  assert.equal(check(note(),{...scope,clips:[...clips,{...clips[2],shot_id:'C6'}]}).error.code,'unknown_shot')
})

test('a full range with named examples retains all and only its spoken clips',()=>{
  assert.deepEqual(check(note('S01、S02、S03的对白都要试读')).tickets[0].shot_ids,['C0','C1','C2','C3'])
  assert.equal(check(note('S02的对白要试读',['S02'])).error.code,'unknown_shot')
  const text='S01—S02、S04对白估时偏紧。其中S02的D03、S04的D05须试读。'
  const inspect=(msg=text,ids=['S01','S02','S04'])=>check(note(msg,ids))
  assert.deepEqual(inspect().tickets[0].shot_ids,['C0','C1','C2','C4'])
  for(const intro of ['，其中','；尤其是','，例如：','  比如 ']){
    assert.deepEqual(inspect(text.replace('。其中',intro)).tickets[0].shot_ids,['C0','C1','C2','C4'])
  }
  for(const msg of [text.replace('D03','D01'),text.replace('S04的','S03的'),text.replace('D05','D06')]){
    assert.equal(inspect(msg).error.code,'unknown_shot')
  }
  assert.equal(inspect(text,['C0','C1','C4']).error.code,'unknown_shot')
  assert.equal(inspect(text+'实测发现截词。').error.code,'hard')
  const timing=note('S01动作窗口偏紧，需核验实际执行时长。',['S01'])
  timing.tickets[0].code='timing_estimate'
  assert.equal(check(timing).tickets[0].code,'timing_estimate')
})

test('spoken shot lists with Chinese ranges include split readings but never silent reactions',()=>{
  const rows=['S001','S002','S002','S003','S003','S004','S005'].map((source_shot_id,i)=>({
    source_shot_id,shot_id:'V'+i,dialogue_ids:i===3?[]:['D'+i]}))
  const inspect=(list,raw=['01','02','03','04','05'],ids=rows.map(c=>c.shot_id))=>
    check(note('镜头'+list+'的对白预计偏紧，尤其镜头04需要试读',raw),{clips:rows,ids,owners:[]})
  const valid='01、02 至 04及05'
  assert.deepEqual(inspect(valid).tickets[0].shot_ids,['V0','V1','V2','V4','V5','V6'])
  assert.equal(inspect(valid,['01','02','04','05']).error.code,'unknown_shot')
  assert.equal(inspect(valid,undefined,['V0','V1','V3','V4','V5','V6']).error.code,'unknown_shot')
  for(const list of ['01、04至02及05','01、02至999999','01至06']){
    assert.equal(inspect(list).error.code,'unknown_shot')
  }
})

test('timing notes distinguish a measured cut from pending or negative measurements',()=>{
  const outcome=text=>check(note('S01至S03 的 D01至D04 试读，'+text))
  for(const text of ['实测已截词','实测：截断','实测结果显示已出现漏词','未实测截词。复测确认丢字','实测发现对白已被截断']){
    assert.equal(outcome(text).error?.code,'hard',text)
  }
  for(const text of ['未实测截词','没有实测截词','实测未发现截断','尚无实测截词证据','预估偏紧，待实测确认截词风险']){
    assert.equal(outcome(text).tickets?.length,1,text)
  }
})

const fields='"visible_ids":["C1","C2"],"voice_only_ids":["C1"]'
test('mixed read and staging estimates bind the explicit silent event, not a silent tail of another event',()=>{
  const rows=[...clips,{...clips[2],shot_id:'tail',dialogue_ids:[]},{shot_id:'silent',event_ids:['E06'],dialogue_ids:[]}]
  const s={clips:rows,ids:rows.map(t=>t.shot_id),owners:[]}
  const message='E01、E03对白试读需停顿；E06手部动作需分镜预演。尚无实测截词或动作无法完成的证据。'
  const inspect=(text=message,ids=['E01','E03','E06'])=>check(note(text,ids),s)
  assert.deepEqual(inspect().tickets[0].shot_ids,['C0','C2','silent'])
  assert.equal(inspect().tickets[0].code,'timing_estimate')
  assert.equal(inspect(message.replace('分镜预演','试读')).error.code,'unknown_shot')
  assert.equal(inspect(message.replace('尚无实测截词或动作无法完成的证据','实测截词')).error.code,'hard')
  assert.equal(inspect(message,['E01','E04','E06']).error.code,'unknown_shot')
  assert.equal(check(note(message,['E01','E03','E06']),{...s,ids:scope.ids}).error.code,'unknown_shot')
})

const block={scene_block_id:'E004',visible_ids:['C1','C2'],voice_only_ids:['C1'],action_and_dialogue:[]}
const script={scene_blocks:[block,{...block,scene_block_id:'E005'}]}
const row={issue_id:'R002',original_content:fields,evidence:'画内与画外',location:'E004（镜头4）',severity:'C'}
const msg='R002：需确认声画是否可以共存'
const answer={decision:'route',issues:[msg],patches:[],tickets:[{owner:'02',code:'source_conflict',message:msg,shot_ids:['E004']}]}
test('structured editorial evidence pins the scene, keys, IDs and order, and rejects unsupported citations',()=>{
  assert.deepEqual(resolveCitations(row,script),[{scene:'E004',quote:fields}])
  for(const text of [fields.replace('C2','C3'),fields.replace('"C1","C2"','"C2","C1"'),fields+','+fields,
    fields+',"severity":"A"',fields.replace('visible_ids','unknown'),fields.replace('C2','...'),'{}']){
    assert.equal(resolveCitations({...row,original_content:text},script),null)
  }
  for(const location of ['E003','E004 E005','未定位'])assert.equal(resolveCitations({...row,location},script),null)
  assert.equal(localFinding(doctorProjection({issues:[row,row]},script).draft,answer),undefined)
  assert.equal(localFinding(doctorProjection({issues:[row]},script).draft,{...answer,tickets:[{...answer.tickets[0],shot_ids:['E005']}]}),undefined)
})
test('editor can repair an R issue locally with a fresh review and immutable verdict',async()=>{
  const labels=[]
  const bridge={stageReview:true,completeJson:async r=>{
    labels.push(r.label)
    const p=JSON.parse(r.prompt)
    if(labels.length===1)return answer
    if(labels.length===2){
      assert.equal(p.issue_id,'R002')
      assert.match(p.field_definitions,/画外音声源/u)
      assert.deepEqual(p.scene_context.map(c=>c.scene),['E004'])
      assert.equal(p.citations[0].quote,fields)
      return {issue_id:p.issue_id,problem:'确认声画对应',suggestion:'查明原镜',revised_content:'保留背影与原声'}
    }
    assert.equal(p.draft.issues[0].problem,'确认声画对应')
    return {decision:'pass',issues:[],patches:[]}
  }}
  const result=await reviewCrewBatch({bridge,selection,role:ROLES[1],draft:{issues:[row],overall_score:83},script,autoDraft:true})
  assert.equal(labels.length,3)
  assert.equal(result.report.rewritten_finding,'R002')
  assert.equal(result.draft.issues[0].original_content_raw,fields)
  assert.equal(result.draft.issues[0].severity,'C')
  assert.equal(result.draft.overall_score,83)
})
test('speaker comparison prose is not attribution, but a substituted speaker is still rejected',()=>{
  const src={dialogues:[{id:'D1',speaker:'小林',text:'到家了。'},{id:'D2',speaker:'小夏',text:'请进。'}]}
  const check=(prefix,speaker='小林')=>auditDelivery(src,[{id:'c',dialogueIds:['D1'],dialogue:'到家了。',durationSec:6,
    prompt:prefix+'：“到家了。”',speaker}]).issues.some(i=>i.code==='speaker_changed')
  assert.equal(check('小林画内发声。与小夏的清亮长句区分，音量适中'),false)
  assert.equal(check('小夏画内发声'),true)
  assert.equal(check('小林说','小夏'),true)
})
test('director review avoids unrelated indexed arcs without changing production inputs',()=>{
  const relations=['E001换位','E002回家','E001至E003转折','未编号'].map(change_trigger=>({
    source_character:'A',target_character:'B',change_trigger,actual_relation:'亲属'}))
  const project={auto_draft:true,crew_batch:{shot_ids:['V1']}}
  const ctx={shots:[{shot_id:'V1',event_ids:['E002']}],characters:[{character_id:'A'},{character_id:'B'}]}
  const opts={project,outputs:{'03':{version:1,data:{relations}}},context:{context:ctx,integrity:{status:'ok'}}}
  assert.match(buildCrewPrompt(ROLES[3],opts),/E001换位/u)
  const p=buildCrewPrompt(ROLES[3],{...opts,review:true})
  assert.doesNotMatch(p,/E001换位/u)
  for(const r of relations.slice(1))assert.ok(p.includes(r.change_trigger))
  ctx.shots[0].dialogue_character_id='A'
  assert.match(buildCrewPrompt(ROLES[3],{...opts,review:true}),/E001换位/u)
})
