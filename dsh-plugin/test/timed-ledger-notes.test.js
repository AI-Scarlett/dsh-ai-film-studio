import test from 'node:test'
import assert from 'node:assert/strict'
import {parseSource} from '../src/production/source.mjs'
import {buildMaster,planClips} from '../src/production/planner.mjs'

const rows=['1 0-8 陈医生抬头，低声说“天亮了。”','2 8-16 陈医生看向屋外，轻声说“等会儿就好。”']
const note='两句均为陈医生画内独白。全程只有陈医生一人，不出现其他人，无字幕。'
const options={vendor:'veo31@gateway',modality:'multi_ref',targetSec:16,mode:'faithful',storyMode:'direct'}

test('timed ledger retains aspect, setting and voice evidence without scheduling the notes',()=>{
  const setting='清晨，诊室内。唯一人物是陈医生，白色外套。'
  const header='16:9。'+setting
  const doc=parseSource(['# 《清晨》',header,...rows,note].join('\n'),options)
  assert.equal(doc.aspectRatio,'16:9')
  assert.equal(doc.toneStyle,setting)
  assert.deepEqual(doc.evidence.toneStyle,{line:2,text:header})
  assert.equal(doc.voiceBrief,'两句均为陈医生画内独白')
  assert.deepEqual(doc.evidence.voiceBrief,{line:5,text:note})
  assert.deepEqual(doc.continuityNotes,['全程只有陈医生一人','不出现其他人','无字幕'])
  assert.deepEqual(doc.events.map(e=>[e.line,e.startSec,e.endSec]),[[3,0,8],[4,8,16]])
  assert.deepEqual(doc.dialogues.map(t=>[t.line,t.speaker,t.mode]),[[3,'陈医生','on_screen'],[4,'陈医生','on_screen']])
  const plan=planClips(doc,buildMaster(doc,options),options,true,5)
  assert.deepEqual(plan.issues,[])
  assert.deepEqual(plan.clips.map(c=>[c.startSec,c.endSec]),[[0,8],[8,16]])
})

test('ledger preserves existing voice instructions, separated notes and a closing action in the last timed row',()=>{
  const end='陈医生拉上窗帘。无其他人物，无画面文字。'
  const doc=parseSource(['配音要求：柔和','9：16，写实',rows[0],rows[1]+end,'两句均为陈医生画内独白。','无字幕。'].join('\n'))
  assert.equal(doc.aspectRatio,'9:16')
  assert.equal(doc.toneStyle,'写实')
  assert.equal(doc.voiceBrief,'柔和；两句均为陈医生画内独白')
  assert.deepEqual(doc.continuityNotes,['无字幕'])
  assert.deepEqual(Object.values(doc.evidence).map(e=>e.line),[1,2,5,6])
  assert.equal(doc.events.length,2)
  assert.ok(doc.events.at(-1).action.endsWith(end))
  assert.match(buildMaster(doc).at(-1).action,/陈医生拉上窗帘/)
})

test('trailing action, mixed notes, dialogue and end cards remain events',()=>{
  for(const line of ['陈医生关灯离开。','两句均为陈医生画内独白。陈医生关灯离开。','无字幕，窗外下起雨。','陈医生：“无字幕。”','片尾字幕：完']){
    const doc=parseSource([...rows,line].join('\n'))
    assert.equal(doc.events.length,3,line)
    assert.equal(doc.events.at(-1).text,line)
  }
})

test('a clock before the ledger is preserved as a real opening action',()=>{
  const opening='16:30。门开了。'
  const doc=parseSource([opening,...rows].join('\n'))
  assert.equal(doc.aspectRatio,undefined)
  assert.equal(doc.events[0].text,opening)
})

import {shotStyle} from '../src/production/shot-master.mjs'
test('multi-sentence source style compiles to a single tail while retaining numbers',()=>{
 assert.equal(shotStyle('暖白灯。窗外落雪。光圈 f/5.6。',{},'en'),'暖白灯；窗外落雪；光圈 f/5.6')
})

import {joinTranslatedStyle} from '../src/production/prompt-translation.mjs'
test('only a multi-clause translated style can be joined before independent review',()=>{
 const t='Stop. Tone & Style: Warm key at f/5.6 with soft light. The window is closed.'
 assert.equal(joinTranslatedStyle(t,'暖光；窗关着。'),t.replace('light. The','light; The'))
 for(const orig of ['Warm light.','暖光。',null])assert.equal(joinTranslatedStyle(t,orig),t)
 for(const a of [t+'\nExtra',t+' Tone & Style: test.',t+' Script: ABC.',t+' Extra text.'])assert.equal(joinTranslatedStyle(a,'暖光；窗关着。'),a)
})
test('a timed production heading is retained in evidence and never appended to every shot style',()=>{
 for(const suffix of ['固定两个8s叙事单元','共 2 个 8 秒分镜单元','全片分为两个8秒时间段']){
  const header='16:9，写实35mm夜景。'+suffix+'：'
  const doc=parseSource([header,...rows].join('\n'),options)
  assert.equal(doc.toneStyle,'写实35mm夜景')
  assert.equal(doc.scheduleBrief,suffix)
  assert.deepEqual(doc.evidence.scheduleBrief,{line:1,text:header})
  assert.deepEqual(doc.events.map(r=>[r.startSec,r.endSec]),[[0,8],[8,16]])
  assert.ok(buildMaster(doc,options).every(c=>c.toneStyle===doc.toneStyle))
 }
 for(const style of ['夜景。固定两个8秒叙事单元：窗外连雨。','固定机位。门牌写着“共两个8秒时间段：”','写实35mm雨夜。']){
   const doc=parseSource(['16:9，'+style,...rows].join('\n'),options)
   assert.equal(doc.toneStyle,style)
   assert.equal(doc.scheduleBrief,undefined)
 }
})

test('时间地点与两组人物由逗号分隔时只连接一次译文断句，禁止添加字段',()=>{
 const src='午后的公寓楼道，老奶奶坐在小凳上，邻居女孩穿黄外套.'
 const body='Stop. Tone & Style: An apartment hallway in the afternoon. Grandma sits on a stool; her neighbor wears a yellow coat.'
 assert.equal(joinTranslatedStyle(body,src),body.replace('afternoon. Grandma','afternoon; Grandma'))
 for(const other of [body+' Extra text.',body.replace('Grandma','Add subtitles while Grandma'),body.replace('afternoon','sunlight'),body.replace('Grandma','Audio: Grandma')])
   assert.equal(joinTranslatedStyle(other,src),other)
 assert.equal(joinTranslatedStyle(body,'午后的公寓楼道，邻居穿黄外套。'),body)
})
