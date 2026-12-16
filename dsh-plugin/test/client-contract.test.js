import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import vm from "node:vm"

const here = dirname(fileURLToPath(import.meta.url))
const CLIENT_PATH = join(here, "..", "src", "client.js")
const SOURCE = readFileSync(CLIENT_PATH, "utf8")

/** Minimal React stand-in: components are never mounted by these tests. */
function fakeReact() {
  return {
    createElement(type, props, ...children) {
      return { type, props: props || {}, children }
    },
    useState: (initial) => [typeof initial === "function" ? initial() : initial, () => {}],
    useEffect: () => {},
    useRef: (value) => ({ current: value }),
    useCallback: (fn) => fn,
    useMemo: (factory) => factory(),
    Component: class {
      constructor(props) { this.props = props }
      setState() {}
    },
  }
}

function loadBundle() {
  let captured
  const sandbox = {
    window: {
      __ModuleLoader__: { load(entry) { captured = entry } },
      setInterval: () => 0,
      clearInterval: () => {},
    },
    document: { hidden: false },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    fetch: async () => ({ ok: false, status: 503, text: async () => "" }),
    console,
    setTimeout,
    clearTimeout,
  }
  vm.createContext(sandbox)
  vm.runInContext(SOURCE, sandbox, { filename: CLIENT_PATH })
  assert.ok(captured, "the bundle registers a module-loader entry")
  return { entry: captured, sandbox }
}

function loadPlugin() {
  const { entry, sandbox } = loadBundle()
  const plugin = entry.factory((id) => {
    if (id === "react") return fakeReact()
    throw new Error(`unexpected module request: ${id}`)
  })
  return { entry, plugin, sandbox }
}

function fakeContext() {
  const registered = []
  const injected = []
  const locales = []
  const ctx = {
    locale: {
      bind: (ns) => (key) => `t:${ns}:${key}`,
      register(ns, dicts) {
        locales.push({ ns, dicts })
        return () => {}
      },
    },
    effect(factory) {
      const dispose = factory()
      return () => { if (typeof dispose === "function") dispose() }
    },
    slots: {
      inject(name, factory) {
        injected.push(name)
        factory()
        return () => {}
      },
      register(options, component) {
        registered.push({ options, component })
        return () => {}
      },
    },
  }
  return { ctx, registered, injected, locales }
}

test("the bundle names itself after the package and exposes apply", () => {
  const { entry, plugin } = loadPlugin()
  assert.equal(entry.id, "dsh-ai-film-studio")
  assert.equal(typeof plugin.apply, "function")
  assert.deepEqual(Array.from(plugin.inject), ["slots", "locale"])
})

test("apply adds the sidebar entry and the main workbench panel", () => {
  const { plugin } = loadPlugin()
  const { ctx, registered, injected } = fakeContext()
  plugin.apply(ctx)
  assert.deepEqual(injected, ["sidebar.panellist", "main"])
  assert.equal(registered.length, 2)
  const sidebar = registered.find((item) => item.options.name === "sidebar.panellist")
  const panel = registered.find((item) => item.options.name === "main")
  assert.ok(sidebar, "sidebar entry registered")
  assert.ok(panel, "main panel registered")
  assert.equal(sidebar.options.id, "film-studio")
  assert.equal(panel.options.key, "film-studio")
  assert.equal(typeof sidebar.component, "function")
  assert.equal(typeof panel.component, "function")
})

test("both locales carry the same keys and the sidebar label resolves", () => {
  const { plugin } = loadPlugin()
  const { ctx, registered, locales } = fakeContext()
  plugin.apply(ctx)
  assert.equal(locales.length, 1)
  const { ns, dicts } = locales[0]
  assert.equal(ns, "filmStudio")
  const zhKeys = Object.keys(dicts.zh).sort()
  const enKeys = Object.keys(dicts.en).sort()
  assert.deepEqual(zhKeys, enKeys)
  assert.ok(zhKeys.length > 60)
  assert.ok(zhKeys.includes("constraint.model"))
  assert.ok(zhKeys.includes("constraint.status.partial"))
  assert.ok(zhKeys.includes("constraint.source"))
  assert.ok(zhKeys.includes("constraint.markIntentional"))
  const sidebar = registered.find((item) => item.options.name === "sidebar.panellist")
  assert.equal(sidebar.options.label(), "t:filmStudio:panel")
})

