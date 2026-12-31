import assert from 'node:assert/strict'
import test from 'node:test'
import {parseSource,speech} from '../src/production/source.mjs'
import {dialogueLines} from '../src/production/dialogue-lines.mjs'

function check(script,expected){
  const doc=parseSource(script)
  assert.deepEqual(doc.dialogues.map(d=>[d.line,d.speaker,d.text,d.mode==='voice_over']),expected)
  assert.deepEqual(dialogueLines(script).map(d=>[d.line,d.speaker,d.text,!!d.voiceOver]),expected)
  return doc
}
const scene='第1场 出租屋 内 夜\n'
test('可见的屏幕文字保留在原动作行，不冒充说话人或新对白',()=>{
  const ui='屏幕显示：「年终总结：加班→辞职→换工作」；下方显示：「浏览 1xx」。'
  const doc=check(scene+ui+'\n周禾：「慢慢走。」',[[3,'周禾','慢慢走。',false]])
  assert.equal(speech(ui),null)
  assert.deepEqual(doc.characters.map(c=>c.name),['周禾'])
  assert.equal(doc.events[0].text,ui)
  assert.deepEqual(doc.events[0].dialogueIds,[])
})
test('同一行先后出现画外音、显示内容和现场发言，保留说话人、行号与屏显证据',()=>{
  const display='手机屏幕上显示：“提示；客服：「快走。」”'
  const doc=check(scene+'小宇（画外音）：「等等。」；'+display+'，周禾：「不急。」',[
    [2,'小宇','等等。',true],[2,'周禾','不急。',false]
  ])
  assert.equal(doc.events[0].action,display)
  assert.deepEqual(doc.events[0].dialogueIds,['D001','D002'])
})
test('发言里提到屏幕或引用界面内容，不能把发言删掉',()=>{
  const text='你看，屏幕显示：「明天再试」；这怎么办？'
  check(scene+'周禾：“'+text+'”\n手机（画外音）：「你好。」',[
    [2,'周禾',text,false],[3,'手机','你好。',true]
  ])
})
test('屏显内的说话人和发声标记只是文字，真正的锁定发言仍在',()=>{
  const doc=check(scene+'屏显：「周禾：[对白]别删。」；周禾：[对白]慢一点。 LOCKED',[[2,'周禾','慢一点。',false]])
  assert.ok(doc.dialogues[0].locked)
})
test('加粗姓名的未加引号发言与屏显相邻时保留原声及句末标点',()=>{
  check(scene+'**周禾**：别删！屏显：“今日”。\n**屏幕显示**：“明天”；**周禾**：明天再说。',[
    [2,'周禾','别删！',false],[3,'周禾','明天再说。',false]
  ])
  check(scene+'屏幕：[画外音]你好。',[[2,'屏幕','你好。',true]])
})
