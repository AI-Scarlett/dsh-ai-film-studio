import test from 'node:test'
import assert from 'node:assert/strict'
import {parseSource} from '../src/production/source.mjs'
import {planProduction} from '../src/production/plan.mjs'
import {auditDelivery,parsePack} from '../src/production/audit.mjs'
import {createRunStore,runAutomatic} from '../src/production/automatic.mjs'

const text=[
 '模块一：创作指南', '反例：“不要读我。”', '角色 A：女记者（约32岁）','服装细节：雨衣。','角色 B：店长','场景1A：旧书店（内部视角）：光线温暖。','场景1B：旧书店（俯拍）：桌面。','道具 1：黄铜台灯（有开关）。\u2028注意事项：','雨衣穿帮：进门前不先脱。',
 '模块四：完整脚本，共拆解为2个镜头。','镜头 01','时间：时长 3.3s｜开始 00:00.000｜结束 00:03.329','画面描述：记者转身靠近台灯。','场景：旧书店','角色：记者（主位）、相框照片中的老人和孩子','台词对白：店长（画外音承接）：“看书了？” / 记者：“A/B版都有吗？”', '人物表情与微动作：','记者：抬头。','店长：停笔。','镜头语言：','景别：中景','构图：人物左','镜头类型：平视','运镜方法：缓推','焦距与景深：50 mm，浅景深','光影与色调：侧逆光','剪辑：对切','音乐与音效：钢琴轻音乐，纸张摩擦声','镜头叙事功能：提出问题',
 '镜头 02','时间：时长 2.1s｜开始 00:03.329｜结束 00:05.412','画面描述：俯拍台灯。','场景：旧书店（垂直俯拍）','角色：无（空镜）','台词对白：无（承接“有吗”尾音）','后续建议','例句：“不要读我。”',
].join('\r\n')

test('OII preserves fractional boundaries, headings, soft breaks, multiple turns and offscreen speaker without inventing cast',()=>{
 const doc=parseSource(text,{title:'书店'})
 assert.equal(doc.oii,true);assert.equal(doc.characters.length,2);assert.equal(doc.scenes.length,2);assert.equal(doc.props.length,1)
 assert.equal(doc.targetSec,5.412);assert.equal(doc.events.length,2);assert.equal(doc.issues.length,0)
 assert.equal(doc.continuityNotes.length,1);assert.equal(doc.sections.find(s=>s.type==='screenplay').endLine,35)
 const [a,b]=doc.shots
 assert.deepEqual(a.refs,['C001','L001','P001']);assert.deepEqual(b.refs,['L002','P001'])
 assert.equal(a.oii.expression,'记者：抬头。；店长：停笔。');assert.equal(a.oii.lens,'50 mm，浅景深');assert.equal(a.oii.fieldLines.lens,25)
 assert.equal(a.sfx,'纸张摩擦声');assert.equal(a.music,'钢琴轻音乐')
 assert.equal(a.endSec,b.startSec);assert.deepEqual(b.dialogueIds,[])
 assert.deepEqual(doc.dialogues.map(d=>[d.shotId,d.line,d.characterId,d.mode,d.text]),[['S001',16,'C002','voice_over','看书了？'],['S001',16,'C001','on_screen','A/B版都有吗？']])
})

test('OII gives source-located defects on incomplete slots, duplicate headings, contradictory time and speaker failure',()=>{
 const doc=parseSource(text.replace('镜头 02','镜头 01').replace('00:05.412','00:02.000').replace('台词对白：无（承接“有吗”尾音）','台词对白：错漏'))
 for(const m of ['重复原镜号','倒置','归属不明'])assert.ok(doc.issues.some(i=>i.severity==='error'&&i.line>0&&i.message.includes(m)),m)
 assert.equal(parseSource(text.replace('台词对白：无（承接“有吗”尾音）','')).issues.at(-1).severity,'error')
})

test('OII cut clock survives dialogue splitting, vendor padding, audio and markdown roundtrip',async()=>{
 const plan=await planProduction({text,options:{vendor:'seedance25@vercel-gateway'}})
 assert.equal(plan.totalSec,5.412);assert.equal(plan.generationSec,plan.clips.reduce((n,c)=>n+c.durationSec,0))
 assert.ok(plan.clips.every(c=>Number.isInteger(c.durationSec)&&c.durationSec>=4&&c.durationSec>=c.editSec))
 assert.equal(plan.clips.filter(c=>c.sourceShotId==='S001').at(-1).endSec,3.329)
 assert.equal(plan.tracks.at(-1).endSec,5.412);assert.equal(plan.timeline.at(-1).endSec,5.412)
 const clock=c=>[c.startSec,c.endSec,c.editSec,c.durationSec]
 const back=parsePack(plan.markdown)
 assert.deepEqual(back.map(clock),plan.clips.map(clock));assert.match(plan.markdown,/00:05\.412/)
 assert.equal(auditDelivery(plan.source,back).totalSec,5.412)
 assert.ok(!plan.issues.some(i=>['target_duration','timeline_gap'].includes(i.code)))
 back[1].startSec+=0.001
 assert.ok(auditDelivery(plan.source,back).issues.some(i=>i.code==='timeline_gap'))
})

test('OII rejects broken source time, insufficient take and strict speech overflow before model calls',async()=>{
 const gap=await planProduction({text:text.replace('开始 00:03.329','开始 00:03.330')})
 assert.ok(gap.issues.some(i=>i.code==='source_timecode'&&i.severity==='error'))
 const long=await planProduction({text:text.replace('00:05.412','00:25.412'),options:{maxSec:6}})
 assert.ok(long.issues.some(i=>i.code==='edit_duration'))
 const store=createRunStore(':memory:');let calls=0
 try{
  const result=await runAutomatic({text:text.replaceAll('00:03.329','00:00.800'),options:{mode:'timed'},selection:{provider:'fixture',model:'offline'},runId:'fixture-timing-00001'},{store,bridge:{completeJson(){calls++}}})
  assert.equal(result.status,'blocked');assert.equal(calls,0)
  assert.ok(result.issues.some(i=>i.code==='speech_window'&&i.severity==='error'))
 }finally{store.close()}
})
