import assert from 'node:assert/strict'
import test from 'node:test'
import {parseSource} from '../src/production/source.mjs'
import {buildMaster,planClips} from '../src/production/planner.mjs'

const brief=[
  '一、创作心法','1. 用台词承载情感：“这不是对白。”','示范（只供分析）：“不要朗读。”',
  '角色资产','【角色1：女儿（灰短发·蓝棉袄）】','灰发。','【角色2：母亲】','银发。',
  '【场景A：院门外】','大雪。','【场景B：堂屋】','屋内。','【道具1：铜铃】','旧铜铃。',
  '分镜脚本','原片全长 1分46秒，单镜约5～8秒。',
  '镜头 01：报到（00:00 - 00:04）','参考资产：[角色1]+[场景A]+[道具1]','景别与运镜：侧面中景。',
  '【人物对话】：','女儿（小声）：“有人吗？”','【人物表情与微动作】：','右手敲门，左手持铜铃。',
  '【视频提示词】：','女儿敲门。她说：“重复引语。”',
  '镜头 02：开门（00:04 - 00:08）','参考资产：[角色2]+[场景A]','景别与运镜：门内向外。',
  '【人物对话】：（无台词，仅有木门“吱呀”声）','【人物表情与微动作】：','母亲从门缝探头。',
  '镜头 03：入内（00:08 - 00:14）','参考资产：[角色1、2]+[场景A]+[场景B]',
  '运镜：先门外双人中景，随后切至屋内侧拍。','对白：母亲：“快进来。”','动作：门外两人相迎；进屋后一同坐下。',
  '镜头 04：听雨（00:14 - 00:20）','参考资产：[角色1]+[场景B]','【人物对话】女儿（画外音）：“雨停了吗？”','动作：母亲抬眼看窗。',
  '镜头 05：告辞（00:20 - 00:24）','【人物对白】：','女儿：“我要回去了。”','母亲：“今天不必再赶路，吃完晚饭再走。”','【人物动作】：女儿撑桌。母亲伸手拦住。',
  '四、实操防错','2. 镜头 09（喝水）避免穿模。','镜头 14 & 16 不需要再生成。','建议：“不要引用。”',
]

test('shot-first script promotes only embedded dialogue, preserving action, camera and original source links',()=>{
  const source=parseSource(brief.join('\r\n'))
  assert.deepEqual([source.type,source.targetSec,source.shots.length,source.events.length],['composite',106,5,5])
  assert.deepEqual(source.characters.map(c=>c.name),['女儿','母亲'])
  assert.equal(source.scenes.length,2)
  assert.equal(source.props.length,1)
  assert.deepEqual(source.dialogues.map(d=>d.text),['有人吗？','快进来。','雨停了吗？','我要回去了。','今天不必再赶路，吃完晚饭再走。'])
  assert.deepEqual(source.dialogues.map(d=>d.shotId),['S001','S003','S004','S005','S005'])
  for(const d of source.dialogues) assert.ok(brief[d.line-1].includes(d.text))
  const [a,b]=source.shots
  assert.equal(a.action,'右手敲门，左手持铜铃。')
  assert.equal(a.camera,'侧面中景。')
  assert.deepEqual(a.refs,['C001','L001','P001'])
  assert.equal(b.sfx,'木门吱呀声')
  assert.match(a.prompt,/重复引语/)
  const master=buildMaster(source)
  const {clips,totalSec}=planClips(source,master,{vendor:'seedance25@vercel-gateway'})
  const get=id=>clips.filter(c=>c.sourceShotId===id)
  assert.deepEqual(get('S001').map(c=>c.action),['右手敲门，左手持铜铃'])
  assert.match(get('S002')[0].action,/门缝探头/)
  assert.equal(get('S002')[0].mode,'none')
  assert.deepEqual(get('S003').map(c=>c.refs),[['C001','C002','L001'],['C001','C002','L002']])
  assert.deepEqual(get('S003').map(c=>c.camera),['门外双人中景','屋内侧拍'])
  assert.deepEqual(get('S003').map(c=>c.dialogue),['快进来。',''])
  assert.equal(get('S004')[0].mode,'voice_over')
  assert.match(get('S004')[0].action,/抬眼看窗/)
  assert.deepEqual(get('S005').map(c=>[c.speaker,c.action]),[['女儿','女儿撑桌'],['母亲','母亲伸手拦住']])
  assert.ok(totalSec>0)
})

test('duration budget is soft, explicit caps split only that turn, never cross the original shot',()=>{
  const source=parseSource(brief.join('\n')),master=buildMaster(source)
  const slow=planClips(source,master,{durationBudget:'8-10s+'})
  assert.ok(slow.clips.every(c=>c.durationSec>=8))
  const quick=planClips(source,master,{durationBudget:'2-3s'})
  assert.ok(quick.clips.some(c=>c.durationSec>3))
  const hard=planClips(source,master,{durationBudget:'8-10s+',maxSec:5})
  assert.ok(hard.clips.every(c=>c.durationSec<=5))
  assert.ok(hard.clips.length>quick.clips.length)
  for(const d of source.dialogues) {
    const assigned=hard.clips.filter(c=>c.dialogueIds.includes(d.id))
    assert.equal(assigned.map(c=>c.dialogue).join(''),d.text)
    assert.ok(assigned.every(c=>c.sourceShotId===d.shotId && c.speaker===d.speaker && c.mode===d.mode))
  }
})

test('a complete standalone screenplay is not duplicated by quoted reference shots',()=>{
  const source=parseSource(['剧本正文','甲：“原始发言。”','参考分镜','镜头01：室内','人物对话：甲：“参考而已。”','动作：甲挥手。'].join('\n'))
  assert.deepEqual(source.dialogues.map(d=>d.text),['原始发言。'])
  assert.equal(source.events.length,1)
})

test('exported prompt-pack dialogue metadata is not a second screenplay',()=>{
  const source=parseSource(['# 文件','标题示例：“文本”','### 镜头 1｜到站','- 对白：阿青：“到了。”','**投喂正文**','```text','overall_soundscape: 阿青：“到了。”','```'].join('\n'))
  assert.equal(source.type,'prompts')
  assert.equal(source.dialogues.length,0)
  assert.equal(source.events.length,0)
})
