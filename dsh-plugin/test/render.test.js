/**
 * Render the workbench in a tiny hook-aware harness.
 *
 * The page is plain React created with `createElement`, so a small renderer can
 * execute the real components against recorded gateway fixtures. This catches
 * runtime failures in every tab without a browser: the alternative would be to
 * claim the page works because it parses.
 */
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import vm from "node:vm"

const here = dirname(fileURLToPath(import.meta.url))
const CLIENT_PATH = join(here, "..", "src", "client.js")
const SOURCE = readFileSync(CLIENT_PATH, "utf8")

const PROJECT = {
  project_id: "project_1",
  name: "smoke-analysis-2",
  brief: "cross-host pipeline",
  stage: "analysis_imported",
  created_at: "2026-12-01T05:43:58Z",
  updated_at: "2026-12-01T05:52:54Z",
  assets: [
    { asset_id: "a1", kind: "video", path: "/data/in/clip20.mp4", bytes: 1855269, created_at: "2026-12-01T05:43:58Z" },
    { asset_id: "a2", kind: "image", path: "/data/in/first.png", bytes: 741279, created_at: "2026-12-01T05:47:24Z" },
  ],
  analysis_reports: [{
    imported_at: "2026-12-01T05:47:13Z",
    review_status: "pending",
    analysis: { model: "Qwen3-VL-4B", status: "completed", summary: "时长: 20.00 秒 | 总台词数: 6 句" },
    characters: [{ id: "c1", name: "军官" }],
    scenes: [{ id: "s1", name: "指挥室" }],
    dialogues: [
      { speaker: "人物1", at: "00:00", text: "我就说吧" },
      { speaker: "人物2", at: "00:07", text: "吃什么呢 给我尝尝" },
    ],
    items: [
      { name: "黑色手机", source: "分镜道具" },
      { name: "一袋“花椒干”调料", source: "分镜道具" },
    ],
    decomposition: { screenplay: { title: "视频剧本还原", body_chars: 120 }, dialogues: 2, characters: 1, items: 2, shots: 1 },
    shots: [{
      id: "shots_001",
      name: "镜头 1",
      attributes: { 时间: "00:00-00:05", 景别: "中景", 对白: "在沙漠里面不见堡垒" },
    }],
  }],
  characters: [{ id: "c1", name: "军官", description: "银发、冷峻", role: "主角" }],
  locations: [{ id: "s1", name: "指挥室", description: "环形屏幕" }],
  screenplays: [{
    screenplay_id: "sp1", version: 1, title: "第一幕", body: "内景 · 指挥室 · 夜", author: "user",
    status: "draft", created_at: "2026-12-01T05:48:00Z",
  }],
  storyboards: [{ storyboard_id: "sb1", title: "开场", shot_ids: ["shot_1"], status: "draft" }],
  shots: [{
    shot_id: "shot_1",
    status: "completed",
    review_status: "pending",
    workflow: "h3_fl2va",
    prompt: "电影感，中景，未来指挥室",
    duration_seconds: 5,
    seed: 123456,
    reference_assets: ["/data/in/first.png"],
    renders: [{
      render_id: "r1", version: 1, status: "completed", gpu_task_id: "task_1",
      created_at: "2026-12-01T05:47:49Z",
      result: { output_files: [{ filename: "out.png", subfolder: "", type: "output" }] },
    }],
  }],
  reviews: [{
    review_id: "rv1", target_type: "shot", target_id: "shot_1", decision: "approved",
    reviewer: "user", notes: "可以", created_at: "2026-12-01T05:53:00Z",
  }],
  skipped_stages: [{ stage: "screenplay", reason: "先出片", at: "2026-12-01T05:54:00Z" }],
  exports: [{ export_id: "e1", path: "/data/exports/project_1/project.json", status: "completed" }],
  events: [{ event: "project_created", at: "2026-12-01T05:43:58Z", details: {} }],
}

const APPROVED_PROJECT = JSON.parse(JSON.stringify(PROJECT))
APPROVED_PROJECT.stage = "screenplay"
APPROVED_PROJECT.screenplays[0].status = "approved"
APPROVED_PROJECT.reviews = []
APPROVED_PROJECT.analysis_reports = []
APPROVED_PROJECT.shots.push({
  shot_id: "decomp_1",
  source: "decomposition",
  status: "draft",
  review_status: "pending",
  name: "镜头 1",
  time_range: "00:00 - 00:05",
  duration_sec: 5,
  camera: "中景",
  action: "军官按下红色按钮",
  dialogue: "开始",
  scene: "指挥室",
  connect_prev: false,
  renders: [],
})

