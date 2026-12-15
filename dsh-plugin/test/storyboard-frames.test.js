import { removeTempDir as rm } from "./helpers/temp-cleanup.mjs"
import test from "node:test"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Readable } from "node:stream"
import { generateFrameImage, MAX_FRAME_IMAGE_BYTES } from "../src/storyboard/frame-image-generator.mjs"
import { StorageManager } from "../src/storyboard/storage.mjs"
import { createStoryboardHandler } from "../src/storyboard-routes.mjs"
import { writeProductionPack } from "../src/exporters/production-pack.mjs"
import { validShotIR } from "./fixtures/shot-ir.mjs"

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+nm0kAAAAASUVORK5CYII=", "base64")
const pngHash = () => createHash("sha256").update(PNG).digest("hex")

function fakeReq({ method = "GET", url = "/film-studio/storyboard/bootstrap", body } = {}) {
  const stream = body === undefined ? Readable.from([]) : Readable.from([Buffer.from(JSON.stringify(body))])
  stream.method = method
  stream.url = url
  return stream
}

function fakeRes() {
  return {
    statusCode: 200,
    headers: {},
    chunks: [],
    writableEnded: false,
    writeHead(status, headers = {}) { this.statusCode = status; this.headers = headers; return this },
    write(chunk) { this.chunks.push(String(chunk)); return true },
    end(chunk = "") { this.chunks.push(Buffer.isBuffer(chunk) ? chunk : String(chunk)); this.writableEnded = true },
    on() { return this },
    flushHeaders() {},
    json() { return JSON.parse(Buffer.concat(this.chunks.map((chunk) => Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))).toString("utf8")) },
    bytes() { return Buffer.concat(this.chunks.map((chunk) => Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))) },
  }
}

test("OpenAI-compatible frame generation keeps the key on the Host and validates PNG size and dimensions", async () => {
  let request
  const generated = await generateFrameImage({
    prompt: "A still frame of a character standing by the door.",
    aspect: "16:9",
    config: { imageApiBaseUrl: "https://images.example/v1", imageModel: "film-image", imageApiKeyEnv: "TEST_FILM_IMAGE_KEY" },
    env: { TEST_FILM_IMAGE_KEY: "secret-test-key" },
    fetchImpl: async (url, options) => {
      request = { url: String(url), options }
      return new Response(JSON.stringify({ data: [{ b64_json: PNG.toString("base64"), mime_type: "image/png" }] }), { status: 200, headers: { "content-type": "application/json" } })
    },
  })
  assert.equal(request.url, "https://images.example/v1/images/generations")
  assert.equal(request.options.headers.authorization, "Bearer secret-test-key")
  assert.equal(JSON.parse(request.options.body).size, "1536x1024")
  assert.deepEqual(generated.bytes, PNG)
  assert.equal(generated.width, 1)
  assert.equal(generated.height, 1)
  assert.equal(MAX_FRAME_IMAGE_BYTES, 20 * 1024 * 1024)
})

test("frame generation fails closed when credentials, endpoint security, or returned image format are invalid", async () => {
  await assert.rejects(
    generateFrameImage({ prompt: "frame", config: {}, env: {} }),
    (error) => error.code === "IMAGE_PROVIDER_UNAVAILABLE",
  )
  await assert.rejects(
    generateFrameImage({ prompt: "frame", config: { imageApiBaseUrl: "http://images.example", imageModel: "m", imageApiKeyEnv: "KEY" }, env: { KEY: "x" } }),
    (error) => error.code === "IMAGE_PROVIDER_CONFIG_INVALID",
  )
  await assert.rejects(
    generateFrameImage({
      prompt: "frame",
      config: { imageApiBaseUrl: "https://images.example", imageModel: "m", imageApiKeyEnv: "KEY" },
      env: { KEY: "x" },
      fetchImpl: async () => new Response(JSON.stringify({ data: [{ b64_json: Buffer.from("not an image").toString("base64") }] }), { status: 200 }),
    }),
    (error) => error.code === "IMAGE_FORMAT_UNSUPPORTED",
  )
})

