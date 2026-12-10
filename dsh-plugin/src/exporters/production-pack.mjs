import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { compileProjectPrompts } from "../storyboard/video-prompt-compiler.mjs"
import { evaluateDeliveryGate, markDraftFilename } from "../delivery-gate.mjs"
import { createArtifact } from "../artifact-contracts.mjs"

function cell(value) {
  const text = String(value ?? "").replace(/\r?\n/g, " ")
  return /[",]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

export function buildProductionPack(project, vendor = "hailuo", options = {}) {
  const prompts = compileProjectPrompts(project, vendor, options)
  const gate = evaluateDeliveryGate(project, prompts)
  const formal = gate.pack_kind === "formal"
  return {
    schema_version: "dsh-film-studio-pack/3.0",
    exported_at: new Date().toISOString(),
    pack_kind: gate.pack_kind,
    draft: !formal,
    delivery_gate: gate,
    project: { project_id: project.project_id, name: project.name, brief: project.brief || "" },
    story: project.story_development || null,
    narrative: project.narrative_design || null,
    screenplay: project.screenplays?.at(-1) || null,
    beats: project.analysis_reports?.at(-1)?.beats || [],
    shots: project.shots || [],
    prompts,
    artifacts: [
      createArtifact({
        artifactId: `ART_PACK_${project.project_id || "unknown"}`,
        artifactType: "production_pack",
        projectId: project.project_id,
        status: formal ? "approved" : "draft",
        content: { vendor, prompt_count: prompts.length },
      }),
    ],
  }
}

export function renderPackMarkdown(pack) {
  const title = pack.draft ? `${pack.project.name}（草稿预览）` : pack.project.name
  const rows = pack.prompts.map((item) => `| ${item.shot_id} | ${item.vendor || item.vendor_id} | ${item.duration_sec} | ${item.prompt || item.compiled_prompt || ""} |`)
  return [`# ${title}`, "", pack.draft ? "> 本包未通过正式交付门禁，仅供预览，不得当作正式制作包。" : "", pack.screenplay?.body || "（无剧本）", "", "| 镜头 | 厂商 | 时长 | 提示词 |", "|---|---|---:|---|", ...rows].join("\n")
}

export function renderPackCsv(pack) {
  const header = ["镜头", "厂商", "时长", "提示词", "负向", "提醒", "状态"]
  const rows = pack.prompts.map((item) => [
    item.shot_id,
    item.vendor || item.vendor_id,
    item.duration_sec,
    item.prompt || item.compiled_prompt || "",
    item.negative_prompt,
    [...(item.warnings || []), ...(item.errors || [])].join("；"),
    item.status || "",
  ].map(cell).join(","))
  return `\uFEFF${[header.join(","), ...rows].join("\n")}\n`
}

export async function writeProductionPack(project, destination, vendor = "hailuo", options = {}) {
  const pack = buildProductionPack(project, vendor, options)
  await mkdir(destination, { recursive: true })
  const files = {
    json: join(destination, markDraftFilename("production-pack.json", pack.delivery_gate)),
    markdown: join(destination, markDraftFilename("production-pack.md", pack.delivery_gate)),
    csv: join(destination, markDraftFilename("production-pack.csv", pack.delivery_gate)),
  }
  await writeFile(files.json, `${JSON.stringify(pack, null, 2)}\n`)
  await writeFile(files.markdown, renderPackMarkdown(pack))
  await writeFile(files.csv, renderPackCsv(pack))
  return { pack, files, gate: pack.delivery_gate }
}
