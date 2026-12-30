import test from 'node:test'
import assert from 'node:assert/strict'
import {dialogueLines} from '../src/production/dialogue-lines.mjs'
import {parseSource} from '../src/production/source.mjs'
import {precheckScript} from '../src/production/script-precheck.mjs'

const read=text=>dialogueLines(text).map(t=>[t.line,t.speaker,t.text,!!t.voiceOver])
function checkBoth(lines,expected){
  const text=lines.join('\r\n')
  assert.deepEqual(read(text),expected)
  assert.deepEqual(parseSource(text).dialogues.map(t=>[t.line,t.speaker,t.text,t.mode==='voice_over']),expected)
}

test('scene ledgers separate speakers on the same line, ignoring blocking, captions and silence',()=>{
  checkBoth(['第一场 内 客厅','S01 灯亮。70岁父亲：“吃过了吗？”34岁儿子点头：“吃了。”',
    'S02 无对白。墙上贴着“平安”。','S03 楼梯间亮灯，34岁儿子画外音：“到家了。”父亲关灯。'],
    [[2,'70岁父亲','吃过了吗？',false],[2,'34岁儿子','吃了。',false],[4,'34岁儿子','到家了。',true]])
})

test('timed dialogue uses repeated names and passes speech into pre-check without inventing a speaker from direction',()=>{
  checkBoth(['1 0-8 陈老师望向门口，轻声说“来了。”他又往前走。','2 8–16 陈老师仍站着，轻声说“进屋吧。”'],
    [[1,'陈老师','来了。',false],[2,'陈老师','进屋吧。',false]])
  const text='1 0-8 林秋说“等等。”\n2 8-16 老秦看向林秋，答“好。”\n3 16-24 老秦抬头，林秋问“在吗？”'
  assert.deepEqual(read(text),[[1,'林秋','等等。',false],[2,'老秦','好。',false],[3,'林秋','在吗？',false]])
  assert.ok(!precheckScript(text).failures.some(f=>f.rule==='DIALOGUE_UNREADABLE'))
  assert.deepEqual(read('1 0-8 轻声说“等等。”\n2 8-16 轻声说“好。”'),[])
})

test('bold names under scene headings carry direction and declared voice-only status across scenes',()=>{
  checkBoth(['# 《重逢》','**叔叔**，只出画外音。','## 第一场 内 作坊',
    '**叔叔（门外）**：好了吗？','货架旁有一张“请等候”的纸条。','**摄影师**：好了。','## 第二场 外 门口',
    '**小陈（远处）**：等等。','**叔叔（画内）**：是我。'],
    [[4,'叔叔','好了吗？',true],[6,'摄影师','好了。',false],[8,'小陈','等等。',false],[9,'叔叔','是我。',false]])
  const text=['## 场次剧本','**小陈**： “等等。”“好。”','**小陈**：再见。 \x60LOCKED #3\x60'].join('\n')
  assert.deepEqual(read(text),[[2,'小陈','等等。',false],[2,'小陈','好。',false],[3,'小陈','再见。',false]])
  assert.equal(dialogueLines(text).at(-1).locked,true)
})

test('storyboards, appendices and scene metadata cannot supply dialogue or speaker evidence',()=>{
  const ignored=['**时间**：下午。','**角色介绍**：小陈。','**动作**：他关上门。','**环境音**：铃声。','**字幕**：完。']
  const duplicate=['S01 34岁儿子：“副本。”','1 0-8 林秋说“副本。”','2 8-16 林秋说“副本。”','**林秋**：副本。']
  for(const title of ['## 分镜','### 导演分镜','分镜脚本','附录：对白复核','## 附录']){
    const text=['## 场次剧本','**小李**：原文。',...ignored,title,'---',...duplicate].join('\n')
    assert.deepEqual(read(text),[[2,'小李','原文。',false]],title)
  }
  assert.deepEqual(read(['# 分镜脚本',...duplicate].join('\n')),[])
  assert.deepEqual(read(['第一场','1 0-8 林秋说“名字只出现一次。”','2 8-16 灯灭。','## 附录',...duplicate].join('\n')),[])
})
