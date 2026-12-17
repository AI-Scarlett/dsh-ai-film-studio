import test from 'node:test'
import assert from 'node:assert/strict'
import {planAudio} from '../src/production/audio.mjs'
import {assembleBody} from '../src/storyboard/prompt-body.mjs'
import {audioLockErrors} from '../src/storyboard/prompt-integrity.mjs'
import {buildPreproductionAssets} from '../src/storyboard/preproduction-assets.mjs'
import {resolveAudioMode} from '../src/storyboard/audio-policy.mjs'

const source={
  musicBrief:'前30秒低沉紧张弦乐→中段舒缓钢琴铺垫→高潮大提琴',
  characters:[{id:'C1',name:'小乔',voice_profile:{timbre:'柔和',accent:'南方口音',speaking_rate:'normal'}}],
  dialogues:[{id:'D1',speaker:'阿乔',characterId:'C1',mode:'on_screen',text:'先吃，你看！',direction:'声音哽咽'},{id:'D2',speaker:'阿乔',characterId:'C1',mode:'voice_over',text:'好吃吗？'}],
}
const clips=[
  {id:'c1',dialogueIds:['D1'],speaker:'阿乔',dialogue:'先吃，',durationSec:13},
  {id:'c2',dialogueIds:['D1'],speaker:'阿乔',dialogue:'你看！',durationSec:12},
  {id:'c3',action:'张嘴咬下鸡翅',durationSec:10,sfx:'烤肉滋滋声'},
  {id:'c4',dialogueIds:['D2'],speaker:'阿乔',dialogue:'好吃吗？',durationSec:15},
]

test('audio fragments keep aliases, sound layers and second-accurate musical boundaries',()=>{
  const plan=planAudio(source,clips,{vendor:'minimax-h3@api'})
  assert.deepEqual(plan.issues,[])
  assert.deepEqual(plan.tracks.map(t=>t.mode),['on_screen','on_screen','ambience','voice_over'])
  assert.equal(plan.tracks[0].dialogue+plan.tracks[1].dialogue,source.dialogues[0].text)
  assert.equal(plan.tracks[0].voiceId,'C1')
  assert.equal(plan.tracks[0].tone,'声音哽咽')
  assert.equal(plan.tracks[3].timbre,'柔和')
  assert.equal(plan.tracks[2].speechRoute,'none')
  assert.equal(plan.tracks[2].sfxRoute,'native')
  assert.equal(plan.tracks[2].musicRoute,'post')
  assert.equal(plan.musicTimeline[0].endSec,30)
  assert.equal(plan.musicTimeline[1].startSec,30)
  assert.equal(plan.musicTimeline.at(-1).endSec,50)
  assert.equal(plan.musicTimeline.at(-1).estimated,true)
  assert.match(plan.tracks[2].music,/弦乐.*钢琴/u)
})

test('unsupported native speech fails closed; approved post keeps original fragments; mute flags losses',()=>{
  const vendor='runway45@magnific'
  const blocked=planAudio(source,clips,{vendor})
  assert.ok(blocked.issues.some(i=>i.severity==='error'))
  assert.equal(blocked.tracks[0].speechRoute,'none')
  for(const audioMode of ['post','silent_for_dubbing']) {
    const plan=planAudio(source,clips,{vendor,audioMode,musicMode:'none'})
    assert.deepEqual(plan.issues,[])
    assert.equal(plan.tracks[3].mode,'post')
    assert.equal(plan.tracks[3].sourceMode,'voice_over')
    assert.equal(plan.tracks[3].dialogue,'好吃吗？')
    assert.equal(plan.tracks[2].sfxRoute,'post')
    assert.deepEqual(plan.musicTimeline,[])
  }
  const muted=planAudio(source,clips,{audioMode:'mute'})
  assert.ok(muted.issues.some(i=>i.severity==='error'))
  assert.ok(muted.tracks.every(t=>t.mode==='mute' && t.speechRoute==='none' && t.sfxRoute==='none' && t.musicRoute==='none'))
  assert.deepEqual(muted.musicTimeline,[])
})

test('natural eating movement survives silence and voice-over; no speech still allows foley',()=>{
  const shot={image_description:'小乔张嘴咬下鸡翅',sfx:'烤肉滋滋声',music:'钢琴'}
  const body=(s,silent)=>assembleBody(s,{lang:'zh'},{},[],silent,[]).body
  assert.match(body(shot,false),/张嘴咬下鸡翅.*烤肉滋滋声.*钢琴/u)
  const silent=body(shot,true)
  assert.match(silent,/张嘴咬下鸡翅/u)
  assert.doesNotMatch(silent,/闭口|滋滋声|钢琴/u)
  const voice=body({...shot,dialogue_mode:'voice_over',dialogue:'你慢点！',speaker:'妈妈'},false)
  assert.match(voice,/张嘴咬下鸡翅.*画外音.*你慢点/u)
  assert.doesNotMatch(voice,/闭口/u)
  assert.match(audioLockErrors(silent+'人物闭口',shot,{audio_mode:'mute'},{lang:'zh'}).join(),/闭口/u)
})

test('legacy soundtrack keeps post and mute distinct',()=>{
  const shots=[{shot_id:'a',duration_sec:10,dialogue:'小乔：好吃吗？',sfx:'烤肉声',music:'钢琴',voice_profile:{tone:'温柔地',speaking_rate:'slow',timbre:'沙哑'}}]
  const post=buildPreproductionAssets({shots,meta:{audio_mode:'post',music_mode:'none'}})
  assert.match(post.audio.dialogues[0].direction,/后期配音.*温柔地.*放慢语速/u)
  assert.equal(post.audio.music.length,0)
  const muted=buildPreproductionAssets({shots,meta:{audio_mode:'mute'}})
  assert.ok(muted.issues.some(i=>i.code==='MUTED_DIALOGUE'))
  assert.equal(muted.audio.foley.length+muted.audio.music.length+muted.audio.dialogues.length,0)
  assert.equal(resolveAudioMode({},'minimax-h3@api','mute'),'silent_for_dubbing')
})
