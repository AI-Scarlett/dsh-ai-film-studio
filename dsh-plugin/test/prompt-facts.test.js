import test from 'node:test'
import assert from 'node:assert/strict'
import {validShotIR} from './fixtures/shot-ir.mjs'
import {bilingualImageErrors} from '../src/storyboard/prompt-facts.mjs'
import {compileImagePrompt} from '../src/storyboard/image-prompt-compiler.mjs'
import {compileShotPrompt} from '../src/storyboard/video-prompt-compiler.mjs'
import {assembleBody} from '../src/storyboard/prompt-body.mjs'

test('bilingual sheets reconcile asserted optics, side, light and literal lettering',()=>{
  const prompt_zh='角色位于画面左，主光来自右侧，50毫米镜头，画面为16：9画幅，色温 5500K，光圈 f/4，28岁，招牌写着“老街”。'
  const prompt_en='Character on screen left, key light from the right, lens: 50mm, 16:9 aspect, 5500 K, f/4.0, 28-year-old. Sign reads “老街”.'
  assert.deepEqual(bilingualImageErrors({prompt_zh,prompt_en}),[])
  const errors=bilingualImageErrors({prompt_zh,prompt_en:'Character on screen right, key light from the left, 35mm lens, 9:16 ratio, 4200 K, f/2, 30 years old. Sign says “Old Street”.'})
  for(const fact of ['焦距','色温','画幅','年龄','光圈','主体画面侧','主光方向','画面原字'])assert.ok(errors.some(e=>e.includes(fact)),fact)
  assert.deepEqual(bilingualImageErrors({prompt_zh:'35mm厚，主光来自左边，另一盏主光来自右边',prompt_en:'50mm lens, key light from the left'}),[])
  const result=compileImagePrompt({prompt_zh,prompt_en:'35mm lens'})
  assert.equal(result.status,'blocked')
  assert.equal(result.prompt,'')
})

test('negative prompt stays archived unless host declares the request field',()=>{
  const input={prompt_zh:'手握黄铜钥匙',action:'开门',negative_prompt:'oversaturation',image_model:'negative_prompt'}
  for(const negative_field of [undefined,'bad_field','negative_prompt']){
    const out=compileImagePrompt(input,{mode:'keyframe',imageCapability:{negative_field}})
    assert.equal(out.status,'draft')
    assert.match(out.negative_prompt,/oversaturation/u)
    assert.deepEqual(out.request_fields,{prompt:out.prompt,...(negative_field==='negative_prompt'?{negative_prompt:out.negative_prompt}:{})})
  }
})

test('purpose survives final delivery and cannot turn image style into identity or voice',()=>{
  for(const vendor of ['happyoyster15@web','seedance25@vercel-gateway']){
    const compile=purpose=>{
      const ref={asset_id:'C1',name:'Lin',role:'identity_face',view:'front',purpose}
      const shot=validShotIR({duration_sec:5,ai_mode:'multi_ref',reference_images:[ref],refs:['C1']})
      return compileShotPrompt(shot,{vendor,modality:'multi_ref',assets:{characters:[ref]},deliveryKind:'prompt_text'})
    }
    const style=compile('style')
    assert.equal(style.status,'success')
    assert.equal(style.reference_list[0].purpose,'style')
    assert.match(style.compiled_prompt,/仅取画风/u)
    assert.doesNotMatch(style.compiled_prompt,/保持身份外观|各自音色|人物身份/u)
    const identity=compile('identity')
    assert.equal(identity.compiled_prompt.split(identity.reference_list[0].slot).length,2)
    const prior=compile('start_frame')
    assert.equal(prior.asset_manifest[0].purpose,'continuity')
    assert.match(prior.compiled_prompt,/前后镜衔接/u)
    assert.ok(!prior.asset_manifest.some(r=>r.role==='start_frame'))
    assert.ok(compile('voice').errors.some(e=>e.includes('声音不可占用图像')))
  }
})

test('text begins with context, supplied frames prioritize motion, audio and video retain modality',()=>{
  const shot=validShotIR({reference_videos:[{purpose:'camera'}],reference_audios:[{purpose:'voice'}]})
  const body=modality=>assembleBody(shot,{lang:'en'},{},[],false,[],{modality})
  for(const modality of ['i2v','start_end','t2v']){
    const {body:text,sections}=body(modality)
    assert.ok(text.includes(sections.action) && text.includes(sections.scene))
    assert.equal(text.indexOf(sections.scene)<text.indexOf(sections.action),modality==='t2v')
    assert.doesNotMatch(text,/Video reference|Audio reference/u)
  }
  const {sections}=body('multi_ref')
  assert.match(sections.subjects,/Video reference 1 \(camera only\)/u)
  assert.match(sections.sound,/Audio reference 1 \(voice only\)/u)
})
