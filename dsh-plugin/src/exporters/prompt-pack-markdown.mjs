/**
 * Structured prompt-pack builder & human-ready Markdown renderer
 * aligned with 《项目名》_分镜提示词包.md delivery format.
 */

import { localizeSpeakingRate, resolveDialogueMode, resolveFrameContinuity, resolveToneStyle } from "../storyboard/prompt-linter.mjs"

const DEFAULT_ASSET_NEGATIVE = "text, subtitles, watermark, logo, split screen, collage"
const DEFAULT_UNIVERSAL_NEGATIVE_ZH = "低清, 变形, 畸形手, 文字, 台标, 噪点, 画面发灰, 不出现分身, 镜像或重复主体"

function cleanStr(value) {
  return String(value ?? "").trim()
}

function slugAnchor(text) {
  return cleanStr(text)
    .toLowerCase()
    .replace(/[^\p{Script=Han}a-z0-9\s-]/gu, "")
    .replace(/\s+/g, "-")
}

function normalizeAssetEntry(item = {}, kind = "characters") {
  const id = cleanStr(item.id || item.asset_id || item.character_id || item.scene_id || item.prop_id)
  const name = cleanStr(item.name || item.display_name || id || "未命名")
  const promptZh = cleanStr(item.prompt || item.prompt_zh || item.prompt_zh_withheld || item.description)
  const promptEn = cleanStr(item.prompt_en || item.english_prompt)
  const negativePrompt = cleanStr(item.negative_prompt || DEFAULT_ASSET_NEGATIVE)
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

export function buildStructuredPromptPack(pack = {}, options = {}) {
  const projectName = cleanStr(pack.project?.name || options.projectName || "未命名项目")
  const meta = pack.meta || pack.storyboard_meta || {}
  const genre = cleanStr(options.genre || meta.genre_label || (Array.isArray(meta.genres) ? meta.genres.join(" / ") : "") || "写实剧情")
  const visualTone = cleanStr(options.visualTone || meta.visual_tone || "写实电影、35mm 胶片质感、自然光")
  const defaultToneStyle = resolveToneStyle(
    { tone_style: options.toneStyle || meta.tone_style || pack.project?.tone_style || "" },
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
    const speakingRateRaw = cleanStr(shot.voice_profile?.speaking_rate || shot.speech_rate || (dialogue ? "normal" : ""))
    const speakingRateZh = speakingRateRaw ? localizeSpeakingRate(speakingRateRaw, "zh") : ""
    const voiceTimbre = cleanStr(shot.voice_profile?.timbre || "")
    const toneStyle = resolveToneStyle(shot, { lang: "zh", toneStyle: defaultToneStyle })
    const prevPrompt = idx > 0 ? (pack.prompts || [])[idx - 1] : null
    const prevShotId = prevPrompt ? cleanStr(prevPrompt.shot_id || prevPrompt.source_prompt_id) : ""
    const prevShot = prevShotId ? (shotById.get(prevShotId) || (pack.shots || [])[idx - 1] || null) : null
    const frameContinuity = item.frame_continuity || resolveFrameContinuity(shot, { prevShot, lang: "zh", modality: item.modality || "" })
    const compiledPrompt = cleanStr(item.compiled_prompt || item.prompt || item.request?.prompt)
    const neg = cleanStr(item.negative_prompt)
    if (neg) {
      for (const term of neg.split(/[,，;；]/u).map(cleanStr).filter(Boolean)) negativeTerms.add(term)
    }
    groupsMap.get(sceneId).segments.push({
      shot_id: shotId,
      duration_sec: item.duration_sec ?? shot.duration_sec ?? null,
      dialogue,
      dialogue_mode: dialogueMode,
      dialogue_speaker: cleanStr(shot.dialogue_speaker || shot.speaker),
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
    "**先出资产图**：用「素材资产提示词」生成并人工审核角色/场景/道具设定图，锁定后作为参考资产，避免跨镜换脸与道具漂移。",
    "**再生视频与首尾帧衔接**：把「视频生成提示词」逐段投递到视频生成模型；每段提示词已自带影调风格与首尾帧衔接提示，同场后续镜头可直接 `@上一分镜尾帧`（如 `@S01_尾帧`）作为本镜首帧起始图，并搭配对应角色正面设定图作为 identity_face 参考。",
    `**对白**：当前厂商档案 ${vendorProfile}；成品提示词已写入说话人、音色、本地化语速与同步口型约束；若需精确口型或无原生音频支持，可在后期配音并开启静音模式。`,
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
  lines.push("用途：先按下列提示词生成静态设定图并人工审核锁定，作为后续视频生成的角色/场景/道具参考资产。")
  lines.push("角色为正面单人设定图（浅灰底），场景为 16:9 空镜（无人物），道具为单件白灰底设定图。")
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
      lines.push("")
      lines.push(`- **负面提示词**：${entry.negative_prompt}`)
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
  lines.push("每个生成片段均为一条可直接投递的成品提示词（含影调风格、画面描述、主体外貌锁定、时间轴动作、运镜、表演、对白与音色、音效、结尾状态）。")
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
      if (seg.frame_continuity?.markdown_hint) {
        lines.push(`> 首尾帧衔接：${seg.frame_continuity.markdown_hint}。`)
      }
      if (seg.dialogue && (seg.voice_timbre || seg.speaking_rate_zh)) {
        const voiceBits = [
          seg.voice_timbre ? `音色：${seg.voice_timbre}` : "",
          seg.speaking_rate_zh ? `语速：${seg.speaking_rate_zh}` : "",
          seg.dialogue_mode ? `口型模式：${seg.dialogue_mode}` : "",
        ].filter(Boolean)
        lines.push(`> ${voiceBits.join("；")}`)
      }
      lines.push(`> 影调风格：${seg.tone_style}。`)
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
