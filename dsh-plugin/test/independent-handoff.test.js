import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'
import { zh, en } from '../client-src/client-copy.mjs'

const source = readFileSync(new URL('../client-src/client-template.js', import.meta.url), 'utf8')
const desk = source.slice(source.indexOf('const PREP_STAGES ='), source.indexOf('function WorkbenchSection('))

function render(copy) {
  const calls = []
  const state = { stage: 'screenplay', input: '旧输入', result: { body: '第一场 渡口', status: 'draft' } }
  const component = vm.runInNewContext(`${desk}\nPreparationDesk`, {
    h: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState: v => [v, () => {}], useMemo: f => f(), useEffect: () => {},
    allModelOptions: () => [], latestScreenplay: () => null, latestBreakdownReport: () => null,
    promptProfile: () => ({ profile: { id: 'movie' }, modality: 't2v' }), selectionKey: () => '', toneForStatus: () => '',
    parseStageInput: JSON.parse, postStoryboard: async (path, payload) => { calls.push({ path, payload }); return { body: '镜头一' } },
    ...Object.fromEntries(['Field', 'Card', 'Btn', 'Badge', 'Pre', 'Spinner', 'WorldPresetDatalists', 'WorldEditor'].map(k => [k, k])),
  })
  function find(predicate) {
    function visit(node) {
      if (!node?.type) return
      if (predicate(node)) return node
      for (const child of node.children.flat()) {
        const match = visit(child)
        if (match) return match
      }
    }
    return visit(component({ studio: { t: key => copy[key], modelSettings: {} }, state, setState: f => Object.assign(state, f(state)) }))
  }
  const click = key => find(n => n.type === 'Btn' && n.children[0]?.startsWith(copy[key])).props.onClick()
  const change = key => find(n => n.props['aria-label'] === copy[key]).props.onChange({ target: { value: 'story' } })
  return { state, calls, click, change, notice: () => find(n => n.props.role === 'status') }
}

for (const copy of [zh, en]) test(`${copy['tab.prepare']}：剧本交接定位到分镜输入，手动生成才发请求`, async () => {
  const { state, click, change, calls, notice } = render(copy)
  assert.equal(notice(), undefined)
  click('prepare.next')
  assert.equal(state.stage, 'breakdown')
  assert.equal(JSON.parse(state.input).body, '第一场 渡口')
  const status = notice()
  assert.equal(status.props.tabIndex, -1)
  const actions = []
  status.props.ref({ focus: () => actions.push('focus'), scrollIntoView: opts => actions.push(opts.block) })
  status.props.ref(null)
  assert.deepEqual(actions, ['focus', 'start'])
  const text = status.children[0].children.flatMap(n => n.children).join('')
  assert.ok(text.includes(copy['prepare.breakdown']) && text.includes(copy['prepare.run']))
  change('prepare.writer')
  assert.ok(notice())
  assert.equal(calls.length, 0)
  await click('prepare.run')
  assert.equal(notice(), undefined)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].path, '/prepare')
  assert.equal(calls[0].payload.stage, 'breakdown')
  assert.equal(state.result.body, '镜头一')
})

test('手动切换阶段或替换输入后不再显示交接提示', () => {
  for (const key of ['prepare.stage', 'prepare.input']) {
    const { click, change, notice } = render(zh)
    click('prepare.next')
    change(key)
    assert.equal(notice(), undefined)
  }
})
