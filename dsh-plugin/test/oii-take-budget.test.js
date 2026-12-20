import test from 'node:test'
import assert from 'node:assert/strict'
import {auditDelivery,parsePack} from '../src/production/audit.mjs'
import {planProduction} from '../src/production/plan.mjs'
import {planClips,oiiSpeechSeconds} from '../src/production/planner.mjs'

const options={vendor:'seedance25@vercel-gateway',modality:'ref_video'}
const text=[
  '角色 A：小女孩','角色 B：店长','场景1A：旧书店（内部视角）：光线温暖。',
  '镜头 01','时间：时长 2s｜开始 00:00.000｜结束 00:02.000',
  '画面描述：切回店长特写。他放下手里的书，目光停在窗外。','场景：旧书店','角色：店长','景别：特写',
  '台词对白：店长（哽咽）：“这本书你还记得吗？”',
  '镜头 02','时间：时长 6s｜开始 00:02.000｜结束 00:08.000',
  '画面描述：女孩低下头。镜头推近至面部极特写，她轻轻点头。','场景：旧书店','角色：小女孩',
  '景别：中近景（MCU）切入 贴地极特写（ECU）','运镜方法：固定镜头（凝视）','台词对白：无',
].join('\n')

test('source-timed takes preserve action and editorial evidence without treating incoming cuts as commands',async()=>{
  const plan=await planProduction({text,options})
  const [a,b]=plan.clips
  assert.equal(plan.totalSec,8);assert.equal(plan.generationSec,10)
  assert.equal(a.durationSec,4);assert.equal(a.clocks.spokenSec,2.667)
  assert.match(a.prompt,/店长特写.*放下手里的书/);assert.doesNotMatch(a.prompt,/切回/)
  assert.match(b.prompt,/连续推近至贴地极特写/);assert.match(b.prompt,/轻轻点头/)
  assert.doesNotMatch(b.prompt,/切入/)
  assert.match(plan.markdown,/原镜剪辑参考（非镜内指令）：切回店长特写/)
  assert.match(plan.markdown,/原镜剪辑参考（非镜内指令）：中近景（MCU）切入/)
  assert.match(plan.source.shots[0].oii.action,/^切回/)
  assert.ok(!plan.issues.some(i=>i.code==='in_shot_cut'))
  const hard=await planProduction({text:text.replace('镜头推近至面部极特写，',''),options})
  assert.ok(hard.issues.some(i=>i.code==='in_shot_cut'))
})

test('roundtrip restores voice direction from original dialogue, keeps real overflow and rejects too-short takes',async()=>{
  for(const audioMode of ['native_sync','post']){
    const plan=await planProduction({text,options:{...options,audioMode}})
    const back=parsePack(plan.markdown)
    const issues=auditDelivery(plan.source,back,{strictDuration:true}).issues
    assert.ok(!issues.some(i=>i.code==='dialogue_too_long'))
    const warnings=issues.filter(i=>i.code==='speech_window')
    assert.equal(warnings.length,1);assert.equal(warnings[0].severity,'error')
    assert.match(warnings[0].message,/2\.667/)
    back[0].durationSec=3
    assert.ok(auditDelivery(plan.source,back).issues.some(i=>i.code==='dialogue_too_long'))
  }
  assert.equal(oiiSpeechSeconds({speaker:'小女孩',text:'一二三四五六七八'}),2.667)
})

test('same-shot allocation reuses spare take handles without reducing speech or motion below their floors',()=>{
  const source={oii:true,shots:[{id:'S1',startSec:0,endSec:14}],dialogues:[{id:'a',speaker:'小女孩',text:'一二三四五六七八九'},{id:'b',speaker:'小女孩',text:'一二三四五六七八九一二三四五六'}]}
  const master=[{id:'M1',eventIds:[],sourceShotId:'S1',action:'抬头',dialogueIds:['a','b']}]
  const p=planClips(source,master,options)
  assert.equal(p.generationSec,14);assert.equal(p.clips[0].endSec,p.clips[1].startSec)
  assert.equal(p.clips[1].endSec,14)
  for(const c of p.clips){
    assert.ok(c.durationSec>=c.minSec && c.durationSec>=c.editSec)
    assert.ok(c.editSec>=Math.max(c.clocks.spokenSec,c.clocks.actionSec,c.clocks.cameraSec))
  }
  source.shots[0].endSec=8
  master[0].action='推近'
  assert.deepEqual(planClips(source,master,options).clips.map(c=>c.editSec),[3,5])
})
