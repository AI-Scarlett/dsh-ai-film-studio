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
    category: item.category || "uncategorized",
    source_ref: item.source_ref || null,
    pass: failures.length === 0,
    compiler_status: compiled.status,
    executability: {
      executable: audit.executable === true,
      score: Number.isFinite(Number(audit.score)) ? Number(audit.score) : null,
      prompt_quality_score: Number.isFinite(Number(audit.prompt_quality_score)) ? Number(audit.prompt_quality_score) : null,
      execution_feasibility_score: Number.isFinite(Number(audit.execution_feasibility_score)) ? Number(audit.execution_feasibility_score) : null,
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

function summarizeByCategory(cases) {
  const buckets = new Map()
  for (const item of cases) {
    const key = item.category || "uncategorized"
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key).push(item)
  }
  const result = {}
  for (const [category, items] of buckets.entries()) {
    const passed = items.filter(c => c.pass).length
    const pqScores = items.map(c => c.executability.prompt_quality_score).filter(v => Number.isFinite(v))
    const efScores = items.map(c => c.executability.execution_feasibility_score).filter(v => Number.isFinite(v))
    result[category] = {
      total: items.length,
      passed,
      failed: items.length - passed,
      pass_rate: items.length ? Number((passed / items.length).toFixed(4)) : 0,
      avg_prompt_quality_score: pqScores.length ? Number((pqScores.reduce((a, b) => a + b, 0) / pqScores.length).toFixed(2)) : null,
      avg_execution_feasibility_score: efScores.length ? Number((efScores.reduce((a, b) => a + b, 0) / efScores.length).toFixed(2)) : null,
    }
  }
  return result
}

const options = args(process.argv.slice(2))
const inputPath = resolve(options.input)
const document = JSON.parse(await readFile(inputPath, "utf8"))
validateDocument(document)
const cases = document.cases.map(runCase)
const passed = cases.filter(item => item.pass).length
const pqAll = cases.map(c => c.executability.prompt_quality_score).filter(v => Number.isFinite(v))
const efAll = cases.map(c => c.executability.execution_feasibility_score).filter(v => Number.isFinite(v))
const report = {
  schema_version: 1,
  benchmark_id: document.benchmark_id,
  compiler_version: PROMPT_COMPILER_VERSION,
  generated_at: new Date().toISOString(),
  case_count: cases.length,
  passed,
  failed: cases.length - passed,
  pass_rate: cases.length ? Number((passed / cases.length).toFixed(4)) : 0,
  avg_prompt_quality_score: pqAll.length ? Number((pqAll.reduce((a, b) => a + b, 0) / pqAll.length).toFixed(2)) : null,
  avg_execution_feasibility_score: efAll.length ? Number((efAll.reduce((a, b) => a + b, 0) / efAll.length).toFixed(2)) : null,
  by_category: summarizeByCategory(cases),
  cases,
}
const serialized = `${JSON.stringify(report, null, 2)}\n`
if (options.output) await writeFile(resolve(options.output), serialized, "utf8")
else process.stdout.write(serialized)
if (report.failed) process.exitCode = 1
