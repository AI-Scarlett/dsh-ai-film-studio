import test from 'node:test'
import assert from 'node:assert/strict'
import {compileImagePrompt,compileBoundaryFrame} from '../src/storyboard/image-prompt-compiler.mjs'
import {buildPreproductionAssets,renderPreproductionAssets} from '../src/storyboard/preproduction-assets.mjs'

const assets = {
  characters:[{id:'C1',name:'小禾',anchors:['圆脸','短发','蓝衣'],voice_profile:{timbre:'清亮童声',speaking_rate:'slow'},costume_variants:[{name:'雨天',state_delta:'蓝衣湿透'}]}],
  scenes:[{id:'SCENE_01',name:'面馆',description:'靠窗木桌，北侧为柜台',lighting_variants:['清晨偏冷']}],
  props:[{id:'PROP_01',name:'铝饭盒',material:'铝制',state_timeline:[{shot_id:'S02',condition:'新磕痕'}]}],
}
const state = position => ({characters:{C1:{posture:'standing',position_facing:position,held_props:['PROP_01']}},props:{PROP_01:{holder:'C1',condition:'完好'}}})
const first = {shot_id:'S01',duration_sec:6,scene_id:'SCENE_01',character_ids:['C1'],prop_ids:['PROP_01'],image_description:'饭盒已经放在桌上',start_state:state('门外'),end_state:state('门内'),keyframes:[{at_sec:3,state:state('门口')}],dialogue:'小禾：等等！',sfx:'铃声',audio_mood:{ambient:'雨声',bgm_cue:'稀疏钢琴'}}

test('image task uses a single real language, no synthesized translation or technical state in frame prose',()=>{
  const frame=compileBoundaryFrame(first,'start',{assets,aspect:'9:16',toneStyle:'冷调'})
  assert.equal(frame.prompt_en,'')
  assert.match(frame.prompt,/小禾.*门外.*站立.*铝饭盒.*冷调.*9:16/)
  assert.doesNotMatch(frame.prompt,/已经放在桌上|门内|C1|PROP_|SCENE_|standing|[{}]|position_facing/)
  assert.equal(compileBoundaryFrame({}).status,'blocked')
  assert.equal(compileBoundaryFrame({start_state:{characters:{}}}).prompt,'')
  assert.equal(compileImagePrompt(assets.characters[0],{language:'en'}).status,'blocked')
  assert.equal(compileImagePrompt({name:'饭盒',prompt_en:'An aluminum lunch box'}).prompt_zh,'')
  const bilingual=compileImagePrompt({prompt:'单件铝制饭盒',prompt_en:'A single aluminum lunch box'})
  assert.match(bilingual.prompt_en,/aluminum/)
  assert.doesNotMatch(bilingual.prompt_en,/\p{Script=Han}/u)
  const models=['GPT Image','Seedream','Nano Banana','FLUX','Midjourney','SDXL']
  const outputs=models.map(imageModel=>compileImagePrompt(assets.characters[0],{imageModel}).prompt)
  assert.equal(new Set(outputs).size,models.length)
  assert.match(outputs[4],/--ar 16:9$/)
})

test('base, variant, frame, sound and edit tasks preserve reference, speaker and shot continuity',()=>{
  const second={...first,shot_id:'S02',duration_sec:4,keyframes:[],dialogue:[{speaker:'C1',line:'再见。'},{speaker:'老板',line:'慢走。',voice_profile:{timbre:'低沉男声'}}],audio_mood:{bgm_cue:'无'}}
  const result=buildPreproductionAssets({shots:[first,second],assets,meta:{image_model:'Midjourney',audio_model:'ElevenLabs',music_model:'Suno',aspect_ratio:'9:16'}})
  assert.equal(result.images.length,11)
  assert.ok(result.images.every(row=>row.prompt.endsWith('--ar 9:16')))
  assert.deepEqual(result.images.filter(row=>row.variant_id).map(row=>row.source_asset_ids[0]),['C1','SCENE_01','PROP_01'])
  assert.match(result.images.find(row=>row.kind==='keyframe').prompt,/门口/)
  assert.equal(result.audio.voices.length,2)
  assert.equal(result.audio.dialogues[0].voice_id,result.audio.dialogues[1].voice_id)
  assert.deepEqual(result.audio.dialogues.map(x=>x.prompt),['等等！','再见。','慢走。'])
  assert.match(result.audio.dialogues[1].direction,/清亮童声/)
  assert.match(result.audio.ambience[0].prompt,/雨声/)
  assert.match(result.audio.foley[0].prompt,/铃声/)
  assert.equal(result.audio.music.length,1)
  assert.match(result.audio.music[0].prompt,/钢琴/)
  assert.equal(result.editing[1].start_sec,6)
  assert.equal(result.editing[1].end_sec,10)
  assert.equal(result.editing[1].previous_shot_id,'S01')
  const md=renderPreproductionAssets(result)
  for(const title of ['五、图片生产提示词','六、声音生产提示词','七、剪辑说明']) assert.ok(md.includes('## '+title))
  assert.match(md,/```text\n等等！\n```/)
  assert.doesNotMatch(md,/\[object Object\]|undefined/)
})

test('missing sources and excessive dialogue are visible; never fake a prompt, timing or score',()=>{
  assert.doesNotThrow(()=>renderPreproductionAssets(buildPreproductionAssets({shots:null,assets:null,meta:null})))
  const result=buildPreproductionAssets({shots:[{duration_sec:1,dialogue:'请等一下，我还没有收拾好东西。'},{}],assets:{props:[{name:'旧饭盒',status:'rejected',prompt_zh_withheld:'不合格'}]}})
  assert.ok(result.issues.some(row=>row.code==='DIALOGUE_OVERFLOW'))
  assert.ok(result.issues.some(row=>row.code==='UNKNOWN_SPEAKER'))
  assert.equal(result.editing[1].end_sec,null)
  assert.ok(result.images.every(item=>item.status==='blocked'))
  assert.doesNotMatch(renderPreproductionAssets(result),/不合格/)
  assert.deepEqual(result.audio.music,[])
})
