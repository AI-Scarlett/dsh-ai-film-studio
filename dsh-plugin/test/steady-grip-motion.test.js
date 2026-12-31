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

test('榜文内的多句动作不计现场，保留书写和前后实物动作及偏移',()=>{
 const notice='〈来人抬起手，随后走出大门。〉'
 const action='他拿起笔写下'+notice+'然后走出院子。'
 const state=session()
 motionEvidence(state,{id:'M1',action})
 assert.ok(clauses(state).includes('他拿起笔写下'))
 assert.ok(clauses(state).includes('然后走出院子'))
 for(const task of state.tasks.values()){
  assert.equal(task.action,action)
  assert.equal(action.slice(task.at,task.at+task.clause.length),task.clause)
  assert.doesNotMatch(task.clause,/来人|随后走出|〈|〉/u)
 }
 const beats=physicalBeats(action)
 assert.ok(beats.some(b=>b.verb==='走出' && b.end===action.lastIndexOf('走出')+2))
 assert.equal(beats.filter(b=>b.verb==='走出').length,1)
 const only=session()
 motionEvidence(only,{id:'M2',action:'榜上可见〈限带三件，来客交了四件。〉'})
 assert.deepEqual(clauses(only),[])
 assert.deepEqual(physicalBeats('榜上可见'+notice),[])
})
test('未闭合或嵌套的书面符号不遮掉动作',()=>{
 for(const line of ['写着〈开门，然后走出院子。','写着〈旧〈新〉随后走出。〉','〈〈随后走出大门。〉〉']){
  assert.ok(physicalBeats(line).some(b=>b.verb==='走出'))
 }
})

test('准备姿势紧接精细操作计一次，不因模型漏登或重复登记改变估时',()=>{
  for(const clause of ['她俯身对焦','师傅探身拧紧螺丝','阿梅低头穿针引线','俯首仔细校准仪表']){
    const state=session(),action='门开了，'+clause+'。他转身。'
    const evidence=motionEvidence(state,{id:'M1',action},'','',['师傅','阿梅'])
    const beats=physicalBeats(action,'',evidence)
    assert.equal(clauses(state).includes(clause),false)
    assert.deepEqual(beats.map(b=>b.kind),['precision','posture'])
    assert.equal(beats[0].ms,2700)
    assert.equal(beats[0].end,action.indexOf('。'))
    assert.ok(clauses(state).includes('门开了'))
  }
})

test('含否定、指令、意图、复现、额外支撑动作或引文的精细操作不启用直接判定',()=>{
  for(const action of ['灯光师俯身对焦','她并未俯身对焦','让她俯身对焦','她准备俯身对焦','她俯身对焦，另一人俯身对焦',
    '她蹲下俯身对焦','他俯身对焦后抬头','他说“俯身对焦”。','告示上写着〈低头穿针〉']){
    const state=session()
    assert.deepEqual(motionEvidence(state,{id:'M1',action}),[],action)
    if(!/[“〈]/u.test(action))assert.ok(state.tasks.size,action)
  }
})