test("saved keyframe pairs verify bytes, require review, and become stale after Shot IR changes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-frames-store-"))
  try {
    const store = await new StorageManager({ dataDir: dir }).open()
    await store.saveProject({ id: "board1", title: "镜头项目", script: "场次", meta: {}, assets: {}, shots: [
      validShotIR({ shot_id: "S1", start_frame_prompt: { prompt: "start" }, end_frame_prompt: { prompt: "end" } }),
    ] })
    const start = await store.saveFrameImage({ projectId: "board1", shotId: "S1", boundary: "start", bytes: PNG, prompt: "start", model: "m" })
    await assert.rejects(() => store.decideFramePair({ projectId: "board1", shotId: "S1", decision: "approved" }), /首帧和尾帧都生成/u)
    const end = await store.saveFrameImage({ projectId: "board1", shotId: "S1", boundary: "end", bytes: PNG, prompt: "end", model: "m" })
    assert.equal((await store.readFrameImage("board1", start.frame_id)).frame.sha256, pngHash())
    assert.equal((await store.readFrameImage("board1", "frame_missing")), null)
    const reviewed = await store.decideFramePair({ projectId: "board1", shotId: "S1", decision: "approved", note: "落点正确" })
    assert.deepEqual(reviewed.frame_images.map((item) => item.review_status), ["approved", "approved"])

    const changed = await store.saveProject({ ...reviewed, shots: [{ ...reviewed.shots[0], end_state: "人物坐回椅子" }] })
    assert.ok(changed.frame_images.every((item) => item.review_status === "pending"))
    assert.equal(changed.shots[0].first_frame_image, undefined)
    assert.equal(changed.shots[0].last_frame_image, undefined)

    const tampered = join(dir, start.relative_path)
    await writeFile(tampered, Buffer.concat([PNG, Buffer.from("changed")]))
    assert.equal(await store.readFrameImage("board1", start.frame_id), null)
    assert.notEqual(end.frame_id, start.frame_id)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("frame routes generate, display, and record a human decision for boundary frames", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-frame-routes-"))
  const oldKey = process.env.TEST_FILM_IMAGE_KEY
  process.env.TEST_FILM_IMAGE_KEY = "test-key"
  try {
    const store = await new StorageManager({ dataDir: dir }).open()
    await store.saveProject({ id: "board2", title: "路由项目", script: "場", meta: {}, assets: {}, shots: [
      validShotIR({ shot_id: "S1", start_frame_prompt: { prompt: "start action" }, end_frame_prompt: { prompt: "end action" } }),
    ] })
    const handler = createStoryboardHandler({
      bridge: null,
      connection: { requestRejection: () => undefined },
      rules: {},
      store,
      ready: Promise.resolve(),
      config: {
        enableMediaExtensions:true, imageApiBaseUrl: "https://images.example/v1",
        imageModel: "test-image-model",
        imageApiKeyEnv: "TEST_FILM_IMAGE_KEY",
        imageFetchImpl: async (_url, options) => {
          assert.equal(options.headers.authorization, "Bearer test-key")
          return new Response(JSON.stringify({ data: [{ b64_json: PNG.toString("base64") }] }), { status: 200 })
        },
      },
    })
    for (const boundary of ["start", "end"]) {
      const response = fakeRes()
      await handler(fakeReq({ method: "POST", url: "/film-studio/storyboard/keyframes/generate", body: { project_id: "board2", shot_id: "S1", boundary, confirm_media_generation:true } }), response)
      assert.equal(response.statusCode, 200, response.bytes().toString("utf8"))
      assert.equal(response.json().result.frame.review_status, "pending")
    }
    const saved = store.getProject("board2")
    const start = saved.frame_images.find((item) => item.boundary === "start")
    const imageResponse = fakeRes()
    await handler(fakeReq({ method: "GET", url: `/film-studio/storyboard/keyframes/image?project_id=board2&frame_id=${start.frame_id}` }), imageResponse)
    assert.equal(imageResponse.statusCode, 200)
    assert.deepEqual(imageResponse.bytes(), PNG)

    const decision = fakeRes()
    await handler(fakeReq({ method: "POST", url: "/film-studio/storyboard/keyframes/decision", body: { project_id: "board2", shot_id: "S1", decision: "approved", note: "continuity confirmed" } }), decision)
    assert.equal(decision.statusCode, 200)
    assert.ok(decision.json().result.frame_images.every((item) => item.review_status === "approved"))
  } finally {
    if (oldKey === undefined) delete process.env.TEST_FILM_IMAGE_KEY
    else process.env.TEST_FILM_IMAGE_KEY = oldKey
    await rm(dir, { recursive: true, force: true })
  }
})

