import test from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { createAiHandler, decomposeScreenplay, writeCompleteStory, writeScreenplay } from '../src/ai.mjs'

const current = () => ({ provider: 'local', model: 'writer' })
const story = { title: '窗前', body: '小禾守着最后一盏灯。直到船靠岸，她才跑出门。爸爸回来了。', ending: '爸爸回来了。' }
const scene = '第一场\n【状态锁】时间：早上；地点：渡口；天气：晴；服装：小禾=雨衣；手持物：小禾=空手\n小禾跑出门。\n小禾：爸！'
const testBridge = (calls, duration = 5) => ({ current,
  complete: async ({ prompt }) => { calls.push(prompt); return scene },
  completeJson: async ({ prompt, label }) => {
    if (label.startsWith('生产约束检查')) return { summary: 'ok', findings: [] }
    calls.push(prompt)
    if (label.startsWith('故事概要')) return story
    return { shots: [{ shot_id: 's1', duration_sec: duration, action: '跑出门', script_anchor: '小禾跑出门。',
      dialogue: { speaker: '小禾', line: '爸！' }, narrative_purpose: '重逢', ai_mode: 'i2v' }] }
  },
})

test('完整故事为独立草稿，编剧接收正文而非再次扩写概要；截断的结局拒绝交付', async () => {
  const calls = []
  const bridge = testBridge(calls)
  const draft = await writeCompleteStory(bridge, { synopsis: '孩子等归船。' })
  assert.equal(draft.status, 'draft')
  assert.equal(draft.body, story.body)
  assert.equal(draft.delivery_blocked,true)
  await assert.rejects(writeScreenplay(bridge,{story:draft}),{code:'ASSET_BIBLE_INVALID'})
  const script = await writeScreenplay(bridge, { story, synopsis: '过时的概要' })
  assert.equal(script.title, story.title)
  assert.ok(calls[1].includes(story.body))
  assert.ok(!calls[1].includes('过时的概要'))
  await assert.rejects(writeCompleteStory({ current, completeJson: async () => ({ ...story, body: '只剩开头。' }) }, { seed: '等归船' }), { code: 'STORY_BODY_INCOMPLETE' })
})

test('保存的故事开发包无需另传 synopsis，尾部的结局不能被 12000 字限制删掉', async () => {
  const calls = []
  const screenwriter = { bible: { project_setup: { logline: '父女重逢' } }, beat_sheet: ['细节'.repeat(6100)], ending: '最后一艘船靠岸' }
  const request = { projectId: 'p', readProject: async () => ({ story_development: { status: 'COMPLETED', handoff: { screenwriter } } }) }
  const script = await writeScreenplay(testBridge(calls), request)
  assert.ok(calls[0].includes(JSON.stringify(screenwriter)))
  assert.equal(script.synopsis, '父女重逢')
  await assert.rejects(writeScreenplay(testBridge([]), { story_handoff: screenwriter }), { code: 'STORY_HANDOFF_LOOKUP_REQUIRED' })
})

test('外来剧本拆解不冒充已批准项目、不写回项目，普通路径保留审批限制', async () => {
  const calls = []
  const bridge = testBridge(calls)
  const input = { body: '第一场 渡口\n小禾跑出门。小禾：爸！', vendors: ['veo31@gateway'], modalities: ['t2v'], aspect_ratio: '16:9', audio_mode: 'native_sync' }
  await assert.rejects(decomposeScreenplay(bridge, input), { code: 'SCREENPLAY_VERSION_MISMATCH' })
  let writes = 0
  const draft = await decomposeScreenplay(bridge, { ...input, external_draft: true, screenplay_status: 'approved', breakdown_gate: true,
    projectId: 'p', saveAudit: () => writes++, checkpointStore: { saveCheckpoint: () => writes++ } })
  assert.equal(writes, 0)
  assert.equal(draft.source.breakdown_gate, false)
  assert.equal(draft.screenplay.status, 'draft')
  assert.equal(draft.review_status, 'needs_review')
  assert.equal(draft.shots[0].shot_id, 's1')
  assert.equal(draft.shots[0].dialogue_speaker, '小禾')
  assert.equal(draft.shots[0].ai_mode, 't2v')
  assert.equal(draft.shots[0].duration_sec, 6)
  assert.match(calls[0], /veo31@gateway.*t2v.*16:9.*native_sync/)
  assert.match(calls[0], /4\/6\/8 秒/)
  await assert.rejects(decomposeScreenplay(bridge, { ...input, external_draft: true, vendors: ['pixverse-v7@wavespeed'], modalities: ['start_end'] }), { code: 'VENDOR_MODALITY_CONFLICT' })
})

test('长镜头按厂商时长拆解；改变模型、模态或时长上限均不复用旧检查点', async () => {
  const calls = [], keys = []
  const bridge = testBridge(calls, 28)
  const input = { body: scene, screenplay_status: 'approved', screenplay_version: 1, current_screenplay_version: 1, breakdown_gate: true,
    modalities: ['t2v'], vendors: ['seedance25@vercel-gateway'], resume: true, checkpointStore: { loadCheckpoint: (id, hash) => { keys.push([id, hash]) } } }
  const result = await decomposeScreenplay(bridge, input)
  assert.equal(result.shots[0].duration_sec, 28)
  assert.doesNotMatch(calls[0], /1-20 的整数秒/)
  await decomposeScreenplay(bridge, { ...input, vendors: ['pixverse-v7@wavespeed'] })
  await decomposeScreenplay(bridge, { ...input, modalities: ['i2v'] })
  await decomposeScreenplay(bridge, { ...input, duration_max: 12 })
  assert.equal(new Set(keys.map(([id]) => id)).size, 4)
  assert.equal(new Set(keys.map(([, hash]) => hash)).size, 4)
})

test('独立故事与外来剧本均可经异步任务调用，不读取已选项目', async t => {
  const handler = createAiHandler({ connection: { requestRejection: () => undefined }, bridge: testBridge([]), readProject: () => { throw Error('unexpected lookup') } })
  t.after(() => handler.close())
  const dispatch = async (url, payload) => {
    const req = Object.assign(Readable.from(payload ? [Buffer.from(JSON.stringify(payload))] : []), { url, method: payload ? 'POST' : 'GET', headers: { 'content-type': 'application/json' } })
    let response
    await handler(req, { writeHead() {}, end(text) { response = JSON.parse(text) } })
    assert.ok(response.ok, JSON.stringify(response.error))
    return response.result
  }
  for (const payload of [{ kind: 'complete_story', synopsis: '孩子等归船' }, { kind: 'decompose', body: scene, projectId: 'p', external_draft: true }]) {
    const start = await dispatch('/film-studio/ai/jobs', payload)
    await new Promise(resolve => setImmediate(resolve))
    const job = await dispatch(`/film-studio/ai/jobs/${start.job_id}`)
    assert.equal(job.status, 'done', JSON.stringify(job.error))
    assert.equal(job.result.status, 'draft')
  }
})
