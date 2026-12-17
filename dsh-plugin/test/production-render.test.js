import test from 'node:test'
import assert from 'node:assert/strict'
import {renderClip} from '../src/production/render.mjs'
import {vendorCapabilities} from '../src/storyboard/vendor-capabilities.mjs'
import {lintPromptPackSegment} from '../src/exporters/final-prompt.mjs'

const source={toneStyle:'写实，青灰色自然光',characters:[{id:'c',name:'修钟师',text:'板寸，左臂有星形纹身。'}]}
const bindings=[{id:'c',name:'修钟师',kind:'character',picture:1,subject:1},{id:'p',name:'铜钟',kind:'prop',picture:2}]
const base={id:'test',vendor:'minimax-h3@api',action:'修钟师握住铜钟，慢慢拧紧发条',durationSec:6,bindings}
const speech={mode:'on_screen',speechRoute:'native',speaker:'修钟师',dialogue:'听，走起来了！',timbre:'沙哑',tone:'欣喜',rate:3.5,sfx:'齿轮咔哒声',sfxRoute:'native',music:'钢琴',musicRoute:'native'}
const keyframe={kind:'keyframe',name:'上弦首帧',id:'key'}

test('17 model profiles produce lintable text with appropriate refs, timelines and native audio',()=>{
  const profiles=vendorCapabilities()
  assert.equal(profiles.length,17)
  for (const profile of profiles) {
    const en=profile.lang==='en'
    const mode=['ref_video','multi_ref','t2v','i2v','multi_shot'].find(m=>profile.modes.includes(m))
    const refs=mode==='t2v'?[]:mode==='i2v'?[keyframe]:bindings.map((b,i)=>en?{...b,name:['Watchmaker','Bell'][i]}:b)
    const durationSec=profile.duration.enum?.[0] || 6
    const track=profile.supports_audio ? {...speech,...(en?{speaker:'Watchmaker',timbre:'husky',tone:'delighted',sfx:'ticking',music:'piano'}:{})} : {...speech,mode:'post',speechRoute:'post',musicRoute:'post',sfxRoute:'post'}
    const result=renderClip(en?{toneStyle:'cool natural light'}:source,{...base,action:en?'The watchmaker winds a bell':base.action,bindings:refs,audio:track,durationSec},{vendor:profile.id,modality:mode})
    assert.deepEqual(result.issues.filter(i=>i.severity==='error'),[],profile.id)
    assert.equal(result.modality,mode)
    assert.equal(result.prompt.includes(speech.dialogue),profile.supports_audio)
    assert.equal(result.prompt.includes(en?'piano':'钢琴'),profile.supports_audio)
    const check=lintPromptPackSegment({compiled_prompt:result.prompt,reference_list:result.referenceList,prompt_dialect:result.dialect,mode,duration_sec:durationSec,tone_style:result.toneStyle})
    assert.deepEqual(check.errors,[],profile.id)
  }
})

test('H3 binds identity, preserves source tone and emits just the native line once',()=>{
  const {prompt,issues}=renderClip(source,{...base,audio:speech,action:'画面动作（字幕：“上弦”）：修钟师拧紧发条，开口说道：“听，走起来了！”'})
  assert.deepEqual(issues,[])
  assert.equal(prompt.split('\n').length,6)
  assert.match(prompt,/^subject_definitions: <Picture 1> <Subject 1> 修钟师：左臂有星形纹身；<Picture 2> 铜钟/u)
  assert.match(prompt,/^summary: .*影调风格：写实，青灰色自然光。$/mu)
  assert.equal(prompt.split(speech.dialogue).length,2)
  assert.match(prompt,/^overall_soundscape: .*沙哑，欣喜，每秒约3.5字.*齿轮咔哒声$/mu)
  assert.doesNotMatch(prompt,/画面动作|上弦|0-6s|false|undefined|null/u)
})

test('sound routing never suppresses natural eating, invents speech, or leaks post tracks',()=>{
  const action='修钟师咬下一口面包'
  for(const mode of ['mute','post','ambience','voice_over']) {
    const native=mode==='voice_over'
    const audio={...speech,mode,speechRoute:native?'native':mode==='post'?'post':'none',musicRoute:'post'}
    const {prompt}=renderClip(source,{...base,action,audio})
    assert.equal(prompt.includes(speech.dialogue),native)
    assert.equal(prompt.includes('画外音'),native)
    assert.equal(prompt.includes('齿轮咔哒声'),mode!=='mute')
    assert.match(prompt,/咬下一口面包/u)
    assert.doesNotMatch(prompt,/闭口|钢琴|静音/u)
  }
})

test('vocal cues do not replay visual actions across split lines',()=>{
  const audio={...speech,tone:'大步逼近喝道；语气坚决'}
  const first=renderClip(source,{...base,action:'修钟师大步逼近喝道，语气坚决',audio}).prompt
  assert.match(first,/^detailed_description: 修钟师大步逼近。$/mu)
  assert.match(first,/^overall_soundscape: .*喝道，语气坚决/mu)
  const last=renderClip(source,{...base,action:'修钟师站定',audio}).prompt
  assert.doesNotMatch(last,/大步逼近/u)
})

test('one real keyframe selects i2v, conflicting frames and fabricated upload groups block',()=>{
  const {prompt,modality,referenceList}=renderClip(source,{...base,bindings:[keyframe]})
  assert.equal(modality,'i2v')
  assert.deepEqual(referenceList,[])
  assert.doesNotMatch(prompt,/Picture|Subject/u)
  for (const [patch,code] of [[{bindings:[keyframe,...bindings]},'frame_conflict'],[{bindings:[],modality:'ref_video'},'missing_reference'],[{bindings,modality:'i2v'},'missing_keyframe'],[{bindings:[bindings[0],bindings[0]]},'invalid_binding'],[{durationSec:18},'duration']]) {
    assert.ok(renderClip(source,{...base,...patch}).issues.some(i=>i.code===code && i.clipId===base.id),code)
  }
})

test('English drafts preserve untranslated direction, dialogue and stable reference names',()=>{
  const result=renderClip(source,{...base,audio:speech},{vendor:'veo31@gateway'})
  assert.deepEqual(result.issues.filter(i=>i.severity==='error').map(i=>i.code),['translation_required'])
  assert.match(result.prompt,/@（character reference image）Reference 1/u)
  assert.match(result.prompt,/Tone & Style: 写实，青灰色自然光\./u)
  assert.ok(result.prompt.includes(speech.dialogue))
  assert.deepEqual(result.referenceList.map(r=>r.prompt_name),['Reference 1','Reference 2'])
})