const DECOMPOSITION = {
  screenplay: { title: "第一幕", body: "内景 · 指挥室 · 夜" },
  dialogues: [{ speaker: "军官", at: "00:00", text: "开始" }],
  characters: [{ id: "c1", name: "军官", description: "银发、冷峻" }],
  items: [{ name: "黑色手机", description: "旧款直板机" }],
  scenes: [{ id: "s1", name: "指挥室", description: "环形屏幕" }],
  shots: [{
    id: "decomp_1",
    name: "镜头 1",
    time_range: "00:00 - 00:05",
    duration_sec: 5,
    camera: "中景",
    action: "军官按下红色按钮",
    dialogue: "开始",
    scene: "指挥室",
    connect_prev: false,
  }],
  source: { kind: "screenplay", model: "p/m1" },
  analysis: { model: "p/m1", status: "completed", summary: "拆解完成" },
}

const GPU = {
  system_status: "idle",
  maintenance: false,
  maintenance_reason: null,
  lock_holder: null,
  recovery_reason: null,
  queue_depth: 0,
  active_task_id: null,
  gpu: {
    available: true, backend: "nvml", index: 0, name: "NVIDIA GeForce RTX 5060 Ti",
    total_mb: 16311, used_mb: 4939, free_mb: 11371, gpu_utilization: 1, temperature: 42,
    processes: [{ pid: 1, used_mb: 304, kind: "compute" }],
    sampled_at: "2026-12-01T07:51:22Z",
  },
}

const QUEUE = {
  tasks: [{ task_id: "task_9", status: "queued", task_type: "video_generation", project_id: "project_1" }],
}

function gatewayResult(tool, state) {
  const project = (state && state.project) || PROJECT
  switch (tool) {
    case "film_list_projects": return { projects: [project] }
    case "film_get_project": return project
    case "gpu_get_status": return GPU
    case "gpu_get_queue": return QUEUE
    case "film_get_render_status": return { renders: project.shots[0].renders }
    case "film_list_revisions": return {
      revisions: [
        { revision: "0001", event: "project_created", at: "2026-12-01T08:00:00Z", counts: { assets: 0, shots: 0, screenplays: 0, reports: 0 } },
        { revision: "0002", event: "screenplay_saved", at: "2026-12-01T08:01:00Z", counts: { assets: 1, shots: 1, screenplays: 1, reports: 0 } },
      ],
    }
    case "film_update_shot": return { shot_id: "shot_1" }
    case "film_update_screenplay": return { version: 2, screenplay_id: "sp2" }
    case "film_restore_revision": return { project_id: "project_1" }
    default: return {}
  }
}

