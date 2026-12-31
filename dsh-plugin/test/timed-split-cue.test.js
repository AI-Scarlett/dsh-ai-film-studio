import test from 'node:test'
import assert from 'node:assert/strict'
import {parseSource} from '../src/production/source.mjs'
import {buildMaster,planClips} from '../src/production/planner.mjs'

const action='小陆把贴着标签的纸袋递给阿桃，阿桃起身掏出门卡，转身朝大门走。'
const plan=(first,cut=10,extra={})=>{
  const options={vendor:'seedance25@vercel-gateway',modality:'t2v',mode:'faithful',targetSec:16,...extra}
  const text=['16:9。小陆与阿桃在走廊里。','1 0-'+cut+' '+first,'2 '+cut+'-16 小陆说“等一下。”'].join('\n')
  const source=parseSource(text,options)
  return planClips(source,buildMaster(source),options,true)
}

test('拆镜后单字说跟随原文发声位置，完成转身才开口，原来的窄时窗仍阻断',()=>{
  const input=action+'阿桃说“我去开门。”'
  for(const cut of [8,10]){
    const {clips,issues}=plan(input,cut)
    assert.deepEqual(clips.map(c=>[c.speaker,c.dialogue]),[['',''],['阿桃','我去开门。'],['小陆','等一下。']])
    const [setup,line,next]=clips
    assert.equal(setup.staging.speech,undefined)
    assert.match(line.action,/掏出.*转身.*阿桃说$/u)
    assert.deepEqual([setup,line].flatMap(c=>c.staging.timeline.map(t=>t.cue)),['递给','起身','掏出','转身'])
    assert.equal(line.staging.speech.startSec,line.staging.timeline.at(-1).endSec)
    assert.ok(setup.minSec+line.minSec>8)
    if(cut===8)assert.ok(issues.some(i=>i.code==='source_timecode' && i.severity==='error'))
    else{
      assert.deepEqual(issues,[])
      assert.equal(next.startSec,cut)
      assert.equal(setup.editSec+line.editSec,cut)
    }
  }
})

test('有原句定位时忽略前镜的开口提示，保留同镜台词前后的动作次序',()=>{
  const {clips:[first,second]}=plan('小陆开口又停住，把纸袋递给阿桃，阿桃起身，掏出门卡。阿桃问「谁开门？」小陆转身。')
  const {timeline,speech}=second.staging
  assert.equal(first.dialogue,'')
  assert.equal(second.dialogue,'谁开门？')
  assert.equal(timeline[0].endSec,speech.startSec)
  assert.equal(timeline[1].startSec,speech.endSec)
})

test('先说后做与明示同时的开场都留在首镜，动作跨镜也只按本镜部分计时',()=>{
  for(const word of ['','同时']){
    const {clips:[first,second]}=plan('阿桃说『等等。』'+word+action)
    assert.equal(first.dialogue,'等等。')
    assert.equal(second.dialogue,'')
    assert.equal(first.staging.timeline[0].startSec>=first.staging.speech.endSec,!word)
  }
})

test('迟到的画外音不会抢到首镜或改成画内口型',()=>{
  const {clips:[first,second]}=plan(action+'小陆的画外音说“别忘了。”')
  assert.equal(first.mode,'none')
  assert.equal(second.mode,'voice_over')
  assert.equal(second.speaker,'小陆')
  assert.equal(second.dialogue,'别忘了。')
})

test('长对白的续镜不能倒挤到起身前，不能遗漏或压短超出时窗的台词',()=>{
  const line='你等等，我去找钥匙。'.repeat(6)
  const {clips,issues}=plan(action+'阿桃说“'+line+'”',10,{maxSec:6})
  const parts=clips.filter(c=>c.eventIds.includes('E001'))
  assert.equal(parts[0].dialogue,'')
  assert.match(parts.find(c=>c.dialogue).action,/阿桃说/u)
  assert.equal(parts.map(c=>c.dialogue).join(''),line)
  assert.ok(issues.some(i=>i.code==='source_timecode' && i.severity==='error'))
})
test('时码阻断提供逐镜最低秒数和差额，分开报告过短与超过单镜容量',()=>{
  const input=action+'阿桃说“我去开门。”'
  const {issues,clips}=plan(input,8)
  const {timing}=issues.find(i=>i.code==='source_timecode')
  assert.equal(timing.eventId,'E001')
  assert.deepEqual(timing.clips.map(c=>c.id),clips.slice(0,2).map(c=>c.id))
  assert.equal(timing.shortfallSec,Math.round((timing.minimumSec-8)*1000)/1000)
  assert.ok(timing.shortfallSec>0)
  const long=plan('阿桃看着窗外。',14,{maxSec:5}).issues.find(i=>i.code==='source_timecode')
  assert.equal(long.timing.capacitySec,5)
  assert.equal(long.timing.shortfallSec,0)
  assert.match(long.message,/最多可取用/u)
})

test('同一原稿的全部不足时窗一次返回，不能漏掉中间的有效段或写入部分时码',()=>{
  const options={vendor:'seedance25@vercel-gateway',modality:'t2v',mode:'faithful',targetSec:16}
  const text=['16:9。小陆与阿桃在走廊里。','1 0-3 '+action+'阿桃说“我去开门。”',
    '2 3-13 小陆看着窗外。','3 13-16 '+action+'阿桃说“我来吧。”'].join('\n')
  const source=parseSource(text,options)
  const {issues,clips}=planClips(source,buildMaster(source),options,true)
  const errors=issues.filter(e=>e.code==='source_timecode')
  assert.deepEqual(errors.map(e=>e.timing.eventId),['E001','E003'])
  assert(errors.every(e=>e.severity==='error' && e.timing.shortfallSec>0))
  assert.deepEqual(source.events.map(e=>e.startSec),[0,3,13])
  assert(!clips.some(c=>c.startSec===3 && c.endSec===13))
})
