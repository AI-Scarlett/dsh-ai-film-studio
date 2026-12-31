import test from 'node:test'
import assert from 'node:assert/strict'
import {validateRewrittenPrompt} from '../src/storyboard/prompt-integrity.mjs'
import {assembleBody,dialogueContent} from '../src/storyboard/prompt-body.mjs'
import {formatDeliveryPrompt,lintPromptPackSegment} from '../src/exporters/final-prompt.mjs'
import {lintCompiledPrompt} from '../src/storyboard/prompt-linter.mjs'

const base={duration_sec:5,text_in_frame:'开业',text_delivery:'first_frame',first_frame_image:'registered',audio_mode:'mute'}
const spoken={dialogue:'开业',dialogue_speaker:'小林',audio_mode:'native_sync'}
const check=(body,extra={})=>validateRewrittenPrompt({shot:{...base,...extra},text:body+'影调风格：暖色。',dialect:{lang:'zh'}}).errors

test('只豁免已带字首帧中逐字匹配且有视觉依据的牌面，不能豁免同字发言',()=>{
  for(const raw of ['“开业”','「开业」','『开业』','"开业"']){
    assert.deepEqual(check('招牌写着'+raw+'。'),[])
    assert.ok(check('他低语'+raw+'。').length)
    assert.ok(check('招牌写着'+raw+'。他低语'+raw+'。').length)
  }
  for(const patch of [{text_delivery:'post'},{first_frame_image:''},{no_text:true},{text_in_frame:'开业！'},{text_delivery:undefined}]){
    assert.ok(check('招牌写着“开业”。',patch).length)
  }
  assert.deepEqual(check('招牌写着“开业”。小林说『开业』。',spoken),[])
  assert.ok(check('招牌写着“开业”。小林开口。',spoken).length)
  assert.ok(check('小林说话，招牌写着“开业”。',{...spoken,text_delivery:'post'}).length)
  assert.ok(check('招牌写着“开业”。小王说『开业』。',spoken).length)
  assert.ok(check('小林说『开业』。小林说「开业」。',spoken).length)
})

test('嵌套引语保留内层字面量，带引号的句末词不剥落',()=>{
  const dialogue='他说『开业』'
  assert.equal(dialogueContent({dialogue}),dialogue)
  assert.deepEqual(check('小林说「他说『开业』」。',{...spoken,dialogue}),[])
  assert.deepEqual(check('小林说『他说“开业”』。',{...spoken,dialogue:'他说“开业”'}),[])
  assert.ok(check('小林说『他说“开张”』。',{...spoken,dialogue:'他说“开业”'}).length)
})

test('角引号未闭合、闭合顺序颠倒、跨行或多余的后引号会在编译和导出同时报告',()=>{
  for(const text of ['他低语『请进。','他低语「请进。','他低语『请「进』」。','他低语『请\n进』。','他低语请进」。']){
    const compiled_prompt=text+'影调风格：暖色。'
    assert.match(lintCompiledPrompt(compiled_prompt).errors.join(' '),/引号/)
    assert.match(lintPromptPackSegment({compiled_prompt}).errors.join(' '),/引号/)
  }
  const quote='『“0-8秒”是他说的原话』'
  const result=formatDeliveryPrompt({compiledPrompt:'小林说'+quote+'。',toneStyle:'暖色'})
  assert.ok(result.includes(quote))
  assert.deepEqual(lintPromptPackSegment({compiled_prompt:result}).errors,[])
})

test('组装镜头时只清理对白副本，静音和原声均保留首帧牌面',()=>{
  for(const silent of [true,false]){
    const shot={...base,...spoken,image_description:'招牌写着“开业”。小林说『开业』。'}
    const {body}=assembleBody(shot,{lang:'zh'},{},[],silent,[])
    assert.ok(body.includes('招牌写着“开业”'))
    assert.equal((body.match(/开业/gu)||[]).length,silent?1:2)
  }
})

test('跨镜内引只保护逐字原生旁白，外引缺失、其他通道及新增残句仍报错',()=>{
  const audio={mode:'voice_over',speechRoute:'native',dialogue:'他说：“回来。'}
  const quoted='旁白画外音，画内人物不驱动对白口型：“'+audio.dialogue+'”'
  const errors=(speech,track=audio)=>lintPromptPackSegment({compiled_prompt:speech+'。影调风格：暖色。'},track).errors
  assert.deepEqual(errors(quoted),[])
  for(const text of [quoted.slice(0,-1),quoted+'。她说『再见。',quoted.replace('回来','回家'),'招牌：“'+audio.dialogue+'”'])
    assert.match(errors(text).join(' '),/引号/)
  for(const track of [{...audio,mode:'on_screen'},{...audio,speechRoute:'post'},{}])
    assert.match(errors(quoted,track).join(' '),/引号/)
})
