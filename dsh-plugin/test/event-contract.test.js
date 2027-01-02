import test from 'node:test'
import assert from 'node:assert/strict'
import {auditEvents,validateEvents,inferEvents} from '../src/production/event-contract.mjs'
import {productionSnapshot,snapshotChanges} from '../src/production/production-evidence.mjs'
import {resolveProductionOptions} from '../src/production/defaults.mjs'
import {auditStages} from '../src/production/stage-proof.mjs'
import {readCoverage} from '../src/production/asset-readback.mjs'
import {precheckStoryBible} from '../src/production/story-precheck.mjs'
import {scriptEventIssues} from '../src/production/run-events.mjs'

const shot=(prompt,extra={})=>({id:'U01',durationSec:6,startSec:10,endSec:16,editRecord:{light:'L1',takes:[[0,6]]},metadata:'',prompt,...extra})
const sound={id:'ring',kind:'sound',anchors:[['门铃声','门铃响起']],reaction:['小夏回头']}
const move={id:'give',kind:'action',actor:['小夏','女孩'],object:['信封'],anchors:[['递给','交给']],after:['ring'],scene:['L1']}
const prompt='[0–2s] 门铃声响起，小夏回头。[2–6s] 小夏把信封交给父亲。'
const run=(prompt,opts={})=>auditEvents({events:[sound,move],clips:[shot(prompt)],...opts})
const codes=r=>r.issues.map(i=>i.code)
test('事件锚点允许同义动作，绑定同一主体、对象、时段和前置关系',()=>{
  assert.deepEqual(codes(run(prompt)),[])
  assert.deepEqual(codes(run(prompt.replace('小夏把信封交给父亲','女孩把信封递给父亲'))),[])
  for(const changed of ['父亲把信封交给小夏','小夏不把信封交给父亲','小夏站在父亲身后，父亲交给她信封','小夏递给父亲旧包。信封在桌上。'])
    assert.ok(codes(run(prompt.replace('小夏把信封交给父亲',changed))).includes('event_missing'),changed)
})
test('片名、说明、未发生、说出声响、听觉反应、后期片名卡不能代替声源',()=>{
  for(const s of ['《门铃声》','字幕：门铃声','审片：门铃声','无门铃声','仅听见门铃声','「门铃声」','禁止响起门铃声','门铃声未响']){
    const r=run(prompt.replace('门铃声响起',s))
    assert.ok(codes(r).includes('event_missing'),s)
  }
  assert.ok(codes(run('',{clips:[shot(prompt,{postOnly:true})]})).includes('event_missing'))
})
test('剧本编号无法替代真实动作，错场、反序及未剪入均被拦截',()=>{
  assert.ok(codes(run(prompt,{links:[{event_id:'give',source_ids:['E2']}]})).includes('event_missing'))
  assert.ok(codes(run(prompt,{clips:[shot(prompt,{editRecord:{light:'L2'}})]})).includes('event_missing'))
  assert.ok(codes(run('[0–2s] 小夏把信封交给父亲。[2–6s] 门铃声响起，小夏回头。')).includes('event_order'))
  const trimmed=shot(prompt,{endSec:14,editSec:4,editRecord:{takes:[[2,6]],light:'L1'}})
  assert.ok(codes(run('',{clips:[trimmed]})).includes('event_missing'))
  const reordered=shot(prompt,{editRecord:{takes:[[2,6],[0,2]],light:'L1'}})
  assert.ok(codes(run('',{clips:[reordered]})).includes('event_order'))
})
test('画外声入点对照成片绝对时间、表演窗及原始素材时钟',()=>{
  const r=run('[0–2s] 小夏回头。[2–6s] 小夏把信封交给父亲。\n声音设计：第4秒起门铃声响起。',{post:'00:11 门铃声响起。'})
  assert.ok(codes(r).includes('event_sound_cut'))
  assert.ok(codes(r).includes('event_response_time'))
  assert.equal(r.rows[0].hits[0].at,14)
})
test('明确后配有净窗才能代替现场声，同一声响禁止双轨重复触发',()=>{
  const events=[{...sound,route:'post'}],post='00:10–00:11 后配音效 门铃声响起。'
  const silent=prompt.replace('门铃声响起，','')
  assert.deepEqual(codes(run(silent,{events,post})),[])
  assert.ok(codes(run(prompt,{events,post})).includes('event_route'))
  assert.ok(codes(run(silent,{events,post:'00:10 后配音效 门铃声响起。'})).includes('event_missing'))
})
test('无任务的旧稿从上游独立回查声响和唯一物品，旁注不能自证',()=>{
  const script='[音效/SFX] 一声婴儿啼哭。司机从包里抽出唯一一条旧毛巾，裹好孩子。'
  const r=auditEvents({script,clips:[shot('画面切到母亲。\n声音设计：无啼哭。')]})
  assert.equal(r.scope,'internal')
  assert.deepEqual(codes(r),['event_missing','event_missing'])
  assert.equal(inferEvents('[音效/SFX] 一声玻璃碎裂声。').length,1)
  assert.equal(auditEvents({clips:[shot('风景')]}).scope,'unverified')
})
test('任务证据与自动续跑绑定，错序、重复、空锚点、私加字段均拒绝',()=>{
  for(const events of [[],[move,sound],[sound,sound],[{...sound,anchors:[[]]}],[{...sound,x:true}],[{...sound,window:[2,2]}]])
    assert.throws(()=>validateEvents(events))
  const options=resolveProductionOptions({options:{events:[sound,move]}})
  const s={options,text:'稿件',snapshot:productionSnapshot('稿件',options,{})}
  options.events[0].id='changed'
  assert.equal(s.snapshot.settings.events[0].id,'ring')
  assert.ok(snapshotChanges(s).includes('events'))
  assert.ok(scriptEventIssues({...s,storyFlow:{script:{body:'门铃声响起。'}}}).some(v=>v.includes('give')))
})
test('剪掉反应、错窗、否定、只保留原始 prompt 均不能通过',()=>{
  assert.ok(codes(run(prompt.replace('小夏回头','小夏沉默'))).includes('event_reaction'))
  assert.ok(codes(run(prompt,{events:[{...sound,window:[0,1]}]})).includes('event_window'))
  assert.ok(codes(run(prompt,{clips:[shot(prompt,{copy_prompt:'无门铃声'})]})).includes('event_missing'))
  assert.ok(codes(run(prompt,{events:[{...sound,exclude:['小夏回头']}]})).includes('event_missing'))
})
test('预算统计以基础卡为准，灯态不重复，辅助道具必须标注',()=>{
  const check=label=>auditStages({fields:{资产上限:'1/1/1',核心场景:'SC_01',核心道具:'PROP_01'},section:n=>n===7?
    ['### SC_01_DAWN｜院子','### SC_01_DUSK｜院子','### PROP_01｜钥匙','### PROP_02｜手机'+label]:[]},[])
  assert.deepEqual(check('').inventory.核心场景,['SCENE_01'])
  assert.ok(codes(check('')).includes('asset_cap'))
  assert.deepEqual(codes(check('（辅助道具）')),[])
})
test('资产回查说明可同行，反证优先',()=>{
  const r={}
  readCoverage(r,'- 资产回查：通过，缺失实体：无。所有图片已登记。')
  assert.equal(r.evidence,true)
  readCoverage(r,'- 资产回查：通过，缺失实体：无。仍缺人物。')
  assert.equal(r.negative,true)
})
test('五幕估时仅供排练，严格时长按明确要求启用',()=>{
  const bible={five_act_narrative:{acts:[1,2,3,4,5].map(act=>({act,body:'门开了。'}))}}
  assert.ok(precheckStoryBible(bible,{durationSec:100}).warnings.some(w=>w.rule==='WORD_COUNT'))
  assert.ok(precheckStoryBible(bible,{durationSec:100,strictDuration:true}).failures.some(w=>w.rule==='WORD_COUNT'))
})
import {readEventSheet} from '../src/production/event-sheet.mjs'
test('独立中文清单与程序接口共用校验，不能借漏字段、错别字或重复字段放宽约束',()=>{
 const sheet='# 剧情事件清单\n- ring｜声音｜门铃声、门铃响起｜反应＝小夏回头\n- give｜动作｜递给、交给｜主体＝小夏、女孩｜对象＝信封｜前置＝ring｜场景＝L1'
 assert.deepEqual(readEventSheet(sheet).events,[sound,move])
 assert.throws(()=>readEventSheet(sheet+'｜主体＝小夏'))
 assert.throws(()=>readEventSheet(sheet.replace('前置','前面')))
 assert.throws(()=>readEventSheet(sheet.replace('ring｜声音','ring｜其它')))
 const r=run(prompt,{script:'小夏把信封交给父亲。\n门铃响起。',board:'| U02 | 小夏把信封交给父亲。 |'})
 assert.ok(codes(r).includes('event_stage_order'))
 assert.ok(codes(r).includes('event_board'))
})
test('桌面输入与独立文件统一解析，拒绝相互覆盖的两份要求',()=>{
 const eventSheet='E1｜动作｜开门｜主体＝小夏'
 const opts=resolveProductionOptions({options:{eventSheet}})
 assert.deepEqual(opts.events,readEventSheet('# 剧情事件清单\n'+eventSheet).events)
 assert.equal(opts.eventSheet,undefined)
 assert.throws(()=>resolveProductionOptions({options:{eventSheet,events:[sound]}}))
 assert.throws(()=>resolveProductionOptions({options:{eventSheet:'E1｜动作｜'}}))
})
test('梗概不能改变五幕顺序，正文中的反序有独立证据',()=>{
 const events=[sound,move],story='门铃声响起，小夏回头。小夏把信封交给父亲。'
 const probe=body=>auditStages({fields:{},bible:{five_act_narrative:{act_1_setup:body}},
   section:n=>n===1?['一句话故事：小夏把信封交给父亲。门铃声响起。']:[]},
   [shot(prompt,{phases:[]})],{events})
 assert.ok(!codes(probe(story)).includes('event_stage_order'))
 assert.ok(codes(probe('小夏把信封交给父亲。门铃声响起，小夏回头。')).includes('event_stage_order'))
})
