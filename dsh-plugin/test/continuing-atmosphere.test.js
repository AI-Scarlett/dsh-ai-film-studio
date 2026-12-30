import test from 'node:test'
import assert from 'node:assert/strict'
import {previewCrewArchive} from '../src/production/crew-preview.mjs'
import {roomTone} from '../src/production/shot-master.mjs'

const cue='海风与海浪环境声延续'
const design='无对白；'+cue+'，围巾一角受风可伴随轻微布料声，与动作同步。'
const native=sfx=>({sfx,sfxRoute:'native',mode:'ambience'})
const first=native('海风与海浪声轻微、连续。')
const action=native('轻微布料摆动声，与围巾一角被风吹动同步。')
function build(scene='L001',sfx=action.sfx){
  const shots=[first.sfx,sfx].map((sfx,i)=>({shot_id:'CLIP_00'+(i+1),scene_id:i?scene:'L001',duration_sec:8,
    action:'海风吹动围巾',sfx,sound_design:i?design:''}))
  const source={dialogues:[],events:[],characters:[],props:[],scenes:[]}
  return previewCrewArchive({mode:'auto',source,records:[{role_id:'04',data:{shots}}],
    options:{audioMode:'native_sync',modality:'t2v'}}).clips[1]
}
test('同场同名环境声接续与动作声并存，主档和投喂正文仅写一次',()=>{
  const clip=build()
  assert.equal(clip.audio.sfx,'轻微布料摆动声；与围巾一角被风吹动同步；'+cue)
  assert.equal(clip.shotMaster.sound.sfx,clip.audio.sfx)
  assert.equal(clip.prompt.split(cue).length,2)
  assert.equal(build('L001',action.sfx+cue).prompt.split(cue).length,2)
  for(const scene of ['L002',''])assert.ok(!build(scene).audio.sfx.includes(cue))
})
test('接续仅采相邻原生同名声源，不能借机带入前镜动作或覆盖静音',()=>{
  const hear=(prev=first,now=action,line=design,mode='native_sync',context=[])=>roomTone(line,now,{audioMode:mode},context,prev)
  assert.equal(hear(native('轻微虫鸣声；敲击声'),native('脚步声'),'虫鸣环境声延续。'),'虫鸣环境声延续')
  for(const prev of [null,native('海风声'),native('海浪声'),native('不保留海风与海浪声'),{...first,sfxRoute:'post'},{...first,mode:'mute'}])
    assert.equal(hear(prev),'')
  for(const now of [native(''),native('脚步声与海浪声'),native('仅保留脚步声'),native('海风声；轻微布料摆动声'),{...action,sfxRoute:'post'},{...action,mode:'mute'}])
    assert.equal(hear(first,now),'')
  for(const line of ['无对白。','“'+cue+'”','不要'+cue,'建议'+cue,design+'环境声停止。',design+'全片静音。',design+'虫鸣环境声延续。'])
    assert.equal(hear(first,action,line),'',line)
  for(const mode of ['post','mute','silent_for_dubbing'])assert.equal(hear(first,action,design,mode),'')
  assert.equal(hear(first,action,design,'native_sync',['全片静音']),'')
})

test('禁止额外设计音效时保留明确的自然底声，禁止环境声和后期轨仍生效',()=>{
  const design='对白由画内人物同步说出；保留自然楼道环境底声，不添加无依据的音源或台词。'
  const sfx='不另加设计音效。'
  const shots=[{shot_id:'CLIP_001',scene_id:'L001',duration_sec:8,action:'她停在楼道',sfx,sound_design:design}]
  const source={dialogues:[],events:[],characters:[],props:[],scenes:[]}
  const clip=previewCrewArchive({mode:'auto',source,records:[{role_id:'04',data:{shots}}],
    options:{audioMode:'native_sync',modality:'t2v'}}).clips[0]
  assert.match(clip.audio.sfx,/不另加设计音效.*自然楼道环境底声/)
  assert.equal(clip.audio.sfxRoute,'native')
  assert.equal(clip.audio.sfx,clip.shotMaster.sound.sfx)
  assert.equal(clip.prompt.split('自然楼道环境底声').length,2)
  for(const track of [native('不另加设计音效。全程静音。'),native('不添加环境声。'),native('不添加音效。'),{...native(sfx),sfxRoute:'post'}])
    assert.equal(roomTone(design,track,{audioMode:'native_sync'}),'')
  assert.equal(roomTone(design,native(sfx),{audioMode:'native_sync'},['全程静音']),'')
})

