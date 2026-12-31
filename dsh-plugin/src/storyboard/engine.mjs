import {maskBrief} from '../production/mask-schedule.mjs'
import {mapShot,cutBrief,phaseStart} from '../production/scene-space.mjs'
import {sceneLight} from '../craft.mjs'
import {roleBrief} from '../crew/judgement.mjs'
import {boardOpticsBrief,boardOpticsTemplate,boardOptics,boardOpticsFields} from '../production/optics.mjs'
import {groupName} from '../production/oii-evidence.mjs'
import {visualIssues} from './visual-world.mjs'
import {lockShots} from '../prop-counts.mjs'
import {referenceMode} from './modalities.mjs'
import { assetSheet } from './asset-sheet.mjs'
import { promptDialectFor } from "./prompt-dialect.mjs"
import { physicalRules, narrativePolicy } from "../rules-config.mjs"
import { timelinePolicyForDuration } from "./validate-shot.mjs"
/**
 * Storyboard Studio prompt engine.
 *
 * One concern: turn a script plus the five orthogonal axes into the two
 * artifacts the product sells — visual-asset setting prompts, and per-vendor
 * T2V/I2V/V2V video prompts — and then enforce the six red lines on whatever
 * the model returns, so a chatty answer cannot smuggle in an unshootable
 * abstraction, a second camera move, or a subtitle.
 */

import { readFileSync } from 'node:fs'
import { auditShotTiming, normalizeShotDuration, parseDurationInteger, retimePhases } from './timing.mjs'
import { computeDialogueMinDuration, resolveDialogueMode } from './prompt-linter.mjs'
import { clipAudioMode, dialogueText, voiceOverPrefix } from './audio-policy.mjs'
import { buildLanguageBrief, GENRE_STORIES, STYLE_GUIDES, resolveGenreProfile } from './language.mjs'
import { PRODUCTION_CONSTRAINTS } from '../production-constraints.mjs'
import { normalizeModality, STANDARD_MODALITIES, vendorCapabilities } from './vendor-capabilities.mjs'
import { compileShotPrompt } from './video-prompt-compiler.mjs'
import { compileBoundaryFrame } from './image-prompt-compiler.mjs'
import {
  CULTURAL_STYLE_PRESETS,
  ETHNICITY_PRESETS,
  formatCharacterProfileLine,
  formatWorldDefaultsBrief,
  normalizeWorldDefaults,
  resolveCharacterProfile,
} from '../character-profile.mjs'

/**
 * The 15 fields every AI short-drama storyboard shot should carry. `scene_id`
 * and `shot_id` are assigned by the engine; the rest are written by 04/11.
 * `dialogue`/`sfx` may legitimately be empty, but the field must exist.
 */
import { deriveReferenceRole } from "./reference-policy.mjs"
export { deriveReferenceRole, inspectReferenceAsset } from "./reference-policy.mjs"
import { countActions } from "./staging.mjs"
import { slotRules, actionLimit as durationActionLimit } from "./intent-rules.mjs"
import { REQUIRED_DELIVERY_SHOT_FIELDS, validateShotForDelivery } from "./validate-shot.mjs"

export const SHOT_FIELDS = REQUIRED_DELIVERY_SHOT_FIELDS

/** Deterministic 15-field completeness check for one normalized shot. */
export function checkShotFields(shot) {
  const result = validateShotForDelivery(shot, { modality: shot?.ai_mode || shot?.modality || "", isSpecialDuration: shot?.duration_sec === "auto" || shot?.duration_sec === -1 })
  const check = result.field_check || []
  return {
    field_check: check,
    missing_fields: result.missing_fields || [],
    errors: result.errors,
  }
}

/** Axis C: the per-shot duration budgets, with their action and line quotas. */
const DURATION_GUIDES = {
  "2-3s": { summary: "极短切片：一个反应、一个眼神、一记耳光，不给动作展开的空间。", bestFor: "打脸瞬间、惊讶反应、短促钩子" },
  "3-5s": { summary: "标准短剧镜头：一句对白 + 一个连贯动作，最常用的叙事单位。", bestFor: "对话、日常动作、情绪转折" },
  "6-8s": { summary: "叙事中长镜：能容纳 2-3 个连续动作或一段完整对话。", bestFor: "冲突推进、双人对话、完整动作" },
  "8-10s+": { summary: "长镜/沉浸镜：留给表演、空间调度或复杂动作。", bestFor: "长台词、情绪释放、空间展示、动作段落" },
  "auto": { summary: "按需自动：不先定死时长，按台词语速 + 停顿 + 动作缓冲反推镜头该多长；放不下先延长，仍超上限再拆镜，不删台词。", bestFor: "台词长短不一、想让拆解结果自己决定时长的剧本" },
}

export const DURATION_BUDGETS = {
  '2-3s': {
    zh: '2-3s 极速切片',
    min: 2,
    max: 3,
    maxActions: 1,
    maxChars: 5,
    rule: '只允许 1 个瞬时微动作或表情反应，禁止大位移走动，内部不切分时间轴',
  },
  '3-5s': {
    zh: '3-5s 标准短切',
    min: 3,
    max: 5,
    maxActions: 2,
    maxChars: 10,
    rule: '最多 1~2 个连贯小动作，可选两段微切分 0-2s / 2-5s',
  },
  '6-8s': {
    zh: '6-8s 叙事中长镜',
    min: 6,
    max: 8,
    maxActions: 3,
    maxChars: 18,
    rule: '按本镜实际秒数与动作落点划分连续阶段，不延用其他时长的固定分段，不超过模型的动作上限',
  },
  '8-10s+': {
    zh: '8-10s+ 长镜头',
    min: 8,
    max: 10,
    maxActions: 3,
    maxChars: 25,
    rule: '按实际动作划分连续阶段，不填空时间段',
  },
  auto: {
    zh: '按需自动（台词/动作核算）',
    min: 1,
    max: 20,
    maxActions: 3,
    maxChars: 40,
    rule: '不预设固定档位：按台词语速、停顿和动作缓冲自动核定镜头时长；台词/独白放不下就适度延长，仍超过单镜上限再拆镜；不得为了套时长删台词',
    flexible: true,
  },
}

/** Integer seconds one vendor profile accepts for ordinary generated shots. */
export function vendorAllowedDurations(vendor = {}) {
  const d = vendor.duration || {}
  if (Array.isArray(d.enum) && d.enum.length) {
    return [...new Set(d.enum.map(Number).filter((n) => Number.isInteger(n) && n > 0))].sort((a, b) => a - b)
  }
  const min = Number(d.min ?? 1)
  const max = Number(d.max ?? vendor.max_duration_sec ?? 20)
  if (!Number.isFinite(min) || !Number.isFinite(max) || max < min) return null
  const out = []
  for (let n = Math.max(1, Math.ceil(min)); n <= Math.min(600, Math.floor(max)); n += 1) out.push(n)
  return out
}

/** Clamp/snap a requested duration into the vendor-allowed integer set. */
export function snapDurationToAllowed(value, allowed) {
  const n = Number(value)
  if (!Array.isArray(allowed) || !allowed.length) return Number.isFinite(n) ? Math.round(n) : null
  if (allowed.includes(n)) return n
  let best = allowed[0]
  for (const candidate of allowed) {
    const da = Math.abs(candidate - n)
    const db = Math.abs(best - n)
    if (da < db || (da === db && candidate > best)) best = candidate
  }
  return best
}

/** Axis D: aspect ratios and audio modes. */
export const ASPECTS = {
  '9:16': { zh: '9:16 竖屏短剧', rule: '中近景与特写为主，讲上下纵深与双人紧凑同框，留白在上方或下方' },
  '16:9': { zh: '16:9 横屏影视', rule: '讲左右留白与环境空间调度，同一镜内可容纳两人及以上并置关系' },
}

export const AUDIO_MODES = {
  native_sync: {
    zh: '原生音频（音画同步）',
    rule: '对白、配音、独白、旁白和画外音均由视频模型原生发声，逐字保留原文，禁止自行静音或转后配。画内对白用 on_screen，同步口型；内心独白、旁白、画外音用 voice_over，不驱动画内人物对白口型，保留呼吸、进食等自然动作。两者均写明说话人、音色和语速；时长不足建议延长或拆镜，不删改台词',
  },
  silent_for_dubbing: {
    zh: '纯画面静音（后期配音）',
    rule: '视频静音，不生成对白、音效、音乐或字幕；不驱动对白口型，保留呼吸、微笑、进食等自然动作。分镜 dialogue 保留全部原句供后期配音',
  },
}

/** Purity clauses, per output language. Red line 6. */
const PURITY = { zh: '无字幕，无画面文字，无水印', en: 'no subtitles, no on-screen text, no watermark' }
/** Read the shipped rule libraries, resolved against this module. */
export function loadRules() {
  const read = (name) => JSON.parse(readFileSync(new URL(`./data/${name}`, import.meta.url), 'utf8'))
  const vendors = read('vendors.json')
  return {
    genres: read('genres.json'),
    styles: read('styles.json'),
    vendors: {
      ...vendors,
      items: vendorCapabilities(vendors).map((profile) => ({
        ...profile,
        id: profile.profile_id,
        zh: profile.zh,
        en: profile.en,
        negativeField: profile.negative_field,
      })),
    },
  }
}

/** The rule libraries as the page sees them, with the derived vocabularies. */
export function publicRules(rules) {
  return {
    genres: rules.genres.items.map((item) => {
      const profile = resolveGenreProfile({ genreIds: [item.id], genreNames: [item.zh] })
      const story = profile ? GENRE_STORIES[profile.id] : null
      return {
        ...item,
        profile: profile ? profile.name : "",
        story: story ? story.story : "",
        conflict: story ? story.conflict : "",
        audience: story ? story.audience : "",
        scenes: profile ? profile.scenes : "",
      }
    }),
    styles: rules.styles.items.map((item) => ({
      ...item,
      summary: STYLE_GUIDES[item.id]?.summary || "",
      story: STYLE_GUIDES[item.id]?.story || "",
      bestFor: STYLE_GUIDES[item.id]?.bestFor || "",
      avoid: STYLE_GUIDES[item.id]?.avoid || "",
    })),
    vendors: rules.vendors.items,
    modalities: STANDARD_MODALITIES,
    durations: Object.entries(DURATION_BUDGETS).map(([id, budget]) => ({
      id,
      zh: budget.zh,
      rule: budget.rule,
      summary: DURATION_GUIDES[id]?.summary || "",
      bestFor: DURATION_GUIDES[id]?.bestFor || "",
    })),
    aspects: Object.entries(ASPECTS).map(([id, aspect]) => ({ id, zh: aspect.zh, rule: aspect.rule })),
    audioModes: Object.entries(AUDIO_MODES).map(([id, mode]) => ({ id, zh: mode.zh, rule: mode.rule })),
    ethnicities: ETHNICITY_PRESETS,
    culturalStyles: CULTURAL_STYLE_PRESETS,
  }
}

/** The picked axes, completed with their rule entries. */
export function resolveAxes(rules, meta = {}) {
  const genres = (Array.isArray(meta.genres) ? meta.genres : [])
    .map((id) => rules.genres.items.find((item) => item.id === id))
    .filter(Boolean)
  const style = rules.styles.items.find((item) => item.id === meta.style) ?? rules.styles.items[0]
  const vendors = (Array.isArray(meta.vendors) && meta.vendors.some(Boolean) ? meta.vendors : [meta.vendor || meta.vendor_id || 'seedance25@vercel-gateway'])
    .map((id) => rules.vendors.items.find((item) => item.id === id || item.aliases?.includes(id)))
    .filter(Boolean)
  let budget = DURATION_BUDGETS[meta.duration_budget] ?? DURATION_BUDGETS.auto
  if (budget.flexible && Number(meta.duration_max) > 0) {
    const max = Math.max(budget.min, Math.min(600, Math.floor(Number(meta.duration_max))))
    budget = { ...budget, max, zh: `按需自动（单镜 ≤${max}s）` }
  }
  const ratio = String(meta.aspect_ratio || '16:9')
  const aspect = { id: ratio, ...(ASPECTS[ratio] || { zh: ratio, rule: '按目标画幅设计构图' }) }
  const audio = AUDIO_MODES[meta.audio_mode] ?? AUDIO_MODES.native_sync
  // Vendor duration limits are hard constraints: the same shot list must be
  // valid for every selected vendor. Restrict (or auto-size) the budget to the
  // integer seconds they all accept. Incompatible vendor sets are surfaced.
  if (vendors.length > 0) {
    const allowedSets = vendors.map(vendorAllowedDurations).filter((set) => Array.isArray(set) && set.length)
    if (allowedSets.length) {
      if (budget.flexible && !(Number(meta.duration_max) > 0)) {
        const top = Math.min(...allowedSets.map((set) => set[set.length - 1]))
        if (Number.isFinite(top) && top > budget.max) budget = { ...budget, max: top, zh: `按需自动（单镜 ≤${top}s）` }
      }
      let common = [...allowedSets[0]]
      for (const set of allowedSets.slice(1)) common = common.filter((n) => set.includes(n))
      common = common.filter((n) => n >= budget.min && n <= budget.max)
      if (common.length) {
        budget = { ...budget, min: Math.min(...common), max: Math.max(...common), allowed_durations: common,
          allowed_text: `所选厂商允许的整数秒：${common.join("/")}` }
      } else {
        budget = { ...budget, allowed_durations: [], allowed_text: "所选厂商没有共同时长",
          duration_conflict: `所选厂商（${vendors.map((v) => v.id).join("、")}）没有可共同生成的整数秒时长；请分批选厂商再生成分镜。` }
      }
    }
  }
  const commonModes = vendors[0]?.modes?.filter(mode=>vendors.every(v=>v.modes.includes(mode))) || []
  const modalities = [...new Set((Array.isArray(meta.modalities) && meta.modalities.length ? meta.modalities : [meta.modality || referenceMode(commonModes)])
    .map((id) => normalizeModality(id))
    .filter((id) => STANDARD_MODALITIES.some((item) => item.id === id)))]
  const worldDefaults = normalizeWorldDefaults(meta)
  budget = { ...budget, maxActions: Math.min(durationActionLimit(budget.max), ...vendors.map(v=>v.max_actions || Infinity)),
    timeline: timelinePolicyForDuration(budget.max).mode,
    rule: budget.rule + '。按实际秒数填写连续 action_phases，6秒至少1段，8秒及以上至少2段，时间轴必须从0覆盖到末秒。' }
  return { genres, style, budget, aspect, audio, requestedAudioMode:meta.audio_mode, vendors, modalities, worldDefaults,
    deliveryKind: meta.delivery_kind ?? meta.deliveryKind ?? 'prompt_text', image_model: meta.image_model, tone_style: worldDefaults.tone_style || meta.tone_style }
}

