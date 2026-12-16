import { readFileSync } from "node:fs"

// Aliases, UI labels and required media are one contract for every entry point.
const catalog = JSON.parse(readFileSync(new URL("./data/modalities.json", import.meta.url), "utf8"))
const rows = catalog.modalities
if (catalog.version !== 1 || !Array.isArray(rows) || !rows.length) throw new Error("modalities.json has an unsupported or empty registry version")
const aliases = new Map()
const ids = new Set()
for (const mode of rows) {
  if (!mode.id || ids.has(mode.id) || !mode.zh || !mode.en || !Array.isArray(mode.frames) || mode.frames.some(side => !["start","end"].includes(side)) || !Array.isArray(mode.aliases)) throw new Error("Invalid modality definition")
  ids.add(mode.id)
  for (const name of [mode.id, mode.zh, mode.en, ...mode.aliases]) {
    if (typeof name !== "string" || !name.trim()) throw new Error("Invalid modality alias")
    const key = name.trim().toLowerCase()
    if (aliases.has(key) && aliases.get(key) !== mode.id) throw new Error("Ambiguous modality " + key)
    aliases.set(key, mode.id)
  }
}
export const STANDARD_MODALITIES = Object.freeze(rows.map(({ id, zh, en }) => Object.freeze({ id, zh, en })))
export const MODALITY_ALIASES = Object.freeze(Object.fromEntries(aliases))
export const FRAME_REQUIREMENTS = Object.freeze(Object.fromEntries(rows.map(mode => [mode.id, Object.freeze({
  frames: Object.freeze(mode.frames), video_required: mode.video_required === true, ref_images_required: mode.ref_images_required === true,
})])))
export const normalizeModality = value => aliases.get(String(value ?? "").trim().toLowerCase()) || ""
// R2V is not first-frame animation. Unsupported channels must fail visibly.
export function referenceMode(modes = []) {
  return modes.includes('ref_video') ? 'ref_video' : modes.includes('multi_ref') ? 'multi_ref' : 'ref_video'
}
