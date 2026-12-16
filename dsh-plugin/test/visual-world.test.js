import test from 'node:test'
import assert from 'node:assert/strict'
import {compileImagePrompt,compileBoundaryFrame} from '../src/storyboard/image-prompt-compiler.mjs'
import {compileProjectPrompts} from '../src/storyboard/video-prompt-compiler.mjs'
import {buildBoardPack} from '../src/exporters/prompt-pack-markdown.mjs'
import {validShotIR} from './fixtures/shot-ir.mjs'
import {checkWorldRewrite} from '../src/storyboard/visual-world.mjs'

const world_defaults={exact_era:'1998年',region:'成都',country:'中国',architecture:'砖混住宅',props:'搪瓷工艺',costume:'棉布夹克',lighting:'钨丝灯',tone_style:'现代数字摄影，冷调低饱和',ethnicity:'项目默认族群',forbidden_items:'智能手机、二维码'}
const options={deliveryKind:'prompt_text',modality:'t2v'}
test('world settings reach the appropriate sheets without inferring ethnicity from location',()=>{
  const make=(kind,prompt)=>compileImagePrompt({kind,prompt,world_defaults,ethnicity:'角色单独设定'})
  const actor=make('character','青年，深蓝色长裤')
  assert.match(actor.prompt,/^人物三视图白底.*1998年.*成都.*角色单独设定.*棉布夹克/)
  assert.doesNotMatch(actor.prompt,/砖混住宅|项目默认族群|搪瓷工艺/)
  const scene=make('scene','街角雨夜'), prop=make('prop','白色铁杯')
  assert.match(scene.prompt,/1998年.*砖混住宅.*钨丝灯/)
  assert.match(prop.prompt,/1998年.*搪瓷工艺/)
  for(const output of [scene,prop]) {
    assert.doesNotMatch(output.prompt,/族群|角色单独设定|棉布夹克/)
    assert.match(output.negative_prompt,/智能手机/)
  }
  assert.equal(make('prop','一部智能手机').status,'blocked')
  assert.equal(make('scene','桌面没有智能手机').status,'draft')
})
test('frame, compiled text and exported notes retain the same project, conflicts are blocked',()=>{
  const shot=validShotIR({duration_sec:5,tone_style:'旧影调',start_state:'她站在门口'})
  const meta={world_defaults,vendors:['seedance25@vercel-gateway'],modalities:['t2v']}
  assert.match(compileBoundaryFrame(shot,'start',{world_defaults}).prompt,/1998年.*成都/)
  const compile=(s)=>compileProjectPrompts({shots:[s],meta},'',options)[0]
  const out=compile(shot)
  assert.equal(out.status,'success',out.errors.join())
  assert.match(out.compiled_prompt,/1998年.*成都.*现代数字摄影/)
  assert.doesNotMatch(out.compiled_prompt,/项目默认族群|旧影调|怀旧胶片/)
  assert.ok(checkWorldRewrite('成都，中国',world_defaults,'zh').length)
  const bad=compile({...shot,image_description:'她用微信扫码支付'})
  assert.equal(bad.status,'failed');assert.match(bad.errors.join(),/微信|扫码支付/)
  const pack=buildBoardPack({shots:[shot],meta,assets:{props:[{name:'手机',prompt:'一部智能手机'}]}})
  assert.match(pack.markdown,/故事年代：1998年/)
  assert.equal(pack.structured.assets.props[0].prompt_zh,'')
  assert.equal(pack.structured.draft,true)
})
