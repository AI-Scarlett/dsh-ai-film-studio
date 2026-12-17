import test from 'node:test'
import assert from 'node:assert/strict'
import {parseSource} from '../src/production/source.mjs'

test('mixed Chinese brief separates reference prose, spoken lines, silent events and linked assets',()=>{
  const rows=[
    '一、故事类型反推', '例子：“这不是台词。”', '总时长：约 2分11秒',
    '二、完整分场脚本', '片名参考：《海角》 / 《归航》', '第一幕：重逢（00:00 - 00:30）',
    '⚬ 场景：海边。', '⚬ 老人（低声问）：“你回来了？”', '⚬ 字幕：“五年后”。',
    '第二幕：告别（00:30 - 02:11）','画外音/阿兰（轻声）：“再见。”',
    '三、AI 创作素材','通用画风后缀：淡蓝胶片。','BGM：木吉他',
    '【角色1：老人（约65岁）】','白发。','【角色2：阿兰】','短发。',
    '【场景A：岸边】','礁石。','【道具1：船票】','红色。',
    '镜头 01：等候（对应第一幕 00:00-00:25）','参考资产：[角色1、2]+[场景A]+[道具1]','景别与运镜：中景',
    '视频提示词：','老人说：“不是新台词。”','💡 实操防错','制作笔记：“不进入正文。”',
  ]
  const src=parseSource(rows.join('\r\n'))
  assert.equal(src.type,'composite')
  assert.equal(src.targetSec,131)
  assert.equal(src.acts[1].endSec,131)
  assert.equal(src.title,'海角')
  assert.equal(src.issues.length,1)
  assert.match(src.issues[0].message,/备选片名/)
  assert.equal(src.toneStyle,'淡蓝胶片。')
  assert.equal(src.evidence.toneStyle.line,13)
  assert.equal(src.musicBrief,'木吉他')
  assert.deepEqual(src.dialogues.map(d=>[d.id,d.text,d.speaker,d.line,d.mode,d.characterId,d.act]),[
    ['D001','你回来了？','老人',8,'on_screen','C001',1],['D002','再见。','阿兰',11,'voice_over','C002',2],
  ])
  assert.equal(src.dialogues[0].direction,'低声问')
  assert.deepEqual(src.events.map(e=>e.dialogueIds),[[],['D001'],[],['D002']])
  for (const d of src.dialogues) assert.equal(src.events.find(e=>e.id===d.eventId).line,d.line)
  assert.deepEqual(src.events[3].dependsOn,['E003'])
  assert.equal(src.shots[0].endSec,25)
  assert.deepEqual(src.shots[0].refs,['C001','C002','L001','P001'])
  assert.equal(src.shots[0].text,'景别与运镜：中景\n老人说：“不是新台词。”')
  assert.equal(src.characters.length,2)
  assert.equal(src.characters[0].name,'老人')
  assert.equal(src.props[0].text,'红色。')
  assert.equal(src.sections.at(-1).endLine,rows.length)
})

test('plain script supports inline directions, punctuation, ambiguous takes and unnamed narration',()=>{
  const src=parseSource('《出发》\n△ 两人走进车站。\n阿明：（压低声音）别喊。\n旁白：雨落在窗上。\n小文（OS）：我明天（/后天）回来。\n阿明：别喊。')
  assert.equal(src.type,'screenplay')
  assert.equal(src.events.length,5)
  assert.equal(src.characters.length,2)
  assert.deepEqual(src.dialogues.map(x=>x.text),['别喊。','雨落在窗上。','我明天（/后天）回来。','别喊。'])
  assert.equal(src.dialogues[0].direction,'压低声音')
  assert.equal(src.dialogues[2].mode,'voice_over')
  assert.equal(src.issues[0].line,5)
  assert.equal(src.issues[0].severity,'error')
  assert.notEqual(src.dialogues[0].id,src.dialogues[3].id)
})

test('intake accepts partial evidence; does not fabricate events from prompt samples',()=>{
  assert.equal(parseSource('').type,'empty')
  assert.equal(parseSource('河上漂着一个信封。').type,'story')
  assert.equal(parseSource('人物小传\n阿青：修鞋匠。').characters[0].name,'阿青')
  const prompts=parseSource('subject_definitions: 人物\nsummary: 下雨了\noverall_soundscape: 他问：“走吗？”')
  assert.equal(prompts.type,'prompts')
  assert.equal(prompts.dialogues.length,0)
  const shots=parseSource('镜头01：特写\n参考素材：[道具2]\n女孩问：“什么？”')
  assert.equal(shots.type,'storyboard')
  assert.equal(shots.dialogues.length,0)
  assert.equal(shots.shots[0].startSec,null)
  assert.equal(shots.issues[0].line,2)
})

test('permissions are explicit, immutable and cannot bypass active locks',()=>{
  const options=Object.freeze({mode:'timed',locks:Object.freeze({dialogue:true,camera:true}),allowTrim:true})
  const source=parseSource('阿青：走。',options)
  assert.equal(source.intent.mode,'strict_time')
  assert.equal(source.intent.allowTrim,false)
  assert.equal(source.intent.locks.camera,true)
  assert.equal(parseSource('阿青：走。',{intent:{mode:'director'}}).intent.allowTrim,false)
  assert.equal(parseSource('阿青：走。',{mode:'free'}).intent.allowNewEvents,true)
  assert.equal(parseSource('阿青：走。').intent.locks.dialogue,true)
  assert.deepEqual(source,parseSource('阿青：走。',options))
})
