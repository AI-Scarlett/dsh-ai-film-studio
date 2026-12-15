#!/usr/bin/env node
/**
 * Generate one comparison shot per vendor profile (the readable 投喂正文 for
 * each dialect). Facts are the same shot IR; duration, language, template,
 * time axis and reference syntax follow the vendor dialect.
 */
import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { validShotIR } from '../dsh-plugin/test/fixtures/shot-ir.mjs'
import { compileShotPrompt } from '../dsh-plugin/src/storyboard/video-prompt-compiler.mjs'
import { vendorCapabilities } from '../dsh-plugin/src/storyboard/vendor-capabilities.mjs'
import { promptDialectFor } from '../dsh-plugin/src/storyboard/prompt-dialect.mjs'
import { buildStructuredPromptPack } from '../dsh-plugin/src/exporters/prompt-pack-markdown.mjs'

const assets = {
  characters: [
    { id: 'C1', name: '小满', prompt: '7岁中国小女孩，高马尾，蓝白校服，浅粉色书包', prompt_en: '7-year-old Chinese girl, high ponytail, blue-and-white school tracksuit, light pink backpack' },
    { id: 'C2', name: '刀哥', prompt: '40岁中国壮汉，板寸，黑背心，粗金链', prompt_en: '40-year-old Chinese tough man, buzz cut, black tank top, thick gold chain' },
  ],
  scenes: [{ id: 'SCENE_01', name: '老旧巷口', prompt: '中国老旧社区巷口，黄昏，斑驳树影', prompt_en: 'old Chinese residential alley at dusk, dappled tree shadows' }],
  props: [{ id: 'PROP_01', name: '粉色小猪存钱罐', prompt: '粉色陶瓷小猪存钱罐', prompt_en: 'pink ceramic piggy bank' }],
}
const referenceImages = [
  { asset_id: 'C1', role: 'identity_face', status: 'approved', name: '小满', view: 'front', asset_type: 'reference_image', file: 'x.png' },
  { asset_id: 'C2', role: 'identity_face', status: 'approved', name: '刀哥', view: 'front', asset_type: 'reference_image', file: 'x.png' },
  { asset_id: 'SCENE_01', role: 'scene', status: 'approved', name: '老旧巷口', asset_type: 'reference_image', file: 'x.png' },
  { asset_id: 'PROP_01', role: 'prop', status: 'approved', name: '粉色小猪存钱罐', asset_type: 'reference_image', file: 'x.png' },
]
function makeShot(duration, mode) {
  const half = Math.floor(duration / 2)
  const phase = (t, motion, still) => ({
    t, actor: 'C1', action_id: 'A1', moving_parts: ['双手', '嘴唇'], motion, amplitude: 'small', speed: 'steady',
    still_parts: still, contact_points: ['左脚接触地面', '右脚接触地面', '双手握存钱罐'], start_posture: 'standing', end_posture: 'standing', support: '双脚支撑地面',
  })
  return validShotIR({
    shot_id: 'S01', scene_id: 'SCENE_01', duration_sec: duration, shot_size: '近景', angle: '平视', camera: '缓慢推近',
    camera_motion: { primary: 'push', relation: 'simultaneous' },
    composition: '小满在画面左前景，刀哥在右侧，巷口纵深',
    image_description: '黄昏老旧巷口，小满双手举着粉色小猪存钱罐递到刀哥胸前，仰头恳求；刀哥低头看着存钱罐，神情由冷硬转为错愕',
    action: '小满把存钱罐递到刀哥胸前，刀哥低头看存钱罐',
    actions: [{ action_id: 'A1', actor_id: 'C1', body_part: '双手', verb: '递到', target_id: 'C2', source_position: '胸前', target_position: '刀哥胸前', state_before: '存钱罐抱在怀里', state_after: '存钱罐递到刀哥胸前' }],
    action_phases: [phase(`0-${half}s`, '小满向前一步，双手举起小猪存钱罐递向刀哥', ['头部以外身体']), phase(`${half}-${duration}s`, '小满继续举着存钱罐仰头开口，刀哥低头看向存钱罐', ['双肩'])],
    subjects: [
      { id: 'C1', asset_id: 'C1', name: '小满', count: 1, posture: 'standing', support: '双脚支撑地面', contact_points: ['左脚接触地面', '右脚接触地面'], relative_position: '画面左侧前景' },
      { id: 'C2', asset_id: 'C2', name: '刀哥', count: 1, posture: 'standing', support: '双脚支撑地面', contact_points: ['左脚接触地面', '右脚接触地面'], relative_position: '画面右侧' },
    ],
    start_state: { position_facing: '画面左侧，面向刀哥', posture: 'standing', held_props: ['PROP_01'], characters: { C1: { position_facing: '画面左侧，面向刀哥', posture: 'standing', held_props: ['PROP_01'] }, C2: { position_facing: '画面右侧，面向小满', posture: 'standing', held_props: [] } }, props: { PROP_01: { holder: 'C1', position: '怀中' } } },
    end_state: { position_facing: '画面左侧，面向刀哥', posture: 'standing', held_props: ['PROP_01'], characters: { C1: { position_facing: '画面左侧，面向刀哥', posture: 'standing', held_props: ['PROP_01'] }, C2: { position_facing: '画面右侧，面向小满', posture: 'standing', held_props: [] } }, props: { PROP_01: { holder: 'C1', position: '刀哥胸前' } } },
    expression: '小满眼含期待；刀哥神情由冷硬转为错愕',
    lighting: '黄昏暖金色侧逆光，斑驳树影',
    dialogue: '小满：大哥，多少钱？',
    dialogue_mode: 'on_screen', facial_orientation: '3/4前侧', dialogue_speaker: '小满',
    voice_profile: { timbre: '清脆童声，带一点怯意', speaking_rate: 'slow' },
    tone_style: '中国现实主义电影质感，自然真实光影，浅景深，35mm胶片颗粒，真实皮肤纹理与汗珠细节，无过度磨皮，无网红滤镜，电影宽银幕16:9，8K超高清',
    ai_mode: mode, refs: ['C1', 'C2', 'SCENE_01', 'PROP_01'], character_ids: ['C1', 'C2'], prop_ids: ['PROP_01'],
    reference_images: referenceImages,
    ...(mode === 'i2v' ? { first_frame_image: 'first.png' } : {}),
    ...(mode === 'start_end' ? { first_frame_image: 'first.png', last_frame_image: 'last.png' } : {}),
  })
}

