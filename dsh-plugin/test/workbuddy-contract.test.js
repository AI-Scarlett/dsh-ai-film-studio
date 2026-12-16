import test from 'node:test'
import assert from 'node:assert/strict'
import {validShotIR} from './fixtures/shot-ir.mjs'
import {coverageIssues} from '../src/crew/workflow.mjs'
import {buildBoardPack, buildLocalizedBoardPack} from '../src/exporters/prompt-pack-markdown.mjs'

const input = (language='auto') => ({vendor:'pixverse-v7@wavespeed',modality:'t2v',meta:{prompt_language:language},
  shots:[validShotIR({dialogue:'Lin：别走！',dialogue_speaker:'Lin',voice_profile:{timbre:'soft',speaking_rate:'slow'}})]})
const text = '⟦0⟧ Lin points at the door and speaks softly: ⟦1⟧. Tone & Style: soft light.'
const mock = (translation=text,passed=true) => ({bridge:{completeJson:async ({label})=>label.includes('复核')?{passed,issues:[]}:{text:translation}}})
test('native script, optional independent translation, unchanged dialogue and reviewed source',async()=>{
  const original = await buildLocalizedBoardPack(input(),{})
  const body = p=>p.structured.video_prompt_groups[0].segments[0].compiled_prompt
  assert.match(body(original),/别走！/)
  for (const lang of ['en','bilingual']) {
    const pack = await buildLocalizedBoardPack(input(lang),mock())
    assert.equal(pack.structured.draft,false,JSON.stringify(pack.structured.format_check))
    assert.equal(body(pack),body(original))
    assert.equal(pack.markdown.includes(body(original)),lang==='bilingual')
    assert.match(pack.markdown,/speaks softly: “别走！”/)
  }
  for (const context of [{},mock(text.replace('⟦1⟧','new dialogue')),mock(text,false)]) {
    const pack=await buildLocalizedBoardPack(input('en'),context)
    assert.equal(pack.structured.draft,true)
    assert.match(pack.markdown,/英文未交付/)
    assert.doesNotMatch(pack.markdown,/status=success/)
  }
})
test('old H3 duration, missing bilingual asset or cross-shot anchors cannot pass',()=>{
  const source={vendor:'minimax-h3',modality:'t2v',shots:[validShotIR()]}
  const valid=buildBoardPack(source)
  assert.equal(valid.structured.compile_summary.passed,1)
  assert.match(valid.markdown,/^overall_soundscape:/m)
  const missing=buildBoardPack({...source,assets:{characters:[{id:'N卷',name:'囡囡',prompt:'蓝外套',prompt_en:'本版仅用中文'}]}})
  assert.equal(missing.structured.format_check.ok,false)
  for(const error of ['英文资产 ID','英文提示词','跨镜锚点']) assert.ok(missing.markdown.includes(error))
  source.shots[0].duration_sec=3
  assert.match(buildBoardPack(source).markdown,/duration_sec 3 is not in 4,5/)
})
test('global rework vetoes apparent per-shot approval and requires one owner',()=>{
  const shot={shot_id:'S1'}
  const issues=coverageIssues('12',{reviews:[{...shot,verdict:'APPROVED'}],issues:[{severity:'A',responsible_agent:'04,09'}]},[shot])
  assert.match(issues.join(' '),/唯一责任岗.*终审未通过/)
  assert.match(coverageIssues('10',{image_tasks:[{...shot,prompt:'图',task_type:'VARIANT'}]},[shot]).join(' '),/target_model.*aspect_ratio.*变体/)
})
