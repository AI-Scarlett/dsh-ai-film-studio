import test from 'node:test'
import assert from 'node:assert/strict'
import {parseSource} from '../src/production/source.mjs'
import {buildMaster,planClips} from '../src/production/planner.mjs'

const first='梁叔拧了拧二胡弦轴，试拉出一声走调的长音。秀娟举着两只手站在对面。梁叔说“还没调准呢。”'
const second='秀娟把两手往下一压，学指挥的样子起拍，梁叔跟着她的手势再拉一声。秀娟说“我也刚学指挥。”'
const cues=[['precision','拧了拧二胡弦轴'],['precision','试拉出一声走调的长音'],
  ['gesture','把两手往下一压'],['precision','再拉一声']]
function plan(a=first,b=second,marks=cues){
  const text=['16:9。梁叔与秀娟在凉亭。','1 0-8 '+a,'2 8-16 '+b].join('\n')
  const options={vendor:'seedance25@vercel-gateway',modality:'ref_video',mode:'faithful',targetSec:16}
  const source=parseSource(text,options),master=buildMaster(source,options)
  const motion={tasks:new Map(),records:{},comprehensive:true}
  const read=()=>planClips(source,master,options,true,5,motion)
  read()
  for(const [key,t] of motion.tasks){
    const [kind,cue]=marks.find(([,word])=>t.clause.includes(word))||['none','']
    motion.records[key]={kind,cue,extras:[],checked:true,master:t.master,clause:t.clause}
  }
  return read()
}
test('a separate named turn follows the played note even when the observer holds a pose or changes speaker',()=>{
  const {clips,issues}=plan()
  assert.deepEqual(issues,[])
  assert.deepEqual(clips.map(c=>[c.speaker,c.dialogue,c.startSec,c.endSec]),[
    ['梁叔','还没调准呢。',0,8],['秀娟','我也刚学指挥。',8,16]])
  assert.deepEqual(clips[0].staging.timeline.map(b=>[b.startSec,b.endSec]),[[0.25,2.95],[2.95,5.65]])
  for(const {staging:{speech,timeline},clocks} of clips){
    assert.equal(speech.startSec,timeline.at(-1).endSec)
    assert.equal(Math.round((speech.endSec-speech.startSec)*1000),Math.round(clocks.spokenSec*1000))
  }
  assert.equal(clips[0].staging.speech.endSec,6.966)
})

test('a split only waits for its own prior beats and cannot shrink speech to fit the source window',()=>{
  const marks=[...cues,['gesture','起拍']]
  const fitted=plan(first,second,marks)
  assert.deepEqual(fitted.issues.filter(i=>i.severity==='error'),[])
  assert.deepEqual(fitted.clips.slice(1).map(c=>c.editSec),[2,6])
  assert.deepEqual(fitted.clips[2].staging.timeline.map(t=>t.cue),['起拍','再拉一声'])
  assert.equal(fitted.clips[2].staging.speech.startSec,3.95)
  assert.equal(fitted.clips[2].staging.speech.endSec,5.529)
  const {clips,issues}=plan(first,second.replace('我也刚学指挥。','我也刚开始学习指挥呢。'),marks)
  assert.equal(clips.length,3)
  assert.equal(clips[1].dialogue,'')
  const last=clips.at(-1)
  assert.equal(last.staging.timeline[0].cue,'再拉一声')
  assert.equal(last.staging.speech.startSec,2.95)
  assert.equal(last.staging.speech.endSec,5.582)
  assert.ok(clips[1].minSec+last.minSec>8)
  assert.ok(issues.some(i=>i.code==='source_timecode' && i.severity==='error'))
})

test('speech explicitly concurrent with the beat and offscreen speech retain the early onset',()=>{
  for(const a of ['梁叔正在试拉出一声走调的长音。梁叔说“还没调准呢。”',
    '梁叔一边试拉出一声走调的长音。梁叔说“还没调准呢。”',
    '梁叔试拉出一声走调的长音。梁叔的画外音说“还没调准呢。”']){
    const {clips:[clip]}=plan(a)
    assert.equal(clip.staging.timeline[0].cue,'试拉出一声走调的长音')
    assert.equal(clip.staging.speech.startSec,0.25,a)
  }
})

test('two location suffixes in separate sentences do not permit speech over a completed action',()=>{
  const {clips:[c]}=plan('梁叔提起纸箱，又把箱子放回秀娟身边。秀娟坐在空书架边，攥着封箱带。梁叔说“还有什么没装？”')
  assert.deepEqual(c.staging.timeline.map(b=>b.cue),['提起','放回'])
  assert.equal(c.staging.speech.startSec,c.staging.timeline.at(-1).endSec)
  const {clips:[d]}=plan('梁叔边提起箱子边向秀娟说话。梁叔说“还有什么没装？”')
  assert.equal(d.staging.speech.startSec,0.25)
})
