import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { compileProjectPrompts } from "../storyboard/model-compiler.mjs"

function cell(value) {
  const text = String(value ?? "").replace(/\r?\n/g, " ")
  return /[",]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

export function buildProductionPack(project, vendor = "hailuo") {
  const prompts = compileProjectPrompts(project, vendor)
  return {
    schema_version: "dsh-film-studio-pack/2.0",
    exported_at: new Date().toISOString(),
    project: { project_id: project.project_id, name: project.name, brief: project.brief || "" },
    story: project.story_development || null,
    screenplay: project.screenplays?.at(-1) || null,
    beats: project.analysis_reports?.at(-1)?.beats || [],
    shots: project.shots || [],
    prompts,
  }
}

export function renderPackMarkdown(pack) {
  const rows = pack.prompts.map((item) => `| ${item.shot_id} | ${item.vendor} | ${item.duration_sec} | ${item.prompt} |`)
  return [`# ${pack.project.name}`, "", pack.screenplay?.body || "（无剧本）", "", "| 镜头 | 厂商 | 时长 | 提示词 |", "|---|---|---:|---|", ...rows].join("\n")
}

export function renderPackCsv(pack) {
  const header = ["镜头", "厂商", "时长", "提示词", "负向", "提醒"]
  const rows = pack.prompts.map((item) => [item.shot_id, item.vendor, item.duration_sec, item.prompt, item.negative_prompt, item.warnings.join("；")].map(cell).join(","))
  return `\uFEFF${[header.join(","), ...rows].join("\n")}\n`
}

export async function writeProductionPack(project, destination, vendor = "hailuo") {
  const pack = buildProductionPack(project, vendor)
  await mkdir(destination, { recursive: true })
  const files = {
    json: join(destination, "production-pack.json"),
    markdown: join(destination, "production-pack.md"),
    csv: join(destination, "production-pack.csv"),
  }
  await writeFile(files.json, `${JSON.stringify(pack, null, 2)}\n`)
  await writeFile(files.markdown, renderPackMarkdown(pack))
  await writeFile(files.csv, renderPackCsv(pack))
  return { pack, files }
}
