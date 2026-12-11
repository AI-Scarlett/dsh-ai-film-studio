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

export function compileProjectPrompts(project, vendor = "happywan@replicate", options = {}) {
  return compileAll(project, vendor, options).map((item) => ({
    ...item,
    vendor: item.vendor || item.vendor_id,
    prompt: item.prompt || item.compiled_prompt,
    warnings: [...(item.warnings || [])],
    errors: [...(item.errors || [])],
  }))
}