test("the sidebar renders the embedded image1.png icon at the requested size", () => {
  const { plugin } = loadPlugin()
  const { ctx, registered } = fakeContext()
  plugin.apply(ctx)
  const sidebar = registered.find((item) => item.options.name === "sidebar.panellist")
  const element = sidebar.component({ size: 22, active: true })
  assert.equal(element.type, "img")
  assert.equal(element.props.width, 22)
  assert.equal(element.props.height, 22)
  assert.match(element.props.src, /^data:image\/png;base64,/)
  assert.equal(element.props["aria-hidden"], true)
  const binary = Buffer.from(element.props.src.slice("data:image/png;base64,".length), "base64")
  assert.deepEqual(Array.from(binary.subarray(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10])
  assert.match(SOURCE, /族裔与文化服饰双层设定/)
  assert.match(SOURCE, /visual_dna_locked\.ethnicity/)
  assert.match(SOURCE, /ethnicity_visual_anchors/)
  assert.match(SOURCE, /costumes\[COSTUME_ID\/character_id\/cultural_style/)
})

test("the workbench registers every operation the gateway exposes", async () => {
  const source = readFileSync(CLIENT_PATH, "utf8")
  for (const tool of [
    "film_create_project",
    "film_list_projects",
    "film_get_project",
    "film_export_project",
    "film_skip_stage",
    "film_import_analysis",
    "film_update_screenplay",
    "film_update_cast",
    "film_update_locations",
    "film_create_storyboard",
    "film_apply_shot_prompts",
    "film_review_shot",
  ]) {
    assert.ok(source.includes(`"${tool}"`), `client calls ${tool}`)
  }
})

test("every t() literal resolves in both dictionaries", () => {
  const { plugin } = loadPlugin()
  const { ctx, locales } = fakeContext()
  plugin.apply(ctx)
  const dicts = locales[0].dicts
  const keys = new Set()
  for (const match of SOURCE.matchAll(/\bt\("([^"]+)"/g)) keys.add(match[1])
  assert.ok(keys.size > 50)
  for (const key of keys) {
    assert.ok(key in dicts.zh, `zh dictionary has "${key}"`)
    assert.ok(key in dicts.en, `en dictionary has "${key}"`)
  }
})

test("the client does not advertise obsolete video rendering or ComfyUI controls", () => {
  assert.equal(SOURCE.includes("createAndRender"), false)
  assert.equal(SOURCE.includes("ComfyUI"), false)
  assert.equal(SOURCE.includes("8188"), false)
  assert.equal(SOURCE.includes("tab.analysis"), false)
})

test("the page styles with host theme tokens rather than literal colours", () => {
  const css = SOURCE.slice(SOURCE.indexOf("const CSS"), SOURCE.indexOf("// -------------------------------------------------------------- plugin"))
  assert.ok(css.includes("var(--dsw-alias-bg-base)"))
  assert.ok(css.includes("var(--dsw-alias-label-primary)"))
  assert.ok(css.includes("var(--dsw-alias-state-business-primary)"))
  const literalHex = css.match(/#[0-9a-fA-F]{3,8}\b/g) || []
  assert.deepEqual(literalHex, [], "no literal hex colours in the page CSS")
})

test("header renders the dynamic version badge and GitHub auto-update action", () => {
  assert.match(SOURCE, /gateway\.pluginVersion/)
  assert.match(SOURCE, /gateway\.diskVersion/)
  assert.match(SOURCE, /\/api\/dsh-ai-film-studio\/update/)
  assert.match(SOURCE, /if \(plan\.manual\) return setManualUpdate\(plan\)/)
  assert.match(SOURCE, /navigator\.clipboard\.writeText\(manualUpdate\.targetSpec\)/)
  assert.doesNotMatch(SOURCE, /github:AI-Scarlett\/dsh-ai-film-studio#</)
  assert.match(SOURCE, /fs-version-badge/)
  assert.match(SOURCE, /fs-update-btn/)
})
