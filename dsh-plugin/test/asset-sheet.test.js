import test from 'node:test'
import assert from 'node:assert/strict'
import {compileImagePrompt} from '../src/storyboard/image-prompt-compiler.mjs'
import {buildAssetPrompt,loadRules} from '../src/storyboard/engine.mjs'
import {compileShotPrompt} from '../src/storyboard/video-prompt-compiler.mjs'
import {validShotIR} from './fixtures/shot-ir.mjs'

test('legacy portrait wording is replaced, even with a model preamble',()=>{
  const row=compileImagePrompt({kind:'character',prompt:'人物白底三视图，蓝色雨衣'},{imageModel:'gpt-image'})
  assert.match(row.prompt,/^人物三视图白底，.*全身.*蓝色雨衣/)
  assert.doesNotMatch(row.prompt,/人物白底三视图/)
})

test('HappyOyster Directing emits six sections but no API package',()=>{
  const ref={asset_id:'C1',name:'Lin',role:'identity_face',view:'front'}
  const shot=validShotIR({ai_mode:'multi_ref',duration_sec:5,reference_images:[ref],refs:['C1']})
  const options={vendor:'happyoyster15@web',modality:'multi_ref',assets:{characters:[ref]}}
  const out=compileShotPrompt(shot,{...options,deliveryKind:'prompt_text'})
  assert.equal(out.status,'success',out.errors.join())
  assert.match(out.compiled_prompt,/【世界观】.+【人物】.+【风格】.+【场景】.+【完整脚本】.+【负面清单】/)
  assert.equal(compileShotPrompt(shot,options).status,'failed')
})

test('asset sheets enforce white layouts and type-specific negatives, not keyframes', () => {
  for (const kind of ['character','scene','prop']) {
    const row = compileImagePrompt({kind,prompt:'蓝色，单角度，浅灰底',prompt_en:'blue, single view, gray background',negative_prompt:'畸形手, 拼图, 水印'})
    assert.match(row.prompt_zh,kind === 'character' ? /^人物三视图白底，/ : /纯白底.*三视图.*水平三格/)
    assert.match(row.prompt_en,/three-view.*pure white background/i)
    assert.doesNotMatch(row.prompt_zh+row.prompt_en,/单角度|浅灰底|single view|gray background/)
    assert.deepEqual(row.views,kind === 'scene' ? ['front','left','right'] : ['front','side','back'])
    assert.doesNotMatch(row.negative_prompt,/拼图/)
    if (kind !== 'character') {
      assert.match(row.negative_prompt,kind === 'scene' ? /路人/ : /手臂/)
      assert.doesNotMatch(row.negative_prompt,/畸形手/)
      assert.match(row.negative_prompt_en,/people/)
    }
  }
  const frame = compileImagePrompt({kind:'character',action:'她抬头'}, {mode:'keyframe'})
  assert.match(frame.prompt,/单幅电影静帧/)
  assert.doesNotMatch(frame.prompt,/纯白底|视图/)
})

test('asset generation instructions and JSON examples agree on exactly three views',()=>{
  const {system,prompt}=buildAssetPrompt({rules:loadRules(),meta:{vendors:['hailuo'],modalities:['t2v']},learned:[],scene:{title:'房间',text:'木桌'},existing:{}})
  for(const text of [system,prompt]) {
    assert.match(text,/场景三视图，正面、左侧、右侧/)
    assert.match(text,/单件道具三视图，正面、侧面、背面/)
    assert.doesNotMatch(text,/四视图|four-view|2×2|"top"/i)
  }
  const example=JSON.parse(prompt.slice(prompt.lastIndexOf('\n{\n')))
  assert.deepEqual(example.scenes[0].views,['front','left','right'])
  assert.deepEqual(example.props[0].views,['front','side','back'])
})

test('recompiling saved four-view sheets removes the old layout without losing dimensions',()=>{
  for(const [kind,zh,en] of [
    ['scene','场景四视图，2×2 白色留边，依次为正面、左侧、右侧、俯视，同一空间四格均为无人空镜，保持布局、陈设、天气与光源方位一致','location sheet on a pure white background (#FFFFFF), 2x2 white gutters, front, left, right and overhead views of the same unoccupied space, consistent layout, weather and light sources'],
    ['prop','单件道具四视图，2×2 依次为正面、侧面、背面、俯视，每格仅同一物件，完整等比例，结构、材质、磨损位置一致，无人物、无手持','product sheet on a pure white background (#FFFFFF), 2x2 front, side, back and top views, one identical isolated object per cell at equal scale, matching structure, material and wear, no people or hands'],
  ]) {
    const row=compileImagePrompt({kind,prompt:`纯白底（#FFFFFF）${zh}。2×2厘米铜片`,prompt_en:`Four-view ${en}. 2x2 cm copper plate`})
    assert.match(row.prompt_zh,/三视图.*2×2厘米铜片/)
    assert.match(row.prompt_en,/Three-view.*2x2 cm copper plate/)
    assert.doesNotMatch(row.prompt_zh+row.prompt_en,/四视图|四格|俯视|four-view|overhead|top views|2[×x]2 (?!cm)/i)
  }
})