/** Enabled learned genes, already compressed per category by the store. */
function learnedBlock(learned) {
  if (!Array.isArray(learned) || learned.length === 0) return '（暂无投喂基因，按规则库基线执行）'
  const ranked = [...learned].sort((a, b) => (Number(b?.weight) || 0) - (Number(a?.weight) || 0))
  const lines = []
  for (const category of ranked.slice(0, 8)) {
    if (!category || !Array.isArray(category.genes) || category.genes.length === 0) continue
    const weight = Number(category.weight)
    const rate = Number(category.success_rate)
    const badge = Number.isFinite(rate) ? `｜胜率${Math.round(rate * 100)}%｜权重${weight.toFixed(2)}` : ''
    lines.push(`● ${category.label ?? category.key}${badge}`)
    if (weight < 0.45) lines.push('  降权：只作反例，不要照搬失败写法。')
    if (Array.isArray(category.golden) && category.golden.length > 0) {
      lines.push(`  黄金法则：${category.golden.join('；')}`)
    }
    for (const gene of category.genes.slice(0, 6)) lines.push(`  - ${gene}`)
  }
  return lines.length > 0 ? lines.join('\n') : '（暂无投喂基因，按规则库基线执行）'
}

/** The shared system prompt: axes A–E plus the six red lines. */
export function buildSystem(rules, meta, learned, persona = "director") {
  const axes = resolveAxes(rules, meta)
  const identity = persona === "executor"
    ? `你是分镜 Shot IR 执行师。镜头清单已经固定，你只补全本镜 Shot IR 和资产引用；不输出厂商成品提示词或 negative_prompt。动作必须转成可拍摄、可验证的物理过程。`
    : persona === "redraw"
      ? `你是单镜重绘师。你只重写当前这一镜，继承场内人物、道具和动作状态，按本镜机位重算画面，只有同构图连续接拍才沿用上镜尾帧，不改前后镜、不新增剧情。你只输出可拍摄、可执行、可验证的描述；任何抽象情绪词都翻译成肌肉动作。`
      : `你是顶级短剧与商业广告的分镜导演，同时具备导演台思维。你只输出可拍摄、可执行、可验证的Shot IR；任何抽象情绪词都翻译成肌肉动作。你严格区分"动态"与"静态"两层信息，绝不越界。`
  const genreText = axes.genres.length > 0
    ? axes.genres.map((g) => `【${g.zh}】运镜：${g.camera}；节奏：${g.rhythm}；微动作：${g.micro}；节拍：${g.beat}；禁止：${g.avoid}`).join('\n')
    : '（未指定，按叙事常识处理）'
  const vendorText = axes.vendors.length > 0
    ? axes.vendors.map((v) => `【${v.id}｜${v.zh}】语言=${v.lang === 'en' ? 'English' : '简体中文'}；语序：${v.order}；时间轴=${v.timeline}；字数软上限 T2V=${v.limits.t2v}/I2V=${v.limits.i2v}/V2V=${v.limits.v2v}；负面词字段=${v.negativeField ? '独立字段' : '无（只能用正向表述）'}`).join('\n')
    : '（未选择厂商，不产出视频提示词）'
  const worldBrief = formatWorldDefaultsBrief(axes.worldDefaults)

  return `${identity}
${physicalRules()}
${slotRules()}

━━━━ 轴 A 叙事题材（只控运镜、节奏、微动作）━━━━
${genreText}

━━━━ 轴 B 视觉风格（只控服化道、环境陈设、光影质感）━━━━
【${axes.style.zh}】服化道：${axes.style.production}；环境：${axes.style.environment}；光影：${axes.style.lighting}；色调：${axes.style.palette}；质感：${axes.style.texture}；关键词：${axes.style.keywords}

━━━━ 生物族群与文化服饰防漂移准则 ━━━━
${worldBrief ? `项目默认基调：${worldBrief}\n` : ''}1. 角色档案（族裔与实际外貌独立记录）与文化服饰（服装剪裁、面料、纹样、头饰）必须拆开控制，严禁因族裔触发刻板服饰。
2. 跨语种防漂移：中文厂商与英文厂商（Sora/Veo/Runway 等）提示词都必须写清简洁且具象的身份锚点（如“东亚青年男性，深灰西装” / “Middle Eastern Arab man, wheat skin, trimmed dark beard, charcoal trench coat”），禁止只写人名或空泛标签，防止英文模型默认画成白人、中文模型默认画成东亚面孔，并防止多角色同框混脸。
3. 篇幅克制：分镜视频提示词只保留核心精简锚点（如“东亚青年男性”“阿拉伯长袍男子”），不要把整段定妆照长描述硬塞进视频提示词里。

━━━━ 轴 C 单镜时长配额（${axes.budget.zh}）━━━━
动作容量：最多 ${axes.budget.maxActions} 个；台词字数：最多 ${axes.budget.maxChars} 字；时间轴切片：${axes.budget.rule}
时长约束：duration_sec 必须是秒的整数（如 2、3、4、5，禁止出现小数点）。${axes.budget.allowed_durations ? `厂商硬约束：${axes.budget.allowed_text}，只能从这些值里选。` : axes.budget.duration_conflict || ""}超出容量时必须拆成多个连续短镜，不得在一镜内堆叠。

━━━━ 轴 D 画幅与音频 ━━━━
画幅：${axes.aspect.zh} —— ${axes.aspect.rule}
音频：${axes.audio.zh} —— ${axes.audio.rule}

━━━━ 轴 E 目标厂商与模态 ━━━━
${vendorText}
${axes.vendors.map(v=>`【${v.zh} 制作参考】${promptDialectFor(v,axes.modalities[0]).rules.join(' ')}`).join('\n')}
以下要求用于结构化分镜，不要输出成品正文。起止状态均为对象：顶层位置朝向、姿态、持物必填，并以实际资产 ID 为键逐人填写 characters，逐件填写 props 的持有人、位置和状态；无道具时用空对象。口型对白提供说话人、音色和语速；音色不随情绪改变。禁止照搬示例 ID、动作和秒数。每段时间相接，从0至实际结束。

━━━━ 投喂学习基因（优先于基线偏好）━━━━
${learnedBlock(learned)}

━━━━ 导演台四要素（每个镜头提示词必须写清）━━━━
机位：方位（正面/左45°/右45°/正侧90°/背面/环绕）+ 高度（低/平/高/顶）+ 距离（远景/全景/中景/近景/特写）。
站位：角色@九宫格位置（左1/3、居中、右1/3、下1/3、上1/3）+ 朝向 + 状态；多角色写关系（对峙/合围/高低差）。
角度：平视/仰拍/俯拍/过肩/主观/荷兰角/上帝视角 + 程度（如低角度仰拍15°）。
光照：主光方向（前光/前侧45°/侧光/侧逆/逆光/顶光/底光）+ 色温氛围 + 环境光效（丁达尔/雾气/月光/火光）+ 时段。
影调以已确认的项目风格、场景时段与光源为准，不由故事年代推断拍摄年代；按厂商语言表达，并始终保留厂商要求的纯净度尾句。

━━━━ 六大防崩坏红线（违反即作废，必须逐条自检）━━━━
1. 时长不超载：duration_sec 必须为秒的整数（禁止出现小数点），动作数量与台词字数严格落入轴 C 配额；动作写多了就拆镜。
2. 双轴不冲突：题材只写运镜/节奏/微动作，风格只写服化道/环境/光影，两层不得互相污染。
3. 一镜一运：T2V 与 I2V 每镜只允许一种主导运镜，禁止"推近同时横摇"这类冲突组合。
4. 模态隔离：V2V 严禁写入新运镜或与原视频冲突的动作，只写替换变量（新角色外貌服饰、新环境材质光影）。
5. 去抽象与正向化：禁止"很感动/霸气/充满张力"等抽象词，全部转成可拍摄的肌肉动作与正向画质词。
6. 纯净度锁死：每条视频提示词必须以「${PURITY.zh}」收尾（英文厂商用「${PURITY.en}」）。

━━━━ 输出纪律 ━━━━
- 只输出一个 JSON 对象，不要 Markdown 代码块，不要解释文字。
- 字段名与结构必须与用户给出的模板完全一致。
- 所有 prompt 字符串使用目标厂商的语言；中文厂商用简体中文，英文厂商用英文。`
}

/** Axis E: the prompt slots this request must cover, in stable order. */
export function promptSlots(axes) {
  const slots = []
  for (const modality of axes.modalities) {
    for (const vendor of axes.vendors) {
      if (Array.isArray(vendor.modes) && !vendor.modes.includes(modality)) continue
      slots.push({ modality, vendor })
    }
  }
  return slots
}

/** Existing locked assets, as the not-to-repeat block of the asset stage. */
function existingBlock(existing, worldDefaults) {
  const characters = existing?.characters ?? []
  const scenes = existing?.scenes ?? []
  const props = existing?.props ?? []
  const rows = [
    ...characters.map((a) => {
      const profile = formatCharacterProfileLine(a, worldDefaults)
      return `char ${a.id}｜${a.name}${profile ? `｜${profile}` : ''}｜锚点：${(a.anchors ?? []).join(' / ')}`
    }),
    ...scenes.map((a) => `scene ${a.id}｜${a.name}｜光影：${a.lighting_tag ?? ''}`),
    ...props.map((a) => `prop ${a.id}｜${a.name}`),
  ]
  return rows.length > 0
    ? rows.join('\n')
    : '（无。当前项目还没有锁定任何资产）'
}

/** One known entity, reduced to the name plus a free-text description. */
function normalizeKnownEntry(entry, kind = '') {
  if (typeof entry === 'string') {
    const name = entry.trim()
    return name ? { name, description: '' } : null
  }
  if (!entry || typeof entry !== 'object') return null
  const name = String(entry.name ?? entry.zh ?? entry.label ?? entry.title ?? '').trim()
  if (!name) return null
  let description = entry.description ?? entry.desc ?? entry.note ?? entry.summary ?? ''
  if (Array.isArray(description)) description = description.map((part) => String(part).trim()).filter(Boolean).join('；')
  const normalized = { name, description: String(description ?? '').trim() }
  if (kind === 'characters') {
    const ethnicity = String(entry.ethnicity ?? entry.race ?? entry.species ?? '').trim()
    const cultural_style = String(entry.cultural_style ?? entry.culturalStyle ?? entry.attire_system ?? '').trim()
    if (ethnicity) normalized.ethnicity = ethnicity
    if (cultural_style) normalized.cultural_style = cultural_style
  }
  return normalized
}

/** Cap one kind so a noisy breakdown cannot blow up the asset prompt. */
const KNOWN_ASSET_LIMIT = 30

/**
 * Normalize the entities a screenplay breakdown already identified.
 * Accepts `{characters, scenes, props}` where each entry is `{name, description}`
 * or a bare name string, drops nameless entries, dedupes by name and caps each
 * kind at {@link KNOWN_ASSET_LIMIT}.
 * @returns {{characters: {name: string, description: string}[], scenes: object[], props: object[]}}
 */
export function normalizeKnownAssets(known) {
  const normalized = { characters: [], scenes: [], props: [] }
  if (!known || typeof known !== 'object') return normalized
  for (const kind of ['characters', 'scenes', 'props']) {
    const source = known[kind]
    const entries = Array.isArray(source)
      ? source
      : source && typeof source === 'object'
        ? Object.entries(source).map(([name, description]) => ({ name, description }))
        : []
    const seen = new Set()
    const overflow = []
    for (const entry of entries) {
      const item = normalizeKnownEntry(entry, kind)
      if (!item || seen.has(item.name)) continue
      seen.add(item.name)
      if (normalized[kind].length >= KNOWN_ASSET_LIMIT) {
        overflow.push(item.name)
        continue
      }
      normalized[kind].push(item)
    }
    if (overflow.length) normalized.overflow = [...(normalized.overflow || []), { kind, names: overflow, extra: overflow.length }]
  }
  return normalized
}

/** The known entities as the not-to-miss block of the asset stage. */
function knownEntitiesBlock(known, worldDefaults) {
  const rows = [
    ...known.characters.map((item) => {
      const profile = formatCharacterProfileLine(item, worldDefaults)
      return `char｜${item.name}${profile ? `｜${profile}` : ''}｜${item.description || '（无描述）'}`
    }),
    ...known.scenes.map((item) => `scene｜${item.name}｜${item.description || '（无描述）'}`),
    ...known.props.map((item) => `prop｜${item.name}｜${item.description || '（无描述）'}`),
  ]
  const overflow = Array.isArray(known.overflow) && known.overflow.length
    ? `\n【超数量上限，未静默丢弃】${known.overflow.map((item) => `${item.kind} 超出 ${item.extra} 个：${item.names.join('、')}`).join('；')}`
    : ''
  return rows.length > 0 ? `${rows.join('\n')}${overflow}` : '（无）'
}

/**
 * Guarantee one visual-asset entry per known entity. Anything the asset stage
 * omitted is appended with a stable `*_known_*` id and an empty prompt.
 * @returns {{assets: object, notices: string[]}}
 */
