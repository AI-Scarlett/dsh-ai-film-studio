import test from 'node:test'
import assert from 'node:assert/strict'
import {parseSource} from '../src/production/source.mjs'
import {dialogueLines,ledgerWindow} from '../src/production/dialogue-lines.mjs'

test('幕、镜头、目标时长和编号时窗保留毫秒，镜号后的冒号不属于时码',()=>{
  const text=['成片时长：00:01:02.125','第一幕 00:00.000–01:02.125',
    '镜头1：00:00–00:08.500','镜头 2（00：08.5至00：01：02.125）'].join('\r\n')
  const d=parseSource(text)
  assert.equal(d.targetSec,62.125)
  assert.deepEqual(d.acts.map(a=>[a.startSec,a.endSec]),[[0,62.125]])
  assert.deepEqual(d.shots.map(s=>[s.line,s.startSec,s.endSec]),[[3,0,8.5],[4,8.5,62.125]])
  assert.deepEqual(ledgerWindow('2 00:00:08.5–00:01:02.125 夜幕降临。'),{index:2,startSec:8.5,endSec:62.125})
  assert.equal(d.issues.some(i=>i.code==='source_timecode'),false)
})

test('无效时码不能截取局部数字，也不能静默退回无时窗',()=>{
  const text=['目标时长：00:62.5','第一幕 00:00–00:65',
    '镜头1（00:00–00:08.1234）','镜头2（00:61:02.123–01:10:02.800）'].join('\n')
  const d=parseSource(text)
  assert.equal(d.targetSec,null)
  assert.ok([...d.acts,...d.shots].every(s=>s.startSec===null && s.endSec===null))
  assert.deepEqual(d.issues.filter(i=>i.code==='source_timecode').map(i=>i.line),[1,2,3,4])
})

test('编号表某一行时窗损坏或缺失时，定位原行并保留完整的相邻时窗和动作',()=>{
  const header='16:9。室内，灯光微弱。'
  const errors=doc=>doc.issues.filter(i=>i.code==='source_timecode' && i.severity==='error').map(i=>i.line)
  for(const bad of ['2 00:04–00:65 灯闪。','2 00:04– 灯闪。','2 4.5-4 灯闪。','2 灯闪。']){
    const d=parseSource([header,'1 0-4 灯亮。','',bad,'3 6-8 灯灭。','无字幕。'].join('\r\n'))
    assert.deepEqual(errors(d),[4],bad)
    assert.equal(d.events[1].text,bad)
    assert.deepEqual(d.events.map(e=>[e.startSec,e.endSec]),[[0,4],[undefined,undefined],[6,8]])
  }
  assert.deepEqual(errors(parseSource([header,'1 00:00–00:66 灯亮。','2 6-8 灯灭。'].join('\n'))),[2])
  assert.deepEqual(errors(parseSource([header,'1 0-4 灯亮。','2 4–00:65 灯灭。'].join('\n'))),[3])
  assert.deepEqual(errors(parseSource([header,'1 灯亮。','2 4–8 灯灭。'].join('\n'))),[2])
  assert.deepEqual(errors(parseSource([header,'1 0-4 灯亮。','2 灯灭。'].join('\n'))),[3])
  assert.deepEqual(errors(parseSource([header,'1 0-00:65 灯亮。'].join('\n'))),[2])
})

test('报价、叙述中的钟点和附录示例不能触发编号时窗错误',()=>{
  for(const text of ['报价表\n1 0秒-8秒 两元','报价表\n1 00:04–00:65 两元',
    '她盯着钟上的 16:30，想起昨天打过的电话。','## 附录\n1 0-4 示意。\n2 4–00:65 示例。']){
    const d=parseSource(text)
    assert.equal(d.issues.some(i=>i.code==='source_timecode'),false,text)
    assert.ok(!d.events.some(e=>e.startSec!=null),text)
  }
  const d=parseSource('16:9。室内，灯光微弱。\n1 0-4 灯亮。\n## 附录\n2 4–00:65 示例。')
  assert.deepEqual(d.events.map(e=>[e.line,e.startSec,e.endSec]),[[2,0,4]])
  assert.equal(d.issues.some(i=>i.code==='source_timecode'),false)
})

test('单镜和多镜的编号时窗可用秒、s 和分秒，不把时码算作角色名',()=>{
  const setup='# 《信号》\n16:9。值班室，报务员袁芳剪齐刘海，坐在窗前。'
  for(const span of ['0-8','0秒–8秒','0.0 s — 8.0 s','00:00.0–00:08.0','00：00至00：08']){
    const one=setup+'\n1 '+span+' 袁芳摘下耳机，朝外挥手。袁芳说“到了！”'
    const d=parseSource(one)
    assert.deepEqual(d.events.map(e=>[e.line,e.startSec,e.endSec,e.action]),[[3,0,8,'袁芳摘下耳机，朝外挥手。袁芳说“到了！”']])
    assert.deepEqual(d.dialogues.map(t=>[t.speaker,t.text]),[['袁芳','到了！']])
    const both=one+'\n2 00:08.0–00:16.5 她合上门。\n无字幕。'
    assert.deepEqual(parseSource(both).events.map(e=>e.endSec),[8,16.5])
    assert.deepEqual(dialogueLines(both).map(t=>[t.speaker,t.text]),[['袁芳','到了！']])
  }
  assert.deepEqual(ledgerWindow('2 01:35.0–01:41.5 信号亮起'),{index:2,startSec:95,endSec:101.5})
  for(const input of ['2 01:65-02:03 错','1 0-00:63 错','1 0.5.6-3 错','8s-10s'])assert.equal(ledgerWindow(input),null)
  assert.equal(parseSource('报价表\n1 0秒-8秒 两元').events.length,0)
})
test('只在独立动作和设定同时有姓名时补入单次发言人，不能把副词当作角色',()=>{
  const wrap=t=>'16:9。冬冬缺一颗门牙，安静地站着。\n1 0–8 '+t
  assert.equal(parseSource(wrap('冬冬蹲下。冬冬说“没踩。”')).dialogues[0].speaker,'冬冬')
  for(const text of ['小王蹲下。小王说“他来了。”','安静地站着。轻声说“他来了。”','冬冬蹲下。“冬冬说得对。”'])
    assert.deepEqual(parseSource(wrap(text)).dialogues,[])
})
test('并行说话时仍须有独立的人名证据，动作副词不进入角色名',()=>{
 const wrap=row=>'16:9。梁叔与秀娟在凉亭。\n1 0-8 '+row+'“还没调准呢。”'
 for(const row of ['梁叔试拉一声。梁叔同时说','梁叔试拉一声。同时梁叔说','梁叔一边拧弦轴一边说','梁叔一边试拉，一边说']){
  const value=wrap(row)
  assert.deepEqual(parseSource(value).dialogues.map(d=>d.speaker),['梁叔'],row)
  assert.deepEqual(dialogueLines(value).map(d=>d.speaker),['梁叔'],row)
 }
 for(const row of ['抬头。同时说','两人一边试拉一边说','阿梅一边试拉一边说'])
  assert.deepEqual(parseSource(wrap(row)).dialogues,[],row)
})