const plan = {
  'happywan@replicate': { mode: 't2v', duration: 5 },
  'wan27@aliyun-bailian': { mode: 't2v', duration: 5 },
  'minimax-h3@api': { mode: 'ref_video', duration: 5 },
  'seedance20@vercel-gateway': { mode: 't2v', duration: 5 },
  'kling30@fal': { mode: 't2v', duration: 5 },
  'veo31@gateway': { mode: 't2v', duration: 6 },
  'sora2@openai': { mode: 't2v', duration: 8 },
  'runway45@magnific': { mode: 't2v', duration: 5 },
  'luma-ray32@agents': { mode: 't2v', duration: 10 },
  'pika22-t2v@scenario': { mode: 't2v', duration: 10 },
  'pika22-i2v@scenario': { mode: 'i2v', duration: 10 },
  'pika22-scenes@scenario': { mode: 'multi_ref', duration: 10 },
  'pika22-frames@scenario': { mode: 'multi_shot', duration: 10 },
  'pixverse-v7@wavespeed': { mode: 't2v', duration: 8 },
  'seedance25@vercel-gateway': { mode: 't2v', duration: 8 },
}

const all = vendorCapabilities()
const lines = []
lines.push('# 各视频厂商的「分镜提示词」对照案例')
lines.push('')
lines.push('> 同一场戏、同一个镜头：黄昏老旧巷口，小满双手把粉色小猪存钱罐递到刀哥胸前，仰头问「大哥，多少钱？」。')
lines.push('> 只有**时长、语言、模板、时间轴、参考图语法、提示词上限**随厂商改变 —— 这些就是各模型的差异。')
lines.push('> 表中正文是 `buildStructuredPromptPack` 产出的「投喂正文」（制作备注不进正文）。')
lines.push('')
lines.push('| 厂商档案 | 代表模态 | 时长 | 语言 | 模板 | 时间轴 | 参考图语法 |')
lines.push('|---|---|---:|---|---|---|---|')
for (const cap of all) {
  const d = plan[cap.id]; const dialect = promptDialectFor(cap)
  lines.push(`| \`${cap.id}\`（${cap.zh}） | ${d.mode} | ${d.duration}s | ${dialect.lang === 'en' ? 'English' : '中文'} | ${dialect.template_label} | ${dialect.timeline_required ? (dialect.timeline_style === 'bracket' ? '方括号时间码' : '时间码') : '无'} | ${dialect.numbered_references ? (cap.reference_label_template || dialect.reference_syntax) : '@（人物参考图）'} |`)
}
lines.push('')
for (const cap of all) {
  const { mode, duration } = plan[cap.id]
  const dialect = promptDialectFor(cap)
  const shot = makeShot(duration, mode)
  if (cap.id === 'minimax-h3@api') {
    shot.refs = ['C1', 'C2']; shot.character_ids = ['C1', 'C2']; shot.prop_ids = []
    shot.reference_images = referenceImages.slice(0, 2)
    shot.scene_id = 'H3_SCENE_UNREF'
  }
  const compile = compileShotPrompt(shot, { vendor: cap.id, modality: mode, assets, deliveryKind: 'prompt_text', audioMode: cap.supports_audio ? 'native_sync' : 'silent_for_dubbing', aspect: '16:9' })
  lines.push(`## ${cap.zh} — \`${cap.id}\``)
  lines.push('')
  lines.push(`- 代表模态：${mode} ｜ 分镜时长：${duration} 秒 ｜ 该厂商合法时长：${Array.isArray(cap.duration?.enum) ? cap.duration.enum.join('/') : `${cap.duration.min}–${cap.duration.max}`} 秒`)
  lines.push(`- 语言：${dialect.lang === 'en' ? 'English' : '简体中文'} ｜ 模板：${dialect.template_label} ｜ 提示词上限：${cap.prompt_limits?.[mode] != null ? `${cap.prompt_limits[mode]} ${cap.prompt_counting}` : '公开资料未给硬上限'} ｜ 音频：${cap.supports_audio ? '原生音频' : '静音/后期配音'}`)
  lines.push(`- 约束：${(dialect.rules || []).join(' ')}`)
  lines.push('')
  if (compile.status === 'success') {
    const sp = buildStructuredPromptPack({ project: { name: '分镜提示词对照' }, meta: { tone_style: shot.tone_style }, assets, shots: [shot], prompts: [compile] }, { vendor: cap.id })
    const seg = sp.video_prompt_groups[0].segments[0]
    lines.push('```text')
    lines.push(seg.compiled_prompt)
    lines.push('```')
    lines.push('')
    lines.push(`格式校验：${seg.format_check?.ok ? 'ok' : (seg.format_check?.errors || []).join('；')}`)
  } else {
    lines.push(`（该例在 prompt_text 下未通过：${compile.errors.slice(0, 4).join('；')}）`)
  }
  lines.push('')
}
await writeFile(resolve('docs/vendor-prompt-examples.md'), lines.join('\n') + '\n', 'utf8')
console.log('wrote docs/vendor-prompt-examples.md')