export function ensureKnownAssets(assets, known, worldDefaults = null) {
  const normalized = normalizeKnownAssets(known)
  const result = {
    characters: [...(assets?.characters ?? [])],
    scenes: [...(assets?.scenes ?? [])],
    props: [...(assets?.props ?? [])],
  }
  const notices = []
  for (const kind of ['characters', 'scenes', 'props']) {
    const prefix = { characters: 'char_known_', scenes: 'scene_known_', props: 'prop_known_' }[kind]
    const present = new Set(result[kind].map((item) => String(item?.name ?? '').trim()).filter(Boolean))
    const used = new Set(result[kind].map((item) => String(item?.id ?? '').trim()).filter(Boolean))
    let counter = 0
    for (const entity of normalized[kind]) {
      if (present.has(entity.name)) continue
      let id = ''
      do {
        counter += 1
        id = `${prefix}${counter}`
      } while (used.has(id))
      used.add(id)
      const description = entity.description
      const entry = {
        id,
        name: entity.name,
        is_existing: false,
        prompt: '',
        description,
      }
      if (kind === 'characters') {
        const profile = resolveCharacterProfile(entity, worldDefaults)
        entry.ethnicity = profile.ethnicity
        entry.cultural_style = profile.cultural_style
        entry.anchors = description
          ? description.split(/[；;，,、]/).map((part) => part.trim()).filter(Boolean).slice(0, 4)
          : []
      } else if (kind === 'scenes') {
        entry.lighting_tag = description
      }
      result[kind].push(entry)
      present.add(entity.name)
      notices.push(`拆解实体「${entity.name}」没有生成提示词`)
    }
  }
  return { assets: result, notices }
}

function environmentSheetRules(aspect) {
  return `2. 场景：纯白底场景三视图，正面、左侧、右侧，同图水平排列，白色留边，${aspect} 画幅，画面无人物；写清空间结构、陈设材质、光源方向与色温。
3. 道具：纯白底单件道具三视图，正面、侧面、背面，同图等比例水平排列，禁止人物、手和人体模型；写清材质、尺寸感与磨损。`
}

/** The visual-asset designer persona: static setting sheets only. */
export function buildAssetSystem(rules, meta, learned) {
  const axes = resolveAxes(rules, meta)
  const worldBrief = formatWorldDefaultsBrief(axes.worldDefaults)
  return `你是视觉资产设定师。你只做静态设定图提示词：人物三视图白底、纯白底场景三视图空镜、纯白底单件道具三视图，中英文正文必须明确白底与视角。你不写运镜、不写动作、不写台词、不写剧情，只写可复现的外观锚点、材质、陈设、光源和色温。

${['07','08','09','10'].map(roleBrief).join('\n')}
━━━━ 视觉风格（只控服化道、环境陈设、光影质感）━━━━
【${axes.style.zh}】服化道：${axes.style.production}；环境：${axes.style.environment}；光影：${axes.style.lighting}；色调：${axes.style.palette}；质感：${axes.style.texture}；关键词：${axes.style.keywords}

━━━━ 生物族裔与文化服饰分离规范 ━━━━
${worldBrief ? `项目默认基调：${worldBrief}\n` : ''}1. 每个角色必须同时锁定两层：
   - ethnicity 只记录明确设定，未知留空。外貌锚点只取自角色描述和确认的参考图，禁止根据族裔、国家或地域推断五官。
   - cultural_style（地域文化/时代服饰体系，属于可调服化道）：决定服装剪裁、面料、纹样、头饰配饰；严禁触发刻板印象（例如现代侦探设定的阿拉伯裔穿风衣西装，赛博朋克里的东亚人穿机能风，不自动套用沙漠长袍或古装）。
2. 定妆三视图完整锁定角色外貌锚点与服饰体系，确保后续跨镜与跨厂商生成不变脸。

━━━━ 投喂学习基因（优先于基线偏好）━━━━
${learnedBlock(learned)}

━━━━ 资产设定铁律 ━━━━
1. 角色：默认人物三视图白底，同一人全身正面、侧面、背面水平等高排列，固定服装和发型、明确年龄体型，不带剧情道具，默认 views 写 ["front","side","back"]，项目明确要求五视图时改为 view_count=5 和 ["front","left three-quarter","left profile","right profile","back"]，中英文同步，至少 3 个可复现锚点（生物骨相/发色 + 材质/颜色/磨损/配饰）。仅未具名的多人背景群演，原稿未指定年龄时在中文 prompt 明示多人、年龄未指定，prompt_en 同义，不补造年龄分布。
${environmentSheetRules(axes.aspect.id)}
4. 每个角色/场景/道具的关键特征词必须固定，供跨镜头复用；同一实体在不同批次里锚点不能漂移。
5. 已锁定资产不要重复生成；拆解已识别的实体必须逐一输出，名称一致。
6. 中英文语义对齐，按可见特征完整性验收，不按字数凑篇。白色服装用轮廓光与白底分离。人物固定发型服饰和年龄体型，禁止剧情背景和手持剧情道具。场景空镜写空间陈设与时段光照。文字内容后期添加或放入已批准首帧。
7. 道具必须带母图 ID 与状态增量；破损/修复必须写清基于母图的局部修改，禁止平行另起一套外观。

━━━━ 禁止 ━━━━
- 不写运镜、景别、镜头运动、时间轴。
- 不写人物动作、表情表演、剧情。
- 不写对白、台词、音效。
- 不写抽象情绪词；不写“电影感”以外的空泛形容。
- 只输出一个 JSON 对象，不要 Markdown 代码块，不要解释。`
}

/** Asset stage prompt: script slice to visual asset setting prompts. */
export function buildAssetPrompt({ rules, meta, learned, scene, existing, known, crewBrief = '', languageBrief = '', scoped = false }) {
  const axes = resolveAxes(rules, meta)
  const worldBrief = formatWorldDefaultsBrief(axes.worldDefaults)
  const knownSection = known == null
    ? ''
    : `
【剧本拆解已识别的实体（必须逐一输出，名称保持一致）】
${scoped?'本批只交付下表中的资产，其余类别返回空数组。其他资产仅用于核实上下文，不得重复生成。':''}
${knownEntitiesBlock(normalizeKnownAssets(known), axes.worldDefaults)}

以上实体必须逐一出现在输出 JSON 的对应数组里，name 与上表完全一致，不得改名、不得遗漏；已锁定资产不要重复输出。中文 prompt、英文 prompt_en 同步覆盖关键视觉特征。
`
  const evidence = `【阶段生产约束】只核对本阶段服装、材质和环境；发现候选问题标注 evidence 和待确认，不要无依据改事实。\n${worldBrief ? `项目世界观与视觉基准：${worldBrief}\n` : ""}资产必须匹配人物档案与场景天气；拿不准的服装/状态不要补造，应在备注里标待确认。
【任务】从下面的剧本片段中抽取本段需要的视觉资产，并写出可直接用于生图的设定提示词。
${Array.isArray(meta.production_findings) && meta.production_findings.length ? `【前置检查候选】\n${JSON.stringify(meta.production_findings)}\n不可静默删除候选中涉及的事实；证据不足则保留待确认，不要擅自编造修复。\n` : ""}

【已锁定资产（跨集复用，不要重复生成）】
${existingBlock(existing, axes.worldDefaults)}
${worldBrief ? `\n【项目世界观与角色默认设定】\n${worldBrief}\n` : ''}${knownSection}
${crewBrief ? `【上游剧组交付（只读，必须遵循）】\n${crewBrief}\n` : ''}
${languageBrief ? `【题材/画面风格基线】\n${languageBrief}\n` : ''}
【本段剧本 · ${scene.title}】
${scene.text}`
  return {
    system: `${buildAssetSystem(rules, meta, learned)}\n\n【阶段生产约束】${PRODUCTION_CONSTRAINTS}`,
    evidence,
    prompt: `${evidence}

【抽取与写法要求】
${sceneLight}
1. 角色：默认人物三视图白底，同一人全身正面、侧面、背面水平等高排列，默认 views 写 ["front","side","back"]，项目明确要求五视图时改为 view_count=5 和 ["front","left three-quarter","left profile","right profile","back"]，中英文同步，不带剧情道具，必须输出 ethnicity（生物族裔/物种）和 cultural_style（文化/时代服饰体系），并在 anchors 与 prompt、prompt_en 中只基于档案描述个人特征（肤色、眉眼骨相、鼻梁、发质发色）与文化服饰细节写实，禁止只写空泛标签或触发刻板服饰；至少给出 3 个具体骨相锚点，不足则标记缺失，禁止占位补齐。
${environmentSheetRules(axes.aspect.id)}文字内容须后期添加或放入经批准的首帧。
4. 已锁定资产不要写入输出；只提取本段真正出现或被明确指代的资产。
5. 完整覆盖本批次涉及的所有实体，不得按数量上限删减；同名角色换装或场景变体应区分状态。
6. 角色、场景、道具分别使用角色外观、空场景、单件道具的提示模板，英文版须语义对齐并使用英文锚点。上述设定提示词属于"静态资产"，可以使用轴 B 的服化道/环境/光影词，但绝不能写运镜与剧情动作。

【输出 JSON 模板（只输出这个对象）】
{
  "characters": [
    { "id": "char_01", "name": "角色名", "ethnicity": "生物族裔/物种", "cultural_style": "文化/时代服饰体系", "anchors": ["骨相/肤色/发质锚点", "服饰材质/配饰锚点", "第三锚点"], "views": ["front","side","back"], "prompt": "人物三视图白底，全身展示", "prompt_en": "Full-body three-view turnaround on pure white background", "background_mode": "white" }
  ],
  "scenes": [
    { "id": "scene_01", "name": "场景名", "lighting_tag": "光源 + 色温", "light_source":"","color_temperature":"","lighting_contrast":"","light_quality":"","shadow_detail":"","lighting_purpose":"", "views": ["front","left","right"], "background_mode": "white", "prompt": "${axes.aspect.id} 画幅，纯白底场景三视图，无人物，…", "prompt_en": "Three-view empty scene sheet on pure white background" }
  ],
  "props": [
    { "id": "prop_01", "name": "道具名", "state": "pristine", "views": ["front","side","back"], "background_mode": "white", "prompt": "纯白底单件道具三视图", "prompt_en": "Three-view isolated prop on pure white background", "master_image_id": "prop_01_master", "state_delta": "基于母图的局部修改" }
  ]
}`,
  }
}

/** The asset catalog as the shot stage sees it. */
function assetBlock(assets, worldDefaults = null) {
  const rows = []
  for (const item of assets?.characters ?? []) {
    const profile = formatCharacterProfileLine(item, worldDefaults)
    rows.push(`${item.id}｜角色｜${item.name}${profile ? `｜${profile}` : ''}｜锚点：${(item.anchors ?? []).join(' / ')}`)
  }
  for (const item of assets?.scenes ?? []) {
    rows.push(`${item.id}｜场景｜${item.name}｜光影：${item.lighting_tag ?? ''}${item.spatial_topology_locked?.layout?'｜固定平面图：'+JSON.stringify(item.spatial_topology_locked.layout):''}`)
  }
  for (const item of assets?.props ?? []) {
    rows.push(`${item.id}｜道具｜${item.name}`)
  }
  return rows.length > 0 ? rows.join('\n') : '（无可引用资产）'
}

// The two frames are complete snapshots for continuity checks. Only the prose
// describing an entity's additional visible facts should be incremental.
const shotEvidenceRules = `【起止状态、拍摄主体与声音】
${boardOpticsBrief}
${cutBrief}
${maskBrief}
${['04','05','06'].map(roleBrief).join('\n')}
start_state、end_state 都是完整定格，不得只交差量。根层只写本镜公共空间与主体基准，人物动作过程归 actions 和 action_phases，不得把整段画面或动作复制到场景、人物、道具。
characters 只放画内人物，禁止场景、物品、纯画外音进入 characters。按真实资产 ID 逐人填写 position_facing、posture、held_props（空手为 []），即使姿态相同也不得省略任何人。可选 state 只写该人物可见的增量变化，未变留空。props 逐件填 position、state、holder（持有人 ID 与 held_props 对应，无人持有为 null）。无对应实体时用 {}。模板人名、方位和动作仅示例，不照抄；禁用“既定位置、叙事方向、本镜既定状态、动作落点位置、画面位置及朝向、位置和朝向”等占位语。
在 shot_size 和 image_description 明确特写拍摄主体（脸、手、脚、物品或环境）和可见范围，移动镜头写起止焦点。camera、camera_motion、画面描述和动作阶段的运镜一致，连续上摇不能同时写成切镜；transition 只写镜间衔接。保留动作接触对象与最终落点。
tone_style 只写视觉影调。voice_profile 分开写音色 timbre、语气 tone、语速 speaking_rate，与顶层 tone、speech_rate 一致。画外音用 voice_over，标明真实说话人，不驱动口型同步，保留进食、呼吸、微笑等自然动作，不把无对白当作静音。环境与动作音归 sfx，配乐风格及变化归 music，未指定配乐留空，静音不添加声音。`

const frameTemplate = JSON.stringify({
  position_facing:'门外，朝向门板', posture:'standing', held_props:[],
  characters:{char_01:{position_facing:'画面左侧朝右',posture:'standing',held_props:[],state:''}}, props:{},
})
const soundTemplate = `"voice_profile":{"timbre":"具体音色；无对白留空","tone":"说话语气；无对白留空","speaking_rate":"normal"},
      "music":""`

// Never carry compiled vendor text, historical versions or media into a new batch.
export function shotHandoff(shot) {
  if (!shot) return ''
  const {shot_id,id,scene_id,timeline_id,action,end_state,prop_counts,transition,shot_size,camera_motion}=shot
  return `【上批末镜，只读数据】${JSON.stringify({shot_id:shot_id??id,scene_id,timeline_id,action,end_state,prop_counts,transition,shot_size,camera_motion,spatial_lock:shot.spatial_lock,...boardOptics(shot)})}\n同一连续动作核对手部、持物、站位、数量、视轴和上镜落幅；换场、闪回及独立起幅以本镜原文与时点锁为准，不默认继承。\n`
}

