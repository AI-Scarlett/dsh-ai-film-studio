import test from 'node:test'
import assert from 'node:assert/strict'
import {compileImagePrompt} from '../src/storyboard/image-prompt-compiler.mjs'
import {compileShotPrompt} from '../src/storyboard/video-prompt-compiler.mjs'
import {validShotIR} from './fixtures/shot-ir.mjs'

test('legacy portrait wording is replaced, even with a model preamble',()=>{
  const row=compileImagePrompt({kind:'character',prompt:'人物白底三视图，蓝色雨衣'},{imageModel:'gpt-image'})
  assert.match(row.prompt,/^人物三视图白底，.*全身.*蓝色雨衣/)
  assert.doesNotMatch(row.prompt,/人物白底三视图/)
})

test('HappyOyster Directing emits six sections but no API package',()=>{
  const ref={asset_id:'C1',name:'Lin',role:'identity_face',view:'front'}
  const shot=validShotIR({ai_mode:'multi_ref',duration_sec:5,reference_images:[ref],refs:['C1']})
  const options={vendor:'happyoyster15@web',modality:'multi_ref',assets:{characters:[ref]}}
  const out=compileShotPrompt(shot,{...options,deliveryKind:'prompt_text'})
  assert.equal(out.status,'success',out.errors.join())
  assert.match(out.compiled_prompt,/【世界观】.+【人物】.+【风格】.+【场景】.+【完整脚本】.+【负面清单】/)
  assert.equal(compileShotPrompt(shot,options).status,'failed')
})

test('asset sheets enforce white layouts and type-specific negatives, not keyframes', () => {
  for (const kind of ['character','scene','prop']) {
    const row = compileImagePrompt({kind,prompt:'蓝色，单角度，浅灰底',prompt_en:'blue, single view, gray background',negative_prompt:'畸形手, 拼图, 水印'})
    assert.match(row.prompt_zh,kind === 'character' ? /^人物三视图白底，/ : /纯白底.*四视图/)
    assert.match(row.prompt_en,/pure white background/)
    assert.doesNotMatch(row.prompt_zh+row.prompt_en,/单角度|浅灰底|single view|gray background/)
    assert.equal(row.views.length,kind === 'character' ? 3 : 4)
    assert.doesNotMatch(row.negative_prompt,/拼图/)
    if (kind !== 'character') {
      assert.match(row.negative_prompt,kind === 'scene' ? /路人/ : /手臂/)
      assert.doesNotMatch(row.negative_prompt,/畸形手/)
      assert.match(row.negative_prompt_en,/people/)
    }
  }
  const frame = compileImagePrompt({kind:'character',action:'她抬头'}, {mode:'keyframe'})
  assert.match(frame.prompt,/单幅电影静帧/)
  assert.doesNotMatch(frame.prompt,/纯白底|视图/)
})
