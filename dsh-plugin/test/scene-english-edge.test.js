import test from 'node:test'
import assert from 'node:assert/strict'
import {sceneSpaceErrors} from '../src/production/scene-space.mjs'
import {restoreDisplay} from '../src/production/prompt-translation.mjs'
import {roomTone} from '../src/production/shot-master.mjs'

test('先由场景岗复核英文点名残留，画内铭文仍留给原文核验',()=>{
  const layout={points:{座位甲:[0,0],座位乙:[1,0],公告:[2,2]},landmarks:['公告'],furniture:[],slots:[]}
  function review(prompt_en){
    return sceneSpaceErrors({spatial_topology_locked:{layout},image_prompts:{prompt:'空镜',prompt_en}},layout)
      .filter(s=>s.includes('prompt_en'))
  }
  assert.match(review('Chairs at 座位甲 and 座位乙.').join(),/座位甲、座位乙/u)
  assert.deepEqual(review('A chair on each side. The sign reads “公告”.'),[])
  assert.match(review('A sign reads “公告”. A chair at 座位甲.').join(),/座位甲/u)
})
test('只恢复原稿已有且英译遗漏的末尾显示限制，不盖过冲突或捏造限制',()=>{
  const src='她停住. No subtitles. Tone & Style: 清晨.'
  const output='She stops. No dialogue. Tone & Style: Early morning.'
  const fixed='She stops. No dialogue. No subtitles. Tone & Style: Early morning.'
  assert.equal(restoreDisplay(src,output),fixed)
  assert.equal(restoreDisplay(src,fixed),fixed)
  assert.equal(restoreDisplay(src.replace('No subtitles','No on-screen text or subtitles'),output),fixed.replace('No subtitles','No on-screen text or subtitles'))
  for(const wrong of ['Add subtitles. '+output,'Captions are allowed. '+output,output.replace('Tone & Style','Style'),output+output]){
    assert.equal(restoreDisplay(src,wrong),wrong)
  }
  for(const original of ['她说“No subtitles. Tone & Style: text”。','无对白。',output])assert.equal(restoreDisplay(original,output),output)
})
test('不同动作未指定音效时仍可保留另一明确的环境声延续，不能覆盖静音',()=>{
  const design='少年靠近动作不强加音效，候诊室环境声延续前镜。'
  const run=s=>roomTone(s,{}, {audioMode:'native_sync'},['两人坐在候诊室。'])
  assert.equal(run(design),'候诊室环境声延续')
  assert.equal(run('全片静音。'+design),'')
})