/** Shot stage prompt: one scene to a vendor-neutral Shot IR. */
export function buildShotsPrompt({ rules, meta, learned, scene, assets, maxShots, crewBrief = '', languageBrief = '', previous }) {
  const axes = resolveAxes(rules, meta)
  const timelineNote = 'IR只含顺序动作，不输出多厂商/多模态提示词；编译器按厂商能力处理时间轴。'
  const evidence = `【全流程生产硬约束】规则引擎会在本阶段检查状态一致性；只根据可见证据写内容，不新增事实。\n${Array.isArray(meta.production_findings) && meta.production_findings.length ? `【前置候选】${JSON.stringify(meta.production_findings).slice(0, 4000)}\n` : ""}【任务】把下面的剧本片段拆成分镜。模型只写镜头中间表示：动作过程、起止状态、资产 ID；不要一次写完整多厂商提示词。

${shotHandoff(previous)}【本段剧本 · ${scene.title}】
${scene.text}

【可用资产（refs 只能填这些 id）】
${assetBlock(assets, axes.worldDefaults)}

${crewBrief ? `【上游剧组交付（只读，必须遵循）】\n${crewBrief}\n` : ''}
${languageBrief ? `【镜头语言调用基线（题材给基线，剧情/情绪做最终选择）】\n${languageBrief}\n` : ''}`
  return {
    system: buildSystem(rules, meta, learned),
    evidence,
    prompt: `${evidence}
【分镜要求】
1. 时长：每镜 duration_sec 必须是 ${axes.budget.min}~${axes.budget.max} 之间的整数秒${axes.budget.allowed_durations?.length ? `，且只能取所选厂商允许的 ${axes.budget.allowed_durations.join("/")} 秒之一` : ""}（禁止出现小数点）；动作上限 ${axes.budget.maxActions} 个；台词原文保留在 dialogue。动作超载时拆成连续短镜。
2. 镜头数：本段最多 ${maxShots} 镜，按叙事顺序，不要遗漏剧情转折。
3. 每镜只写一种主导运镜（写在 camera 字段），不要写厂商提示词。
4. ${timelineNote}
5. refs 与 character_ids、prop_ids 只填资产 id；用 @asset_id 引用，不要展开成长提示词。逐镜 prop_states 保留 prop_id、name、start_quantity、end_quantity、visible_quantity。总数变化必须依据剧本填写 event_id 和 quantity_reason，遮挡与转手不得改变总数。
6. 台词：${axes.audio.zh}。${axes.audio.rule}。dialogue 保留原文。
7. 每镜只写一份 Shot IR：action_sequence 必须含起势、物理过程、变化、落点；start_state 是起幅定格，end_state 是收幅定格。拍摄角度写在 angle。遵守项目影调与场景光源。首尾帧画面由编译器生成，不要自己写 prompts。
8. 输出 tone 和 speech_rate。
9. 每镜写全摄影设计和基础字段：scene_id 场景ID、duration_sec、shot_size 景别、angle 拍摄角度、camera 运镜方式、composition 构图、image_description 画面描述、action 人物动作、expression 人物表情、dialogue 台词、sfx 音效、lighting 光影、transition 转场、ai_mode AI 生成方式。
10. 每镜写 emotion 和 language_reason。
11. 第 1 镜承接本段原始节拍，并补 source_text。${narrativePolicy(meta)}
${shotEvidenceRules}

【输出 JSON 模板：Shot IR（只输出这个对象，不得出现prompts或vendor级成品文本）】
{
  "shots": [
    {
      "intent": "这一镜的叙事目的（≤30 字）",
      "scene_id": "SCENE_001 或场景名",
      "event_id": "源事件ID",
      "beat_id": "节拍ID",
      "duration_sec": ${axes.budget.allowed_durations?.length ? (axes.budget.allowed_durations.find((n) => n >= axes.budget.min + 1) ?? axes.budget.allowed_durations[0]) : Math.min(axes.budget.max, axes.budget.min + 1)},
      "connect_prev": false,
      "refs": ["char_01", "scene_01"],
      "shot_size": "远景/全景/中景/近景/特写",
      "angle": "平视/俯视/仰视/过肩/主观视角",
      "camera": "唯一主导运镜（固定/推/拉/摇/移/跟/环绕）",
      "composition": "中心构图/三分法/对称构图/前景遮挡",
      "image_description": "画面主体、环境、人物位置",
      "action": "按配额写出的可拍摄动作序列",
      "expression": "人物情绪与面部变化",
      "dialogue": "台词原文，无台词填空字符串",
      "dialogue_mode": "on_screen|voice_over|none",
      "facial_orientation": "正面|3/4前侧|正侧|侧背|背面",
      ${soundTemplate},
      "dialogue_speaker": "对白说话人的主体 asset_id；无对白填空字符串",
      "sfx": "环境音/动作音/特殊音效，没有填空字符串",
      "lighting": "光源方向+明暗+色调",
      "tone_style": "遵守已确认影调；无指定时按场景光源、天气、时间和情绪描述",
      "prev_shot_id": "若承接上一镜尾帧，填上一镜 ID（如 S01），否则留空",
      "start_frame_ref": "仅同场同机位同主体连续接拍且选择单首帧模式时填 @S01_尾帧。反打、换景、插镜、换构图、独立首帧、首尾帧对及参考图模式留空",
      "end_frame_ref": "本镜落幅记录（例如 @S02_尾帧），不自动成为下一镜输入",
      "transition": "切镜/叠化/闪白/动作顺接",
      "ai_mode": "${axes.modalities.join("/")}",
      "emotion": "本镜主导情绪（愤怒/悲伤/恐惧/震惊/暧昧/威严/孤独/紧张/神秘/爽感爆发）",
      "language_reason": "为什么用这个景别/角度/运镜/构图/光影/转场",
      "script_anchor": "本镜对应的剧本原文/动作节拍",
      "beat_type": "剧本节拍/视觉补镜",
      "action_sequence": {"起势":"","physical_process":"","变化":"","落点":""},
      "start_state": ${frameTemplate},
      "end_state": ${frameTemplate},
      "character_ids": ["char_01"],
      "prop_ids": [],
      "tone": "平静/压抑/低语/哽咽/冷笑/急促/爆发/独白/旁白",
      "speech_rate": "slow/normal/fast/very_fast",
      "actions":[{"action_id":"A1","actor_id":"@char_01","body_part":"右手","verb":"指向","target_id":"门把","source_position":"身侧","target_position":"胸前","state_before":"手下垂","state_after":"手举起"}],
      ${boardOpticsTemplate},
      "camera_motion":{"primary":"static","relation":"simultaneous","start_framing":"","speed":"","path":"","end_framing":""},
      "action_phases": [{"action_id":"A1","t":"0-2s","actor":"@char_01","moving_parts":["right hand"],"motion":"手掌向前推到门板并接触门把","amplitude":"small","speed":"steady","still_parts":["双脚站定"],"contact_points":["手掌接触门板","双脚接触地面"],"support":"双脚支撑地面","start_posture":"standing","end_posture":"standing"}],
      "subjects": [{"asset_id":"@char_01","count":1,"posture":"standing","support":"双脚支撑地面","contact_points":["左脚接触地面","右脚接触地面"],"relative_position":"画面左侧"}]
    }
  ]
}`,
  }
}

/** One plan field, flattened to a single prompt line. */
function planValue(item, key) {
  const value = key === 'dialogue' ? dialogueText(item) : item?.[key]
  return value == null ? '' : String(value).replace(/\s+/g, ' ').trim()
}

/** A plan's `connect_prev` flag, tolerant of JSON booleans and strings. */
function planConnectPrev(item) {
  const value = item?.connect_prev
  return value === true || value === 1 || value === 'true' || value === '1'
}

/** The fixed shot list as the plan block of the planned-shot prompt. */
function planBlock(plan) {
  return plan
    .map((item, index) => {
      const director = [
        item?.shot_id && `镜头ID：${item.shot_id}`,
        item?.timeline_id && `本时点状态优先于资产初态，不得改变身份、日期、季节和周岁：${item.visual_specs?.map(x=>x.zh).join('；')}`,
        item?.event_id && `事件ID：${item.event_id}`,
        item?.beat_id && `节拍ID：${item.beat_id}`,
        item?.spatial_lock && `固定空间与机位：${JSON.stringify(item.spatial_lock)}`,
        item?.start_state && `起幅：${JSON.stringify(item.start_state)}`,
        item?.end_state && `落幅：${JSON.stringify(item.end_state)}`,
        item?.dialogue_speaker && `说话人：${item.dialogue_speaker}`,
        resolveDialogueMode(item) === 'voice_over' && '画外音，不驱动口型',
        item?.planning_instruction && `重排要求：${item.planning_instruction}`,
        item?.scene_id && `场景ID：${item.scene_id}`,
        item?.narrative_purpose && `目的：${item.narrative_purpose}`,
        item?.blocking_summary && `调度：${item.blocking_summary}`,
        item?.shot_size && `景别：${item.shot_size}`,
        item?.shot_size_intent && `景别：${item.shot_size_intent}`,
        item?.angle && `角度：${item.angle}`,
        item?.composition && `构图：${item.composition}`,
        (item?.camera_motion || Object.keys(boardOptics(item)).length) && `摄影设计（保留已有值，补缺项）：${JSON.stringify({...boardOptics(item),camera_motion:item.camera_motion})}`,
        item?.image_description && `画面：${item.image_description}`,
        item?.expression && `表情：${item.expression}`,
        item?.emotion && `情绪：${item.emotion}`,
        item?.language_reason && `镜头理由：${item.language_reason}`,
        item?.script_anchor && `剧本锚点：${item.script_anchor}`,
        item?.prop_counts?.length && `物品数量硬约束（总数与可见数分开）：${JSON.stringify(item.prop_counts)}`,
        item?.beat_type && `节拍类型：${item.beat_type}`,
        item?.source_text && `剧本原文：${item.source_text}`,
        item?.sfx && `音效：${item.sfx}`,
        item?.music && `配乐：${item.music}`,
        item?.voice_profile && `人声：${JSON.stringify(item.voice_profile)}`,
        item?.tone_style && `影调：${item.tone_style}`,
        item?.lighting && `光影：${item.lighting}`,
        item?.transition && `转场：${typeof item.transition === 'string' ? item.transition : JSON.stringify(item.transition)}`,
        item?.ai_mode && `AI方式：${item.ai_mode}`,
        item?.tone && `语气：${item.tone}`,
        item?.editing_transition && `剪辑：${JSON.stringify(item.editing_transition)}`,
        item?.audio_mood && `声音：${JSON.stringify(item.audio_mood)}`,
      ].filter(Boolean).join('；')
      const parsedPlanDuration = parseDurationInteger(item?.duration_sec ?? item?.duration_seconds)
      const planDuration = Number.isFinite(parsedPlanDuration) && parsedPlanDuration > 0
        ? String(parsedPlanDuration)
        : planValue(item, 'duration_sec')
      return `#${index + 1}｜${planValue(item, 'time_range')}｜${planDuration}｜${planValue(item, 'camera')}｜${planValue(item, 'action')}｜${planValue(item, 'dialogue')}｜${planValue(item, 'scene')}｜${planConnectPrev(item) ? 'true' : 'false'}${director ? `｜${director}` : ''}`
    })
    .join('\n')
}

/**
 * Planned-shot prompt: the breakdown already fixed the shot list, so the model
 * only fills shot-level IR fields and refs; vendor prompts are compiler output.
 */
