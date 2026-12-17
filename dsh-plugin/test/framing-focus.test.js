import test from 'node:test'
import assert from 'node:assert/strict'
import {isFaceCloseFraming,isDetailCloseFraming,lintCompiledPrompt,resolveToneStyle,DEFAULT_TONE_STYLE_ZH} from '../src/storyboard/prompt-linter.mjs'
import {validateIntentSlots} from '../src/storyboard/intent-rules.mjs'
import {validShotIR} from './fixtures/shot-ir.mjs'

const check = shot=>validateIntentSlots(validShotIR(shot),{durationSec:8,modality:'t2v'}).errors.join(';')
test('foot and object details survive framing checks, including continuous upward camera motion',()=>{
  for (const [shot_size,image_description] of [
    ['特写','极低角度特写女孩沾满黄泥的光脚，脚踝有擦伤，镜头上摇至面部近景'],
    ['脚部特写','双脚踩在碎石水泥地上'],
    ['特写','女孩的脚趾微微蜷缩'],
    ['特写','脚部特写上摇到面部近景'],
    ['手部特写','双手系紧鞋带'],
    ['道具特写','铝桶底部的凹痕'],
    ['close-up','Close-up of muddy bare feet, tilting up to her face'],
  ]) {
    const shot={shot_size,image_description}
    assert.equal(isDetailCloseFraming(shot),true,image_description)
    assert.equal(isFaceCloseFraming(shot),false,image_description)
    assert.doesNotMatch(check(shot),/景别裁切越界|单镜不得变景别/)
    assert.deepEqual(lintCompiledPrompt(image_description,shot).errors,[])
  }
})
test('portrait crop rejects visible feet but not a spoken question or audio direction about shoes',()=>{
  const shot={shot_size:'面部特写',image_description:'女孩低头，双脚踩地'}
  assert.match(check(shot),/景别裁切越界/)
  assert.match(lintCompiledPrompt(shot.image_description,shot).errors.join(';'),/景别与身体描写冲突/)
  for(const line of ['阿姨问：“你的鞋子呢？”','旁白：「脚踝疼吗？」','She asks, "Where are your shoes?"','\noverall_soundscape: 鞋子踩过水洼']) {
    assert.deepEqual(lintCompiledPrompt(`面部特写。${line}`,shot).errors,[])
    assert.doesNotMatch(check({...shot,image_description:line}),/景别裁切越界/)
  }
  assert.match(check({shot_size:'脚部特写',dialogue_mode:'on_screen',dialogue:'等等！',native_audio:true}),/禁止切镜或夹带/)
  assert.match(check({shot_size:'脚部特写',camera:'脚部特写切到面部近景'}),/单镜不得变景别/)
})
test('tone fallback derives only from the visible shot, not a mixed world palette',()=>{
  const world_defaults={lighting:'室外冷雪光和室内橘红炉火'}
  assert.equal(resolveToneStyle({world_defaults}),DEFAULT_TONE_STYLE_ZH)
  assert.equal(resolveToneStyle({world_defaults,lighting:'冷蓝雪光'}),'沿用冷蓝雪光，保持色彩与材质连续')
  assert.equal(resolveToneStyle({world_defaults,lighting:'冷蓝雪光',tone_style:'纪实摄影'}),'纪实摄影')
})