function createFetch(state) {
  return async function fetch(url, init) {
    if (String(url).includes("/film-studio/api/comfy")) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          ok: true,
          result: {
            version: "0.46.0",
            baseUrl: "http://100.106.208.57:8188",
            running: [{ number: 1, promptId: "comfy_prompt_1", kinds: ["SaveVideo"] }],
            pending: [],
          },
        }),
      }
    }
    if (String(url).includes("/film-studio/storyboard/bootstrap")) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          ok: true,
          rules: {
            genres: [{ id: "g1", zh: "家庭伦理" }],
            styles: [{ id: "s1", zh: "写实电影" }],
            vendors: [{ id: "hailuo", zh: "海螺 H3" }],
            modalities: [{ id: "t2v", zh: "文生视频" }, { id: "i2v", zh: "图生视频" }],
            durations: [{ id: "3-5s", zh: "3-5s" }, { id: "6-8s", zh: "6-8s" }],
            aspects: [{ id: "9:16", zh: "竖屏" }, { id: "16:9", zh: "横屏" }],
            audioModes: [{ id: "silent_for_dubbing", zh: "后期配音" }],
          },
          data: {
            projects: [{ id: "proj_saved", title: "已保存分镜", shots: 3, updatedAt: "2026-12-07T03:51:11.152Z" }],
            learned: [],
            assets: { characters: [], scenes: [], props: [] },
          },
          selection: { provider: "p", model: "m1" },
          providers: [{ id: "p", name: "Provider P" }],
        }),
      }
    }
    if (String(url).includes("/film-studio/crew/state")) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          ok: true,
          result: {
            roles: [{
              id: "01",
              key: "screenwriter",
              name: "首席编剧",
              dept: "剧本创作部",
              kind: "json",
              upstream: [],
              output: "单集剧本",
            }],
            outputs: {},
          },
        }),
      }
    }
    if (String(url).includes("/film-studio/ai/models")) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          ok: true,
          result: {
            providers: [{ id: "p", name: "Provider P", models: [{ id: "m1", name: "Model One" }] }],
            default: { provider: "p", model: "m1" },
          },
        }),
      }
    }
    if (String(url).includes("/film-studio/ai/jobs")) {
      if (init && init.method === "POST") {
        const started = init && init.body ? JSON.parse(init.body) : {}
        return {
          ok: true,
          status: 202,
          text: async () => JSON.stringify({ ok: true, result: { job_id: "job_1", status: "running", kind: started.kind || "score" } }),
        }
      }
      if (state && state.aiJob) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ ok: true, result: state.aiJob }),
        }
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          ok: true,
          result: {
            id: "job_1",
            kind: "score",
            status: "done",
            result: {
              criteria: "结构完整性、节奏与钩子、人物动机、对白、可拍性/成本",
              average: 82,
              dimensionAverages: { structure: 82, pacing: 80 },
              results: [{
                provider: "p",
                model: "m1",
                label: "p/m1",
                ok: true,
                score: 82,
                dimensions: { structure: 82, pacing: 80, character: 80, dialogue: 80, producibility: 80 },
                strengths: ["开场快"],
                problems: ["中段慢"],
                suggestions: ["删旁白"],
                summary: "可拍",
              }],
            },
          },
        }),
      }
    }
    if (String(url).includes("/film-studio/ai/score")) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          ok: true,
          result: {
            criteria: "结构完整性、节奏与钩子、人物动机、对白、可拍性/成本",
            average: 82,
            dimensionAverages: { structure: 82, pacing: 80 },
            results: [{
              provider: "p",
              model: "m1",
              label: "p/m1",
              ok: true,
              score: 82,
              dimensions: { structure: 82, pacing: 80, character: 80, dialogue: 80, producibility: 80 },
              strengths: ["开场快"],
              problems: ["中段慢"],
              suggestions: ["删旁白"],
              summary: "可拍",
            }],
          },
        }),
      }
    }
    if (String(url).includes("/film-studio/ai/optimize")) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          ok: true,
          result: { provider: "p", model: "m1", title: "优化标题", body: "优化正文", changes: ["加强钩子"] },
        }),
      }
    }
    if (String(url).includes("/film-studio/api/state")) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          ok: true,
          result: { gatewayBaseUrl: "http://100.106.208.57:8780", remote: true, tokenConfigured: true, tools: 25 },
        }),
      }
    }
    const body = init && init.body ? JSON.parse(init.body) : {}
    state.calls.push(body)
    if (body.tool === "film_review_shot" && state.onReview) {
      state.onReview(body)
    }
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ ok: true, result: gatewayResult(body.tool, state) }),
    }
  }
}