test('限定时段和混音强弱时区分明确底噪与已有音源，缺时段证据或有禁令不擅自加声',()=>{
  const night='夜里，房间内。'
  const bed='保留克制的夜间室内底噪，不强调具体音源。'
  const hear=(design,context=[night])=>roomTone(design,{}, {audioMode:'native_sync'},context)
  assert.equal(hear(bed),'克制的夜间室内底噪')
  assert.equal(hear('保留克制的室内底噪。'),'克制的室内底噪')
  for(const phrase of ['夜间环境声保持克制','保持克制的夜间环境声']){
    assert.match(hear(phrase+'，不新增无依据音源。'),/^仅限已有.*不额外添加声源$/u)
    assert.equal(hear(phrase,['白天。']),'')
  }
  for(const value of ['建议'+bed,'“'+bed+'”','关闭环境声。'+bed,'全程静音。'+bed,bed+bed,bed.replace('不强调具体音源','加入电话铃声')])
    assert.equal(hear(value),'',value)
  assert.equal(hear(bed,['午后。']),'')
})

test('有强弱要求的环境声接续必须同场同名，仅继承底声，不把邻镜动作声带进本镜',()=>{
  const first='空教室环境声克制'
  const design='小满画内说话，声源与口型同步；秦老师保持听者状态，不另加画外台词。空教室环境声延续前镜，克制处理。'
  const expected='空教室环境声延续，克制处理'
  const options={audioMode:'native_sync',modality:'t2v'}
  const context=['傍晚的空教室，两人站在课桌旁。']
  const hear=(previous,line=design,now={},scope=context)=>roomTone(line,now,options,scope,previous)
  assert.equal(hear(native(first+'；轻微摩擦声')),expected)
  assert.equal(hear(native(expected)),expected)
  for(const value of [null,native('阅览室环境声克制'),native(first+'；候诊室环境声克制'),
    native('关闭'+first),native(first+'；停止'),{...native(first),sfxRoute:'post'},{...native(first),mode:'silent'}])
    assert.equal(hear(value),'')
  for(const line of ['“'+design+'”','全片静音。'+design,design+'取消环境声。',design+design,
    design.replace('空教室','建议空教室'),design.replace('克制处理','加入脚步声')])
    assert.equal(hear(native(first),line),'')
  for(const now of [native('脚步声'),{sfxRoute:'post'},{mode:'mute'}])assert.equal(hear(native(first),design,now),'')
  assert.equal(hear(native(first),design,{},['另一间屋']),'')
  const make=scene=>{
    const shots=[first+'。',design].map((sound_design,i)=>({shot_id:'CLIP_00'+(i+1),
      scene_id:i?scene:'L001',duration_sec:8,action:'两人站在空教室的课桌旁',sound_design}))
    const source={toneStyle:context[0],dialogues:[],events:[],characters:[],props:[],scenes:[]}
    return previewCrewArchive({mode:'auto',source,records:[{role_id:'04',data:{shots}}],options}).clips[1]
  }
  const clip=make('L001')
  assert.equal(clip.audio.sfxRoute,'native')
  assert.equal(clip.audio.sfx,'空教室环境声延续；克制处理')
  assert.equal(clip.shotMaster.sound.sfx,clip.audio.sfx)
  assert.equal(clip.prompt.split('空教室环境声延续').length,2)
  for(const scene of ['L002',''])assert.ok(!make(scene).audio.sfx)
})
