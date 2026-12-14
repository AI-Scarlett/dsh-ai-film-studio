/**
 * Structured prompt-pack builder & human-ready Markdown renderer
 * aligned with 《项目名》_分镜提示词包.md delivery format.
 */

import {
  localizeSpeakingRate,
  normalizeDialogueQuotes,
  resolveDialogueMode,
  resolveFrameContinuity,
  resolveToneStyle,
} from "../storyboard/prompt-linter.mjs"

const DEFAULT_ASSET_NEGATIVE_ZH = "低清, 畸形手, 多指, 脸崩, 分身, 网红滤镜, 过度磨皮, 文字, 水印, 台标"
const DEFAULT_ASSET_NEGATIVE_EN = "low quality, deformed hands, extra fingers, distorted face, duplicate subject, beauty filter, text, subtitles, watermark, logo, split screen, collage"
const DEFAULT_UNIVERSAL_NEGATIVE_ZH = "低清, 变形, 畸形手, 文字, 台标, 噪点, 画面发灰, 不出现分身, 镜像或重复主体"

function cleanStr(value) {
  return String(value ?? "").trim()
}

function trimEndPunct(text) {
  return cleanStr(text).replace(/[。.\s]+$/u, "")
}

function slugAnchor(text) {
  return cleanStr(text)
    .toLowerCase()
    .replace(/[^\p{Script=Han}a-z0-9\s-]/gu, "")
    .replace(/\s+/g, "-")
}

function mergeNegativeIntoAssetPrompt(promptText, negativeText, lang = "zh") {
  const base = cleanStr(promptText)
  const neg = cleanStr(negativeText)
  if (!base) return ""
  if (!neg) return base
  if (lang === "zh") {
    if (/(?:负面提示词|负面约束|禁止出现)[：:]/u.test(base)) return base
    return `${trimEndPunct(base)}。禁止出现：${trimEndPunct(neg)}。`
  }
  if (/(?:negative prompt|negative constraints|avoid)[：:]/iu.test(base)) return base
  return `${trimEndPunct(base)}. Avoid: ${trimEndPunct(neg)}.`
}

function normalizeAssetEntry(item = {}, kind = "characters") {
  const id = cleanStr(item.id || item.asset_id || item.character_id || item.scene_id || item.prop_id)
  const name = cleanStr(item.name || item.display_name || id || "未命名")
  const rawPromptZh = cleanStr(item.prompt || item.prompt_zh || item.prompt_zh_withheld || item.description)
  const rawPromptEn = cleanStr(item.prompt_en || item.english_prompt)
  const negativePrompt = cleanStr(item.negative_prompt || DEFAULT_ASSET_NEGATIVE_ZH)
  const negativePromptEn = cleanStr(item.negative_prompt_en || (/[\p{Script=Han}]/u.test(negativePrompt) ? DEFAULT_ASSET_NEGATIVE_EN : negativePrompt))
  const promptZh = mergeNegativeIntoAssetPrompt(rawPromptZh, negativePrompt, "zh")
  const promptEn = mergeNegativeIntoAssetPrompt(rawPromptEn, negativePromptEn, "en")
  const anchors = Array.isArray(item.anchors)
    ? item.anchors.map(cleanStr).filter(Boolean)
    : cleanStr(item.anchors)
      ? [cleanStr(item.anchors)]
      : []
  return {
    id,
    name,
    kind,
    prompt_zh: promptZh,
    prompt_en: promptEn,
    negative_prompt: negativePrompt,
    ...(kind === "characters" ? { anchors } : {}),
  }
}

