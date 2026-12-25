import test from 'node:test'
import assert from 'node:assert/strict'
import {precheckDelivery} from '../src/production/delivery-precheck.mjs'
import {parsePack,auditDelivery} from '../src/production/audit.mjs'
import {unitFindings} from '../src/production/unit-audit.mjs'

const fence='\x60\x60\x60'
const block=(title,body,mapping='')=>['#### '+title,mapping,fence+'text',body,fence].join('\n')
const first=block('U1 · 开门 \x60[4s]\x60 [00:00–00:04]','[00:00-00:04] 推门。','映射原镜：S01–S02, S04–S05')
const next=block('U2 · 入座 [5s] [00:05.50–00:10.50]','[00:00-00:05] 入座。','映射原镜：S06')
const post=['### 7.2 post_masks 后期遮罩与独立插入表',
  '| UI / 遮罩 ID | 性质 | 关联源镜/单元 | 镜内 | 成片入出 | 区域 | 合成 |',
  '| --- | --- | --- | --- | --- | --- | --- |',
  '| UI_1a | 独立插入 | S03（插于 U1 后） | 0.00–1.50s | 00:04–00:05.50 | 全屏 | 字卡 |',
  '| UI_2 | 透明叠层 | S06（叠于 U2 内） | 1.00–3.00s | 00:06.50–00:08.50 | 中间 | 标题 |',
  '| UI_3 | 独立片尾 | S07 | 0.00–2.00s | 00:10.50–00:12.50 | 全屏 | 黑场 |'].join('\n')
const source=[first,next,post].join('\n')
test('account for decimal inserts once and keep overlays on the local clock',()=>{
  const clips=parsePack(source),result=precheckDelivery(source)
  assert.ok(result.ok,JSON.stringify(result))
  assert.deepEqual(result.coverage,{units:2,pickups:0,overlays:1,inserts:2})
  assert.deepEqual(clips.map(x=>x.durationSec),[4,5])
  assert.deepEqual(clips[0].sourceShots,[1,2,4,5])
  const report=auditDelivery({},clips)
  assert.equal(report.totalSec,12.5)
  assert.equal(report.generationSec,9)
  assert.ok(!report.issues.some(i=>i.code==='timeline_gap'))
})
test('reject missing, overlapping, reversed, out of range and misassigned editorial inserts or layers',()=>{
  for(const [pattern,bad] of [[post,''],['00:06.50–00:08.50','09:06.50–09:08.50'],['00:04–00:05.50','00:03–00:04.50'],
    ['1.00–3.00s','3.00–1.00s'],['1.00–3.00s','1.00–8.00s'],['叠于 U2','叠于 U8'],['UI_3','UI_2'],['00:12.50','00:61.00']]){
    assert.equal(precheckDelivery(source.replace(pattern,bad)).ok,false,bad)
  }
})
test('all mapped spans count and a bracketed duration must still agree with the actual phase end',()=>{
  assert.ok(unitFindings(source.replace('S06\n'+fence,'S05\n'+fence)).some(f=>f.category==='unit_overlap'))
  assert.ok(!precheckDelivery(source.replace('[4s]','[3s]')).ok)
  assert.ok(!precheckDelivery(source.replace('S04–S05','S04–S999999')).ok)
})
test('attribute narrative speaker only from cast, keep numbers, quotes and other speakers distinct',()=>{
  const script='* **林岚**：“灯亮了，3.25。” LOCKED\n* 赵明：“等一下。”\n'
  const clip=block('U1 8s','[00:00-00:08] 画左赵明、画中林岚拿起钢笔，微笑说：“灯亮了，3.25。”')
  assert.ok(precheckDelivery(script+clip).ok)
  for(const bad of [clip.replace('林岚','赵明'),clip.replace('3.25','325'),clip.replace('林岚拿起钢笔，微笑说','赵明问林岚')])
    assert.ok(!precheckDelivery(script+bad).ok)
})
test('a pickup has separate timing and binding checks and cannot stand in for missing main dialogue',()=>{
  const pickup=block('应急单镜 A · S01 特写（4s）','绑定图 @PROP_01_笔\n[00:00-00:04] @PROP_01_笔 放下。林岚：“走吧。”')
  const text=first+'\n'+pickup
  assert.equal(parsePack(text).length,1)
  assert.equal(precheckDelivery(text).coverage.pickups,1)
  assert.ok(precheckDelivery(text).ok)
  assert.ok(!precheckDelivery(text.replace('笔 放下','尺 放下')).ok)
  assert.ok(!precheckDelivery(text.replace('（4s）','（3s）')).ok)
  assert.ok(!precheckDelivery('* 林岚：“走吧。” LOCKED\n'+text).ok)
})
test('known alias plus action gets a spacing review, unknown names or quoted-only matches still fail',()=>{
  const a=block('U1 [4s]','绑定图 @CHAR_01_甲\n[00:00-00:04] @CHAR_01_甲拿起纸张。')
  assert.ok(precheckDelivery(a).ok)
  assert.ok(unitFindings(a).some(f=>f.category==='alias_spacing'))
  for(const bad of ['甲乙拿起','甲_改名拿起','乙拿起'])assert.ok(!precheckDelivery(a.replace('甲拿起',bad)).ok)
})
test('layout and edit mismatches are surfaced even when the main prompt is readable',()=>{
  const source=[first,'| S01 U1 | 00:00–00:02 | 近景 | 日光 | 无 |',fence+'json','{"points":{"A":[0,1]},"slots":[]}',fence].join('\n')
  assert.ok(unitFindings(source).some(f=>f.category==='unit_edit_mismatch'))
  assert.ok(unitFindings(source).some(f=>f.category==='layout_invalid'))
})