export function buildPlannedShotsPrompt({ rules, meta, learned, assets, plan, crewBrief = '', languageBrief = '', previous }) {
  const axes = resolveAxes(rules, meta)
  const indexes = plan.map((_, index) => index + 1).join('、')
  const evidence = `【全流程生产硬约束】规则引擎会在本阶段检查状态一致性；只根据锁定镜头中间表示编译，不增删事实。\n${Array.isArray(meta.production_findings) && meta.production_findings.length ? `【前置候选】${JSON.stringify(meta.production_findings).slice(0, 4000)}\n` : ""}【任务】下面的镜头清单已经由剧本拆解固定，不要增删镜头、不要改动顺序。你只负责为每一镜补全Shot IR字段与refs；厂商提示词由编译器生成。

【可用资产（refs 只能填这些 id）】
${assetBlock(assets, axes.worldDefaults)}

${shotHandoff(previous)}【固定镜头清单（顺序、数量、运镜、动作、台词、时长均不可更改）】
${planBlock(plan)}

本阶段仅交付Shot IR和资产refs。目标厂商slot仅供后处理编译，不要输出prompts、prompt或厂商成品提示词。
${crewBrief ? `【上游剧组交付（只读，必须遵循；不能改清单字段）】\n${crewBrief}\n` : ''}
${languageBrief ? `【镜头语言调用基线（题材给基线，剧情/情绪做最终选择）】\n${languageBrief}\n` : ''}`
  return {
    system: buildSystem(rules, meta, learned, "executor"),
    evidence,
    prompt: `${evidence}
【写作要求】
1. 必须输出 ${plan.length} 个 shot 对象，index 依次为 ${indexes}，与清单一一对应且顺序一致；不得合并、拆分或新增镜头。
2. camera、action、dialogue、duration_sec、time_range、connect_prev 已由拆解固定，原样保留，不要改写、不要补写；dialogue 即使静音模式也不得清空。只输出 index 对齐、refs、intent 与Shot IR字段，禁止输出 prompts、prompt 或 negative_prompt。
3. refs：参考生视频或多参考必须按绑定顺序写本镜真实资产 id，明确人物身份、场景空间、道具外观各自用途。缺资料标记待补，不虚构素材，不转文生视频。非参考模式无需参考时填 []。
4. 每镜只写一种主导运镜；camera 已固定，禁止改成其他运镜或叠加运镜。
5. 时长以清单的 duration_sec 为准（秒的整数，禁止小数点）；动作 ≤ ${axes.budget.maxActions} 个；台词超过 ${axes.budget.maxChars} 字时标注延长或拆镜建议，不得删改原文。
6. 台词：${axes.audio.zh}。${axes.audio.rule}。对白、独白、旁白都算台词；shots[].dialogue 必须保留清单原文。
7. 动作、起止状态、主体定义和物理接触写进Shot IR结构字段；参考资产写@asset_id，不按厂商改写动作时间轴。
8. 台词时长按语速核算；不够时保留台词原文，并在intent标注建议延长或拆镜；输出tone与speech_rate。
9. 清单已固定camera/action/dialogue/duration_sec；补齐场景、景别、角度、构图、表情、音效、光照、剪辑转场、ai_mode、action_phases与subjects字段。
10. 每镜补emotion与language_reason，不得改清单固定字段。
${shotEvidenceRules}

【输出 JSON 模板（只输出这个对象）】
{
  "shots": [
    {
      "index": 1,
      "camera": "沿用原运镜；原清单未指定时补一个主运镜",
      "intent": "这一镜的叙事目的（≤30 字）",
      "scene_id": "SCENE_001 或场景名",
      "shot_size": "远景/全景/中景/近景/特写",
      "angle": "平视/俯视/仰视/过肩/主观视角",
      "composition": "中心构图/三分法/对称构图/前景遮挡",
      "image_description": "画面主体、环境、人物位置",
      "expression": "人物情绪与面部变化",
      "sfx": "环境音/动作音/特殊音效，没有填空字符串",
      "lighting": "光源方向+明暗+色调",
      "tone_style": "遵守已确认影调；无指定时按场景光源、天气、时间和情绪描述",
      "prev_shot_id": "若承接上一镜尾帧，填上一镜 ID（如 S01），否则留空",
      "start_frame_ref": "仅同场同机位同主体连续接拍且选择单首帧模式时填 @S01_尾帧。反打、换景、插镜、换构图、独立首帧、首尾帧对及参考图模式留空",
      "end_frame_ref": "本镜落幅记录（例如 @S02_尾帧），不自动成为下一镜输入",
      "transition": "切镜/叠化/闪白/动作顺接",
      "ai_mode": "${axes.modalities.join("/")}",
      "emotion": "本镜主导情绪（愤怒/悲伤/恐惧/震惊/暧昧/威严/孤独/紧张/神秘/爽感爆发）",
      "language_reason": "为什么用这个景别/角度/运镜/构图/光影/转场",
      "tone": "平静/压抑/低语/哽咽/冷笑/急促/爆发/独白/旁白",
      "speech_rate": "slow/normal/fast/very_fast",
      "refs": ["char_01"], "character_ids": ["char_01"], "prop_ids": [],
      "start_state": ${frameTemplate},
      "end_state": ${frameTemplate},
      "dialogue_mode": "on_screen|voice_over|none",
      "facial_orientation": "正面|3/4前侧|正侧|侧背|背面",
      ${soundTemplate},
      "dialogue_speaker": "本镜说话人的主体 asset_id；无对白填空字符串",
    "actions":[{"action_id":"A1","actor_id":"@char_01","body_part":"右手","verb":"指向","target_id":"门把","source_position":"身侧","target_position":"胸前","state_before":"手下垂","state_after":"手举起"}],
      ${boardOpticsTemplate},
      "camera_motion":{"primary":"static","relation":"simultaneous","start_framing":"","speed":"","path":"","end_framing":""},
      "action_phases": [{"action_id":"A1","t":"0-3s","actor":"@char_01","moving_parts":["具体身体部位"],"motion":"方向、接触点与动作落点","amplitude":"small/medium/large","speed":"steady/slow/fast","still_parts":["保持不动的部位"],"contact_points":["接触点一","接触点二"],"support":"身体支撑关系","start_posture":"standing","end_posture":"standing"}],
      "subjects": [{"asset_id":"@char_01","count":1,"posture":"standing","support":"双脚支撑地面","contact_points":["左脚接触地面","右脚接触地面"]}]
    }
  ]
}`,
  }
}

/** Single-shot redraw prompt: carries the neighbours' continuity. */
export function buildShotRedrawPrompt({ rules, meta, learned, assets, shot, previous, next, instruction, languageBrief = '' }) {
  const axes = resolveAxes(rules, meta)
  const neighbour = (label, value) => {
    if (!value) return `（无${label}）`
    const start = typeof value.start_state === 'string' ? value.start_state : JSON.stringify(value.start_state || '')
    const end = typeof value.end_state === 'string' ? value.end_state : JSON.stringify(value.end_state || '')
    return `第${value.shot_id}镜｜运镜：${value.camera ?? ''}｜动作：${value.action ?? ''}｜台词：${value.dialogue ?? ''}｜起态：${start}｜止态：${end}`
  }
  return {
    system: buildSystem(rules, meta, learned, "redraw"),
    prompt: `【全流程生产硬约束】只根据锁定资产和前后镜状态修改；不新增剧情事实。\n【任务】局部重绘单个分镜：只重写这一镜，保持与前后镜的衔接。

【资产锁定快照】
${assetBlock(assets, axes.worldDefaults)}

${languageBrief ? `【镜头语言调用基线】\n${languageBrief}\n` : ''}
【上一镜（继承物理状态，换机位重算画面）】
${neighbour('上一镜', previous)}

【下一镜（这一镜的收势必须接得上）】
${neighbour('下一镜', next)}

【当前这一镜（需要重绘）】
第${shot.shot_id}镜｜意图：${shot.intent ?? ''}｜运镜：${shot.camera ?? ''}｜动作：${shot.action ?? ''}｜台词：${shot.dialogue ?? ''}｜时长：${clampDuration(shot.duration_sec, axes.budget)}秒
原镜景别、影调与声音（未要求修改时沿用）：${JSON.stringify({...boardOptics(shot),camera_motion:shot.camera_motion,angle:shot.angle,composition:shot.composition,lighting:shot.lighting,shot_size:shot.shot_size,image_description:shot.image_description,tone_style:shot.tone_style,dialogue_mode:resolveDialogueMode(shot),dialogue_speaker:shot.dialogue_speaker,voice_profile:shot.voice_profile,sfx:shot.sfx,music:shot.music})}
编译器成品提示词只读；本次仅重写Shot IR。

${instruction ? `【用户额外的修改要求】\n${instruction}` : ''}

【要求】
1. 时长保持 ${axes.budget.min}~${axes.budget.max} 秒之间的整数（禁止出现小数点），动作不超过 ${axes.budget.maxActions} 个；视频中可出声台词不超过 ${axes.budget.maxChars} 字，dialogue 字段保留原文。
2. 一镜一运；I2V 不重复参考图静态信息；V2V 不写新运镜。
3. 只输出Shot IR与refs，不输出prompts、prompt或negative_prompt。
4. 继承前镜物理末态，按本镜机位重算画面位置，向后镜传递物理末态。
5. 重绘后必须能通过同一套质检与生产约束审计；缺起止状态或动作阶段不得当作完成。
${shotEvidenceRules}

【输出 JSON 模板（只输出这个对象）】
{
  "shot": {
    "intent": "叙事目的",
    "duration_sec": ${clampDuration(shot.duration_sec, axes.budget)},
    "connect_prev": ${shot.connect_prev ? 'true' : 'false'},
    "refs": ${JSON.stringify(shot.refs ?? [])},
    "camera": "唯一主导运镜",
    "action": "动作序列",
    "dialogue": "台词或空字符串",
    "emotion": "本镜主导情绪",
    "language_reason": "为什么用这个景别/角度/运镜/构图/光影/转场",
    "start_state": ${frameTemplate},
    "end_state": ${frameTemplate},
    "shot_size":"景别及特写主体","angle":"拍摄角度","composition":"构图","lighting":"光源与方向",
    "image_description":"本镜可见画面",
    "tone_style":"沿用锁定视觉影调",
    "dialogue_mode":"on_screen|voice_over|none",
    "sfx":"",
    ${soundTemplate},
      "dialogue_speaker": "本镜说话人的主体 asset_id；无对白填空字符串",
      "actions":[{"action_id":"A1","actor_id":"@char_01","body_part":"右手","verb":"指向","target_id":"门把","source_position":"身侧","target_position":"胸前","state_before":"手下垂","state_after":"手举起"}],
      ${boardOpticsTemplate},
      "camera_motion":{"primary":"static","relation":"simultaneous","start_framing":"","speed":"","path":"","end_framing":""},
      "action_phases": [{"action_id":"A1","t":"0-2s","actor":"@char_01","moving_parts":["具体身体部位"],"motion":"物理动作和落点","amplitude":"small/medium/large","speed":"steady/slow/fast","still_parts":["保持不动的部位"],"contact_points":["接触点一","接触点二"],"support":"身体支撑关系","start_posture":"standing","end_posture":"standing"}],
    "subjects": []
  }
}`,
  }
}

/** The feed-learning prompt: one sample to reusable genes and a skeleton. */
export function buildLearnPrompt({ taxonomy, sample, goldenCount }) {
  return {
    system: `你是提示词逆向工程专家。你只做一件事：把一条爆款提示词拆成可复用的基因与骨架，不评价、不概述、不复述原文。只输出 JSON。`,
    prompt: `【分类】题材：${taxonomy.genres.join('、') || '未指定'}；风格：${taxonomy.style || '未指定'}；厂商：${taxonomy.vendor || '通用'}；模态：${taxonomy.modality || '通用'}
${goldenCount ? `【该分类已有 ${goldenCount} 条投喂，本次除基因外还要给出 5 条黄金法则】` : ''}

【待拆解样本】
${sample}

【拆解要求】
1. genes：6~8 条，每条一句话，必须指出"这一条为什么有效"的可复用写法，例如"用 0.3 秒顿帧强化落点"而不是"动作很有力"。
2. skeleton：一条通用骨架，用 「角色」「动作」「环境」「光影」「运镜」 这样的占位符保留结构，可直接套用到新剧本。
3. tags：3~6 个检索标签。
4. 若样本含英文，基因仍用中文表述，骨架保留原语言。

【输出 JSON（只输出这个对象）】
{
  "genes": ["…", "…"],
  "skeleton": "…",
  "tags": ["…"],
  "golden": ${goldenCount ? '["5 条黄金法则，每条一句话", "…"]' : '[]'}
}`,
  }
}

/** Compress one oversized category into its Top 5 golden rules. */
export function buildGoldenPrompt({ label, genes }) {
  return {
    system: '你是提示词规范归纳器。只输出 JSON。',
    prompt: `把下面同一分类的 ${genes.length} 条投喂基因归纳为 5 条不重复、可执行的黄金法则（每条不超过 40 字，按收益从高到低排序）。

${genes.map((gene, index) => `${index + 1}. ${gene}`).join('\n')}

【输出 JSON】{ "golden": ["…", "…", "…", "…", "…"] }`,
  }
}

function clampDuration(value, budget) {
  const normalized = normalizeShotDuration(value, { min: budget?.min, max: budget?.max })
  return Array.isArray(budget?.allowed_durations) && budget.allowed_durations.length
    ? snapDurationToAllowed(normalized, budget.allowed_durations) || normalized
    : normalized
}

