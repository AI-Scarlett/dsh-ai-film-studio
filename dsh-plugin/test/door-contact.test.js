import test from 'node:test'
import assert from 'node:assert/strict'
import {physicalBeats} from '../src/storyboard/staging.mjs'
import {motionEvidence,reviewMotion} from '../src/production/motion-review.mjs'
import {doorEvidence} from '../src/crew/spatial.mjs'
import {planSpatial} from '../src/production/spatial.mjs'
import {crewBatches} from '../src/crew/runner.mjs'

const line='他在木门上写下日期，写字的手离开门上墨迹。'
function hinge(action){
  const c={id:'A',action,refs:[]}
  planSpatial({shots:[],characters:[],scenes:[],props:[],intent:{locks:{}}},[c])
  return c.spatial.hinged
}
test('手离开门上的字迹不计开门或走动，原句位置和相邻实际开门保持不变',()=>{
  assert.deepEqual(physicalBeats(line).map(b=>b.verb),['写下'])
  const beats=physicalBeats(line,'',[{kind:'gesture',cue:'手离开'}])
  assert.deepEqual(beats.map(b=>[b.kind,b.verb,b.end]),[['precision','写下',line.indexOf('写下')+2],['gesture','手离开',line.indexOf('手离开')+3]])
  assert.equal(hinge(line),false)
  assert.deepEqual(crewBatches(Array.from({length:4},(_,i)=>({shot_id:'V'+i,action:line})),'04').map(a=>a.length),[4])
  for(const noun of ['门上','门框','门把手','门边','门槛','门板','门环']){
    const action='手离开'+noun+'，随后开门'
    assert.deepEqual(physicalBeats(action).map(b=>b.verb),['开门'],noun)
    assert.equal(doorEvidence(action).match(/开门/gu)?.length,1)
    assert.equal(hinge(action),true)
  }
})
test('接触结束不抹掉同句敲门或人物离场，保留对门板的空间检查',()=>{
  for(const a of ['手还没离开门框','指尖慢慢离开门上墨迹','手掌离开门边','手指离开门把手']){
    assert.deepEqual(physicalBeats(a),[],a)
    assert.doesNotMatch(doorEvidence(a),/开门/u)
  }
  assert.equal(hinge('他的手离开门板'),true)
  assert.equal(hinge('手离开门框又敲门'),true)
  assert.equal(hinge('小离开门，随后离开门口'),true)
  assert.deepEqual(physicalBeats('手离开门框，他离开门口').map(b=>[b.kind,b.verb]),[['travel','离开']])
  assert.deepEqual(physicalBeats('小离开门让人进来').map(b=>b.verb),['开门'])
  assert.doesNotMatch(doorEvidence('他离开宅门'),/开宅门/u)
  assert.match(doorEvidence('她打开宅门'),/打开宅门/u)
})
test('短句仍交动作岗和独审核实，手离开可独立计时，未裁定前不凭词语自动加手势',async()=>{
  for(const action of ['手离开门框',line]){
    const state={tasks:new Map(),records:{},comprehensive:true}
    const shot={id:'M1',action}
    assert.deepEqual(motionEvidence(state,shot),[])
    let calls=0
    await reviewMotion({state,selection:{provider:'fixture',model:'offline'},save:r=>assert.ok(r.checked),
      bridge:{stageReview:true,async completeJson(r){
        calls++
        const q=JSON.parse(r.prompt),rows=q.source??q
        const candidate=rows.find(t=>t.candidate.includes('手离开'))
        assert.ok(candidate)
        assert.equal(candidate.knownHere,undefined)
        if(q.source)return {decision:'pass',issues:[],patches:[]}
        return {rows:rows.map(({index})=>index===candidate.index?{index,kind:'gesture',cue:'手离开'}:{index,kind:'none',cue:''})}
      }}})
    assert.equal(calls,2)
    const e=motionEvidence(state,shot)
    assert.deepEqual(e,[{kind:'gesture',cue:'手离开'}])
    assert.equal(physicalBeats(action,'',e).filter(b=>b.kind==='gesture').length,1)
  }
})

test('歌手、助手、选手和水手离场仍记位移，否定和意图不能借整段短语增加动作',()=>{
  for(const person of ['歌手','他的助手','一名选手','水手','鼓手','猎手','对手','射手']){
    const b=physicalBeats(person+'缓缓离开门口')
    assert.deepEqual(b.map(x=>[x.kind,x.verb]),[['travel','离开']],person)
  }
  for(const action of ['手还没离开门框','她的手尚未离开门上墨迹','指尖准备离开门口','手掌始终没有离开门边']){
    assert.deepEqual(physicalBeats(action,'',[{cue:action,kind:'gesture'}]),[],action)
    assert.deepEqual(physicalBeats(action,'',[{cue:'离开',kind:'gesture'}]),[],action)
  }
})

test('同一扇门的开启结果只占一个动作，扶门、再次开门和其他物件分别计时',async()=>{
  const {actionDemand}=await import('../src/storyboard/staging.mjs')
  const {cutBrief}=await import('../src/crew/cut-contract.mjs')
  const staging={timeline:[{kind:'prop',cue:'打开',startSec:0.25,endSec:1.75},
    {kind:'gesture',cue:'扶门',startSec:1.75,endSec:2.75}]}
  const shot_id='S1',source=[{shot_id,action:'她打开门，扶门倾听。',staging}]
  for(const cause of ['推门使门开启','推开门使门打开','拉开门，让门扇缓缓打开']){
    const action='她'+cause+'，扶门倾听。'
    const {beats}=actionDemand(staging,action)
    assert.deepEqual(beats.map(b=>b.verb),[cause,'扶门'])
    assert.equal(beats[0].end,1+cause.length)
    assert.ok(cutBrief(source,[{shot_id,action}]).includes(JSON.stringify([cause,'扶门'])))
    assert.equal(actionDemand(staging,action+'随后又打开另一扇门。').beats.length,3)
  }
  assert.equal(actionDemand(staging,'她推开门，打开柜子，扶门倾听。').beats.length,3)
  assert.deepEqual(physicalBeats('她没有推门使门开启。她说“推开门使门打开”。'),[])
})
