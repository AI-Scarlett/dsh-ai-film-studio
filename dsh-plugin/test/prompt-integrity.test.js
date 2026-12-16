import test from 'node:test'
import assert from 'node:assert/strict'
import {validShotIR} from './fixtures/shot-ir.mjs'
import {compileCachedShot,compileProjectPrompts,compileShotPrompt,resolvePromptRewrite} from '../src/storyboard/video-prompt-compiler.mjs'
import {isCurrentExecutabilityAudit} from '../src/storyboard/prompt-executability.mjs'
import {rewriteStoryboardPrompts,validateRewrittenPrompt} from '../src/storyboard/prompt-rewrite.mjs'
import {capabilityFor} from '../src/storyboard/vendor-capabilities.mjs'

const vendor='veo31@gateway'
const opts={vendor,modality:'t2v',deliveryKind:'prompt_text'}
const spoken=()=>validShotIR({dialogue:'Lin：别走！',dialogue_speaker:'Lin',voice_profile:{timbre:'soft',speaking_rate:'slow'}})
function mockProject(shot) {
  let project={id:'demo',shots:[shot],assets:{},meta:{aspect_ratio:'16:9'}}
  return {getProject:()=>project,saveProject:async data=>{project=data;return data}}
}
const review={reviews:[{shot_id:'S1',passed:true,issues:[]}]}
const candidate='Fixed eye-level medium shot. Lin stands beside the desk in soft overhead light, raises her right hand from hip to chest and points toward the closed door, index finger extended. Her lips move in sync as she speaks softly in Mandarin: "别走！". Tone & Style: cool natural light.'

test('Prompt text protects dialogue, hides rig fields and honors explicit dubbing',()=>{
  const shot=spoken()
  const en=compileShotPrompt(shot,opts)
  assert.equal(en.status,'success',en.errors.join(';'))
  assert.match(en.compiled_prompt,/"别走！"/)
  assert.doesNotMatch(en.compiled_prompt,/Lin：|left shoe|both shoes|torso remains still|right forearm, right index finger/)
  const silent=compileShotPrompt({...shot,action_phases:[{...shot.action_phases[0],motion:'Lin speaks "别走！"'}]}, {...opts,vendor:'runway45@magnific',audioMode:'silent_for_dubbing'})
  assert.equal(silent.status,'success',silent.errors.join(';'))
  assert.equal(silent.audio_mode,'silent_for_dubbing')
  assert.doesNotMatch(silent.compiled_prompt,/别走|speaks|lip movement/)
  assert.equal(shot.dialogue,'Lin：别走！')
})

test('A rewrite cannot change tone, drop the line, replace a subject or hide a broken timeline',()=>{
  const capability=capabilityFor('happywan@replicate')
  const segment={duration_sec:8,dialogue:'小禾：别走！',dialogue_speaker:'小禾',tone_style:'暖色',subjects:[{name:'小禾'}]}
  const valid='0-4s 小禾抬头。4-8s 小禾轻声说：“别走！”影调风格：暖色。'
  const validate=text=>validateRewrittenPrompt({text,capability,segment,modality:'t2v'})
  assert.equal(validate(valid).ok,true)
  for(const text of ['0-1s 海面上空无一人。影调风格：黑白。',valid.replace('别走！','快走！'),valid.replace('暖色','冷色'),valid.replaceAll('小禾','老板'),valid.replace('4-8s','5-7s'),valid.replace('0-4s','35-50mm')]) assert.equal(validate(text).ok,false,text)
})

test('English translation is not ready until independently reviewed; replay re-audits the actual final text',async()=>{
  const shot={...spoken(),image_description:'林站在书桌旁面对紧闭的门',tone_style:'冷色自然光'}
  const original=compileShotPrompt(shot,opts)
  assert.equal(original.requires_translation,true,original.errors.join(';'))
  assert.equal(original.compiled_prompt,'')
  const store=mockProject(shot)
  const calls=[]
  const bridge={completeJson:async ({label})=>{calls.push(label); return label.startsWith('提示词守恒复审') ? review : {rewrites:[{shot_id:'S1',prompt:candidate}]}}}
  const result=await rewriteStoryboardPrompts({bridge,store,projectId:'demo',...opts})
  assert.equal(result.succeeded,1,JSON.stringify(result.results[0].errors))
  assert.equal(calls.length,2)
  const board=store.getProject()
  const [rebuilt]=compileProjectPrompts(board,vendor,opts)
  assert.equal(rebuilt.compiled_prompt,candidate,JSON.stringify(rebuilt.errors))
  assert.equal(rebuilt.prompt_measure.section_chars.final,[...candidate].length)
  assert.equal(isCurrentExecutabilityAudit(rebuilt),true)
  assert.equal(rebuilt.prompt_rewrite_applied,true)
  assert.deepEqual(rebuilt.request,{})
  assert.equal(resolvePromptRewrite({...board.shots[0],selected_vendor_profile:vendor},'sora2@openai','t2v'),null)
  for (const patch of [{dialogue:'回来！'},{source_version:5},{duration_sec:6},{lighting:'rim light'}]) {
    const [stale]=compileProjectPrompts({...board,shots:[{...board.shots[0],...patch}]},vendor,opts)
    assert.notEqual(stale.prompt_rewrite_applied,true)
  }
  const corrupt=structuredClone(board)
  corrupt.shots[0].prompt_rewrite.t2v[vendor].prompt='unreviewed text'
  assert.notEqual(compileProjectPrompts(corrupt,vendor,opts)[0].compiled_prompt,'unreviewed text')
})

test('Cache is scoped to previous shot and full current facts even with a pinned source_version',()=>{
  const shot={...validShotIR(),source_version:2}
  const key=(s,o)=>compileCachedShot(s,{...opts,...o}).cache_key
  assert.notEqual(key(shot),key({...shot,lighting:'new'}))
  assert.notEqual(key(shot),key(shot,{prevShot:{shot_id:'S0'}}))
})

test('Failed or missing independent review never installs a candidate; concurrent edits abort save',async()=>{
  const shot={...spoken(),tone_style:'cool natural light'}
  const store=mockProject(shot)
  const bridge={completeJson:async()=>({rewrites:[{shot_id:'S1',prompt:candidate}]})}
  const result=await rewriteStoryboardPrompts({bridge,store,projectId:'demo',...opts})
  assert.equal(result.failed,1)
  assert.match(result.results[0].errors.join(' '),/复审/)
  assert.notEqual(store.getProject().shots[0].prompts.t2v[vendor],candidate)
  const racing={completeJson:async()=>{store.getProject().title='concurrent';return {rewrites:[]}}}
  await assert.rejects(()=>rewriteStoryboardPrompts({bridge:racing,store,projectId:'demo',...opts}),{code:'REWRITE_SOURCE_CHANGED'})
  assert.equal(store.getProject().title,'concurrent')
})
