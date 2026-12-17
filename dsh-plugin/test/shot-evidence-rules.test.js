import test from 'node:test'
import assert from 'node:assert/strict'
import { buildShotsPrompt, buildPlannedShotsPrompt, buildShotRedrawPrompt, loadRules, resolveAxes, normalizePlannedShots } from '../src/storyboard/engine.mjs'
import { validShotIR } from './fixtures/shot-ir.mjs'

const rules = loadRules()
const meta = { vendors:['minimax-h3@api'], modalities:['t2v'], duration_budget:'auto', audio_mode:'native_sync' }
const assets = { characters:[], scenes:[], props:[] }
const shot = validShotIR({dialogue:'Lin：鞋呢？', dialogue_speaker:'Lin', dialogue_mode:'voice_over', voice_profile:{timbre:'微哑'}, music:'钢琴渐弱', tone_style:'自然光纪实'})
const input = { rules, meta, assets, learned:[], scene:{title:'门外',text:'女孩低头。'}, maxShots:1, plan:[shot], shot }

for (const build of [buildShotsPrompt, buildPlannedShotsPrompt, buildShotRedrawPrompt]) {
  test(`${build.name} asks for complete snapshots and incremental visible facts`,()=>{
    const {prompt} = build(input)
    const template = JSON.parse(prompt.slice(prompt.lastIndexOf('\n【输出 JSON 模板')).split('\n').slice(2).join('\n'))
    const row = template.shot || template.shots[0]
    for (const frame of [row.start_state,row.end_state]) {
      assert.deepEqual(Object.keys(frame.characters),['char_01'])
      for(const state of [frame,frame.characters.char_01]) {
        assert.ok(state.position_facing && state.posture && Array.isArray(state.held_props))
        assert.doesNotMatch(state.position_facing,/既定位置|位置和朝向|画面位置及朝向/)
      }
    }
    assert.match(prompt,/只放画内人物/)
    assert.match(prompt,/不得把整段画面或动作复制/)
    assert.match(prompt,/增量变化/)
    assert.match(prompt,/拍摄主体.*脚.*运镜一致/)
    assert.match(prompt,/画外音.*不驱动口型/)
    assert.ok(row.voice_profile.timbre && row.voice_profile.tone && row.voice_profile.speaking_rate)
    assert.equal(row.music,'')
    if (build !== buildShotsPrompt) for (const lock of ['钢琴渐弱','微哑','自然光纪实']) assert.ok(prompt.includes(lock))
  })
}

test('planned shots retain locked voice and music while filling missing performance direction',()=>{
  const axes = resolveAxes(rules,meta)
  const model = {index:1,voice_profile:{timbre:'清亮',tone:'心疼发颤',speaking_rate:'slow'},music:'弦乐'}
  for (const music of [shot.music, '', undefined]) {
    const {shots:[out]} = normalizePlannedShots([model],{axes,assets,plan:[{...shot,music}]})
    assert.equal(out.music,music ?? model.music)
    assert.deepEqual(out.voice_profile,{timbre:'微哑',tone:'心疼发颤',speaking_rate:'slow'})
  }
})