/** Tiny React renderer with persistent hook cells per component path. */
function createHarness(translate) {
  const stores = new Map()
  const instances = new Map()
  let current = null
  let dirty = false
  let effects = []
  let page = null

  function storeFor(path) {
    let store = stores.get(path)
    if (!store) {
      store = { cells: [], index: 0, path }
      stores.set(path, store)
    }
    return store
  }

  const React = {
    createElement(type, props, ...children) {
      // Real React folds children into props; components such as Card and
      // Boundary read props.children, so the harness must do the same.
      const merged = { ...(props || {}) }
      if (children.length === 1) merged.children = children[0]
      else if (children.length > 1) merged.children = children
      return { type, props: merged, children }
    },
    useState(initial) {
      const store = current
      const index = store.index++
      if (!(index in store.cells)) store.cells[index] = typeof initial === "function" ? initial() : initial
      const setter = (next) => {
        store.cells[index] = typeof next === "function" ? next(store.cells[index]) : next
        dirty = true
      }
      return [store.cells[index], setter]
    },
    useEffect(fn, deps) {
      const store = current
      const index = store.index++
      const cell = store.cells[index] || (store.cells[index] = {})
      const previous = cell.deps
      const changed = !previous || !deps || deps.length !== previous.length
        || deps.some((value, position) => !Object.is(value, previous[position]))
      if (changed) {
        cell.deps = deps
        effects.push(fn)
      }
    },
    useRef(value) {
      const store = current
      const index = store.index++
      if (!(index in store.cells)) store.cells[index] = { current: value }
      return store.cells[index]
    },
    useCallback(fn, deps) {
      const store = current
      const index = store.index++
      const cell = store.cells[index]
      if (!cell || !deps || !cell.deps || deps.some((value, position) => !Object.is(value, cell.deps[position]))) {
        store.cells[index] = { fn, deps }
        return fn
      }
      return cell.fn
    },
    useMemo(factory, deps) {
      const store = current
      const index = store.index++
      const cell = store.cells[index]
      if (!cell || !deps || !cell.deps || deps.some((value, position) => !Object.is(value, cell.deps[position]))) {
        const value = factory()
        store.cells[index] = { value, deps }
        return value
      }
      return cell.value
    },
    Component: class Component {
      constructor(props) { this.props = props; this.state = {} }
      setState() {}
    },
  }

  function flatten(children, out = []) {
    for (const child of children) {
      if (Array.isArray(child)) flatten(child, out)
      else if (child !== null && child !== undefined && child !== false && child !== true) out.push(child)
    }
    return out
  }

  function renderNode(node, path) {
    if (node === null || node === undefined || node === false || node === true) return null
    if (typeof node === "string" || typeof node === "number") return { text: String(node) }
    if (Array.isArray(node)) {
      return { children: flatten([node]).map((child, index) => renderNode(child, `${path}.${index}`)) }
    }
    const { type, props, children } = node
    if (typeof type === "function") {
      const componentPath = `${path}#${typeof type.name === "string" ? type.name : "anon"}`
      if (type.prototype && typeof type.prototype.render === "function") {
        let instance = instances.get(componentPath)
        if (!instance) {
          instance = new type(props)
          instances.set(componentPath, instance)
        }
        instance.props = props
        try {
          return renderNode(instance.render(), `${componentPath}>render`)
        } catch (error) {
          if (typeof type.getDerivedStateFromError !== "function") throw error
          instance.state = { ...instance.state, ...type.getDerivedStateFromError(error) }
          return renderNode(instance.render(), `${componentPath}>render`)
        }
      }
      const previous = current
      const store = storeFor(componentPath)
      store.index = 0
      current = store
      let tree
      try {
        tree = type(props)
      } finally {
        current = previous
      }
      return renderNode(tree, `${componentPath}>render`)
    }
    return {
      tag: type,
      props,
      children: flatten(children).map((child, index) => renderNode(child, `${path}>${String(type)}${index}`)),
    }
  }

  function render() {
    dirty = false
    effects = []
    const tree = renderNode(React.createElement(page, { t: translate || ((key) => key) }), "root")
    for (const effect of effects) effect()
    return tree
  }

  return {
    React,
    setPage(component) { page = component },
    render,
    get dirty() { return dirty },
  }
}

function loadBundle(state) {
  let captured
  const sandbox = {
    window: {
      __ModuleLoader__: { load(entry) { captured = entry } },
      setInterval: () => 0,
      clearInterval: () => {},
    },
    document: { hidden: false },
    localStorage: { getItem: () => "project_1", setItem() {}, removeItem() {} },
    fetch: createFetch(state),
    URL,
    URLSearchParams,
    console,
    setTimeout,
    clearTimeout,
  }
  vm.createContext(sandbox)
  vm.runInContext(SOURCE, sandbox, { filename: CLIENT_PATH })
  assert.ok(captured, "the bundle registers a module-loader entry")
  return captured
}

function collectText(node, out = []) {
  if (!node) return out
  if (node.tag === "style") return out
  if (node.text !== undefined) out.push(node.text)
  if (node.children) for (const child of node.children) collectText(child, out)
  return out
}

function findNodes(node, predicate, out = []) {
  if (!node) return out
  if (predicate(node)) out.push(node)
  if (node.children) for (const child of node.children) findNodes(child, predicate, out)
  return out
}

function settle() {
  return new Promise((resolve) => setTimeout(resolve, 30))
}

