import test from 'node:test'
import assert from 'node:assert/strict'
import {auditDelivery,parsePack} from '../src/production/audit.mjs'

const source={dialogues:[{id:'D1',text:'开门。请进！',speaker:'甲'}],events:[{id:'E1',dialogueIds:['D1']},{id:'E2',dependsOn:['E1']}],toneStyle:'冷色'}
const h3=(line,who='甲')=>[`subject_definitions: <Subject 1>${who}：蓝衣；<Subject 2>乙：红衣`,'summary: 门前。影调风格：冷色。','retention_analysis: 保持门锁位置','detailed_description: 门把转动',`overall_soundscape: 甲：“${line}”`,'non_diegetic_music: none'].join('\n')
const speech=(id,dialogue)=>({id,dialogue,speaker:'甲',dialogueIds:['D1'],eventIds:['E1'],durationSec:6,prompt:h3(dialogue)})
const codes=r=>r.issues.map(row=>row.code)

test('actual payload rather than metadata proves ordered, split dialogue coverage',()=>{
  const clips=[speech('a','开门。'),{...speech('b','请进！'),eventIds:['E1','E2']}]
  const pass=auditDelivery(source,clips)
  assert.deepEqual(pass.issues,[])
  assert.equal(pass.totalSec,12)
  assert.equal(pass.coverage.covered,1)
  assert.ok(codes(auditDelivery(source,[{...clips[0],prompt:h3('错词。')},clips[1]])).includes('dialogue_changed'))
  assert.ok(codes(auditDelivery(source,[{...clips[0],prompt:''}])).includes('prompt_missing'))
  assert.ok(codes(auditDelivery(source,[{...clips[0],eventIds:['E2']},clips[1]])).includes('event_dependency'))
  assert.ok(codes(auditDelivery(source,[...clips,...clips])).includes('dialogue_duplicate'))
})

test('post speech requires an actual track; silent metadata cannot certify coverage',()=>{
  const base={...speech('a','开门。请进！'),eventIds:['E1','E2'],prompt:'门厅。影调风格：冷色。',audio:{speechRoute:'post',dialogue:'开门。请进！'}}
  assert.equal(auditDelivery(source,[base]).ok,true)
  assert.deepEqual(auditDelivery(source,[{...base,audio:{speechRoute:'post'}}]).coverage.missing,['D1'])
  assert.ok(codes(auditDelivery(source,[{...base,audio:{speechRoute:'none',mode:'mute'}}])).includes('audio_route'))
  assert.ok(codes(auditDelivery(source,[{...base,audio:{...base.audio,music:'小提琴',musicRoute:'native'}}])).includes('audio_missing'))
})

test('both external layouts: ignore metadata and appendix; detect mismatched subject and omitted turns',()=>{
  const pack=['### 镜头 S01 ｜ 开门 ｜ ref_video ｜ 6s ｜ 16:9','```text',h3('开门。'),'```','### 镜头 2｜请进','- 时长：7 秒 ｜ 场景：门厅','- 厂商：minimax-h3@api ｜ 模态：ref_video ｜ 镜号：S02','- 对白：不在正文。','- 挂图清单：`C1` 甲 → <Subject 1>；`C2` 乙 → <Subject 2>','```text',h3('请进！','乙').replace('影调风格：冷色。',''),'```','## 附录','```text',h3('不在正文。'),'```'].join('\r\n')
  const clips=parsePack(pack)
  const r=auditDelivery({...source,dialogues:[...source.dialogues,{id:'D2',text:'不在正文。'}]},clips,{vendor:'minimax-h3@api'})
  assert.equal(r.totalSec,13)
  assert.deepEqual(r.coverage.missing,['D2'])
  assert.equal(r.coverage.events.verified,false)
  assert.ok(codes(r).includes('style_missing'))
  assert.ok(codes(r).includes('binding_mismatch'))
})

test('invalid timing and contradictory audio are not certified by a success footer',()=>{
  const [c]=parsePack(['### 镜头 1｜门口','- 时长：4 秒','```text',h3('我刚刚看到你在街上匆匆忙忙地走了很久。').replace('甲：“','环境音：风，静音，不驱动口型。，不驱动口型。甲：“'),'```','status=success'].join('\n'))
  const r=auditDelivery({},[c])
  for(const code of ['audio_conflict','repeated_lipsync','dialogue_too_long']) assert.ok(codes(r).includes(code))
})
