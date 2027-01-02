import test from 'node:test'
import assert from 'node:assert/strict'
import {precheckDelivery as check} from '../src/production/delivery-precheck.mjs'
import {parsePack} from '../src/production/audit.mjs'
import {dialogueLines} from '../src/production/dialogue-lines.mjs'
import {detectDeterministicFindings as detect} from '../src/production-constraints.mjs'
import {validateStoryBible,inspectDialogueTurns} from '../src/story-development.mjs'
const fence='\x60\x60\x60'
const block=(title,text,metadata='')=>[title,metadata,fence+'text',text,fence].join('\n')
const one=text=>block('### 单元 U1（6 秒）',text)
const unit=one('[0-2s] 风停。\n[2-6s] 车停。')
const table=(head,body)=>['### post_masks',head,'|---|---|---|---|---|---|',body].join('\n')
const layer=table('| 任务 ID | 所属单元 | 镜内 | 成片入出点 | 目标与区域 | 叠加文本内容 |',
  '| PM_1 | U1 | 1.5s–4.0s | 00:01.5–00:04 | 手机屏幕 | 通知 |')
const combine=(...rows)=>rows.join('\n')

test('count only prompt units, accept backticks and ignore Markdown examples inside fences',()=>{
  const source=combine(fence+'text','### 单元 U9',fence,'#### \x60U1\x60（00:00–00:06）','- **S01｜0–6s｜远景**',unit)
  const r=check(source)
  assert.equal(r.ready,true,JSON.stringify(r))
  assert.equal(r.readback.phases,2)
  assert.equal(parsePack(source).length,1)
  assert.equal(check(source.replace('单元 U1','单元 \x60U1\x60')).count,1)
  assert.ok(!check(source.replace('单元 U1','单元 U2')).ok)
  assert.ok(!check(combine(unit,unit)).ok)
})
test('clock and decimal seconds phases reject gaps, overlaps, reversed ranges and partial reads',()=>{
  for(const format of ['[0-2.5s] 风停。[2.5s-6s] 车停。','[00:00–00:02] 风停。\n[2–6s] 车停。'])assert.ok(check(one(format)).ready)
  for(const format of ['[0-2s] 风停。[3-6s] 车停。','[0-3s] 风停。[2-6s] 车停。','[2–0s] 风停。','[0-6s] 风停。[6-5s] 车停。','[00:00-00:61] 雨停。','[0–5s] 风停。','无时窗']){
    assert.equal(check(one(format)).ok,false,format)
  }
})
test('stage checks isolate script voiceovers and locked turns from narration and QA',()=>{
  const words='春'.repeat(30)+'，风。'
  const text=combine(block('## 场次剧本','第1场 | 外\n小白：[对白] '+words+' \x60LOCKED\x60\n[OS/画外音] 小青（远处）：且慢。 LOCKED\n[音效/SFX] 门开。'),
    '- 核对 \x60[对白]\x60 的时窗。'+'说明'.repeat(50),'- 小白 [对白]（1.0s–4.0s）：「'+words+'」',
    one('[0-6s] 风停。'))
  const turns=dialogueLines(text)
  assert.deepEqual(turns.map(r=>[r.line,r.speaker,r.locked,!!r.voiceOver]),[[5,'小白',true,false],[6,'小青',true,true]])
  const lengths=detect({stage:'continuity',text}).filter(i=>i.category==='dialogue_length')
  assert.equal(lengths.length,1)
  assert.equal(lengths[0].severity,'review')
  assert.match(lengths[0].claim,/31 字/u)
  assert.ok(detect({stage:'screenplay',text:'甲：[对白] '+'话'.repeat(37)}).some(i=>i.category==='dialogue_length' && i.severity==='blocker'))
  assert.equal(inspectDialogueTurns([words+'……！？？']).hardTurns.length,0)
})
test('short aliases preserve scene variants while mismatched, absent and reordered references fail',()=>{
  const body='绑定图 @SC_01_DAY ｜ @CHAR_01\n[0-6s] @CHAR_01 在 @SC_01_DAY 看风景。'
  const overview='### 总览与 post_masks\n| 单元 | 成片入出点 | 时长 | 上传素材绑定顺序 |\n| U1 | 00:00–00:06 | 6s | @SC_01_DAY @CHAR_01 |'
  const source=combine(overview,layer,one(body),block('### 单元 U2｜夜景',body.replaceAll('DAY','NIGHT'),'- **时长**：6 秒（成片 00:06–00:12）'))
  const r=check(source)
  assert.ok(r.ok,JSON.stringify(r))
  assert.equal(r.status,'review_required')
  assert.equal(r.readback.bindings,4)
  for(const bad of [source.replace('在 @SC_01_DAY','在 @SC_02_DAY'),source.replace('@SC_01_DAY @CHAR_01','@CHAR_01 @SC_01_DAY'),source.replace('00:06–00:12','00:07–00:13'),source.replace('@CHAR_01 在','那人 在')])
    assert.ok(!check(bad).ok)
})
test('map by column names, validate local/program windows and report screen visibility',()=>{
  const a=table('| UI 编号 | 归属单元/镜号 | 成片入出点 | 镜内时间窗 | 目标区域 | 动作 | 叠加文案 |',
    '| UI_01 | U1 / S01 | 00:01–00:02 | 1–2s | 平板屏幕中央 | 跟踪 | 通知 |')
  const c=table('| 任务编号 | 目标画面 | 绑定资产 | 归一化区域 | 叠加动作 | 叠加文案 | 镜内 | 成片入出点 |',
    '| UI_02 | S01（U1） | 右上角 HUD | [0,0,1,1] | 静止 | 倒计时 00:10 → 00:00 | U1 0s–6s | 00:00–00:06 |')
  for(const t of [a,layer,c]){
    const r=check(combine(unit,t))
    assert.equal(r.coverage.overlays,1)
    assert.ok(r.ok && !r.ready)
  }
  assert.match(check(combine(unit,c)).warnings.join(''),/倒计时变化 10 秒/u)
  assert.match(check(combine(unit,layer)).warnings.join(''),/贴屏跨镜/u)
  for(const t of [a.replace('00:02','00:03'),c.replace('U1 0s','U2 0s'),layer.replace('1.5s','4.5s'),combine(layer,layer),'### post_masks\n| 无法解析 |'])
    assert.equal(check(combine(unit,t)).ok,false,t)
})
test('a timed track may cross an edit but may not exceed the unit or replace a locked speaker',()=>{
  const src=combine('小青：[OS/画外音] 请稍等。 LOCKED',
    block('### 单元 U1（6 秒）','[0-3s] 1s-5s 画外音：“请稍等。”\n[3-6s] 车停。','- 小青 [OS]（1s–5s）：「请稍等。」'))
  const r=check(src)
  assert.equal(r.ok,true,JSON.stringify(r))
  assert.equal(r.readback.voiceOver,1)
  assert.equal(r.readback.timedSpeech,1)
  assert.doesNotMatch(r.warnings.join(''),/跨切点/u)
  assert.match(check(src.replace('车停。','切到街边，车停。')).warnings.join(''),/跨切点/u)
  for(const bad of [src.replace('小青 [OS]','小白 [OS]'),src.replace('1s-5s','1s-8s'),src.replace('画外音：“请稍等','画外音：“别等'),src.replace('画外音：“','喊道：“')])
    assert.ok(!check(bad).ok)
})
test('a timed post recording stays pending until verified, missing locks block',()=>{
  const src=combine('甲：[OS/画外音] 明天见。 LOCKED',one('[0-6s] 弯腰（后期配原声）。'),'00:01–00:04 对齐甲原声')
  assert.equal(check(src).status,'review_required')
  assert.equal(check(src.replace('对齐甲原声','风景')).status,'blocked')
  assert.equal(check(src.replace('00:04','00:09')).status,'blocked')
})
test('story time readback accepts five ordered bodies, keeps missing production data visible',()=>{
  const bible={five_act_narrative:{acts:Array.from({length:5},()=>({body:'一只纸船顺水漂走。「再见。」'}))}}
  const r=validateStoryBible(bible)
  assert.ok(r.timing.totalSeconds>0)
  assert.equal(r.ok,false)
  assert.ok(r.errors.some(i=>i.field==='visual_events'))
})

test('a voiceover lock requires the original source and speaker',()=>{
  const src='林林：[OS] 先回去。 LOCKED\n'
  assert.ok(check(src+one('[0-6s] 林林：[OS]「先回去。」')).ok)
  assert.ok(!check(src+one('[0-6s] 林林：「先回去。」')).ok)
  assert.ok(!check(src+one('[0-6s] 阿山：[OS]「先回去。」')).ok)
})

test('story clock warns about remaining time without using the program clock as wall time',()=>{
  const clock=table('| UI 编号 | 归属单元 | 成片入出点 | 镜内时间窗 | 目标区域 | 动作 | 叠加文案 |',
    '| UI_01 | U1 | 00:01–00:05 | 1–5s | HUD | 淡入 | 剩余 12:00:00 |')
  const doc=combine(block('### 单元 U1（6 秒 夜 23:00）','[0-6s] 点亮屏幕。'),block('### 单元 U2（6 秒 清晨 07:00）','[0-6s] 设备完全关机。'),clock)
  assert.match(check(doc).warnings.join(''),/8 小时 0 分/u)
  assert.ok(check(doc.replace('12:00:00','08:00:00')).ready)
})
