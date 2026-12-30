import test from 'node:test'
import assert from 'node:assert/strict'
import {dialogueLines} from '../src/production/dialogue-lines.mjs'
import {parseSource} from '../src/production/source.mjs'

const rows=text=>dialogueLines(text).map(d=>[d.line,d.speaker,d.text,!!d.voiceOver])

test('OII 行内对白保留角色、原行号和画外音，字幕与环境音不发声',()=>{
  const script=[
    '模块四：全片逐镜头精细脚本',
    '镜头 01',
    '⚬ 时间：时长 4.0s｜开始 00:00:00.000｜结束 00:00:04.000',
    '⚬ 画面描述：老齐在柜台前招手。',
    '⚬ 角色：老齐（主位）',
    '  ⚬ 台词对白：老齐（画外音衔接）：“要买点什么？”',
    '⚬ 音乐与音效：小铃铛“叮”地响了一声。',
    '镜头 02',
    '⚬ 时间：时长 4.0s｜开始 00:00:04.000｜结束 00:00:08.000',
    '⚬ 画面描述：门口贴着“营业中”的纸条。',
    '⚬ 台词对白：无（字幕提示：“店铺开门了”）'
  ].join('\r\n')
  const expected=[[6,'老齐','要买点什么？',true]]
  assert.deepEqual(rows(script),expected)
  assert.deepEqual(parseSource(script).dialogues.map(d=>[d.line,d.speaker,d.text,d.mode==='voice_over']),expected)
})

test('同一行中的不同说话人、相连引语与角色后缀各自归属',()=>{
  const script=[
    '⚬ 台词对白：小李：“可以吗？” / 摄影师（低声）：“可以。”',
    '* **台词对白**：催费画外音：“到期了。” 老齐：“好。”“明白了。”',
  ]
  assert.deepEqual(rows(script[0]),[[1,'小李','可以吗？',false],[1,'摄影师','可以。',false]])
  assert.deepEqual(rows('⚬ 台词对白：小李：“好。”“明白了。”'),[[1,'小李','好。',false],[1,'小李','明白了。',false]])
  assert.deepEqual(rows('* **台词对白**：催费画外音：“到期了。” 老齐：“好。”'),[[1,'催费','到期了。',true],[1,'老齐','好。',false]])
  assert.deepEqual(rows(script[1]),[]) // an unlabelled tail following mixed speakers is ambiguous
  assert.deepEqual(rows('【人物对话】：85岁女儿（轻声）：「来啦。」'),[[1,'85岁女儿','来啦。',false]])
})

test('同镜角色栏给出声源，有明确画内说明时优先，下一镜不得继承',()=>{
  const doc=['* **角色**：店主（手部/画外音）、邻居（手部入镜）','* **台词对白**：店主：“谁？”；邻居：“我。”',
    '镜头 02','台词对白：店主：“请进。”','⚬ 角色：店主（画外音）','⚬ 台词对白：店主（同步口型）：“早。”'].join('\n')
  assert.deepEqual(rows(doc),[[2,'店主','谁？',true],[2,'邻居','我。',false],[4,'店主','请进。',false],[6,'店主','早。',false]])
})

test('旧稿的角色圆点和前置画外音保留姓名，逐镜稿前的评论不算台词',()=>{
  assert.deepEqual(rows('⚬ 阿芳（大声）：“站住。”\n⚬ 画外音/阿姨惊呼（急）：“当心！”'),
    [[1,'阿芳','站住。',false],[2,'阿姨','当心！',true]])
  const text=['模块一：影片分析','⚬ 观众评论：“太像了。”','模块四：全片逐镜头精细脚本','⚬ 旁白/阿芳：“回家。”']
  assert.deepEqual(rows(text.join('\n')),[[4,'阿芳','回家。',true]])
})

test('动作、字幕、音效、分镜分析和附录中的引语不能算作正片',()=>{
  const excluded=['⚬ 台词对白：无（字幕提示：“回来”）','台词对白：字幕：“关门了”','台词对白：音效：“吱呀”',
    '人物表情与微动作：“关门”写在纸上。','* **镜头叙事功能**："回家"对应人物动机。','声音：“铃声”',
    '动作：“快走”写在门上。','音效：“咔嚓”','[音效/SFX] “叮”']
  for(const row of excluded)assert.deepEqual(rows(row),[],row)
  for(const title of ['# 附录','## 附录','附录：复刻示例','模块五：附录']){
    assert.deepEqual(rows(['台词对白：小齐：“正片。”',title,'⚬ 台词对白：小齐：“副本。”'].join('\n')),[[1,'小齐','正片。',false]])
  }
})
