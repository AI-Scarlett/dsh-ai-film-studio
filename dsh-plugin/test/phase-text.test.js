import test from 'node:test'
import assert from 'node:assert/strict'
import {renderClip} from '../src/production/render.mjs'
import {compileShotPrompt} from '../src/storyboard/video-prompt-compiler.mjs'
import {validShotIR} from './fixtures/shot-ir.mjs'

const action='阿玉右手握住门把，阿玉按下门把，门停在半开处'
const action_phases=[
  {t:'00:00–00:02',motion:'右手握住门把',actor:'阿玉'},
  {t:'2秒至5秒',motion:'阿玉按下门把'},
  {t:'5-6s',motion:'门停在半开处'}
]
const dialogue='等  一下，0-2s 是什么？'
const clip={id:'A',action,action_phases,durationSec:6,
  audio:{mode:'voice_over',speechRoute:'native',speaker:'母亲',dialogue},
  staging:{speech:{startSec:2.2,endSec:3.5,limitSec:5}}}
const render=(vendor,patch={},modality='t2v')=>renderClip({toneStyle:'自然光'},{...clip,...patch},{vendor,modality})
const seed='seedance25@vercel-gateway',h3='minimax-h3@api'

test('approved phases reach Seedance and PixVerse verbatim, fixed dialogue never creates a camera beat',()=>{
  for(const vendor of [seed,'pixverse-v7@wavespeed']){
    const old=render(vendor,{action_phases:[]})
    const {prompt,issues}=render(vendor)
    assert.deepEqual(issues.filter(i=>i.severity==='error'),[])
    assert.match(old.prompt,/0s?-6s/u)
    assert.ok(prompt.includes(vendor===seed?'0-2s 阿玉右手握住门把。2-5s 阿玉按下门把。5-6s 门停在半开处':'[0s-2s] 阿玉右手握住门把。[2s-5s] 阿玉按下门把。[5s-6s] 门停在半开处'))
    for(const fact of [...action.split('，'),dialogue])assert.equal(prompt.split(fact).length,2)
    assert.match(prompt,/母亲画外音，画内人物不驱动对白口型，第2.2秒起声，第5秒前收声/u)
    assert.doesNotMatch(prompt,/第3.5秒|开口|0s?-6s/u)
  }
})
test('stale, broken or ungrounded phases cannot insert a motion, remove a qualifier or change the clock',()=>{
  const baseline=render(seed,{action_phases:[]}).prompt
  for(const change of [{motion:'阿玉转身离去'},{t:'3-5s'},{t:'1-5s'},{t:'2-8s'},{motion:'按下门把',actor:'邻居'}]){
    const phases=structuredClone(action_phases)
    Object.assign(phases[1],change)
    assert.equal(render(seed,{action_phases:phases}).prompt,baseline)
  }
  const negative=action.replace('阿玉按下','阿玉没有按下')
  assert.ok(render(seed,{action:negative}).prompt.includes(negative))
})
test('frame prompts identify slots once, H3 separates motion and voice, silent takes omit speech bounds',()=>{
  const bindings=['start','end'].map(boundary=>({kind:'keyframe',boundary,id:boundary,name:boundary}))
  const {prompt,issues}=render(h3,{bindings},'start_end')
  assert.deepEqual(issues.filter(i=>i.severity==='error'),[])
  assert.equal(prompt.split('\n').length,6)
  assert.match(prompt,/^subject_definitions: 沿用首尾帧中的主体$/mu)
  assert.match(prompt,/^detailed_description: .*首帧静帧.*尾帧静帧.*握住门把.*按下门把.*半开处/mu)
  assert.match(prompt,/^overall_soundscape: 母亲画外音.*第2.2秒起声.*第5秒前收声/mu)
  assert.equal(prompt.split('握住门把').length,2)
  const silent=render(seed,{audio:{...clip.audio,mode:'mute',speechRoute:'post'}})
  assert.doesNotMatch(silent.prompt,/起声|收声|等  一下|母亲/u)
})
test('a multi-phase operation defers its target and physical landing until the last phase in final model text',()=>{
  const shot=validShotIR({duration_sec:8})
  Object.assign(shot.actions[0],{object_state_after:'fingertip now fully extended'})
  Object.assign(shot.action_phases[0],{force_direction:'upward force',object_state_before:'finger curled'})
  Object.assign(shot.action_phases[1],{resistance:'light resistance',movement_distance:'two centimeters'})
  for(const vendor of [seed,h3,'veo31@gateway']){
    const item=compileShotPrompt(shot,{vendor,modality:'t2v',deliveryKind:'prompt_text'})
    assert.equal(item.status,'success',item.errors.join())
    const text=item.compiled_prompt
    assert.match(text,/finger curled.*Lin lifts the forearm.*upward force.*Lin extends the index finger.*light resistance.*two centimeters.*points toward the closed door.*fingertip now fully extended/u)
    assert.doesNotMatch(text,/torso remains still|toes on the tile/u)
    assert.equal(text.split('fingertip now fully extended').length,2)
  }
})

test('短剪入按原阶段出点完成动作，超出剪入范围的生成余量只保持落幅',()=>{
  const {prompt,issues}=render(seed,{editSec:5,action:action.split('，').slice(0,2).join('，'),action_phases:action_phases.slice(0,2)})
  assert.deepEqual(issues.filter(i=>i.severity==='error'),[])
  assert.match(prompt,/前5秒完成本镜动作和对白，余下时间保持收势.*0-2s 阿玉右手握住门把。2-5s 阿玉按下门把。5-6s 保持落幅/u)
  assert.doesNotMatch(prompt,/半开处/u)
  assert.equal(prompt.split(dialogue).length,2)
})
