import test from 'node:test'
import assert from 'node:assert/strict'
import {parseSource} from '../src/production/source.mjs'
import {buildMaster,planClips} from '../src/production/planner.mjs'

const cues=[['侧过身','gesture'],['将背后的纸板对准太阳','prop'],['方形影子重新罩住小禾的双脚','prop']]
function run(span,words='刚才这块阴凉跑了。',options={}){
  const text=['16:9。公交站台。小禾在等人，阿军背着纸板。','1 0-8 小禾说“是谁呀？”',
    '2 8-'+(8+span)+' 阿军侧过身将背后的纸板对准太阳，地上的方形影子重新罩住小禾的双脚。阿军说“'+words+'”'].join('\n')
  const opts={vendor:'seedance25@vercel-gateway',modality:'ref_video',mode:'faithful',targetSec:8+span,...options}
  const source=parseSource(text,opts),master=buildMaster(source,opts)
  const motion={tasks:new Map(),records:{},comprehensive:true}
  const plan=()=>planClips(source,master,opts,true,5,motion)
  plan()
  for(const [key,t] of motion.tasks){
    const found=cues.filter(([word])=>t.clause.includes(word))
    const [cue,kind]=found[0]||['','none']
    motion.records[key]={clause:t.clause,cue,kind,checked:true,master:t.master,
      extras:found.slice(1).map(([cue,kind])=>({cue,kind}))}
  }
  return plan()
}

test('在固定时窗内移动一个切点，动作顺序、时值、发声和相邻时窗完整保留',()=>{
  const p=run(8),part=p.clips.slice(1)
  assert.deepEqual(p.issues.filter(i=>i.severity==='error'),[])
  assert.equal(p.totalSec,16)
  assert.equal(p.clips[0].endSec,8)
  assert.deepEqual(part.map(c=>[c.startSec,c.endSec]),[[8,10],[10,16]])
  assert.deepEqual(part.map(c=>c.staging.timeline.length),[1,2])
  assert.deepEqual(part.flatMap(c=>c.staging.timeline.map(t=>[t.cue,t.kind])),cues)
  assert.deepEqual(part.map(c=>c.minSec),[1.6,5.606])
  assert.equal(part[0].dialogue,'')
  assert.equal(part[1].speaker,'阿军')
  assert.equal(part[1].dialogue,'刚才这块阴凉跑了。')
  assert.equal(part[1].staging.speech.startSec,3.25)
  assert.equal(part[1].staging.speech.endSec,5.356)
})
test('存在更充裕的其他分配也不改本已可用的分镜，确实不足时继续阻断',()=>{
  const long=run(9)
  assert.deepEqual(long.clips.slice(1).map(c=>c.staging.timeline.length),[2,1])
  const short=run(7)
  assert.ok(short.issues.some(i=>i.code==='source_timecode' && i.severity==='error'))
  assert.deepEqual(short.clips.slice(1).map(c=>c.staging.timeline.length),[2,1])
  assert.ok(run(8,'等一下，我刚才给你挡住的那一点阴凉跑到哪儿去了呀？').issues.some(i=>i.code==='source_timecode'))
})
