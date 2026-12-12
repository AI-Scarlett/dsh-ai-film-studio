import { compileShotPrompt, compileProjectPrompts as compileAll } from "./video-prompt-compiler.mjs"

export function compileShot(shot, options = {}) {
  const compiled = compileShotPrompt(shot, options)
  return {
    ...compiled,
    vendor: compiled.vendor || compiled.vendor_id,
    prompt: compiled.prompt || compiled.compiled_prompt,
    warnings: [...(compiled.warnings || [])],
    errors: [...(compiled.errors || [])],
  }
}

export function compileProjectPrompts(project, vendor = "", options = {}) {
  if (!String(vendor || "").trim()) throw Object.assign(new Error("编译前必须通过推荐或用户选择确定厂商"), { code: "VENDOR_REQUIRED", status: 400 })
  return compileAll(project, vendor, options).map((item) => ({
    ...item,
    vendor: item.vendor || item.vendor_id,
    prompt: item.prompt || item.compiled_prompt,
    warnings: [...(item.warnings || [])],
    errors: [...(item.errors || [])],
  }))
}
