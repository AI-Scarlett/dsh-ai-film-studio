import test from 'node:test'
import assert from 'node:assert/strict'
import {previewCrewArchive} from '../src/production/crew-preview.mjs'
import {parsePack} from '../src/production/audit.mjs'
import {roomTone} from '../src/production/shot-master.mjs'

const options={audioMode:'native_sync',modality:'t2v'}
const start='床单抖动声与动作同步'
const follow='床单抖动声随动作延续'
const first='无对白；'+start+'，来源为画内窗台处；不添加海浪声等非原文音源。'
const next='无对白；'+follow+'，海螺接触布料的轻微现场声仅在实际录得时保留，不补造海浪声。'
const action='她抖动窗台上那块蓝床单，布边起伏。'
const native=sfx=>({sfxRoute:'native',mode:'ambience',sfx})
function compile({scene='L1',event='E2',spoken=false,original=action}={}){
  const source={dialogues:[],characters:[],props:[],scenes:[],events:[
    {id:'E1',text:'他望向窗台。'},{id:'E2',text:original,dialogueIds:spoken?['D1']:[]}]}
  const shots=['',first,next].map((sound_design,i)=>({
    shot_id:'CLIP_00'+(i+1),scene_id:i===2?scene:'L1',duration_sec:i?4:8,sound_design,
    action:['他望向窗台。',action,'布边继续起伏。'][i]}))
  const plannedClips=shots.map((s,i)=>({id:s.shot_id,durationSec:s.duration_sec,eventIds:[i?event:'E1'],action:s.action,
    audio:{sfxRoute:'none',mode:'ambience',sfx:''}}))
  return previewCrewArchive({mode:'auto',options,source,plannedClips,records:[{role_id:'04',data:{shots}}]})
}

test('原事件分两镜时，只登记同步与接续的衣料声，音轨、主档和导出一致',()=>{
  const result=compile(),back=parsePack(result.markdown)
  assert.deepEqual(result.tracks.map(t=>t.sfx),['',start,follow])
  assert.deepEqual(result.tracks.map(t=>t.sfxRoute),['none','native','native'])
  for(const [i,c] of result.clips.entries()){
    assert.equal(c.audio.sfx,result.tracks[i].sfx)
    assert.equal(c.shotMaster.sound.sfx,c.audio.sfx)
    assert.equal(back[i].prompt,c.prompt)
    if(i)assert.equal(c.prompt.split(c.audio.sfx).length,2)
    assert.doesNotMatch(c.prompt,/海浪声|海螺接触|实际录得|轻微现场声/u)
  }
})

test('导演动作不能代替原事件，跨场、没有同名原生前声或动作为对白时不接续',()=>{
  for(const scene of ['L2',''])assert.equal(compile({scene}).clips[2].audio.sfx,'')
  for(const args of [{event:'E1'},{event:'missing'},{spoken:true},{original:'她抱着蓝床单。'}])
    assert.deepEqual(compile(args).tracks.map(t=>t.sfx),['','',''])
  for(const prev of [undefined,native('窗帘摆动声与动作同步'),native('不保留'+start),
    {...native(start),mode:'mute'},{...native(start),sfxRoute:'post'}])
    assert.equal(roomTone(next,{},options,[action],prev),'')
  assert.equal(roomTone(next,{},options,[action],native(follow)),follow)
})

test('条件、否定、位置不符、无动作、静音、已有音轨均不能隐式加声',()=>{
  const hear=(design=first,source=[action],track={},opts=options)=>roomTone(design,track,opts,source)
  for(const design of ['“'+first+'”','建议'+start,first+first,'不保留'+start,start+'，仅在实际录得时保留。',
    start+'，不添加动作声。',start+'，不添加床单声。',start+'，改为海浪声。',first.replace('窗台','门外')])
    assert.equal(hear(design),'',design)
  for(const row of ['她没有抖动窗台上的床单。','她说“抖动窗台上的床单。”','她抖动窗台上的围巾，床单在旁边。',
    '窗台上的床单没有动。',action+'禁止床单抖动声。',action+'全程静音。',action+'取消音效。'])
    assert.equal(hear(first,[row]),'',row)
  for(const track of [native('门响'),{mode:'mute'},{sfxRoute:'post'},{dialogue:'好。'}])
    assert.equal(hear(first,[action],track),'')
  for(const audioMode of ['mute','post','silent_for_dubbing'])assert.equal(hear(first,[action],{},{audioMode}),'')
  assert.equal(hear('无对白；窗帘摆动声与动作同步。',['窗帘随风摆动。']),'窗帘摆动声与动作同步')
})
