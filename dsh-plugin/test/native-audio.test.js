import test from 'node:test'
import assert from 'node:assert/strict'
import {validShotIR} from './fixtures/shot-ir.mjs'
import {compileShotPrompt,compileProjectPrompts} from '../src/storyboard/video-prompt-compiler.mjs'
import {planClips} from '../src/storyboard/clip-planner.mjs'
import {buildPreproductionAssets,renderPreproductionAssets} from '../src/storyboard/preproduction-assets.mjs'

const options={vendor:'veo31@gateway',modality:'t2v',deliveryKind:'prompt_text'}
const muted='runway45@magnific'
const speech=extra=>validShotIR({dialogue:'Wait!',dialogue_speaker:'Lin',voice_profile:{timbre:'soft',speaking_rate:'slow'},...extra})

test('unsupported native dialogue blocks both deliveries, silent clips and explicit dubbing remain possible',()=>{
  for (const deliveryKind of ['prompt_text','api_request_package']) {
    const report=compileShotPrompt(speech({native_audio:false}),{...options,vendor:muted,deliveryKind})
    assert.equal(report.status,'failed')
    assert.equal(report.audio_mode,'native_sync')
    assert.match(report.errors.join(';'),/不支持原生音频.*更换.*显式选择.*后期配音/)
    assert.equal(report.compiled_prompt,'')
    assert.deepEqual(report.request,{})
  }
  for(const shot of [validShotIR(),speech({audio_mode:'silent_for_dubbing'})]) {
    const result=compileShotPrompt(shot,{...options,vendor:muted})
    assert.equal(result.status,'success',result.errors.join(';'))
    assert.equal(result.audio_mode,'silent_for_dubbing')
    assert.doesNotMatch(result.compiled_prompt,/Wait!/)
  }
})

test('switching vendors clears cached silence but project and planner choices still apply',()=>{
  const stale=speech({selected_vendor_profile:muted,audio_mode:'silent_for_dubbing',native_audio:false})
  const plan=planClips([stale],options).shots[0]
  assert.equal(plan.audio_mode,'native_sync')
  assert.equal(plan.native_audio,true)
  assert.equal(planClips([stale],{...options,audio_mode:'silent_for_dubbing'}).shots[0].native_audio,false)
  const [report]=compileProjectPrompts({shots:[stale]},options.vendor,options)
  assert.match(report.compiled_prompt,/Wait!/)
  const [silent]=compileProjectPrompts({shots:[plan],meta:{audio_mode:'silent_for_dubbing'}},options.vendor,options)
  assert.equal(silent.audio_mode,'silent_for_dubbing')
  assert.doesNotMatch(silent.compiled_prompt,/Wait!/)
})

test('off-screen speakers need no visual reference or lip movement; soundtrack matches native speech',()=>{
  for (const patch of [{dialogue_mode:'voice_over',dialogue_speaker:'Narrator'},{dialogue:'旁白：Wait!',dialogue_speaker:''},{tone:'内心独白'},{dialogue:'',voice_over:'Wait!'},{dialogue_mode:'画外音'}]) {
    const shot=speech(patch)
    const compiled=compileShotPrompt(shot,{...options,assets:{characters:[{name:'Narrator'}],voices:[{speaker:'旁白'}]}})
    assert.equal(compiled.status,'success',compiled.errors.join(';'))
    assert.equal(compiled.compiled_parameters.native_audio,true)
    assert.match(compiled.compiled_prompt,/voice-over.*no lip sync.*"Wait!"/i)
    assert.doesNotMatch(compiled.compiled_prompt,/speaks with synchronized|旁白：/)
    const result=buildPreproductionAssets({shots:[shot]})
    assert.equal(result.audio.dialogues[0].mode,'voice_over')
    assert.match(renderPreproductionAssets(result,'audio'),/原生发声.*不驱动口型/)
    assert.doesNotMatch(result.editing[0].prompt,/后配|核对画内对白口型/)
  }
})

test('an off-screen identity must be declared; a voice subject or bound profile is sufficient',()=>{
  const shot=speech({dialogue_speaker:'Ada',dialogue_mode:'voice_over'})
  assert.match(compileShotPrompt(shot,options).errors.join(';'),/dialogue speaker/)
  for(const patch of [{subjects:[...shot.subjects,{kind:'voice',count:1,name:'Ada'}]},{voice_profile:{...shot.voice_profile,speaker_id:'Ada'}}]) {
    const result=compileShotPrompt({...shot,...patch},options)
    assert.equal(result.status,'success',result.errors.join(';'))
  }
})
