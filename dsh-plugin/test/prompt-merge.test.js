import test from 'node:test'
import assert from 'node:assert/strict'
import {assembleBody, forbiddenBody} from '../src/storyboard/prompt-body.mjs'
import {validateRewrittenPrompt} from '../src/storyboard/prompt-integrity.mjs'
import {capabilityFor} from '../src/storyboard/vendor-capabilities.mjs'

function build(shot,assets={},capability={lang:'zh'}) {
  const errors=[]
  return {...assembleBody(shot,capability,assets,[],false,errors),errors}
}

test('shared root and identical poses retain both participants without repeating blocking',()=>{
  const row={position_facing:'并肩站立'}
  const {sections}=build({start_state:{position_facing:'院门外，积雪没过门槛',characters:{小红:row,小明:row}}})
  assert.equal(sections.start,'院门外，积雪没过门槛；小红与小明，并肩站立')
})

test('common state keeps handedness, holder changes and unique prop details',()=>{
  const assets={characters:[{id:'c',name:'女儿'}],props:[{id:'p',name:'旧铝提桶'}]}
  const position_facing='女儿站在积雪中，左手拎铝提桶，右手握拳'
  const {sections}=build({start_state:{position_facing,characters:{c:{position_facing,held_props:[{asset_id:'p'}]}},props:{p:{position:position_facing,holder:'c',condition:'桶口结霜'}}},end_state:{props:{p:{holder:'母亲',condition:'桶口结霜'}}}},assets)
  assert.equal(sections.start,'女儿站在积雪中，左手拎旧铝提桶，右手握拳；旧铝提桶，桶口结霜')
  assert.equal(sections.end,'旧铝提桶，由母亲持有')
})

test('last phase keeps longer landing; placeholder path needs repair',()=>{
  const shot={actions:[{action_id:'a',actor_id:'女孩',verb:'抬手',state_after:'抬手后停在门把上',source_position:'既定位置',target_position:'门把'}],action_phases:[{action_id:'a',t:'0-1s',motion:'屈肘'},{action_id:'a',t:'1-2s',motion:'抬手'}]}
  const {sections,errors}=build(shot)
  assert.match(sections.action,/1-2s 抬手后停在门把上$/u)
  assert.doesNotMatch(sections.action,/既定位置/u)
  assert.match(errors.join(''),/占位词/u)
})

test('duplicate guard respects dialogue, distinct actors, beats and section boundaries',()=>{
  const clause='左手拎着旧铝提桶，右手收在胸前'
  assert.match(forbiddenBody(`${clause}；${clause}`).join(''),/重复/u)
  for (const body of [`小明，${clause}；小红，${clause}`,`0-2s 起步。${clause}。2-4s 转身。${clause}`,`“既定位置；${clause}；${clause}”`]) assert.deepEqual(forbiddenBody(body),[])
  assert.match(forbiddenBody('随后切面部近景。镜头上移至脸部。').join(''),/切镜/u)
})

test('H3 keeps foot contact, voice direction, style and music, not an empty frame',()=>{
  const capability=capabilityFor('minimax-h3@api')
  const shot={shot_size:'脚部特写',image_description:'女孩低头，嘴唇微动',tone_style:'纪实自然光',dialogue:'鞋呢？',dialogue_speaker:'阿姨',voice_over:true,dialogue_mode:'voice_over',voice_profile:{timbre:'沙哑',tone:'心疼发颤'},music:'钢琴',action_phases:[{t:'0-2s',motion:'蜷起脚趾',contact_points:['脚掌接触地面']}]}
  const {body}=build(shot,{},capability)
  assert.match(body,/脚掌接触地面/u)
  assert.doesNotMatch(body,/环境空镜|嘴唇微动/u)
  const check=text=>validateRewrittenPrompt({text,capability,shot,modality:'t2v'}).errors
  assert.deepEqual(check(body),[])
  assert.match(check(body.replace('心疼发颤','')).join(''),/语气/u)
  assert.match(check(body.replace('钢琴','none')).join(''),/配乐/u)
})
