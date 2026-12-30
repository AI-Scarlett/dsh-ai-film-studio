import test from 'node:test'
import assert from 'node:assert/strict'
import {heldLedgerGaps} from '../src/crew/reference-coverage.mjs'
import {repairTargets} from '../src/crew/first-pass.mjs'
import {roomTone} from '../src/production/shot-master.mjs'

const clip=id=>({id,sourceKind:'crew',shotIR:{director:{scene_id:'L1'}}})
function fixture(){
  return [[{prop_id:'P4',name:'小夏自己的杯',state_timeline:[{shot_id:'A',holder:'C1'}]}],clip('A'),
    {...clip('B'),action:'小夏手持杯，杯停在身前。',performances:[
      {shot_id:'B',character_id:'C1',start_pose:'手持杯站在柜前。',end_pose:'杯停在身前。'}]}]
}
test('后镜持物有表演和动作双重依据但缺逐镜登记，只退回09，不自动造状态',()=>{
  const args=fixture(),prior=structuredClone(args)
  const [message]=heldLedgerGaps(...args)
  assert.match(message,/P4.*state_timeline.*C1/u)
  const {tasks}=repairTargets({}, {clips:[args[2]],issues:[{clipId:'B',severity:'error',code:'missing_asset',responsible_agent:'09',message}]})
  assert.deepEqual([...tasks.keys()],['09'])
  assert.equal(tasks.get('09').get('B'),message)
  assert.deepEqual(args,prior)
})
test('已经登记、同名道具、否定、离手、异场或仅一处提到不推断持续持有',()=>{
  for(const modify of [
    ps=>ps[0].state_timeline.push({shot_id:'B',holder:'C2'}),
    ps=>ps.push({name:'另一只杯'}),
    ps=>ps[0].state_timeline[0].offscreen=true,
    (ps,a,b)=>b.performances[0].start_pose='没有手持杯',
    (ps,a,b)=>b.performances[0].end_pose='放下杯',
    (ps,a,b)=>b.action='看着对方',
    (ps,a,b)=>b.shotIR.director.scene_id='L2',
    (ps,a,b)=>b.performances[0].character_id='C2'
  ]){
    const args=fixture()
    modify(...args)
    assert.deepEqual(heldLedgerGaps(...args),[])
  }
})
test('混音限制不指定新声源并服从明确静音',()=>{
  const cue='无画外音；环境声保持克制，不遮对白。'
  assert.match(roomTone(cue,{},{audioMode:'native_sync'}),/仅限已有环境声.*不额外添加声源/u)
  assert.equal(roomTone(cue,{},{audioMode:'mute'}),'')
})
