import test from 'node:test'
import assert from 'node:assert/strict'
import {validShotIR} from './fixtures/shot-ir.mjs'
import {compileCachedShot,compileProjectPrompts,compileShotPrompt,resolvePromptRewrite} from '../src/storyboard/video-prompt-compiler.mjs'
import {isCurrentExecutabilityAudit} from '../src/storyboard/prompt-executability.mjs'
import {rewriteStoryboardPrompts,validateRewrittenPrompt} from '../src/storyboard/prompt-rewrite.mjs'
import {capabilityFor} from '../src/storyboard/vendor-capabilities.mjs'
import {assembleBody} from '../src/storyboard/prompt-body.mjs'

const vendor='veo31@gateway'
const opts={vendor,modality:'t2v',deliveryKind:'prompt_text'}
const spoken=()=>validShotIR({dialogue:'Lin：别走！',dialogue_speaker:'Lin',voice_profile:{timbre:'soft',speaking_rate:'slow'}})
function mockProject(shot) {
  let project={id:'demo',shots:[shot],assets:{},meta:{aspect_ratio:'16:9'}}
  return {getProject:()=>project,saveProject:async data=>{project=data;return data}}
}
const review={reviews:[{visual_check:'从手指看清朝向',audio_check:'对白与后配安排明确',combined_check:'手指停在门的方向',shot_id:'S1',passed:true,issues:[]}]}

test('shared blocking is not narrated for each reference; distinct prop changes survive',()=>{
  const start='女儿站在院门外积雪中，面朝木门，左手拎铝提桶，右手收在胸前'
  const end='女儿右拳贴在暗红色木门中部，左手仍拎铝提桶，嘴张开呼出白气'
  const state=(position_facing,condition)=>({characters:{daughter:{position_facing,held_props:['pail']},door:{position_facing},pail:{position_facing}},props:{pail:{position:position_facing,holder:'daughter',condition}}})
  const assets={characters:[{id:'daughter',name:'85岁女儿'}],props:[{id:'pail',name:'缠红布条旧铝提桶'}],scenes:[{id:'door',name:'老院门'}]}
  const {body}=assembleBody({start_state:state(start,'完好'),end_state:state(end,'桶底结冰')},{lang:'zh'},assets,[],true,[])
  for(const fact of [start.replace('铝提桶','缠红布条旧铝提桶'),'女儿右拳贴在','桶底结冰']) assert.equal(body.split(fact).length,2,body)
  assert.doesNotMatch(body,/手持缠红布条旧铝提桶/)
  assert.doesNotMatch(body,/由85岁女儿持有|嘴张开|85岁女儿，女儿/)
})

test('MiniMax H3 restores omitted summary style before review, retaining voice and score',async()=>{
  const shot=validShotIR({tone_style:'自然光纪实',dialogue:'Lin：鞋呢？',dialogue_speaker:'Lin',voice_over:true,dialogue_mode:'voice_over',voice_profile:{timbre:'沙哑',tone:'心疼发颤',speaking_rate:'slow'},music:'钢琴',image_description:'女孩低头，嘴唇微动'})
  const h3={...opts,vendor:'minimax-h3@api'}
  const draft=compileShotPrompt(shot,h3).compiled_prompt
  assert.match(draft,/^overall_soundscape: .*沙哑，心疼发颤.*鞋呢？.*\nnon_diegetic_music: 钢琴$/mu)
  assert.doesNotMatch(draft,/嘴唇微动/)
  const prompt=draft.replace('影调风格：自然光纪实','')
  const bridge={completeJson:async ({label})=>label.startsWith('提示词守恒复审') ? review : {rewrites:[{shot_id:'S1',prompt}]}}
  const result=await rewriteStoryboardPrompts({bridge,store:mockProject(shot),projectId:'demo',...h3})
  assert.equal(result.succeeded,1,JSON.stringify(result.results[0].errors))
  const text=result.results[0].prompt
  assert.equal(text.split('\n').length,6)
  assert.equal(text.split('影调风格：').length,2)
  assert.match(text,/^summary: .*影调风格：自然光纪实。$/mu)
})
const candidate='A fixed medium shot, static at eye level beside the desk, 1.5m high, toward Lin. Lens: 50mm at f/4, moderate depth of field, focus on Lin\'s eyes. Lin stands beside a desk, door visible in the background. Keep her face in frame. In soft white overhead light at 5000K, medium contrast, soft light, faint shadow on the right, Lin raises her right hand from hip to chest and points toward the closed door, index finger extended. Her lips move in sync as she speaks in a soft voice at a slow pace in Mandarin: "别走！". Tone & Style: cool natural light.'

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
  for (const patch of [{dialogue:'回来！'},{source_version:5},{duration_sec:6},{lighting:'rim light'},{focus_target:'the door'},{focal_length:'85mm'},{depth_of_field:'deep focus'}]) {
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

test('standalone camera design is checked before delivery, keeps resolved IDs and movement direction',()=>{
  const shot=validShotIR({focus_target:"C1's eyes",camera:'slow push',camera_motion:{
    primary:'slow_push',relation:'simultaneous',start_framing:'desk and door',speed:'steady',path:'towards Lin as she lifts her hand',end_framing:'close on Lin'}})
  const result=compileShotPrompt(shot,opts)
  assert.equal(result.status,'success',JSON.stringify(result.errors))
  for(const term of ["Lin's eyes",'50mm','f/4','Start on desk and door','slow push','steady','towards Lin','End on close on Lin']){
    assert.ok(result.compiled_prompt.includes(term),term)
  }
  for(const patch of [{focus_target:''},{depth_of_field:''},{camera_motion:{...shot.camera_motion,end_framing:''}}]){
    const invalid=compileShotPrompt({...shot,...patch},opts)
    assert.equal(invalid.status,'failed')
    assert.match(invalid.errors.join(' '),/focus_target|depth_of_field|end_framing/)
  }
})

test('a missing three-pass record retries the same review without rewriting a valid candidate',async()=>{
  const shot={...spoken(),image_description:'林站在书桌旁面对紧闭的门',tone_style:'冷色自然光'}
  let reviews=0,writes=0
  const bridge={completeJson:async ({label,prompt})=>{
    if(label.startsWith('提示词守恒复审')){
      assert.equal(JSON.parse(prompt).shots[0].candidate,candidate)
      if(++reviews===1)return {reviews:[{shot_id:'S1',passed:true,issues:[]}]}
      return review
    }
    writes++
    return {rewrites:[{shot_id:'S1',prompt:candidate}]}
  }}
  const result=await rewriteStoryboardPrompts({bridge,store:mockProject(shot),projectId:'demo',...opts})
  assert.equal(result.succeeded,1,JSON.stringify(result.results[0].errors))
  assert.equal(reviews,2);assert.equal(writes,1)
  assert.equal(result.results[0].screening.visual_check,review.reviews[0].visual_check)
})
