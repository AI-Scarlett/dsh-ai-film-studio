import test from 'node:test'
import assert from 'node:assert/strict'
import { clockRule, resolveClock } from '../src/story-clock.mjs'

function fixture(...timeline) {
  return {
    characters: [{ name: '林夏', birth_date: '1972-04-01' }, { name: '信鸽', birth_date: '待确认' }],
    scenes: [{ name: '候车室', hemisphere: 'north' }, { name: '港口', hemisphere: 'south' }, { name: '海岛', hemisphere: 'tropical' }],
    props: [{ name: '皮箱' }],
    timeline: timeline.map(event => ({ date: '1998-04-01', scene: '候车室', characters: ['林夏', '信鸽'], props: ['皮箱'], changes: [], ...event })),
  }
}
const wet = { kind: 'characters', name: '林夏', field: 'wetness', value: '湿透', en: 'soaking wet', reason: '在暴雨里追车' }
const broken = { kind: 'props', name: '皮箱', field: 'damage', value: '提手断裂', en: 'broken handle', reason: '失手跌落站台' }
const dim = { kind: 'scenes', name: '候车室', field: 'lighting', value: '昏暗', en: 'dim', reason: '大风导致断电' }

test('按真实日期应用变化，按叙事顺序返回；生日、闪回、状态继承与场景隔离', () => {
  const bible = fixture(
    { id: '归来', date: '1998-06-01' },
    { id: '闪回', date: '1998-03-31' },
    { id: '追车', season: '春季', changes: [wet, broken, dim] },
    { id: '到港', date: '1998-05-02', scene: '港口', season: '秋季', changes: [{ ...wet, value: '干燥', en: 'dry', reason: '已换干衣' }] },
  )
  const original = structuredClone(bible)
  const { errors, frames } = resolveClock(bible)
  assert.deepEqual(errors, [])
  assert.deepEqual(bible, original)
  assert.deepEqual(frames.map(f => f.id), ['归来', '闪回', '追车', '到港'])
  assert.deepEqual(frames.map(f => f.characters[0].age), [26, 25, 26, 26])
  assert.ok(frames.every(f => f.characters[1].age === null))
  assert.deepEqual(frames.map(f => f.season), ['夏季', '春季', '春季', '秋季'])
  assert.deepEqual(frames.map(f => f.characters[0].state.wetness?.value), ['干燥', undefined, '湿透', '干燥'])
  assert.deepEqual(frames.map(f => f.scene_state.lighting?.value), ['昏暗', undefined, '昏暗', undefined])
  assert.deepEqual(frames[0].props[0].state.damage, { value: '提手断裂', en: 'broken handle', reason: '失手跌落站台' })
  assert.deepEqual(frames[1].props[0].state, {})
  frames[0].props[0].state.damage.value = '修好'
  assert.equal(frames[2].props[0].state.damage.value, '提手断裂')
})

test('同日默认遵循输入，显式 order 支持同日倒叙；外观年龄不覆盖周岁', () => {
  const older = { ...wet, field: 'age_look', value: '看似四十岁', en: 'appears forty', reason: '舞台化老妆' }
  const bible = fixture({ id: '晚' }, { id: '早', changes: [older] })
  assert.deepEqual(resolveClock(bible).frames[0].characters[0].state, {})
  bible.timeline[0].order = 2
  bible.timeline[1].order = 1
  const { errors, frames } = resolveClock(bible)
  assert.deepEqual(errors, [])
  assert.equal(frames[0].characters[0].age, 26)
  assert.equal(frames[0].characters[0].state.age_look.en, 'appears forty')
})

test('半球与气象季边界，热带明确季节，闰日的周岁不提前', () => {
  const bible = fixture({ id: 'A', date: '1999-02-28' }, { id: 'B', date: '1999-03-01', scene: '港口' },
    { id: 'C', date: '2000-02-29', scene: '海岛', season: '旱季' }, { id: 'D', date: '2000-12-01', scene: '港口' })
  bible.characters[0].birth_date = '1972-02-29'
  const { errors, frames } = resolveClock(bible)
  assert.deepEqual(errors, [])
  assert.deepEqual(frames.map(f => f.characters[0].age), [26, 27, 28, 28])
  assert.deepEqual(frames.map(f => f.season), ['冬季', '秋季', '旱季', '夏季'])
  const invalid = resolveClock(fixture({ id: 'A', scene: '海岛' }, { id: 'B', season: '冬季' }, { id: 'C', date: '1999-02-29' }, { id: 'D', date: '1972-03-30' }))
  for (const pattern of [/热带/, /季节冲突/, /日期无效/, /尚未出生/]) assert.match(invalid.errors.join('；'), pattern)
})

test('非法字段、未在场、无剧情依据或缺少英文的变更不污染后续状态', () => {
  const badChanges = [
    { ...wet, reason: '待确认' }, { ...wet, field: 'ethnicity' }, { ...wet, en: '' },
    { ...broken, field: 'job' }, { ...dim, name: '港口' }, { ...wet, kind: '__proto__' }, { ...dim, field: '__proto__' },
  ]
  const { errors, frames } = resolveClock(fixture({ id: 'A', changes: badChanges }, { id: 'B' }))
  assert.equal(errors.length, badChanges.length)
  assert.deepEqual(frames[1].characters[0].state, {})
  assert.deepEqual(frames[1].props[0].state, {})
  assert.deepEqual(frames[1].scene_state, {})
  assert.match(clockRule, /nationality/)
})

test('缺项、非法日期、重复 ID 和损坏的 JSON 形状返回错误而不抛异常', () => {
  const invalid = fixture({ id: 'A', characters: {}, props: [null], changes: [null] }, { id: 'A' }, null)
  invalid.characters[0].birth_date = '1998-02-31'
  invalid.scenes[0].hemisphere = 'east'
  for (const data of [undefined, null, {}, { characters: {}, scenes: [null], timeline: [null] }, invalid]) {
    const { errors, frames } = resolveClock(data)
    assert.ok(errors.length && errors.every(s => typeof s === 'string'))
    assert.ok(Array.isArray(frames))
  }
})
