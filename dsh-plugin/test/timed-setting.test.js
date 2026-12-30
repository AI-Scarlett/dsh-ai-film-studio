import test from 'node:test'
import assert from 'node:assert/strict'
import {parseSource} from '../src/production/source.mjs'
import {dialogueLines} from '../src/production/dialogue-lines.mjs'

function verify(lines,expected){
  const text=lines.join('\r\n')
  const doc=parseSource(text)
  assert.deepEqual(doc.dialogues.map(t=>[t.speaker,t.line,t.text,t.mode]),expected)
  assert.deepEqual(dialogueLines(text).map(t=>[t.speaker,t.line,t.text,t.voiceOver?'voice_over':'on_screen']),expected)
  return doc
}
test('silent numbered windows do not need a dialogue to open the script',()=>{
  const d=verify(['# 《灯》','16:9。旧墙上的灯。','1 0-4 灯亮。','2 4-9 灯灭。','无字幕。'],[])
  assert.deepEqual(d.events.map(e=>[e.line,e.startSec,e.endSec,e.action]),[[3,0,4,'灯亮。'],[4,4,9,'灯灭。']])
  assert.deepEqual(d.continuityNotes,['无字幕'])
  assert.equal(parseSource('附录\n1 0-4 灯亮。\n2 4-9 灯灭。').events.length,0)
})
test('setting corroboration permits changing speakers and restarts after a full stop',()=>{
  verify(['16:9。吴老师和阿松站在门前。','1 0-8 吴老师摸着门框，笑着说“很久了。”','2 8-16 吴老师摇头。阿松蹲下说“我来。”'],
    [['吴老师',2,'很久了。','on_screen'],['阿松',3,'我来。','on_screen']])
  verify(['9：16，穿红衣的小芬站在父亲身旁。','1 0-8 小芬轻轻叫了一声“爸。”','2 8-16 父亲眼里含泪，轻声说“好。”'],
    [['小芬',2,'爸。','on_screen'],['父亲',3,'好。','on_screen']])
})
test('specific voice cues override the visible actor without reading signs or guessing a name',()=>{
  verify(['16:9。阿川在门前。','1 0-8 阿川看向窗外。女儿的声音从画外传来“要回来吗？”','2 8-16 阿川点头。女儿的画外音又说“等你。”'],
   [['女儿',2,'要回来吗？','voice_over'],['女儿',3,'等你。','voice_over']])
  verify(['16:9。小梅站在路口。','1 0-8 小梅走开。轻声说“再见。”','2 8-16 路牌上写着“江南”。'],[])
})
