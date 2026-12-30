import test from 'node:test'
import assert from 'node:assert/strict'
import {motionEvidence,reviewMotion} from '../src/production/motion-review.mjs'
import {physicalBeats} from '../src/storyboard/staging.mjs'

const session=()=>({tasks:new Map(),records:{},comprehensive:true})
const clauses=state=>[...state.tasks.values()].map(t=>t.clause)
const grip='夏晴捏着唱机的唱臂'
test('an established grip stays in the action context without acquiring its own timing task',()=>{
  const state=session(),action=grip+'，指尖在唱片上方停住。阿灿打着哈欠从门边走来。'
  assert.deepEqual(motionEvidence(state,{id:'M1',action}),[])
  assert.deepEqual(clauses(state),['指尖在唱片上方停住','阿灿打着哈欠从门边走来'])
  for(const t of state.tasks.values()){
    assert.equal(t.action,action)
    assert.equal(action.slice(t.at,t.at+t.clause.length),t.clause)
  }
  for(const hold of ['左手握着杯柄','她仍捏着那支铅笔','老人手里攥着钥匙','他右手提着纸袋','他拿着一部手机']){
    const s=session()
    motionEvidence(s,{id:'M',action:hold+'，随后转身走向门口。'})
    assert.ok(!clauses(s).includes(hold),hold)
    assert.ok(clauses(s).includes('随后转身走向门口'))
  }
})

test('a grip cannot hide a hand change, lowering, precision task, support change or handoff',()=>{
  for(const action of ['换手捏着唱臂','她捏着唱臂抬起','她捏着唱臂轻轻放下','捏着唱针轻轻落针',
    '他捏着封纸折成风车','孩子扶着床沿下了地','他一把攥紧钥匙','她拿着纸袋递给孩子','他捏着手帕擦拭桌面']){
    const state=session()
    motionEvidence(state,{id:'M1',action:action+'。另一个人微笑。'})
    assert.ok(clauses(state).includes(action),action)
  }
  const action='阿灿把唱针轻轻放下，后退半步，弯腰向夏晴伸出一只手。'
  const evidence=motionEvidence(session(),{id:'M2',action})
  assert.deepEqual(physicalBeats(action,'',evidence).map(t=>t.verb),['放下','后退','弯腰','伸出'])
})

test('a compound clause may add a new destination but cannot bill an existing grip',async()=>{
  const shot={id:'M1',action:grip+'缓慢横移到唱片边沿'}
  for(const cue of ['捏着唱机的唱臂','横移到唱片边沿']){
    const state=session()
    motionEvidence(state,shot)
    const run=()=>reviewMotion({state,selection:{provider:'fixture',model:'offline'},save:()=>{},
      bridge:{stageReview:true,async completeJson({label,system}){
        assert.match(system,/持握/)
        if(label.startsWith('00 '))return {rows:[{index:0,kind:'prop',cue}]}
        return {decision:'pass',issues:[],patches:[]}
      }}})
    if(cue.startsWith('捏着')){
      await assert.rejects(run(),{code:'STAGE_REVIEW_BLOCKED'})
      assert.deepEqual(state.records,{})
    }else{
      assert.equal(await run(),1)
      assert.deepEqual(motionEvidence(state,shot),[{kind:'prop',cue}])
      assert.equal(await run(),0)
    }
  }
})
