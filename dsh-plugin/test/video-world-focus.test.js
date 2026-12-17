import test from 'node:test'
import assert from 'node:assert/strict'
import {worldFields,visualContext,checkWorldRewrite} from '../src/storyboard/visual-world.mjs'
import {compileProjectPrompts} from '../src/storyboard/video-prompt-compiler.mjs'
import {validShotIR} from './fixtures/shot-ir.mjs'

const world_defaults={
  exact_era:'1998年',country:'中国',region:'北方农村',culture:'乡土家庭伦理',
  architecture:'老院门、煤棚、厨房',technology:'传统土灶与煤油灯',
  costume:'盘扣旧棉袄、碎花围裙',transport:'自行车、公交车',props:'铝提桶、瓷碗、红纸包',
  lighting:'室外雪光与室内橘红灶火强对比',tone_style:'低饱和纪实摄影',forbidden_items:'智能手机',
}

test('video projects only the global anchors, even with cast, vehicles, props and no explicit lighting',()=>{
  const shot={character_ids:['C1'],prop_ids:['P1'],scene_name:'街道',image_description:'老院门前，老人手提铝提桶'}
  assert.deepEqual(worldFields('video',world_defaults,shot).map(([k])=>k),['exact_era','country','region'])
  const text=visualContext('video',world_defaults,shot,false,shot.image_description)
  assert.equal(text,'年代：1998年；国家：中国；地域：北方农村')
  assert.equal(visualContext('video',world_defaults,shot,false,text),'')
  assert.deepEqual(checkWorldRewrite(text,world_defaults,'zh'),[])
  assert.equal(checkWorldRewrite('1998年，中国',world_defaults,'zh').length,1)
  assert.match(checkWorldRewrite(`${text}，老人拿起智能手机`,world_defaults,'zh').join(),/智能手机/)
  assert.match(visualContext('keyframe',world_defaults,shot),/厨房.*橘红灶火.*碎花围裙.*红纸包.*公交车/)
})

test('compiled video retains the visible shot, bound costume, local light and tone without inventory spill',()=>{
  const shot=validShotIR({duration_sec:5,image_description:'老院门前，老人手提铝提桶',lighting:'冷蓝雪光，无暖光',
    visual_specs:[{zh:'藏青旧棉袄',en:'navy padded coat'}]})
  const [out]=compileProjectPrompts({shots:[shot],meta:{world_defaults}},'seedance25@vercel-gateway',{deliveryKind:'prompt_text',modality:'t2v'})
  assert.equal(out.status,'success',out.errors.join())
  for(const term of ['老院门','铝提桶','冷蓝雪光','藏青旧棉袄','1998年','中国','北方农村','低饱和纪实摄影']) assert.ok(out.compiled_prompt.includes(term),term)
  assert.doesNotMatch(out.compiled_prompt,/厨房|灶火|煤油灯|瓷碗|红纸包|碎花围裙|家庭伦理|公交车/)
})
