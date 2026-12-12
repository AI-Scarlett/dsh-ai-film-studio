#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises"
import { resolve } from "node:path"
import { compileShotPrompt } from "../dsh-plugin/src/storyboard/video-prompt-compiler.mjs"
import { PROMPT_COMPILER_VERSION } from "../dsh-plugin/src/production-spec.mjs"

function args(argv) {
  const result = {}
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index]
    if (!["--input", "--output"].includes(key)) throw new Error(`unknown argument: ${key}`)
    const value = argv[index + 1]
    if (!value || value.startsWith("--")) throw new Error(`${key} requires a path`)
    result[key.slice(2)] = value
    index += 1
  }
  if (!result.input) throw new Error("usage: node scripts/prompt-delivery-benchmark.mjs --input <benchmark.json> [--output <report.json>]")
  return result
}

function validateDocument(document) {
  if (document?.schema_version !== 1 || !String(document.benchmark_id || "").trim() || !Array.isArray(document.cases) || !document.cases.length) {
    throw new Error("benchmark must declare schema_version=1, benchmark_id, and at least one case")
  }
  const ids = new Set()
  for (const item of document.cases) {
    if (!item?.case_id || ids.has(item.case_id)) throw new Error(`benchmark case_id is missing or duplicated: ${item?.case_id || ""}`)
    ids.add(item.case_id)
    if (!item.vendor_profile_id || !item.modality || !["prompt_text", "api_request_package"].includes(item.delivery_kind)
      || !item.shot || typeof item.shot !== "object" || !item.shot.shot_id || item.shot.source_version == null
      || typeof item.expectations?.executable !== "boolean") {
      throw new Error(`benchmark case ${item.case_id} is missing compiler inputs or expected result`)
    }
  }
}

function runCase(item) {
  const compiled = compileShotPrompt(item.shot, {
    vendor: item.vendor_profile_id,
    modality: item.modality,
    deliveryKind: item.delivery_kind,
    aspect: item.shot.aspect_ratio || "9:16",
    audioMode: item.shot.audio_mode || "native_sync",
    assets: item.shot.assets || {},
  })
  const audit = compiled.executability_audit || {}
  const blockers = new Set((audit.blockers || []).map(row => row.type))
  const prompt = String(compiled.compiled_prompt || "")
  const expectation = item.expectations
  const failures = []
  if (audit.executable !== expectation.executable) failures.push(`executable expected ${expectation.executable}, got ${audit.executable}`)
  if (Number.isFinite(expectation.min_score) && Number(audit.score) < expectation.min_score) failures.push(`score ${audit.score} is below ${expectation.min_score}`)
  for (const code of expectation.blocker_types_must_include || []) if (!blockers.has(code)) failures.push(`missing blocker ${code}`)
  for (const code of expectation.blocker_types_must_not_include || []) if (blockers.has(code)) failures.push(`unexpected blocker ${code}`)
  for (const phrase of expectation.required_intents || []) if (!prompt.includes(phrase)) failures.push(`required intent is absent: ${phrase}`)
  for (const phrase of expectation.forbidden_terms || []) if (prompt.includes(phrase)) failures.push(`forbidden term is present: ${phrase}`)
  return {
    case_id: item.case_id,
    source_ref: item.source_ref || null,
    pass: failures.length === 0,
    compiler_status: compiled.status,
    executability: {
      executable: audit.executable === true,
      score: Number.isFinite(Number(audit.score)) ? Number(audit.score) : null,
      dimensions: audit.dimensions || [],
      blocker_types: [...blockers],
      prompt_fingerprint: audit.prompt_fingerprint || null,
      source_version: audit.source_version ?? null,
      vendor_profile: audit.vendor_profile || item.vendor_profile_id,
    },
    compile_errors: compiled.errors || [],
    failures,
  }
}

const options = args(process.argv.slice(2))
const inputPath = resolve(options.input)
const document = JSON.parse(await readFile(inputPath, "utf8"))
validateDocument(document)
const cases = document.cases.map(runCase)
const report = {
  schema_version: 1,
  benchmark_id: document.benchmark_id,
  compiler_version: PROMPT_COMPILER_VERSION,
  generated_at: new Date().toISOString(),
  case_count: cases.length,
  passed: cases.filter(item => item.pass).length,
  failed: cases.filter(item => !item.pass).length,
  cases,
}
const serialized = `${JSON.stringify(report, null, 2)}\n`
if (options.output) await writeFile(resolve(options.output), serialized, "utf8")
else process.stdout.write(serialized)
if (report.failed) process.exitCode = 1
