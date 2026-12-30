import test from 'node:test'
import assert from 'node:assert/strict'
import {parseSource} from '../src/production/source.mjs'
import {timedEvidence} from '../src/production/ledger-evidence.mjs'
import {writerFacts,writerIssues} from '../src/crew/writer-contract.mjs'
import {buildMaster} from '../src/production/planner.mjs'
const script=['16:9。傍晚的厨房，阿青与小雪坐在桌前。','1 0-8 阿青握住小雪的手。女儿的画外音说“等我。”小雪点头。','2 8-16 小雪轻声说“好啊。”阿青笑了。'].join('\n')
const shots=[{line:2,scene:'厨房',visible:['阿青','小雪','女儿','不存在'],voiceOnly:['女儿']},{line:3,scene:'厨房',visible:['小雪','阿青']}]
test('time ledger links silent actors and a shared place without binding a recorded voice',()=>{
 const evidence=timedEvidence(parseSource(script),shots)
 const d=parseSource(script,{},evidence)
 assert.deepEqual(d.characters.map(c=>c.name),['女儿','小雪','阿青'])
 assert.deepEqual(d.scenes.map(c=>c.name),['厨房'])
 const master=buildMaster(d)
 assert.deepEqual(master[0].refs,['C003','C002','L001'])
 assert.match(master[0].action,/说；小雪点头/u)
 const project={writer_source:d}
 const facts=writerFacts(project)
 assert.deepEqual(facts.beats[0].voiceOnly,['C001'])
 assert.deepEqual(facts.beats[0].visible,['C003','C002'])
 assert.equal(facts.beats[1].scene,'L001')
 const issues=writerIssues(project,{scene_blocks:[{event_ids:['E001'],scene_id:'E001',visible_ids:['C001'],voice_only_ids:[]}]})
 for(const k of ['场景应为','visible_ids','voice_only_ids'])assert.ok(issues.some(s=>s.includes(k)))
})
test('stale, incomplete, duplicate or ungrounded reads cannot create IDs',()=>{
 const d=parseSource(script)
 for(const rows of [shots.slice(1),[...shots,shots[0]],[]])assert.deepEqual(timedEvidence(d,rows),[])
 for(const s of [script.replace('厨房','客厅'),script.replace('点头','摇头')]){
   const doc=parseSource(s,{},timedEvidence(d,shots))
   assert.equal(doc.scenes.length,0)
   assert.equal(doc.characters.length,2)
 }
 const doc=parseSource(script,{},timedEvidence(d,shots.map(s=>({...s,depicted:['阿青'],scene:'另一地点'}))))
 assert.equal(doc.scenes.length,0)
 assert.equal(doc.characters.length,2)
})

import {singleExclusion} from '../src/production/scene-space.mjs'
test('only one opposite-side ear exclusion may unwrap, without changing content',()=>{
 const valid={owner:'C004',part:'耳部',side:'right',feature:'佩戴一只新助听器',absent:['左耳助听器']}
 assert.equal(singleExclusion(valid,[valid]),true)
 for(const absent of [['右耳助听器'],['左耳耳环'],['左耳助听器','耳钉']]){
   const a={...valid,absent}
   assert.equal(singleExclusion(a,[a]),false)
 }
})
import {shotStyleInput} from '../src/production/shot-master.mjs'
test('the setting never stages an absent participant via the trailing style field',()=>{
 const toneStyle='清晨的餐厅，阿姨穿着白衫，和女儿小南坐在窗前。写实胶片。'
 const source={toneStyle,aspectRatio:'16:9',evidence:{toneStyle:{}},characters:[{id:'C1',name:'阿姨'},{id:'C2',name:'小南'}],
   events:[{id:'E1',ledgerCast:['C1']},{id:'E2',ledgerCast:['C1','C2']}]}
 assert.equal(shotStyleInput(source,{eventIds:['E1']}),'清晨的餐厅，阿姨穿着白衫，写实胶片')
 assert.equal(shotStyleInput(source,{eventIds:['E2']}),toneStyle)
 assert.equal(shotStyleInput(source,{eventIds:['E9']}),toneStyle)
 assert.equal(source.toneStyle,toneStyle)
})

test('开场持物与已放下的同一件道具按镜分开，保留原文和影调',()=>{
 const toneStyle='楼道，邻居穿黄外套，手里端着一盆开花的水仙。写实胶片。'
 const source={toneStyle,aspectRatio:'16:9',evidence:{toneStyle:{}},characters:[],
  events:[{id:'E1',ledgerCast:['C1'],direction:'把水仙放在脚边'},{id:'E2',ledgerCast:['C1']}]}
 const check=id=>shotStyleInput(source,{eventIds:[id]})
 assert.equal(check('E1'),toneStyle)
 assert.equal(check('E2'),'楼道，邻居穿黄外套，写实胶片')
 assert.equal(source.toneStyle,toneStyle)
 for(const direction of ['没有把水仙放在脚边','把花瓶放在地上','端着水仙']){
   source.events[0].direction=direction
   assert.equal(check('E2'),toneStyle)
 }
})