function unifySegmentVideoPrompt({
  rawPrompt = "",
  frameContinuity = null,
  toneStyle = "",
  dialogue = "",
  dialogueMode = "none",
  dialogueSpeaker = "",
  voiceTimbre = "",
  speakingRateZh = "",
}) {
  let text = cleanStr(rawPrompt)
  if (!text) return ""

  // 1. 首尾帧起始衔接（仅当该镜判定为延续上一镜尾帧且正文未包含时注入开头）
  if (frameContinuity?.mode === "continue_prev_end_frame" && frameContinuity.start_frame_cue) {
    if (!text.includes("首尾帧起始") && !text.includes(frameContinuity.start_frame_ref)) {
      text = `${trimEndPunct(frameContinuity.start_frame_cue)}。${text}`
    }
  }

  // 2. 对白与音色语速（若正文未含该对白，则以自然语言融合进同一段落，不再拆成独立引用块）
  const cleanLine = cleanStr(dialogue)
  if (cleanLine) {
    const coreLine = cleanLine.replace(/^[“”"'「『]+|[“”"'」』]+$/gu, "").trim()
    const lineAlreadyIncluded = coreLine && text.includes(coreLine)
    if (!lineAlreadyIncluded) {
      const quoted = normalizeDialogueQuotes(cleanLine, "zh")
      const voiceMeta = [voiceTimbre, speakingRateZh].filter(Boolean).join("，")
      const voicePart = dialogueMode === "voice_over"
        ? `画外音${dialogueSpeaker ? `（${dialogueSpeaker}${voiceMeta ? `，${voiceMeta}` : ""}）` : voiceMeta ? `（${voiceMeta}）` : ""}说道：${quoted}`
        : `${dialogueSpeaker || "人物"}${voiceMeta ? `（${voiceMeta}）` : ""}正对镜头嘴唇清晰张合，开口说道：${quoted}，口型与语音精准匹配`
      text = `${trimEndPunct(text)}。${voicePart}。`
    }
  }

  // 3. 影调风格（强制保证每条分镜提示词正文都显式包含影调风格）
  const cleanTone = trimEndPunct(toneStyle)
  if (cleanTone && !text.includes(`影调风格：${cleanTone}`) && !text.includes(cleanTone)) {
    text = `${trimEndPunct(text)}。影调风格：${cleanTone}。`
  }

  return text.replace(/。{2,}/gu, "。").trim()
}

export function buildStructuredPromptPack(pack = {}, options = {}) {
  const projectName = cleanStr(pack.project?.name || options.projectName || "未命名项目")
  const meta = pack.meta || pack.storyboard_meta || {}
  const genre = cleanStr(options.genre || meta.genre_label || (Array.isArray(meta.genres) ? meta.genres.join(" / ") : "") || "写实剧情")
  const visualTone = cleanStr(options.visualTone || meta.visual_tone || "写实电影、35mm 胶片质感、自然光")
  const defaultToneStyle = resolveToneStyle(
    { tone_style: options.toneStyle || meta.tone_style || pack.project?.tone_style || pack.project?.["影调风格"] || "" },
    { lang: "zh" }
  )
  const firstPrompt = (pack.prompts || [])[0] || {}
  const vendorProfile = cleanStr(options.vendor || firstPrompt.vendor_id || firstPrompt.vendor || pack.vendor_selection?.vendor_id || "未指定厂商")
  const aspectRatio = cleanStr(options.aspect || firstPrompt.compiled_parameters?.aspect_ratio || meta.aspect_ratio || "9:16")
  const audioMode = cleanStr(options.audioMode || meta.audio_mode || "native_sync")

  const assets = {
    characters: (pack.assets?.characters || []).map((item) => normalizeAssetEntry(item, "characters")),
    scenes: (pack.assets?.scenes || []).map((item) => normalizeAssetEntry(item, "scenes")),
    props: (pack.assets?.props || []).map((item) => normalizeAssetEntry(item, "props")),
  }

  const shotById = new Map((pack.shots || []).map((shot) => [cleanStr(shot.shot_id || shot.id), shot]))
  const sceneNameById = new Map((pack.assets?.scenes || []).map((scene) => [cleanStr(scene.id || scene.scene_id), cleanStr(scene.name)]))

  const groupsMap = new Map()
  const negativeTerms = new Set(DEFAULT_UNIVERSAL_NEGATIVE_ZH.split(/[,，]/u).map(cleanStr).filter(Boolean))

  for (const [idx, item] of (pack.prompts || []).entries()) {
    const shotId = cleanStr(item.shot_id || item.source_prompt_id || `S${String(idx + 1).padStart(2, "0")}`)
    const shot = shotById.get(shotId) || (pack.shots || [])[idx] || {}
    const sceneId = cleanStr(shot.scene_id || "SCENE_01")
    const sceneTitle = cleanStr(shot.scene_title || sceneNameById.get(sceneId) || sceneId)
    if (!groupsMap.has(sceneId)) {
      groupsMap.set(sceneId, {
        group_index: groupsMap.size + 1,
        scene_id: sceneId,
        scene_title: sceneTitle,
        summary: cleanStr(shot.scene_summary || shot.intent || ""),
        segments: [],
      })
    }
    const dialogue = cleanStr(shot.dialogue?.line ?? shot.dialogue?.text ?? shot.dialogue)
    const dialogueMode = resolveDialogueMode(shot) || (dialogue ? "on_screen" : "none")
    const dialogueSpeaker = cleanStr(shot.dialogue_speaker || shot.speaker)
    const speakingRateRaw = cleanStr(shot.voice_profile?.speaking_rate || shot.speech_rate || (dialogue ? "normal" : ""))
    const speakingRateZh = speakingRateRaw ? localizeSpeakingRate(speakingRateRaw, "zh") : ""
    const voiceTimbre = cleanStr(shot.voice_profile?.timbre || "")
    const toneStyle = resolveToneStyle(shot, { lang: "zh", toneStyle: defaultToneStyle })
    const prevPrompt = idx > 0 ? (pack.prompts || [])[idx - 1] : null
    const prevShotId = prevPrompt ? cleanStr(prevPrompt.shot_id || prevPrompt.source_prompt_id) : ""
    const prevShot = prevShotId ? (shotById.get(prevShotId) || (pack.shots || [])[idx - 1] || null) : null
    const frameContinuity = item.frame_continuity || resolveFrameContinuity(shot, { prevShot, lang: "zh", modality: item.modality || "" })
    const rawPrompt = cleanStr(item.compiled_prompt || item.prompt || item.request?.prompt)
    const compiledPrompt = unifySegmentVideoPrompt({
      rawPrompt,
      frameContinuity,
      toneStyle,
      dialogue,
      dialogueMode,
      dialogueSpeaker,
      voiceTimbre,
      speakingRateZh,
    })
    const neg = cleanStr(item.negative_prompt)
    if (neg) {
      for (const term of neg.split(/[,，;；]/u).map(cleanStr).filter(Boolean)) negativeTerms.add(term)
    }
    groupsMap.get(sceneId).segments.push({
      shot_id: shotId,
      duration_sec: item.duration_sec ?? shot.duration_sec ?? null,
      dialogue,
      dialogue_mode: dialogueMode,
      dialogue_speaker: dialogueSpeaker,
      voice_timbre: voiceTimbre,
      speaking_rate: speakingRateRaw,
      speaking_rate_zh: speakingRateZh,
      tone_style: toneStyle,
      frame_continuity: frameContinuity,
      compiled_prompt: compiledPrompt,
      negative_prompt: neg,
      status: cleanStr(item.status || "draft"),
    })
  }

  const videoPromptGroups = [...groupsMap.values()]
  const totalCount = (pack.prompts || []).length
  const passedCount = (pack.prompts || []).filter((item) => item.status === "success").length

  const usageNotes = [
    "**先出资产图**：用「素材资产提示词」生成并人工审核角色/场景/道具设定图（每条资产提示词已内置禁止出现/负面约束，直接单框复制即可）。",
    "**再生视频与首尾帧衔接**：把「视频生成提示词」中每个片段的整段文本直接复制到视频生成模型；每段提示词已将画面动作、对白音色语速、影调风格及首尾帧起始衔接（需承接上一镜时自带 `@上一分镜尾帧`）融合为单一完整段落，无需二次拼接。",
    `**对白**：当前厂商档案 ${vendorProfile}；成品提示词已内嵌说话人、音色、本地化语速与同步口型约束；若需精确口型或无原生音频支持，可在后期配音并开启静音模式。`,
    "**画面文字**：片内字条、字幕及片尾文字按平台规范后期添加或通过已批准首帧承载，不写入视频生成正文。",
    "**时长**：所有片段均为整数秒并满足台词时长预算与厂商单镜上限；如需更长单镜，优先拆镜而非静默截短。",
    `**编译状态**：${passedCount}/${totalCount} 个片段通过 film-studio 镜头契约、预编译 Linter 与厂商预检（status=success）。`,
  ]

  return {
    schema_version: "dsh-prompt-pack/1.0",
    title: `《${projectName}》分镜提示词包`,
    draft: pack.draft === true,
    header: {
      generator: "film-studio",
      genre,
      visual_tone: visualTone,
      tone_style: defaultToneStyle,
      vendor_profile: vendorProfile,
      aspect_ratio: aspectRatio,
      audio_mode: audioMode,
    },
    assets,
    video_prompt_groups: videoPromptGroups,
    universal_negative_prompt: [...negativeTerms].join(", "),
    compile_summary: { passed: passedCount, total: totalCount },
    usage_notes: usageNotes,
  }
}

export function renderPromptPackMarkdown(pack = {}, options = {}) {
  const structured = pack.prompt_pack || buildStructuredPromptPack(pack, options)
  const lines = []
  const draftBanner = structured.draft ? "（草稿预览）" : ""

  lines.push(`# ${structured.title}${draftBanner}`)
  lines.push("")
  lines.push(`> 由 ${structured.header.generator} 生成。题材：${structured.header.genre}。视觉基调：${structured.header.visual_tone}。`)
  lines.push(`> 影调风格：${structured.header.tone_style}。`)
  lines.push(`> 视频厂商档案：${structured.header.vendor_profile}，画幅 ${structured.header.aspect_ratio}。`)
  lines.push("")

  // 目录
  lines.push("## 目录")
  lines.push("")
  lines.push("- [一、素材资产提示词](#一素材资产提示词)")
  lines.push("  - [角色](#角色) · [场景](#场景) · [道具](#道具)")
  lines.push("- [二、视频生成提示词](#二视频生成提示词)")
  for (const group of structured.video_prompt_groups) {
    const heading = `镜头 ${group.group_index}｜${group.scene_title}`
    lines.push(`  - [${heading}](#${slugAnchor(heading)})`)
  }
  lines.push("- [三、通用负面提示词](#三通用负面提示词)")
  lines.push("- [四、使用说明](#四使用说明)")
  lines.push("")

  // 一、素材资产提示词
  lines.push("## 一、素材资产提示词")
  lines.push("")
  lines.push("用途：先按下列提示词生成静态设定图并人工审核锁定，作为后续视频生成的角色/场景/道具参考资产（负面约束已直接合并在提示词同一字段内，单框复制即可）。")
  lines.push("")

  const renderAssetSection = (title, entries, showAnchors) => {
    lines.push(`### ${title}`)
    lines.push("")
    if (!entries.length) {
      lines.push("（暂无已登记资产）")
      lines.push("")
      return
    }
    for (const entry of entries) {
      lines.push(`#### ${entry.name}${entry.id ? ` \`${entry.id}\`` : ""}`)
      lines.push("")
      lines.push(`- **中文提示词**：${entry.prompt_zh || "（待补全）"}`)
      lines.push("")
      lines.push(`- **英文提示词**：${entry.prompt_en || "（待补全）"}`)
      if (showAnchors) {
        lines.push("")
        lines.push(`- **跨镜外貌锚点**：${entry.anchors?.length ? entry.anchors.join("；") : "（待补全）"}`)
      }
      lines.push("")
    }
  }

  renderAssetSection("角色", structured.assets.characters, true)
  renderAssetSection("场景", structured.assets.scenes, false)
  renderAssetSection("道具", structured.assets.props, false)

  // 二、视频生成提示词
  lines.push("## 二、视频生成提示词")
  lines.push("")
  lines.push("每个生成片段均为一条完整、单段可直接复制投递的成品提示词（已自然融合首尾帧起始衔接、画面动作、对白音色语速与影调风格，无拆分字段）。")
  lines.push("")

  for (const group of structured.video_prompt_groups) {
    lines.push(`### 镜头 ${group.group_index}｜${group.scene_title}`)
    lines.push("")
    if (group.summary) {
      lines.push(`${group.summary}。共 ${group.segments.length} 个生成片段。`)
      lines.push("")
    }
    for (const seg of group.segments) {
      const durLabel = seg.duration_sec != null ? `${seg.duration_sec} 秒` : "未定时长"
      const dialLabel = seg.dialogue ? `对白：${seg.dialogue}` : "无对白"
      lines.push(`#### ${seg.shot_id}（${durLabel}｜${dialLabel}）`)
      lines.push("")
      lines.push("```text")
      lines.push(seg.compiled_prompt || `（编译未通过：status=${seg.status}）`)
      lines.push("```")
      lines.push("")
    }
  }

  // 三、通用负面提示词
  lines.push("## 三、通用负面提示词")
  lines.push("")
  lines.push("```text")
  lines.push(structured.universal_negative_prompt)
  lines.push("```")
  lines.push("")
  lines.push(`${structured.header.vendor_profile} 通过 negative_prompt 字段提交上述负面词；成品提示词末尾已内置“无字幕/无画面文字/无水印”约束。`)
  lines.push("")

  // 四、使用说明
  lines.push("## 四、使用说明")
  lines.push("")
  structured.usage_notes.forEach((note, idx) => {
    lines.push(`${idx + 1}. ${note}`)
  })
  lines.push("")

  return lines.join("\n")
}
