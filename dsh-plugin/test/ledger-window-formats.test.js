import test from 'node:test'
import assert from 'node:assert/strict'
import {parseSource} from '../src/production/source.mjs'
import {dialogueLines,ledgerWindow} from '../src/production/dialogue-lines.mjs'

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
