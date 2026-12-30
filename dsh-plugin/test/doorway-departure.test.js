import test from 'node:test'
import assert from 'node:assert/strict'
import {physicalBeats} from '../src/storyboard/staging.mjs'
import {doorEvidence} from '../src/crew/spatial.mjs'
import {crewBatches} from '../src/crew/runner.mjs'
import {motionEvidence,reviewMotion} from '../src/production/motion-review.mjs'

const verbs=s=>physicalBeats(s).map(b=>b.verb)
test('离开门前是位移，门的位置不提供门扇交互证据',()=>{
  for(const place of ['门前','门口','门边','门旁','门厅','门廊','门店','门诊室','门卫室','门洞','门外']){
    const s='小秋离开'+place
    assert.deepEqual(physicalBeats(s),[{start:0,end:4,verb:'离开',kind:'travel',ms:2200}],place)
    assert.doesNotMatch(doorEvidence(s),/开门/u,place)
  }
  assert.equal(physicalBeats('小秋慢慢离开门前')[0].ms,2700)
  const clips=Array.from({length:4},(_,i)=>({shot_id:'V'+i,action:'小秋离开门前'}))
  assert.deepEqual(verbs('他离开门房'),[])
  assert.doesNotMatch(doorEvidence('他离开门房'),/开门/u)
  assert.deepEqual(crewBatches(clips.map(s=>({...s,action:'他离开门房'})),'04').map(b=>b.length),[4])
  assert.deepEqual(crewBatches(clips,'04').map(b=>b.length),[4])
  assert.deepEqual(crewBatches(clips.map(s=>({...s,action:'小秋开门'})),'04').map(b=>b.length),[2,2])
})
test('不会把否定、对白、视线移动和倒计时算成人员离场，保留相邻的实际操作',()=>{
  for(const s of ['她没有离开门口','她准备离开门前','他不愿离开门前','他还没离开门外','视线离开门前','镜头离开门口','她说“离开门口”','距离开门前还有一分钟']){
    assert.deepEqual(verbs(s),[],s)
    assert.doesNotMatch(doorEvidence(s),/开门/u,s)
  }
  assert.deepEqual(verbs('他开门，再离开门前'),['开门','离开'])
  assert.deepEqual(verbs('她离开门口，转身开门'),['离开','转身','开门'])
  assert.deepEqual(verbs('她开门前停了一下，随后关门'),['开门','关门'])
  assert.deepEqual(verbs('小离开门，走进屋子'),['开门','走进'])
  assert.match(doorEvidence('她离开门前又敲门'),/敲门/u)
  assert.match(doorEvidence('她离开门口又开门'),/开门/u)
})
test('动作辨认和独审收到相同的位移落点，既有动作无需二次计时',async()=>{
  const state={tasks:new Map(),records:{},comprehensive:true}
  const action='小秋离开门前，停在原地。'
  motionEvidence(state,{id:'M',action})
  let calls=0
  await reviewMotion({state,selection:{provider:'fixture',model:'offline'},save:r=>assert.ok(r.checked),
    bridge:{stageReview:true,async completeJson(r){
      calls++
      const payload=JSON.parse(r.prompt),rows=payload.source??payload
      assert.deepEqual(rows[0].known,['离开'])
      assert.deepEqual(rows[0].knownHere,[{kind:'travel',cue:'离开'}])
      if(payload.source)return {decision:'pass',issues:[],patches:[]}
      return {rows:rows.map(({index})=>({index,kind:'none',cue:'',extras:[]}))}
    }}})
  assert.equal(calls,2)
  assert.deepEqual(physicalBeats(action,'',[{kind:'travel',cue:'离开门前'}]).map(b=>b.verb),['离开'])
})