/** Interpolating translator: templates keep their real text, other keys stay identity. */
function translate(key, params) {
  if (key === "aiAssist.template") {
    return `项目 ${params.project} 请修改${params.target}，要求：${params.requirement}。`
      + "使用 film_update_screenplay / film_update_cast / film_update_locations / film_update_shot，保留版本。"
  }
  if (key === "aiAssist.target.screenplay") return "剧本"
  if (key === "aiAssist.target.cast") return "人物与场景"
  if (key === "aiAssist.target.storyboard") return "分镜与镜头"
  if (key === "cast.count" && params) return `${params.count} 条`
  if (key === "render.references" && params) return `参考 ${params.count} 个`
  if (key === "screenplay.version" && params) return `第 ${params.version} 版`
  if (key === "sb.shots" && params) return `${params.count} 个镜头`
  return key
}

test("the workbench renders every tab against recorded gateway data", async () => {
  const harness = createHarness(translate)
  const state = { calls: [] }
  const entry = loadBundle(state)
  const registered = []
  const plugin = entry.factory((id) => {
    if (id === "react") return harness.React
    throw new Error(`unexpected module request: ${id}`)
  })
  const ctx = {
    locale: { bind: () => (key) => key, register: () => () => {} },
    effect: (factory) => { factory(); return () => {} },
    slots: {
      inject(_name, factory) {
        factory()
        return () => {}
      },
      register(options, component) {
        registered.push({ options, component })
        return () => {}
      },
    },
  }
  plugin.apply(ctx)
  const panel = registered.find((item) => item.options.name === "main")
  assert.ok(panel, "workbench panel registered")
  harness.setPage(panel.component)

  let tree = harness.render()
  await settle()
  tree = harness.render()
  await settle()
  tree = harness.render()

  let text = collectText(tree).join(" ")
  assert.match(text, /smoke-analysis-2/, "the selected project is rendered")
  assert.match(text, /tab\.projects/, "the tab bar is rendered")
  assert.match(text, /pipeline\.title/, "the production flow ribbon is rendered")
  const pipelineSteps = findNodes(tree, (node) => node.props && node.props.className === "fs-pipeline-step")
  assert.equal(pipelineSteps.length, 4, "the ribbon has screenplay, review, breakdown and lab steps")

  const tabs = findNodes(tree, (node) => node.props && node.props.role === "tab")
  assert.equal(tabs.length, 15)
  const scrollButtons = findNodes(tree, (node) => node.props && node.props.className === "fs-tabscroll")
  assert.equal(scrollButtons.length, 2, "the tab bar offers left/right scroll buttons")
  const expectations = {
    projects: /cross-host pipeline/,
    analysis: /时长: 20\.00 秒/,
    screenplay: /第一幕/,
    dialogue: /吃什么呢 给我尝尝/,
    ai: /Model One/,
    extract: /extract\.title/,
    cast: /银发、冷峻/,
    storyboard: /开场/,
    wbAssets: /workbench\.lockedAssets/,
    wbShots: /workbench\.projects/,
    wbContinuity: /workbench\.continuityStage|workbench\.continuityEmpty/,
    render: /电影感，中景，未来指挥室/,
    review: /可以/,
    learning: /learning\.title/,
    system: /overview\.title/,
  }
  for (const [expected, marker] of Object.entries(expectations)) {
    const tab = tabs.find((node) => collectText(node).join("").startsWith(`tab.${expected}`))
    assert.ok(tab, `tab ${expected} exists`)
    tab.props.onClick()
    tree = harness.render()
    await settle()
    tree = harness.render()
    await settle()
    tree = harness.render()
    let body = collectText(tree).join(" ")
    assert.match(body, marker, `tab ${expected} shows its data`)
    if (expected === "projects") {
      assert.match(body, /projects\.(newTitle|continueTitle)/, "the project story card is rendered")
      assert.match(body, /ai\.synopsis/, "the synopsis field is rendered")
    }
    if (expected === "analysis") {
      const videoInputs = findNodes(tree, (node) => node.tag === "input"
        && node.props.type === "file" && String(node.props.accept || "").includes("video"))
      assert.ok(videoInputs.length >= 1, "the analysis tab offers a local video picker")
      const pickers = findNodes(tree, (node) => node.tag === "select" && node.props.value === "/data/in/clip20.mp4")
      assert.equal(pickers.length, 1, "the analysis tab preselects the project's uploaded video")
      const options = findNodes(pickers[0], (node) => node.tag === "option")
      assert.equal(options.length, 1)
      assert.match(body, /extract\.title/, "the analysis tab points to the breakdown tab")
    }
    if (expected === "extract") {
      assert.match(body, /extract\.gate/, "a draft screenplay is blocked from breakdown")
      const previousButtons = findNodes(tree, (node) => node.tag === "button"
        && ["review.gotoExtract", "review.gotoScreenplay"].includes(collectText(node).join("")))
      assert.equal(previousButtons.length, 0, "the current step does not link backwards")
    }
    if (expected === "cast") {
      assert.match(body, /黑色手机/, "items from the analysis are rendered")
    }
    if (expected === "wbShots") {
      assert.match(body, /已保存分镜/, "a saved storyboard project is listed")
    }
    if (expected === "learning") {
      assert.match(body, /learning\.hint/, "the feed-learning tab explains itself")
      assert.match(body, /workbench\.noLearned/, "the empty learning library is shown")
    }
  }

  // The system tab (the loop leaves it selected) is the production manual now.
  assert.match(collectText(tree).join(" "), /单镜重绘师/, "the system tab shows the role souls and auxiliary capabilities")

  // The AI tab seeds its scoring panel from the model catalog and renders results.
  const aiTab = tabs.find((node) => collectText(node).join("").startsWith("tab.ai"))
  aiTab.props.onClick()
  tree = harness.render()
  await settle()
  tree = harness.render()
  const checkboxes = findNodes(tree, (node) => node.tag === "input" && node.props.type === "checkbox")
  assert.ok(checkboxes.length >= 1, "the model settings list model checkboxes")
  assert.equal(checkboxes[0].props.checked, true, "the default model is preselected for scoring")
  const runButton = findNodes(tree, (node) => node.tag === "button" && collectText(node).join("") === "ai.runScore")[0]
  assert.ok(runButton, "the AI tab has a scoring button")
  runButton.props.onClick()
  await settle()
  tree = harness.render()
  await settle()
  tree = harness.render()
  assert.match(collectText(tree).join(" "), /82/, "the scoring result is rendered")

  // The review decision is a first-class step: approving the screenplay must
  // call the review API with the screenplay target, not a shot.
  const approveButton = findNodes(tree, (node) => node.tag === "button"
    && collectText(node).join("") === "review.approveScript")[0]
  assert.ok(approveButton, "the review tab offers an approval action")
  approveButton.props.onClick()
  await settle()
  const reviewCall = state.calls.find((call) => call.tool === "film_review_shot"
    && call.body && call.body.target_type === "screenplay")
  assert.ok(reviewCall, "approving the screenplay calls film_review_shot")
  assert.equal(reviewCall.body.target_id, "sp1")

  const renderTab = tabs.find((node) => collectText(node).join("") === "tab.render")
  renderTab.props.onClick()
  tree = harness.render()
  await settle()
  tree = harness.render()
  text = collectText(tree).join(" ")
  assert.match(text, /shot_1/, "shot id is rendered")
  assert.match(text, /task_1/, "GPU task id is rendered")
  const images = findNodes(tree, (node) => node.tag === "img" && typeof node.props.src === "string")
  assert.ok(images.some((node) => node.props.src.includes("out.png")), "the rendered file is previewed")

  // Shot editing calls the new update tool with the edited fields.
  const editButton = findNodes(tree, (node) => node.tag === "button"
    && collectText(node).join("") === "shots.edit")[0]
  assert.ok(editButton, "every shot offers an edit action")
  editButton.props.onClick()
  tree = harness.render()
  const promptField = findNodes(tree, (node) => node.tag === "textarea"
    && node.props.value === "电影感，中景，未来指挥室")[0]
  assert.ok(promptField, "the edit form is prefilled with the shot prompt")
  const saveButton = findNodes(tree, (node) => node.tag === "button"
    && collectText(node).join("") === "save")[0]
  assert.ok(saveButton, "the edit form can be saved")
  saveButton.props.onClick()
  await settle()
  const shotCall = state.calls.find((call) => call.tool === "film_update_shot")
  assert.ok(shotCall, "saving a shot calls film_update_shot")
  assert.equal(shotCall.args.shot_id, "shot_1")
  assert.equal(shotCall.body.prompt, "电影感，中景，未来指挥室")

  // The screenplay tab offers the AI instruction and a version restore.
  const screenplayTab = tabs.find((node) => collectText(node).join("") === "tab.screenplay")
  screenplayTab.props.onClick()
  tree = harness.render()
  await settle()
  tree = harness.render()
  const instruction = findNodes(tree, (node) => node.tag === "textarea"
    && typeof node.props.value === "string" && node.props.value.includes("film_update_screenplay"))
  assert.ok(instruction.length >= 1, "the AI instruction names the screenplay tool")
  const restoreButton = findNodes(tree, (node) => node.tag === "button"
    && collectText(node).join("") === "screenplay.restore")[0]
  assert.ok(restoreButton, "a screenplay version can be restored")
  restoreButton.props.onClick()
  await settle()
  const screenplayCall = state.calls.find((call) => call.tool === "film_update_screenplay"
    && String((call.body || {}).author || "").startsWith("restore v"))
  assert.ok(screenplayCall, "restoring a screenplay writes a new version")

})

