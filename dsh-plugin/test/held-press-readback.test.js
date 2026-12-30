import assert from 'node:assert/strict'
import test from 'node:test'
import {actionDemand,stagingDefects} from '../src/storyboard/staging.mjs'

const turn={kind:'prop',cue:'把书页翻得哗哗响',startSec:.25,endSec:1.75}
const press={kind:'prop',cue:'按住',startSec:1.75,endSec:3.55}
const staging={windowSec:4,limit:2,timeline:[turn,press]}
const source='小林把书页翻得哗哗响，老师伸手按住书页'

test('回读同一人继续按住同一物件，保持伸手动作的完整时长',()=>{
  for(const action of [source,source+'，老师继续按住书页。',source+'。老师始终按住书页，目光停在纸上。',
    source.replace('伸手','右手')+'；老师右手持续按住书页。']){
    const {beats,minimumSec}=actionDemand(staging,action)
    assert.deepEqual(beats.map(b=>b.verb),[turn.cue,press.cue],action)
    assert.equal(beats[1].ms,action.includes('伸手')?1800:1500)
    assert.equal(minimumSec,4)
    assert.deepEqual(stagingDefects(staging,{action}),[])
  }
})

test('真实的下一次接触、换人、换手、换目标或松开后再按都计入',()=>{
  for(const action of [source+'，老师按住书页。',source+'，老师重新按住书页。',source+'，小林继续按住书页。',
    source+'，老师继续按住封皮。',source+'，老师继续按住另一张书页。',source+'，老师松手，老师继续按住书页。',
    source.replace('伸手','右手')+'，老师左手继续按住书页。']){
    assert.match(stagingDefects(staging,{action})[0],/按住 → 按住 超出 2 个落点/u,action)
  }
})

test('预排明确两次按压或缺少按压依据时，回读不合并',()=>{
  for(const timeline of [[turn,press,press],[turn]]){
    const {beats}=actionDemand({...staging,timeline},source+'，老师继续按住书页。')
    assert.deepEqual(beats.map(b=>b.verb),[turn.cue,press.cue,press.cue])
  }
})
