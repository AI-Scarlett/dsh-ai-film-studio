import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parsePack} from '../src/production/audit.mjs'
import {roomTone} from '../src/production/shot-master.mjs'
const mode=body=>parsePack('### 镜头 CLIP_001｜8秒\n```text\n'+body+'\n```\n')[0].mode
test('Off-screen light refers to the lamp, not to the voice',()=>{
  for(const label of ['off-screen soft key light','offscreen directional fill lighting','off screen softbox']){
    const visual='Light source: '+label+' on screen left. '
    assert.equal(mode(visual+'On-screen dialogue with synchronized lips by Chen: "爸。"'),'on_screen')
    assert.equal(mode(visual+'Off-screen voice of Li: "爸。"'),'voice_over')
    assert.equal(mode(visual+'旁白：「先走。」'),'voice_over')
    assert.equal(mode(visual+'他说『off-screen voice』'),'on_screen')
    assert.equal(mode(visual),'none')
  }
  assert.equal(mode('Off-screen voice of Wang. On-screen dialogue with synchronized lips by Chen: "爸。"'),'ambiguous')
  assert.equal(mode('off-screen: "回来吧。"'),'voice_over')
})
test('explicit room tone with a ban on invented foley requires a confirmed room and an empty track',()=>{
  const cue='保留候诊室自然底噪，不另造设备声'
  const run=(context,track={},text=cue)=>roomTone(text,track,{audioMode:'native_sync'},context)
  assert.equal(run(['候诊室内，两人并坐。']),cue)
  assert.equal(run(['街口']),'')
  assert.equal(run(['候诊室'],{sfx:'设备声',sfxRoute:'native'}),'')
  assert.equal(run(['候诊室'],{},'建议'+cue),'')
  assert.equal(run(['候诊室'],{},cue+'；禁止环境声'),'')
})