test("an approved screenplay flows through breakdown into the Storyboard lab", async () => {
  const harness = createHarness(translate)
  const state = {
    calls: [],
    project: APPROVED_PROJECT,
    aiJob: { id: "job_1", kind: "decompose", status: "done", result: DECOMPOSITION },
  }
  const entry = loadBundle(state)
  const registered = []
  const plugin = entry.factory((id) => {
    if (id === "react") return harness.React
    throw new Error(`unexpected module request: ${id}`)
  })
  const ctx = {
    locale: { bind: () => (key) => key, register: () => () => {} },
    effect: (factory) => { factory(); return () => {} },
    slots: {
      inject(_name, factory) { factory(); return () => {} },
      register(options, component) { registered.push({ options, component }); return () => {} },
    },
  }
  plugin.apply(ctx)
  const panel = registered.find((item) => item.options.name === "main")
  harness.setPage(panel.component)

  let tree = harness.render()
  await settle()
  tree = harness.render()
  await settle()
  tree = harness.render()

  const tab = findNodes(tree, (node) => node.props && node.props.role === "tab")
    .find((node) => collectText(node).join("") === "tab.extract")
  assert.ok(tab, "the breakdown tab exists")
  tab.props.onClick()
  tree = harness.render()
  await settle()
  tree = harness.render()
  await settle()
  tree = harness.render()
  let body = collectText(tree).join(" ")
  assert.match(body, /extract\.approved/, "an approved screenplay unlocks the breakdown")
  assert.doesNotMatch(body, /extract\.gate/, "the review gate is not shown")
  assert.match(body, /✓ 审核/, "the review flow step is done in the compact strip")

  const runButton = findNodes(tree, (node) => node.tag === "button"
    && collectText(node).join("") === "extract.run")[0]
  assert.ok(runButton, "the breakdown can be started")
  runButton.props.onClick()
  await settle()
  tree = harness.render()
  await settle()
  tree = harness.render()
  body = collectText(tree).join(" ")
  assert.match(body, /extract\.result/, "the breakdown result is rendered")
  assert.match(body, /extract\.dialogueList/, "dialogue text is rendered")
  assert.match(body, /extract\.characterList/, "character text is rendered")
  assert.match(body, /extract\.itemList/, "item text is rendered")
  assert.match(body, /extract\.sceneList/, "scene text is rendered")
  assert.match(body, /extract\.shotList/, "shot text is rendered")
  assert.match(body, /extract\.writeProject/, "the breakdown result offers a write action")

  const writeButton = findNodes(tree, (node) => node.tag === "button"
    && collectText(node).join("") === "extract.writeProject")[0]
  assert.ok(writeButton)
  writeButton.props.onClick()
  await settle()
  const importCall = state.calls.find((call) => call.tool === "film_import_analysis")
  assert.ok(importCall, "writing the breakdown calls film_import_analysis")
  assert.equal(importCall.body.source.kind, "screenplay")
  assert.equal(importCall.body.screenplay_version, 1)

  tree = harness.render()
  await settle()
  const gotoLab = findNodes(tree, (node) => node.tag === "button"
    && collectText(node).join("") === "extract.nextWorkbench")[0]
  assert.ok(gotoLab, "the breakdown links straight to the lab")
  gotoLab.props.onClick()
  tree = harness.render()
  await settle()
  tree = harness.render()
  await settle()
  tree = harness.render()
  body = collectText(tree).join(" ")
  assert.match(body, /workbench\.planCount/, "the breakdown shot count is carried into the lab")
  assert.match(body, /workbench\.knownCount/, "the extracted entities are carried into the lab")
  assert.match(body, /workbench\.scriptLoaded/, "the approved screenplay is carried into the lab")
})