test("frame generation stays disabled; prior frames remain readable and reviewable", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-frame-routes-"))
  let calls = 0
  try {
    const store = await new StorageManager({ dataDir: dir }).open()
    await store.saveProject({ id: "board2", title: "路由项目", script: "場", meta: {}, assets: {}, shots: [
      validShotIR({ shot_id: "S1", start_frame_prompt: { prompt: "start action" }, end_frame_prompt: { prompt: "end action" } }),
    ] })
    const handler = createStoryboardHandler({
      bridge: null,
      connection: { requestRejection: () => undefined },
      rules: {},
      store,
      ready: Promise.resolve(),
      config: {
        imageFetchImpl: async () => { calls++; throw Error("media generation forbidden") },
      },
    })
    for (const boundary of ["start", "end"]) {
      const response = fakeRes()
      await handler(fakeReq({ method: "POST", url: "/film-studio/storyboard/keyframes/generate", body: { project_id: "board2", shot_id: "S1", boundary } }), response)
      assert.equal(response.statusCode, 410)
      assert.equal(response.json().error.code, "PREPRODUCTION_ONLY")
      assert.equal(calls, 0)
      await store.saveFrameImage({ projectId: "board2", shotId: "S1", boundary, bytes: PNG, prompt: `${boundary} action`, model: "external" })
    }
    const saved = store.getProject("board2")
    const start = saved.frame_images.find((item) => item.boundary === "start")
    const imageResponse = fakeRes()
    await handler(fakeReq({ method: "GET", url: `/film-studio/storyboard/keyframes/image?project_id=board2&frame_id=${start.frame_id}` }), imageResponse)
    assert.equal(imageResponse.statusCode, 200)
    assert.deepEqual(imageResponse.bytes(), PNG)

    const decision = fakeRes()
    await handler(fakeReq({ method: "POST", url: "/film-studio/storyboard/keyframes/decision", body: { project_id: "board2", shot_id: "S1", decision: "approved", note: "continuity confirmed" } }), decision)
    assert.equal(decision.statusCode, 200)
    assert.ok(decision.json().result.frame_images.every((item) => item.review_status === "approved"))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("reference previews expose only an assigned, contained local image", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-frame-reference-"))
  try {
    const store = await new StorageManager({ dataDir: dir }).open()
    const imagePath = join(dir, "face.png")
    await writeFile(imagePath, PNG)
    await store.saveProject({ id: "board3", title: "参考项目", script: "場", meta: {}, assets: {}, shots: [
      validShotIR({ shot_id: "S1", reference_images: [{ asset_id: "C1", role: "identity_face", file: imagePath }] }),
    ] })
    assert.deepEqual((await store.readReferenceImage({ projectId: "board3", shotId: "S1", assetId: "C1" })).bytes, PNG)
    assert.equal(await store.readReferenceImage({ projectId: "board3", shotId: "S1", assetId: "OTHER" }), null)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("production package copies approved frames and writes per-shot files without local absolute paths", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-frame-pack-"))
  const output = await mkdtemp(join(tmpdir(), "film-frame-output-"))
  try {
    const store = await new StorageManager({ dataDir: dir }).open()
    await store.saveProject({ id: "board4", title: "交付项目", script: "場", meta: {}, assets: {}, shots: [
      validShotIR({ shot_id: "S1", start_frame_prompt: { prompt: "start" }, end_frame_prompt: { prompt: "end" } }),
    ] })
    await store.saveFrameImage({ projectId: "board4", shotId: "S1", boundary: "start", bytes: PNG, prompt: "start", model: "m" })
    await store.saveFrameImage({ projectId: "board4", shotId: "S1", boundary: "end", bytes: PNG, prompt: "end", model: "m" })
    await store.decideFramePair({ projectId: "board4", shotId: "S1", decision: "approved" })
    const board = store.getProject("board4")
    const project = {
      project_id: "film_project",
      name: "交付项目",
      brief: "一名警察推门进入值班室。",
      shots: board.shots,
      storyboard_frame_images: board.frame_images,
      story_development: null,
    }
    const written = await writeProductionPack(project, output, "happywan@replicate", { modality: "t2v", frameImageRoot: dir })
    assert.equal(written.pack.storyboard_frame_images.length, 2)
    assert.ok(written.pack.storyboard_frame_images.every((frame) => frame.file_verified && frame.package_path.startsWith("06_assets/keyframes/")))
    assert.match(written.pack.shots[0].first_frame_image, /^06_assets\/keyframes\//u)
    assert.match(written.pack.prompts[0].asset_manifest[0].file, /^06_assets\/keyframes\//u)
    assert.equal(written.pack.prompts[0].request.first_frame_image, undefined)
    assert.equal(written.pack.delivery_gate.hard_failures.some((item) => /首帧|尾帧/u.test(item)), false)
    const bundleText = await readFile(written.files.json, "utf8")
    assert.equal(bundleText.includes(dir), false)
    const promptDirectory = written.files.prompts
    assert.ok(promptDirectory.replaceAll("\\", "/").endsWith("/07_prompts/happywan@replicate"))
    const promptName = `S1${written.pack.draft ? ".DRAFT" : ""}.prompt.txt`
    assert.match(await readFile(join(promptDirectory, promptName), "utf8"), /hard cuts|无字幕|no subtitles/iu)
    assert.ok(await readFile(join(written.files.root, "04_shots", "S1.json"), "utf8"))
  } finally {
    await rm(dir, { recursive: true, force: true })
    await rm(output, { recursive: true, force: true })
  }
})
