const IMAGE_MODES = Object.freeze(["asset", "keyframe"])

function text(value) { return typeof value === "string" ? value.trim() : "" }
function list(value) { return Array.isArray(value) ? value.map(text).filter(Boolean) : [] }

export function compileBoundaryFrame(shot = {}, boundary = "start", options = {}) {
  const state = boundary === "end" ? (shot.end_state || shot.endState) : (shot.start_state || shot.startState)
  const stateText = typeof state === "string" ? state : state ? JSON.stringify(state) : ""
  return compileImagePrompt({
    ...shot,
    shot_id: shot.shot_id || shot.id,
    prompt_id: `${shot.shot_id || shot.id || "shot"}_${boundary}_frame`,
    subject: shot.image_description || shot.subject || "",
    scene: shot.scene_id || shot.scene || "",
    action: boundary === "end" ? `落幅定格，动作完成：${stateText}` : `起幅定格，动作尚未开始：${stateText}`,
    composition: [shot.shot_size, shot.angle, shot.composition, shot.camera].filter(Boolean).join("，"),
    lighting: shot.lighting || shot.global_env_lock || "",
    reference_asset_ids: [...(shot.character_ids || []), ...(shot.prop_ids || []), ...(shot.refs || [])],
  }, { ...options, mode: "keyframe" })
}

export function compileImagePrompt(input = {}, { mode = "asset", language = "both", aspect = "16:9" } = {}) {
  if (!IMAGE_MODES.includes(mode)) throw Object.assign(new Error(`unknown image prompt mode: ${mode}`), { code: "BAD_REQUEST" })
  const anchors = list(input.visual_anchors || input.anchors)
  const locks = list(input.locked_fields || input.visual_locks)
  const references = list(input.reference_asset_ids || input.refs)
  const missing = []
  if (mode === "asset" && !anchors.length) missing.push("visual_anchors")
  if (mode === "keyframe" && !text(input.action || input.action_process)) missing.push("action")
  const subject = text(input.subject || input.name || input.character_name)
  const setting = text(input.scene || input.scene_description)
  const action = text(input.action || input.action_process)
  const composition = text(input.composition || input.camera_plan)
  const lighting = text(input.lighting || input.light)
  const style = text(input.style || input.visual_style)
  const positive = [subject, ...anchors, setting, action, composition, lighting, style, `aspect ratio ${aspect}`].filter(Boolean).join(", ")
  const negative = ["text, subtitles, watermark, logo, split screen, collage", ...list(input.negative_constraints)].join(", ")
  const sourceLanguage = language === "en" ? "en" : "zh"
  const promptZh = [subject, ...anchors, setting, action, composition, lighting, style, `${aspect} 画幅`].filter(Boolean).join("，")
  const promptEn = [subject, ...anchors, setting, action, composition, lighting, style, `${aspect} aspect ratio`].filter(Boolean).join(", ")
  return {
    prompt_id: String(input.prompt_id || input.asset_id || input.shot_id || ""),
    mode,
    status: missing.length ? "blocked" : "draft",
    source_asset_ids: references,
    inherited_locks: locks,
    aspect_ratio: aspect,
    prompt: sourceLanguage === "en" ? promptEn : promptZh,
    prompt_zh: promptZh,
    prompt_en: promptEn,
    negative_prompt: negative,
    missing,
    warnings: language === "both" ? [] : ["仅指定语言投递；另一语言提示词仍供审校"],
  }
}
