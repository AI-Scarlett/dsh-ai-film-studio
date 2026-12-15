import test from 'node:test'
import assert from 'node:assert/strict'
import { inspectText, runMatrix } from '../../scripts/vendor-prompt-benchmark.mjs'
import { vendorCapabilities } from '../src/storyboard/vendor-capabilities.mjs'
import { promptDialectFor } from '../src/storyboard/prompt-dialect.mjs'
import guides from '../src/storyboard/data/prompt-guides.json' with { type: 'json' }

const profiles = vendorCapabilities()
const rows = runMatrix()

test('public examples: guidance, scope and attribution cover all vendor profiles', () => {
  assert.ok(profiles.length >= 15)
  assert.deepEqual(Object.keys(guides).sort(), profiles.map(x => x.id).sort())
  for (const profile of profiles) {
    const guide = guides[profile.id]
    const dialect = promptDialectFor(profile, profile.modes[0])
    assert.ok(guide.rules.length >= 2 && guide.case_note)
    for (const rule of guide.rules) assert.ok(dialect.rules.some(r => r.includes(rule)), profile.id)
    assert.ok(guide.sources.some(s => ['official', 'channel'].includes(s.kind)), profile.id)
    for (const s of guide.sources) assert.ok(s.title && new URL(s.url).protocol === 'https:')
  }
  assert.ok(Object.values(guides).some(g => g.sources.some(s => s.kind === 'community')))
  assert.equal(guides['sora2@openai'].archived, true)
})

test('actual prompt text: three scenes for every profile/mode through compilation and Markdown', () => {
  const failures = rows.filter(r => r.errors.length).map(r => `${r.profile.id}/${r.mode}/${r.title}: ${r.errors.join('; ')}`)
  assert.deepEqual(failures, [])
  assert.equal(rows.filter(r => r.representative).length, profiles.length)
  for (const profile of profiles) for (const mode of profile.modes) {
    const matches = rows.filter(r => r.profile.id === profile.id && r.mode === mode)
    assert.ok(new Set(matches.map(r => r.shot.action)).size >= 3, `${profile.id} ${mode}`)
  }
})

test('matrix rejects damaged copy even if an old format_check reports success', () => {
  const row = rows.find(x => x.profile.id === 'pixverse-v7@wavespeed' && x.mode === 'multi_ref' && x.shot.dialogue)
  const check = body => inspectText({ ...row, segment: { ...row.segment, compiled_prompt: body }, markdown: row.markdown.replace(row.segment.compiled_prompt, body) }).join(';')
  const body = row.segment.compiled_prompt
  assert.match(check(body.replace(row.shot.dialogue, '')), /对白缺失/)
  assert.match(check(body.replaceAll(row.anchors[1], '别的物品')), /遗漏动作事实/)
  assert.match(check(body.replaceAll('@image1 ', '@image9 ')), /参考槽位|命名槽位/)
  assert.match(check(body.replace(/\[0s-\d+s\]/u, '[1s-2s]')), /时间区间/)
  assert.match(check(body.replace(row.shot.sfx, '')), /环境声丢失/)
  assert.match(inspectText({ ...row, markdown: '' }).join(';'), /交付文件/)
})