/** `mm:ss` for one absolute second count. */
function stamp(totalSeconds) {
  const ticks = Math.max(0, Math.round(totalSeconds*1000))
  const safe = Math.floor(ticks/1000)
  const minutes = Math.floor(safe / 60)
  const seconds = safe % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}` + (ticks%1000?'.'+String(ticks%1000).padStart(3,'0'):'')
}

/**
 * Normalize the asset stage: stable ids, two anchors per new character, and no
 * duplicated locked asset.
 * @returns {{characters: object[], scenes: object[], props: object[], notices: string[]}}
 */
export function normalizeAssets(payload, existing = {}, options = {}) {
  const notices = []
  const knownByName = new Map()
  for (const item of options?.known?.characters ?? []) {
    const key = String(item?.name ?? '').trim()
    if (key) knownByName.set(key, item)
  }
  const worldDefaults = normalizeWorldDefaults(options?.worldDefaults)
  const locked = new Set([
    ...(existing.characters ?? []).map((item) => item.name),
    ...(existing.scenes ?? []).map((item) => item.name),
    ...(existing.props ?? []).map((item) => item.name),
  ])
  const used = { characters: new Set(), scenes: new Set(), props: new Set() }
  const take = (kind, index) => {
    const prefix = { characters: 'char', scenes: 'scene', props: 'prop' }[kind]
    let counter = index + 1
    let id = `${prefix}_${String(counter).padStart(2, '0')}`
    while (used[kind].has(id)) {
      counter += 1
      id = `${prefix}_${String(counter).padStart(2, '0')}`
    }
    used[kind].add(id)
    return id
  }
  const validateAssetPrompt = (asset, kind) => {
    const errors = []
    const zh = String(asset.prompt || "").trim()
    const en = String(asset.prompt_en || "").trim()
    errors.push(...visualIssues(worldDefaults,zh,en))
    if (!zh || !en) errors.push("中英提示词必须同时提供")
    if (!/\p{Script=Han}/u.test(zh) || !/[a-z]/iu.test(en) || /\p{Script=Han}/u.test(en)) errors.push('中英文提示词语言不匹配')
    if (kind === 'scene') {
      if (!/空镜|无人|无人物|不含人物|没有人|不出现人|空无一人/u.test(zh) || !/\b(empty|unoccupied|deserted|no (?:people|persons|humans|characters)|without (?:people|humans|characters))\b/iu.test(en)) errors.push('场景须明确无人物空镜')
      if (!/左|右|前|后|远|近|中央|中间|侧|沿|纵深|墙|角落/u.test(zh)) errors.push('场景缺空间布局')
      if (!/光|照|灯|阳|阴影/u.test(zh) || !/light|sun|shadow|lamp|glow|illumina/iu.test(en)) errors.push('场景缺光源或照明信息')
    }
    if (kind === 'prop') {
      if (!/木|纸|金属|铝|铁|钢|铜|锡|玻璃|瓷|陶|布|皮|塑|胶|石|棉|丝|麻|竹|藤|釉|玉|材质|制成/u.test(zh)) errors.push('道具缺材质')
      if (!/厘米|毫米|公分|米长|寸|cm|mm|掌|拳|手持|大小|尺寸|长约|宽约|直径|小型|大型/iu.test(zh)) errors.push('道具缺尺寸或比例')
      if (!/单件|单个|一只|一枚|一件|独立|单体|唯一|一个/u.test(zh)) errors.push('道具须为单件')
    }
    if (["scene", "prop"].includes(kind) && !asset.background_mode) errors.push(`${kind}缺 background_mode`)
    if (kind === "prop" && asset.state && asset.state !== "pristine" && !asset.master_image_id) errors.push("非完好状态道具缺 master_image_id")
    if (kind === "prop" && asset.state && asset.state !== "pristine" && !asset.state_delta) errors.push("非完好状态道具缺 state_delta")
    return errors
  }

  const characters = []
  for (const [index, raw] of (Array.isArray(payload?.characters) ? payload.characters : []).entries()) {
    const name = String(raw?.name ?? '').trim()
    if (!name) continue
    const knownChar = knownByName.get(name)
    const profile = resolveCharacterProfile({
      ethnicity: knownChar?.ethnicity || raw?.ethnicity || raw?.race || raw?.species,
      cultural_style: knownChar?.cultural_style || raw?.cultural_style || raw?.culturalStyle || raw?.attire_system,
    }, worldDefaults)
    const anchors = (Array.isArray(raw?.anchors) ? raw.anchors : []).map((a) => String(a).trim()).filter(Boolean)
    const missingAnchors = new Set(anchors).size < 3
    if (missingAnchors) notices.push(`角色「${name}」外观锚点不足 3 个，已标记缺失，不进正式交付`)
    const promptZh = String(raw?.prompt ?? '').trim()
    const promptEn = String(raw?.prompt_en ?? '').trim()
    const englishWordCount = promptEn.split(/\s+/).filter(Boolean).length
    const englishOnly = promptEn.toLowerCase()
    const hasAnatomy = /\b(bones?|cheekbones?|cheeks?|brows?|nose|eyes?|iris|skin|hair|jaw|skull)\b/i.test(englishOnly)
    const hasAttire = /\b(attire|clothing|coat|dress|uniform|garment|robe|suit|outfit|wardrobe|shirt|jacket|sweater|tracksuit|hoodie|vest|cardigan)\b/i.test(englishOnly)
    const hasMaterial = /\b(cotton|leather|wool|silk|linen|denim|metal|nylon|canvas|fabric|woolen)\b/i.test(englishOnly)
    const sheet = assetSheet('character', {...raw,...profile,world_defaults:worldDefaults})
    const promptIssues = validateAssetPrompt({prompt:promptZh, prompt_en:promptEn}, 'character')
    if (missingAnchors) promptIssues.push('缺少三个独立角色锚点')
    const age=/\d+\s*岁|[一二三四五六七八九十百两几多]+岁|年幼|幼童|少年|青年|中年|老人|老年|儿童|女孩|男孩/u
    const group=groupName(name.replace(/(路人|行人|群演)群$/u,'$1')) &&
      /多人|人群|一群|一众|几名|数名|群体|人物组|群像|群众|群$/u.test(name) &&
      /多人|人群|一群|一众|几名|数名|群体|人物组|群像/u.test(name+' '+promptZh) &&
      !/单人|单独一人|一名路人|一位路人/u.test(promptZh) &&
      !age.test(knownChar?.description||'') && !knownChar?.age && !raw.age
    if (!age.test(promptZh) && !group) promptIssues.push('人物缺年龄感')
    if (!/发|眼|眉|鼻|脸|颧|胡|肤|瞳|头/u.test(promptZh) || !/衣|服|袍|裙|衫|背心|外套|夹克|裤|西装|大褂|披风|装束/u.test(promptZh)) promptIssues.push('人物缺面部或服饰特征')
    if (!hasAnatomy) promptIssues.push('prompt_en missing ethnicity/anatomy anchors')
    if (!hasAttire) promptIssues.push('prompt_en missing cultural attire anchor')
    if (!hasMaterial) promptIssues.push('prompt_en missing material term')

    if (promptIssues.length) notices.push(`角色「${name}」资产质量失败：${promptIssues.join('；')}`)
    characters.push({
      id: take('characters', index),
      name,
      is_existing: locked.has(name),
      ethnicity: profile.ethnicity,
      cultural_style: profile.cultural_style,
      anchors,
      missing_anchors: missingAnchors,
      ...(group && !age.test(promptZh)?{age_status:'unspecified_group'}:{}),
      prompt_quality: { valid: promptIssues.length === 0, word_count: englishWordCount, issues: promptIssues, deliverable: false },
      ...sheet.fields,
      prompt: promptIssues.length ? "" : sheet.apply(promptZh),
      prompt_zh_withheld: promptIssues.length ? promptZh : "",
      prompt_en: promptIssues.length ? "" : sheet.apply(promptEn,true),
      status: promptIssues.length ? "rejected" : "draft",
      reference_views: sheet.fields.views,
    })
  }

  const scenes = []
  for (const [index, raw] of (Array.isArray(payload?.scenes) ? payload.scenes : []).entries()) {
    const name = String(raw?.name ?? '').trim()
    if (!name) continue
    const scene = {
      id: take('scenes', index),
      name,
      is_existing: locked.has(name),
      ...Object.fromEntries(['light_source','color_temperature','lighting_contrast','light_quality','shadow_detail','lighting_purpose'].map(k=>[k,String(raw?.[k]??'').trim()])),
      ...(raw?.spatial_topology_locked?.layout?{spatial_topology_locked:{layout:raw.spatial_topology_locked.layout}}:{}),
      lighting_tag: String(raw?.lighting_tag ?? '').trim(),
      prompt: String(raw?.prompt ?? '').trim(),
      prompt_en: String(raw?.prompt_en ?? '').trim(),
      background_mode: String(raw?.background_mode ?? '').trim(),
    }
    const errors = validateAssetPrompt(scene, "scene")
    Object.assign(scene, assetSheet('scene', {...raw,...scene,world_defaults:worldDefaults}).prompts)
    if (errors.length) notices.push(`场景「${name}」资产质量失败：${errors.join('；')}`)
    scenes.push({ ...scene, prompt: errors.length ? "" : scene.prompt, prompt_en: errors.length ? "" : scene.prompt_en, status: errors.length ? "rejected" : "draft", prompt_quality: { valid: errors.length === 0, issues: errors } })
  }

  const props = []
  for (const [index, raw] of (Array.isArray(payload?.props) ? payload.props : []).entries()) {
    const name = String(raw?.name ?? '').trim()
    if (!name) continue
    const prop = {
      id: take('props', index),
      name,
      is_existing: locked.has(name),
      prompt: String(raw?.prompt ?? '').trim(),
      prompt_en: String(raw?.prompt_en ?? '').trim(),
      quantity:raw?.quantity, name_en:raw?.name_en,
      master_image_id: String(raw?.master_image_id ?? '').trim(),
      background_mode: String(raw?.background_mode || ""),
      state_delta: String(raw?.state_delta ?? '').trim(),
      state: String(raw?.state ?? 'pristine').trim(),
    }
    const errors = validateAssetPrompt(prop, "prop")
    Object.assign(prop, assetSheet('prop', {...raw,...prop,world_defaults:worldDefaults}).prompts)
    if (errors.length) notices.push(`道具「${name}」资产质量失败：${errors.join('；')}`)
    props.push({ ...prop, prompt: errors.length ? "" : prop.prompt, prompt_en: errors.length ? "" : prop.prompt_en, status: errors.length ? "rejected" : "draft", prompt_quality: { valid: errors.length === 0, issues: errors } })
  }

  return { characters, scenes, props, notices }
}

/**
 * Normalize the shot stage: sequential ids, cumulative time ranges, a
 * `ref_mapping` built from `refs`, and every prompt passed through the red
 * lines. Only the selected vendor × modality slots survive.
 * @param {object[]} rawShots the model's shots.
 * @param {object} context `{ axes, assets, startAt, shotOffset }`.
 */
import {shotSpecs} from '../visual-lock.mjs'
function pickSourceFields(row = {}) {
  const keys = ['prop_states','prop_counts','quantity_errors','source_shot_ids','source_shot_id','source_time_range','source_artifact_ids','source_version_id','clip_id','clip_index','clip_count','event_ids','beat_ids','scene_block_id','scene_title','scene_name','shot_title','title','name','episode','narrative_purpose','blocking_summary','action_sequence','audio_mood','editing_transition','independent_start','frame_continuity','pipeline_mode','planning_instruction','dialogue_lines','dialogue_voice_id','source_segments','duration_estimated']
  keys.push('required_masks','states','edit_sec','speech_window','source_takes','post_masks','visual_specs','timeline_id','story_date','season','world_defaults','layout_status','scene_reference_sha256','spatial_lock','spatial_topology_locked',...boardOpticsFields)
  return Object.fromEntries(keys.filter(key => row?.[key] != null).map(key => [key, row[key]]))
}

export function normalizeShots(rawShots, { axes, assets, startAt = 0, shotOffset = 0, preserveDuration = false, previous = null }) {
  const notices = []
  const catalog = new Map()
  for (const item of assets?.characters ?? []) catalog.set(item.id, { kind: 'char', item })
  for (const item of assets?.scenes ?? []) catalog.set(item.id, { kind: 'scene', item })
  for (const item of assets?.props ?? []) catalog.set(item.id, { kind: 'prop', item })

  const slots = promptSlots(axes)
  const shots = []
  let cursor = startAt
  let priorEndState = ""
  const counts = (assets?.props || []).map(p=>{
    const prev=previous?.prop_counts?.find(s=>s.name===p.name)
    return prev ? {...p,quantity:prev.end_quantity} : p
  })
  for (const [index, raw] of lockShots(rawShots,counts).map(mapShot).entries()) {
    const plate=catalog.get(raw?.scene_id)?.item
    if(plate?.approval_source==='host_review' && plate.view==='scene'){
      raw.scene_reference_sha256=plate.sha256
      raw.layout_status=plate.layout_status
      raw.spatial_topology_locked=plate.spatial_topology_locked
    }
    const special = raw?.duration_sec === "auto" || raw?.duration_sec === -1
    const rawDuration = special ? raw.duration_sec : parseDurationInteger(raw?.duration_sec)
    const action = String(raw?.action ?? '').trim()
    const rawRefs = [...new Set((Array.isArray(raw?.refs) ? raw.refs : []).map(id => catalog.has(String(id)) ? String(id) : String(id).replace(/^@/, '')))]
    const unknownRefs = rawRefs.filter((id) => !catalog.has(id))
    const refs = rawRefs.filter((id) => catalog.has(id))
    if(!raw.visual_specs?.length) {
      const specs=shotSpecs({...raw,refs},assets)
      if(specs.length) raw.visual_specs=specs
    }
    const dialogue = dialogueText(raw).trim()
    const dialogueMode = resolveDialogueMode(raw)
    const timingInput = {
      dialogue,
      action,
      duration_sec: rawDuration,
      tone: raw?.tone || raw?.voice_profile?.tone || (dialogueMode === 'voice_over' ? '独白' : undefined),
      rate: raw?.speech_rate ?? raw?.voice_profile?.speaking_rate,
      budget: axes.budget,
    }
    let timing = auditShotTiming(timingInput)
    // In generated mode, a shot grows to fit its spoken line; in plan mode the
    // duration is fixed by the breakdown, so we only flag the mismatch.
    let duration = rawDuration
    if (!special && !preserveDuration && rawDuration > 0) {
      const needed = Math.max(rawDuration, Math.ceil(timing.needed_seconds), Math.ceil(computeDialogueMinDuration(raw).min_duration_sec))
      const allowed = axes.budget.allowed_durations
      const snapped = allowed ? allowed.find(n => n >= needed) ?? (rawDuration < axes.budget.max ? allowed.at(-1) : null) : needed <= axes.budget.max ? needed : null
      if (snapped && snapped !== duration) {
        notices.push(`第${shotOffset + index + 1}镜时长 ${duration}s 不在所选厂商允许的时长集合或不足以容纳对白，已延长至 ${snapped}s`)
        duration = snapped
        timing = auditShotTiming({ ...timingInput, duration_sec: duration })
      } else if (!snapped) notices.push(`第${shotOffset + index + 1}镜需至少${needed}s，请拆镜，未截短原时长`)
    }
    const phases = Array.isArray(raw?.action_phases) ? raw.action_phases : []
    const actionPhases = duration === rawDuration ? phases : retimePhases(phases, rawDuration, duration)
    if(raw.spatial_lock?.cuts?.length && Array.isArray(raw.spatial_lock.cuts) && duration!==rawDuration){
      raw.spatial_lock={...raw.spatial_lock,cuts:raw.spatial_lock.cuts.map(v=>{
        const i=phases.findIndex(p=>phaseStart(p?.t)===v?.at)
        return i<0?v:{...v,at:phaseStart(actionPhases[i]?.t)}
      })}
    }
    const actions = Array.isArray(raw?.actions) && raw.actions.length ? raw.actions : action.split(/[；;。\n]+/).map((part) => part.trim()).filter(Boolean)
    const irMissing = []
    if (!slots.length) irMissing.push('没有兼容的厂商与模态')
    if (!special && (!Number.isInteger(rawDuration) || rawDuration<=0)) irMissing.push("duration_sec")
    if (unknownRefs.length) irMissing.push(`invalid_asset_ids:${unknownRefs.join(',')}`)
    if (!action && !dialogue) irMissing.push('action_sequence')
    if (!raw?.start_state) irMissing.push('start_state')
    if (!raw?.end_state) irMissing.push('end_state')
    if (!raw?.beat_id && !raw?.event_id && !raw?.event_ids?.length) irMissing.push('beat_id/event_id')
    if (timelinePolicyForDuration(duration,raw).minPhases && !raw?.action_phases?.length) irMissing.push('action_phases')
    if (!Array.isArray(raw?.subjects) || !raw.subjects.length) irMissing.push('subjects')
    const subjects = Array.isArray(raw?.subjects) ? raw.subjects : []
    if (subjects.some((subject) => !Number.isInteger(subject?.count) || subject.count < 1)) irMissing.push('subjects[].count')
    const actionLimit = Math.min(axes.budget.maxActions,durationActionLimit(Math.min(raw?.edit_sec??duration,duration)))
    const coreActions=countActions({action,actions})
    if (coreActions > actionLimit) {
      irMissing.push(`actions>${actionLimit}`)
      notices.push(`第${shotOffset + index + 1}镜写了 ${coreActions} 个动作，当前时长档最多 ${actionLimit} 个；须拆镜`)
    }
    const shotId = shotOffset + index + 1
    if (timing.over_budget) {
      notices.push(`第${shotId}镜台词约需 ${timing.needed_seconds}s，超过 ${axes.budget.zh} 上限；建议拆镜或延长档位，保留原句`)
    } else if (timing.warning) {
      notices.push(`第${shotId}镜台词约需 ${timing.needed_seconds}s，当前 ${duration}s 可能不够；建议延长或拆镜`)
    }
    if (unknownRefs.length) notices.push(`第${shotOffset + index + 1}镜引用未知资产ID：${unknownRefs.join('、')}`)
    const refMapping = {}
    refs.forEach((id, position) => {
      const entry = catalog.get(id)
      const label = entry.kind === 'char' ? '人物' : entry.kind === 'scene' ? '场景' : '道具'
      refMapping[`图${position + 1}`] = {
        assetId: id,
        kind: entry.kind,
        name: entry.item.name,
        label: `图${position + 1} = ${entry.item.name}（${label}）`,
      }
    })
    const requestedImages = Array.isArray(raw?.reference_images)
      ? raw.reference_images.map((item) => ({ ...item }))
      : Array.isArray(raw?.reference_assets)
        ? raw.reference_assets.map((item) => ({ ...item }))
        : refs.map((assetId) => {
          const entry = catalog.get(assetId)
          if (!entry) return { asset_id: assetId, asset_type: "reference_image" }
          const item = entry.item
          const role = deriveReferenceRole(item, entry.kind)
          const file = item.reference_file || item.image_path || item.file || item.path || item.url || ""
          return {
            ...item,
            asset_id: assetId,
            role,
            asset_type: item.asset_type || "reference_image",
            ...(file ? { file } : {}),
          }
        })

    // A model may name an asset, but cannot certify its bytes or its review.
    const referenceImages=requestedImages.map(ref=>{
      const id=String(ref.asset_id || ref.id || "").replace(/^@/,"")
      const entry=catalog.get(id) || catalog.get("@"+id)
      const item=entry?.item
      if (item?.approval_source==="host_review" && item.status==="approved") return {...item,asset_id:item.id}
      return {asset_id:id,name:item?.name,asset_type:ref.asset_type || "reference_image",view:ref.view,
        role:deriveReferenceRole(ref,entry?.kind),status:"draft",reference_views:ref.reference_views,layout_panels:ref.layout_panels}
    })
    const media = key => (Array.isArray(raw?.[key]) ? raw[key] : []).map(r=>{
      const id=String(r?.asset_id || r?.id || "")
      return assets?.uploads?.find(a=>a.asset_id===id && a.status==="approved" && a.approval_source==="host_review") || {asset_id:id,status:"draft"}
    })
    const prompts = {}
    const irFailure = irMissing.length ? { status: 'failed', errors: [`Shot IR缺失字段：${irMissing.join('、')}`], retry_required: true, remedies: ['重生成Shot IR'] } : null
    if (irFailure) notices.push(`第${shotOffset + index + 1}镜被阻断：${irFailure.errors[0]}`)
    const negativesByVendor = {}
    const compiledByModality = {}
    const compilationReports = []
    const stableShotId = String(raw?.shot_id ?? raw?.id ?? '').trim() || `SHOT_${String(shotOffset + index + 1).padStart(4, '0')}`
    const shotWorld=raw.story_date && raw.world_defaults?raw.world_defaults:axes.worldDefaults
    const frameOptions = { world_defaults:shotWorld, assets, imageModel: axes.image_model, aspect: axes.aspect.id, toneStyle: axes.tone_style }
    const editDuration=Number.isFinite(raw?.edit_sec) && raw.edit_sec>0 ? raw.edit_sec : duration
    const frameSource = { ...raw, shot_id: stableShotId, duration_sec: duration, action, action_phases: actionPhases, dialogue, refs }
    const boundaryFrames = {
      start: compileBoundaryFrame(frameSource, 'start', frameOptions),
      end: compileBoundaryFrame(frameSource, 'end', frameOptions),
    }
    const speaker = raw?.dialogue_speaker || raw?.dialogue?.speaker || raw?.speaker || voiceOverPrefix(dialogue)
    const requestedMode = axes.requestedAudioMode || (axes.audio === AUDIO_MODES.silent_for_dubbing ? 'silent_for_dubbing' : undefined)
    const audioByVendor = Object.fromEntries(slots.map(({vendor}) => [vendor.id, clipAudioMode(raw,vendor,requestedMode,Boolean(dialogue))]))
    for (const slot of slots) {
      const compiled = compileShotPrompt({
        ...raw,world_defaults:shotWorld,first_frame_image:undefined,last_frame_image:undefined,source_video:undefined,input_video:undefined,
        start_frame_prompt: boundaryFrames.start, end_frame_prompt: boundaryFrames.end,
        action_phases: actionPhases, dialogue_speaker: speaker, dialogue_mode: dialogueMode,
        reference_videos:media("reference_videos"),reference_audios:media("reference_audios"),reference_assets:[],
        shot_id: stableShotId,
        duration_sec: duration,
        action,
        actions,
        dialogue,
        refs,
        reference_images: referenceImages,
        character_ids: raw?.character_ids || refs.filter((id) => catalog.get(id)?.kind === 'char'),
        prop_ids: raw?.prop_ids || refs.filter((id) => catalog.get(id)?.kind === 'prop'),
        prompts: Object.fromEntries([[slot.modality, { [slot.vendor.id]: prompts[slot.modality]?.[slot.vendor.id] || '' }]]),
        negative_prompt: raw?.negative_prompt || raw?.negatives_by_vendor?.[slot.vendor.id] || "",
      }, {
        vendor: slot.vendor.id, assets,
        modality: slot.modality,
        audioMode: audioByVendor[slot.vendor.id],
        deliveryKind: axes.deliveryKind ?? 'prompt_text',
        prevShot: shots.at(-1) || previous, toneStyle: axes.tone_style,
        aspect: axes.aspect.id,
      })
      if (irFailure) Object.assign(compiled,{status:"failed",compile_success:false,preflight_success:false,compiled_prompt:"",prompt:"",request:{},compiled_parameters:{},errors:[...compiled.errors,...irFailure.errors]})
      if (compiled.negative_prompt) negativesByVendor[slot.vendor.id]=compiled.negative_prompt
      if (!compiledByModality[slot.modality]) compiledByModality[slot.modality] = {}
      compiledByModality[slot.modality][slot.vendor.id] = compiled
      if (compiled.status === "success" && compiled.compiled_prompt) {
        if (!prompts[slot.modality]) prompts[slot.modality] = {}
        prompts[slot.modality][slot.vendor.id] = compiled.compiled_prompt
      }
      compilationReports.push(compiled)
    }
    if (irFailure) compilationReports.push(irFailure)
    const compilationFailures = compilationReports.filter((item) => item.status !== 'success')
    if (compilationFailures.length) notices.push(...compilationFailures.flatMap((item) => item.errors || []).map((message) => `提示词编译失败：${message}`))
    const transitionRaw = raw?.transition ?? raw?.editing_transition
    const transition = typeof transitionRaw === 'string'
      ? transitionRaw.trim()
      : transitionRaw && typeof transitionRaw === 'object'
        ? [transitionRaw.in_cut, transitionRaw.out_cut].filter(Boolean).join(' → ')
        : ''

    const shot = {
      ...pickSourceFields(raw), world_defaults:shotWorld, aspect_ratio: axes.aspect.id,
      shot_id: stableShotId,
      character_ids: raw?.character_ids || refs.filter(id => catalog.get(id)?.kind === "char"),
      prop_ids: raw?.prop_ids || refs.filter(id => catalog.get(id)?.kind === "prop"),
      camera_motion:raw?.camera_motion, voice_profile:raw?.voice_profile, voice_over:dialogueMode === 'voice_over', native_audio:Boolean(dialogue && Object.values(audioByVendor).includes('native_sync')),
      music:raw?.music, post_masks:raw?.post_masks, text_in_frame:raw?.text_in_frame, text_delivery:raw?.text_delivery,
      handoff: raw?.handoff, global_env_lock: raw?.global_env_lock, action_complexity: raw?.action_complexity,
      reference_videos:media("reference_videos"),reference_audios:media("reference_audios"),
      shot_id_order: shotId,
      shot_id_stable: stableShotId,
      scene_id: String(raw?.scene_id ?? raw?.scene ?? '').trim(),
      event_id: String(raw?.event_id || raw?.event_ids?.[0] || '').trim(),
      source_artifact_ids: Array.isArray(raw?.source_artifact_ids) ? raw.source_artifact_ids.map(String) : [],
      time_range: special ? "" : `${stamp(cursor)} - ${stamp(cursor + editDuration)}`,
      duration_sec: duration,
      ...(raw?.edit_sec!=null?{edit_sec:raw.edit_sec,edit_start_sec:cursor,edit_end_sec:Math.round((cursor+editDuration)*1000)/1000}:{}),
      ...(raw?.source_takes!==undefined?{source_takes:raw.source_takes}:{}),
      ...(raw?.speech_window!==undefined?{speech_window:raw.speech_window}:{}),
      connect_prev: Boolean(raw?.connect_prev),
      ref_mapping: refMapping,
      refs,
      reference_images: referenceImages,
      shot_size: String(raw?.shot_size ?? raw?.shot_size_intent ?? '').trim(),
      angle: String(raw?.angle ?? raw?.camera_angle ?? '').trim(),
      camera: String(raw?.camera ?? raw?.camera_movement ?? '').trim(),
      composition: String(raw?.composition ?? '').trim(),
      image_description: String(raw?.image_description ?? '').trim(),
      action,
      actions,
      beat_id: String(raw?.beat_id ?? '').trim(),
      expression: String(raw?.expression ?? '').trim(),
      emotion: String(raw?.emotion ?? '').trim(),
      language_reason: String(raw?.language_reason ?? '').trim(),
      source_text: String(raw?.script_anchor ?? raw?.source_text ?? raw?.source_quote ?? raw?.script_quote ?? '').trim(),
      script_anchor: String(raw?.script_anchor ?? raw?.source_text ?? raw?.source_quote ?? raw?.script_quote ?? '').trim(),
      beat_type: /视觉补镜|visual[_\s-]?fill/i.test(String(raw?.beat_type ?? '')) ? '视觉补镜' : '剧本节拍',
      // Keep the dialogue/monologue on every shot even in silent mode: the
      // field is the dubbing script, not a spoken line in the generated video.
      dialogue,
      dialogue_mode: dialogueMode,
      facial_orientation: String(raw?.facial_orientation ?? raw?.face_orientation ?? '').trim(),
      dialogue_speaker: String(speaker).trim(),
      global_style: String(raw?.global_style ?? raw?.style_prefix ?? '').trim(),
      sfx: String(raw?.sfx ?? raw?.audio_mood?.ambient ?? '').trim(),
      lighting: String(raw?.lighting ?? raw?.light ?? '').trim(),
      tone_style: String(axes.worldDefaults?.tone_style || raw?.tone_style || raw?.visual_tone_style || raw?.['影调风格'] || axes.tone_style || '').trim(),
      prev_shot_id: String(raw?.prev_shot_id ?? raw?.continue_from_shot ?? '').trim(),
      start_frame_ref: String(raw?.start_frame_ref ?? '').trim(),
      end_frame_ref: String(raw?.end_frame_ref ?? '').trim(),
      transition,
      ai_mode: axes.modalities?.length===1 ? axes.modalities[0] : normalizeModality(raw?.ai_mode ?? raw?.pipeline_mode) || String(raw?.ai_mode ?? raw?.pipeline_mode ?? (axes.modalities || []).join('/')).trim(),
      audio_mode: Object.values(audioByVendor).includes('native_sync') ? 'native_sync' : 'silent_for_dubbing',
      audio_by_vendor: audioByVendor,
      speech_seconds: timing.timing.total_seconds,
      speech_rate: timing.timing.rate,
      action_phases: actionPhases,
      subjects: Array.isArray(raw?.subjects) ? raw.subjects : [],
      speech_tone: timing.timing.tone,
      timing_needed_sec: timing.needed_seconds,
      timing_warning: timing.warning || timing.over_budget,
      intent: String(raw?.intent ?? '').trim(),
      prompts,
      compiled_prompts: compiledByModality,
      boundary_frames: boundaryFrames,
      start_frame_prompt: boundaryFrames.start,
      end_frame_prompt: boundaryFrames.end,
      compilation_reports: compilationReports,
      generation_status: compilationFailures.length ? 'blocked' : 'draft',
      ir_status: irFailure ? 'blocked' : 'valid',
      ir_missing_fields: irMissing,
      retry_plan: compilationFailures.map((item) => ({ shot_id: item.shot_id, vendor: item.vendor_id, modality: item.modality, status: 'PENDING', remedies: item.remedies, errors: item.errors })),
      negatives_by_vendor: negativesByVendor,
      start_state: raw?.start_state || "",
      end_state: raw?.end_state || '',
      versions: Array.isArray(raw?.versions) ? raw.versions : [],
    }
    const fields = checkShotFields(shot)
    shot.field_check = fields.field_check
    shot.missing_fields = fields.missing_fields
    if (fields.missing_fields.length > 0) {
      shot.generation_status = 'blocked'
      notices.push(`第${shotId}镜缺少分镜字段：${fields.missing_fields.join('、')}`)
    }
    shots.push(shot)
    priorEndState = shot.end_state || priorEndState
    if (!special && Number.isFinite(duration)) cursor = Math.round((cursor + editDuration)*1000)/1000
    const rawNum = typeof raw?.duration_sec === 'number'
      ? raw.duration_sec
      : Number(String(raw?.duration_sec ?? '').trim().replace(/(秒|sec|seconds|s)$/i, '').trim())
    if (Number.isFinite(rawNum) && rawNum !== duration) {
      notices.push(
        Number.isInteger(rawNum)
          ? `第${shotId}镜时长已校正到 ${axes.budget.min}~${axes.budget.max} 秒区间`
          : `第${shotId}镜时长已约束为整数秒（${duration}s）`
      )
    } else if (!Number.isFinite(rawNum)) {
      notices.push(`第${shotId}镜时长已校正到 ${axes.budget.min}~${axes.budget.max} 秒区间`)
    }
  }
  return { shots, endAt: cursor, notices: [...new Set(notices)] }
}

/**
 * Normalize a planned-shot payload against the fixed shot list.
 *
 * Every plan item yields exactly one shot, in plan order. The model's entry is
 * matched by its 1-based `index`, then by `shot_id`/`id`, then by array
 * position; its refs, prompts, negative prompt and intent fill the plan's fixed
 * timing, camera, action and dialogue. A plan item without a model entry keeps
 * empty prompts and produces a notice.
 * @param {object[]|{shots?: object[]}} payloadShots the model's planned shots.
 * @param {object} context `{ axes, assets, plan, startAt, shotOffset }`.
 */
export function normalizePlannedShots(payloadShots, { axes, assets, plan, startAt = 0, shotOffset = 0, previous = null }) {
  const planItems = Array.isArray(plan) ? plan : []
  const modelShots = Array.isArray(payloadShots)
    ? payloadShots
    : Array.isArray(payloadShots?.shots)
      ? payloadShots.shots
      : []

  const byIndex = new Map()
  const byId = new Map()
  for (const modelShot of modelShots) {
    const index = Number(modelShot?.index)
    if (Number.isFinite(index) && !byIndex.has(index)) byIndex.set(index, modelShot)
    for (const key of [modelShot?.shot_id, modelShot?.id]) {
      if (key === undefined || key === null || key === '') continue
      const id = String(key)
      if (!byId.has(id)) byId.set(id, modelShot)
    }
  }

  const used = new Set()
  const claim = (candidate) => {
    if (!candidate || used.has(candidate)) return null
    used.add(candidate)
    return candidate
  }
  const missing = []
  const rawShots = planItems.map((item, position) => {
    let modelShot = claim(byId.get(String(item?.shot_id ?? item?.id ?? '')))
    if (!modelShot) {
      modelShot = claim(byIndex.get(position + 1))
    }
    if (!modelShot && modelShots[position]?.index == null && modelShots.length === planItems.length) modelShot = claim(modelShots[position])
    if (!modelShot) missing.push(shotOffset + position + 1)
    return {
      ...pickSourceFields(modelShot), ...pickSourceFields(item),
      shot_id: item?.shot_id ?? item?.id ?? modelShot?.shot_id,
      event_id: item?.event_id || item?.event_ids?.[0] || modelShot?.event_id,
      script_anchor: item?.script_anchor || item?.source_text || item?.source_quote || modelShot?.script_anchor || modelShot?.source_text,
      beat_type: item?.beat_type || modelShot?.beat_type,
      character_ids: item?.character_ids ?? modelShot?.character_ids,
      prop_ids: item?.prop_ids ?? modelShot?.prop_ids,
      global_env_lock: item?.global_env_lock ?? modelShot?.global_env_lock,
      audio_mode: item?.audio_mode,
      audio_by_vendor: item?.audio_by_vendor, selected_vendor_profile: item?.selected_vendor_profile || item?.vendor_id,
      duration_sec: item?.duration_sec ?? item?.duration_seconds,
      connect_prev: planConnectPrev(item),
      scene_id: item?.scene_id || item?.scene || modelShot?.scene_id || modelShot?.scene,
      shot_size: item?.shot_size || item?.shot_size_intent || modelShot?.shot_size,
      angle: item?.angle || item?.camera_angle || modelShot?.angle,
      camera: item?.camera || modelShot?.camera || modelShot?.camera_movement,
      composition: item?.composition || modelShot?.composition,
      image_description: item?.image_description || modelShot?.image_description,
      action: item?.action || modelShot?.action || modelShot?.action_phases?.map(p=>p.motion).filter(Boolean).join('；'),
      beat_id: item?.beat_id ?? modelShot?.beat_id,
      expression: modelShot?.expression ?? item?.expression,
      emotion: modelShot?.emotion ?? item?.emotion,
      language_reason: modelShot?.language_reason ?? item?.language_reason,
      dialogue: item?.dialogue,
      dialogue_mode: resolveDialogueMode(item) || modelShot?.dialogue_mode || '',
      facial_orientation: item?.facial_orientation ?? modelShot?.facial_orientation ?? '',
      dialogue_speaker: item?.dialogue_speaker || item?.dialogue?.speaker || modelShot?.dialogue_speaker || modelShot?.speaker || '',
      sfx: item?.sfx || modelShot?.sfx,
      music: item?.music ?? modelShot?.music,
      lighting: item?.lighting || modelShot?.lighting,
      tone_style: item?.tone_style || modelShot?.tone_style || '',
      prev_shot_id: item?.prev_shot_id ?? modelShot?.prev_shot_id ?? '',
      start_frame_ref: item?.start_frame_ref ?? modelShot?.start_frame_ref ?? '',
      end_frame_ref: item?.end_frame_ref ?? modelShot?.end_frame_ref ?? '',
      transition: modelShot?.transition ?? item?.transition ?? item?.editing_transition,
      ai_mode: item?.ai_mode || modelShot?.ai_mode,
      tone: item?.tone ?? item?.voice_profile?.tone ?? modelShot?.tone,
      speech_rate: item?.speech_rate ?? item?.voice_profile?.speaking_rate ?? (item?.story_date ? undefined : modelShot?.speech_rate),
      refs: [...new Set([...(item?.refs || []), ...(modelShot?.refs || [])])],
      prompts: {},
      negative_prompt: '',
      intent: modelShot?.intent ?? '',
      start_state: item?.start_state ?? modelShot?.start_state ?? (item?.independent_start?undefined:planItems[position - 1]?.end_state),
      end_state: item?.end_state ?? modelShot?.end_state,
      actions: item?.actions?.length ? item.actions : modelShot?.actions,
      camera_motion:item?.camera_motion ? {...modelShot?.camera_motion,...item.camera_motion} : modelShot?.camera_motion,
      native_audio:item?.native_audio ?? modelShot?.native_audio,
      voice_profile:item?.voice_profile && modelShot?.voice_profile
        ? {...modelShot.voice_profile,...item.voice_profile} : item?.voice_profile || modelShot?.voice_profile,
      voice_over:item?.voice_over || modelShot?.voice_over,
      reference_images:item?.reference_images || modelShot?.reference_images,
      reference_audios:item?.reference_audios || modelShot?.reference_audios,
      reference_videos:item?.reference_videos || modelShot?.reference_videos,
      handoff: item?.handoff || modelShot?.handoff,
      action_phases: item?.action_phases?.length ? item.action_phases : modelShot?.action_phases ?? [],
      subjects: item?.subjects?.length ? item.subjects : modelShot?.subjects ?? [],
    }
  })

  const normalized = normalizeShots(rawShots, { axes, assets, startAt, shotOffset, preserveDuration: true, previous })
  const notices = [
    ...missing.map((shotId) => `第${shotId}镜没有返回提示词`),
    ...normalized.notices,
  ]
  return { shots: normalized.shots, endAt: normalized.endAt, notices: [...new Set(notices)] }
}

/** One redrawn shot, normalized against the whole shot list it belongs to. */
export function normalizeSingleShot(payload, { axes, assets, previous, next, shot: original }) {
  const raw = payload?.shot ?? payload
  if (!raw || typeof raw !== 'object') throw new Error('模型没有返回可用的分镜')
  const merged = { ...original, ...raw, shot_id: original?.shot_id ?? original?.id ?? raw.shot_id ?? raw.id }
  for (const key of ['event_id','event_ids','beat_id','beat_type','script_anchor','source_text','source_shot_ids','dialogue','dialogue_speaker','duration_sec','edit_sec','source_takes','speech_window','states','required_masks']) {
    if (original?.[key] != null) merged[key] = original[key]
  }
  const { shots } = normalizeShots([merged], {
    axes,
    assets,
    preserveDuration: original?.duration_sec != null,
    previous,
    startAt: original?.edit_start_sec ?? decodeStamp(original?.time_range?.split('-')[0] ?? previous?.time_range?.split('-').pop()) ?? 0,
    shotOffset: 0,
  })
  const shot = shots[0]
  if (!shot) throw new Error('模型没有返回可用的分镜')
  if (original?.time_range) return { ...shot, time_range: original.time_range }
  if (shot.shot_id != null && previous?.time_range) {
    const start = decodeStamp(String(previous.time_range).split('-').pop()) ?? 0
    shot.time_range = `${stamp(start)} - ${stamp(start + (shot.edit_sec??shot.duration_sec))}`
  }
  if (next?.time_range) {
    const end = decodeStamp(String(next.time_range).split('-')[0]) ?? 0
    if (end > 0) {
      const start=Math.max(0,end-(shot.edit_sec??shot.duration_sec))
      shot.time_range=stamp(start)+' - '+stamp(end)
      if(shot.edit_sec!=null)Object.assign(shot,{edit_start_sec:start,edit_end_sec:end})
    }
  }
  return shot
}

/** `mm:ss` (or `hh:mm:ss`) to seconds. */
function decodeStamp(value) {
  const parts = String(value ?? '').trim().split(':').map((part) => Number(part))
  if (parts.length === 0 || parts.some((part) => !Number.isFinite(part))) return undefined
  return parts.reduce((total, part) => total * 60 + part, 0)
}

/**
 * Split a long script into scene slices.
 *
 * Recognizes the header styles screenwriters type: `第N场`, `【场景】`, `INT.`,
 * `场景三`, and a bare numbered line. A script with no header is chunked on
 * paragraph boundaries at roughly `target` characters so each model call stays
 * small and lossless.
 * @param {string} script the whole script.
 * @param {number} target preferred characters per slice.
 * @returns {{title: string, text: string}[]}
 */
export function splitScenes(script, target = 1600) {
  const text = String(script ?? '').replace(/\r\n/g, '\n').trim()
  if (!text) return []
  const header = /^\s*(?:#{1,6}\s*)?(?:第\s*[0-9一二三四五六七八九十百零]+\s*[场幕集]|[【\[]\s*(?:场景|场次|SCENE)\s*[0-9一二三四五六七八九十]*\s*[】\]]|(?:INT|EXT)\.|场景\s*[0-9一二三四五六七八九十]+)/i
  const lines = text.split('\n')
  const hasHeaders = lines.some((line) => header.test(line))

  const slices = []
  if (hasHeaders) {
    let title = '开场'
    let buffer = []
    const flush = () => {
      const body = buffer.join('\n').trim()
      if (body) slices.push({ title, text: body })
      buffer = []
    }
    for (const line of lines) {
      if (header.test(line)) {
        if(title!=='开场' || !/^\s*#/u.test(line))flush()
        title = line.trim().replace(/^#{1,6}\s*|^[【\[]|[】\]]$/g, '').slice(0, 40) || '未命名场次'
        buffer.push(line)
      } else {
        buffer.push(line)
      }
    }
    flush()
  } else {
    let buffer = []
    let size = 0
    let index = 0
    for (const paragraph of text.split(/\n{2,}/)) {
      const piece = paragraph.trim()
      if (!piece) continue
      if (size > 0 && size + piece.length > target) {
        index += 1
        slices.push({ title: `第 ${index} 段`, text: buffer.join('\n\n') })
        buffer = []
        size = 0
      }
      buffer.push(piece)
      size += piece.length
    }
    if (buffer.length > 0) {
      index += 1
      slices.push({ title: `第 ${index} 段`, text: buffer.join('\n\n') })
    }
  }

  // A single oversized slice is split again so one call never carries a novel.
  const bounded = []
  for (const slice of slices) {
    if (slice.text.length <= target * 2) {
      bounded.push(slice)
      continue
    }
    const paragraphs = slice.text.split(/\n{2,}/)
    let buffer = []
    let size = 0
    let part = 1
    for (const paragraph of paragraphs) {
      if (size > 0 && size + paragraph.length > target) {
        bounded.push({ title: `${slice.title} · ${part}`, text: buffer.join('\n\n') })
        part += 1
        buffer = []
        size = 0
      }
      buffer.push(paragraph)
      size += paragraph.length
    }
    if (buffer.length > 0) bounded.push({ title: `${slice.title} · ${part}`, text: buffer.join('\n\n') })
  }
  return bounded.length > 0 ? bounded : [{ title: '全文', text }]
}
