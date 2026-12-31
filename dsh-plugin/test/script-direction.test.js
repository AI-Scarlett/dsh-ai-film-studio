import test from 'node:test'
import assert from 'node:assert/strict'
import {speech,parseSource} from '../src/production/source.mjs'
import {dialogueLines,speechLength} from '../src/production/dialogue-lines.mjs'

test('标记前后及角色两侧的表演括注不计入原句或发言字数',()=>{
  const expected=speech('阿明：（轻声）别喊。')
  for(const row of ['[对白]阿明：（轻声）别喊。','阿明（轻声）：[对白]别喊。','阿明：[对白]（轻声）“别喊。”',
    '[对白] 阿明 (轻声) : 「别喊。」','阿明：[对白](轻声)  "别喊。"','[对白]阿明（轻声）：『别喊。』']){
    assert.deepEqual(speech(row),expected,row)
    const script='第一场\n'+row
    const [line]=dialogueLines(script)
    assert.deepEqual(line,{line:2,locked:false,speaker:'阿明',text:'别喊。',direction:'轻声'},row)
    assert.equal(speechLength(line.text),2)
    const doc=parseSource(script)
    assert.equal(doc.dialogues[0].text,line.text)
    assert.equal(doc.dialogues[0].direction,line.direction)
    assert.equal(doc.events[0].text,row)
  }
})
test('合行发言逐人保留声源、两处表演备注和锁定标记，尾句独立',()=>{
  const script='第一场\n[对白]阿明（OS）：（轻声）『别喊。』 LOCKED 小雨：[对白]（急）“怎么了？”'
  const expected=[['阿明','别喊。','OS，轻声',true,true,2],['小雨','怎么了？','急',false,false,2]]
  const row=t=>[t.speaker,t.text,t.direction,!!t.voiceOver||t.mode==='voice_over',!!t.locked,t.line]
  assert.deepEqual(dialogueLines(script).map(row),expected)
  assert.deepEqual(parseSource(script).dialogues.map(row),expected)
})
test('引号内字面括号、原句中括号和无名画外音保持原意',()=>{
  for(const line of ['（暂定）是原名。','请记下（甲）字。']){
    assert.deepEqual(speech('阿明：[对白]“'+line+'”'),{speaker:'阿明',text:line,mode:'on_screen',direction:''})
  }
  assert.deepEqual(speech('[OS/画外音] （轻声）“凌晨两点：恢复供电。”'),{
    speaker:'画外音',text:'凌晨两点：恢复供电。',mode:'voice_over',direction:'轻声'})
  assert.equal(speech('[OS]“再来。”“好。”').text,'再来。好。')
  assert.equal(speech('[对白] （轻声）别喊。'),null)
})
