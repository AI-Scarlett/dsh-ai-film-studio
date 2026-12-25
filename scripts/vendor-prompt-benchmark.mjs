#!/usr/bin/env node
/** Offline creative regression matrix. No rendering, API calls, prompt substitutions or project writes. */
import {parsePack} from '../dsh-plugin/src/production/audit.mjs'
import { pathToFileURL } from 'node:url'
import { vendorCapabilities } from '../dsh-plugin/src/storyboard/vendor-capabilities.mjs'
import { compileShotPrompt } from '../dsh-plugin/src/storyboard/video-prompt-compiler.mjs'
import { buildStructuredPromptPack, renderPromptPackMarkdown } from '../dsh-plugin/src/exporters/prompt-pack-markdown.mjs'
import guides from '../dsh-plugin/src/storyboard/data/prompt-guides.json' with { type: 'json' }

// Paired Chinese/English input is authored, not an automatic translation claim.
const scenarios = [
  {
    title: '返航的信号',
    zh: ['岑岚', '灯塔值班室', '铜铃', '短发女守塔人岑岚站在窗前，右手握住铜铃', '窗外的蓝色晨光照亮铃口', '右手', '举起', '胸前', '肩侧', '手腕缓缓抬高，铃口始终朝下', '岑岚在肩侧停住，铃舌轻晃后落回中央', '目光越过窗框，眉头逐渐松开', '一声短促的铃响，远处传来潮声', '蓝灰晨雾与暖铜反光', '船回来了。'],
    en: ['Lan', 'lighthouse watch room', 'brass bell', 'Lan, a short-haired lighthouse keeper, stands at the window holding a brass bell in her right hand', 'Blue dawn light catches the rim', 'her right hand', 'lifts', 'chest height', 'her shoulder', 'The opening faces down as her wrist rises slowly', 'Her wrist stops beside her shoulder as the clapper swings back to center', 'Her brow relaxes as she looks out to sea', 'One chime above distant surf', 'Blue-grey morning mist and warm brass reflections', 'The boat is back.'],
  },
  {
    title: '最后一盏灯',
    zh: ['陆青', '剧院后台', '纸灯笼', '穿深蓝工装的陆青站在幕布旁，左手提着纸灯笼', '侧光映出灯纸上的竹骨', '左手', '放低', '齐肩处', '胸前', '陆青慢慢放低纸灯笼，提绳始终绷紧', '灯笼停在胸前，灯穗轻轻摆动', '陆青垂下眼帘，嘴角微微扬起', '幕布轻擦木地板的声音', '琥珀色灯光与深蓝丝绒', '等我回来。'],
    en: ['Qing', 'theater wings', 'paper lantern', 'Qing in blue overalls stands by the curtains with a paper lantern in her left hand', 'Side light outlines the bamboo ribs', 'left hand', 'lowers', 'shoulder height', 'chest height', 'Qing lowers the paper lantern with its cord taut', 'The lantern settles at chest height while its tassel sways', 'Her eyes lower and the corners of her mouth lift', 'Velvet brushes the wooden floor', 'Amber light against midnight blue velvet', 'Wait for me.'],
  },
  {
    title: '纸飞机试飞前',
    zh: ['林舟', '旧车站候车厅', '纸飞机', '卷起衬衣袖口的林舟站在长椅旁，右手捏住纸飞机的中缝', '夕阳的光斑沿纸翼滑动', '右手', '转动', '机头朝窗外', '机头朝向长椅', '林舟转动纸飞机，手指压住中缝', '机头朝向长椅，纸翼在穿堂风中颤动', '林舟眯起眼睛，盯着机头', '窗外传来列车远去的声音', '逆光下的暖白纸面和低饱和木色', '再试一次。'],
    en: ['Zhou', 'old station waiting hall', 'paper plane', 'Zhou stands by a bench with rolled sleeves, pinching the fold of a paper plane', 'A fleck of sunset slides across the wing', 'right hand', 'turns', 'nose toward the window', 'nose toward the bench', 'Zhou turns the paper plane by its center fold', 'The nose points toward the bench and the wings quiver in the draft', 'His eyes narrow as he sights along the nose', 'A train recedes outside', 'Warm paper highlights and muted wood tones', 'One more try.'],
  },
]

const modesWithImages = new Set(['multi_ref', 'ref_video'])
export const preferred = {
  'happyoyster15@web': ['multi_ref', 12],
  'kling45-preview@kling': ['i2v', 15],
  'happywan@replicate': ['ref_video', 10], 'wan27@aliyun-bailian': ['t2v', 8],
  'minimax-h3@api': ['ref_video', 8], 'seedance20@vercel-gateway': ['multi_ref', 8],
  'kling30@fal': ['multi_ref', 8], 'veo31@gateway': ['t2v', 6], 'sora2@openai': ['t2v', 8],
  'runway45@magnific': ['i2v', 5], 'luma-ray32@agents': ['start_end', 5],
  'pika22-t2v@scenario': ['t2v', 5], 'pika22-i2v@scenario': ['i2v', 5],
  'pika22-scenes@scenario': ['multi_ref', 5], 'pika22-frames@scenario': ['multi_shot', 5],
  'pixverse-v7@wavespeed': ['multi_ref', 10], 'seedance25@vercel-gateway': ['multi_ref', 12],
}

function demo(profile, mode, index) {
  const { id, lang } = profile
  const scene = scenarios[index]
  const [name, place, object, image, light, part, verb, from, to, first, last, expression, sound, tone, line] = scene[lang]
  const zh = lang === 'zh'
  const duration = preferred[id][1]
  const middle = Math.floor(duration / 2)
  const framing = zh ? '正面，画面中央' : 'front view, centered'
  const support = zh ? '双脚支撑地面' : 'feet on the floor'
  const contacts = zh ? ['左脚触地', '右脚触地'] : ['left foot grounded', 'right foot grounded']
  const dialogue = profile.supports_audio && index !== 1 ? line : ''
  const assets = { characters: [{ id: 'C1', name }], scenes: [{ id: 'SCENE_01', name: place }], props: [{ id: 'PROP_01', name: object }] }
  const state = position => ({ position_facing: framing, posture: 'standing', held_props: ['PROP_01'],
    characters: { C1: { position_facing: framing, posture: 'standing', held_props: ['PROP_01'] } },
    props: { PROP_01: { holder: 'C1', position, state: zh ? '完整' : 'intact' } },
  })
  // Simulated text-only metadata, never pass file names, hashes, URLs or real review records.
  const reference = (asset_id, name, role) => ({ asset_id, name, description: name, role, status: 'approved', version: 1, asset_type: 'reference_image', synthetic: true })
  const start = reference('opening', `${object} · ${from}`, 'first_frame')
  const end = reference('closing', `${object} · ${to}`, 'last_frame')
  const refImages = modesWithImages.has(mode) ? [reference('C1', name, 'identity_face'), reference('PROP_01', object, 'prop')]
    : mode === 'multi_shot' && id === 'pika22-frames@scenario' ? [start, end] : []
  const shot = {
    shot_id: `DEMO_${index + 1}`, beat_id: 'signal', scene_id: 'SCENE_01', event_id: 'return', source_version: 1,
    ai_mode: mode, duration_sec: duration, aspect_ratio: '16:9', intent: zh ? '展示道具的位置变化' : 'Establish the new prop position',
    image_description: `${place}${zh ? '，' : ': '}${image}`, action: zh ? `${name}用${part}${verb}${object}` : `${name} ${verb} the ${object} with ${part}`, expression, lighting: light, tone_style: tone,
    shot_size: zh ? '中近景' : 'medium close-up', angle: zh ? '平视' : 'eye level', camera: zh ? '固定机位' : 'static camera',
    focal_length: ['50mm','40mm','55mm'][index], aperture: 'f/5.6', camera_height: '1.5m',
    camera_anchor: (zh ? ['窗框左侧','幕布前沿','长椅左端'] : ['left of the window','at the curtain edge','left end of the bench'])[index],
    camera_facing: name, focus_target: zh ? name+'的眼睛' : name+"'s eyes", framing_must_include: [object],
    depth_of_field: zh ? '面部与道具清晰，背景稍虚' : 'Face and prop sharp, soft background',
    audience_focus: name,info_change:zh?'揭示手中道具':'reveal the object',edit_cue:zh?'握稳后切':'cut after the grip',sound_design:zh?'动作声与手同步':'synchronised with the grip',
    lighting_contrast: zh?'中反差':'medium contrast', light_quality:zh?'柔光':'soft light', shadow_detail:zh?'暗侧保留细节':'shadow detail preserved',
    color_temperature: ['6200K','3200K','4000K'][index],
    camera_motion: { primary: 'static', relation: 'simultaneous' }, composition: zh ? '正面构图，面部与持物的手都在画内' : 'Face and working hand both in frame',
    subjects: [{ id: 'C1', asset_id: 'C1', count: 1, name, posture: 'standing', support, contact_points: contacts }],
    refs: refImages.map(r => r.asset_id), character_ids: ['C1'], prop_ids: ['PROP_01'], reference_images: refImages,
    start_state: state(from), end_state: state(to),
    actions: [{ action_id: 'A1', actor_id: 'C1', body_part: part, verb, target_id: 'PROP_01', source_position: from, target_position: to, state_before: zh ? '手腕放松' : 'The wrist is relaxed', state_after: zh ? '手指牢牢握住' : 'fingers maintain a firm grip' }],
    action_phases: [first, last].map((motion, i) => ({ motion, t: i ? `${middle}-${duration}s` : `0-${middle}s`, actor: 'C1', action_id: 'A1',
      moving_parts: [part], amplitude: 'small', speed: 'steady', still_parts: [zh ? '双肩' : 'shoulders'], contact_points: contacts,
      start_posture: 'standing', end_posture: 'standing', support })),
    dialogue, dialogue_mode: dialogue ? 'on_screen' : 'none', dialogue_speaker: dialogue ? name : '', facial_orientation: zh ? '正面' : 'front',
    voice_profile: { timbre: zh ? '轻柔清晰的声音' : 'soft clear voice', speaking_rate: 'normal' }, sfx: profile.supports_audio ? sound : '',
    ...(['i2v', 'start_end'].includes(mode) ? { first_frame_image: start } : {}), ...(mode === 'start_end' ? { last_frame_image: end } : {}),
  }
  return { profile, mode, index, shot, assets, title: scene.title, anchors: [name, object, verb, from, to, last, tone], sound }
}

export function inspectText({ profile, mode, shot, anchors, segment, markdown }) {
  const body = segment.compiled_prompt || ''
  const errors = [...(segment.format_check?.errors || [])]
  if (!body || segment.status !== 'success' || !segment.format_check?.ok) errors.push('未生成通过校验的正文')
  if (!markdown.includes('```text\n' + segment.copy_prompt + '\n```') || !markdown.includes(profile.id)) errors.push('交付文件缺同一正文或模型标识')
  const back=parsePack(markdown)[0]
  if(back?.prompt!==body || back.unitIssues?.length)errors.push('固定别名不能还原厂商原文')
  for(const {alias} of segment.copy_bindings)if(segment.copy_prompt.split(alias).length<3)errors.push('正文漏绑定 '+alias)
  if (segment.vendor_id !== profile.id || segment.mode !== mode || segment.duration_sec !== shot.duration_sec) errors.push('模型、模态或时长改变')
  for (const word of anchors) if (!body.includes(word)) errors.push(`遗漏动作事实：${word}`)
  for (const key of ['shot_size','angle','focal_length','aperture','camera_anchor','camera_height','focus_target','depth_of_field','color_temperature','lighting_contrast','light_quality','shadow_detail','composition','lighting']) {
    if (!body.includes(shot[key])) errors.push('遗漏分镜摄影设计 ' + key)
  }
  for(const choice of [shot.focal_length,shot.aperture,shot.focus_target,shot.depth_of_field,shot.camera]){
    if(body.split(choice).length!==2)errors.push('摄影指令缺失或重复 '+choice)
  }
  if (/\b(?:true|false|undefined|null)\b/u.test(body)) errors.push('正文泄漏程序值')
  if (shot.dialogue && body.split(shot.dialogue).length !== 2) errors.push('对白缺失或重复')
  if (shot.sfx && !body.includes(shot.sfx)) errors.push('环境声丢失')
  if (!profile.supports_audio && /开口说道|voice-over|speaks with|“[^”]+”|"[^"]+"/iu.test(body)) errors.push('静音画面出现对白')
  if (profile.lang === 'en' && /\p{Script=Han}/u.test(body)) errors.push('英文原稿混入中文')
  if (/\b(?:C1|PROP_01|SCENE_01|shot_id|action_id|approved)\b|参考资产语义|Reference asset semantics|\[object Object\]/iu.test(body)) errors.push('正文泄漏内部字段')
  if (mode === 't2v' && /@|\[Image |<Picture |图\d/u.test(body)) errors.push('文生视频虚构参考图')
  if (mode === 'i2v' && !/@（(?:首帧静帧|start frame still)）/u.test(body)) errors.push('独立首帧缺少实际槽位')
  if (!['start_end','i2v'].includes(mode) && /@（(?:首帧静帧|尾帧静帧|上一镜尾帧|(?:start|end) frame still|previous shot end frame)）/u.test(body)) errors.push('非帧模式出现静帧槽位')
  if (mode === 'start_end' && (!/@（(?:首帧静帧|start frame still)）/u.test(body) || !/@（(?:尾帧静帧|end frame still)）/u.test(body))) errors.push('首尾帧过渡缺锚点')
  if (profile.id === 'minimax-h3@api' && body.split('\n').map(line => line.split(':')[0]).join('/') !== 'subject_definitions/summary/retention_analysis/detailed_description/overall_soundscape/non_diegetic_music') errors.push('六段标题缺失或顺序错误')
  if (modesWithImages.has(mode)) {
    const refs = segment.reference_list || []
    if (refs.length !== shot.reference_images.length) errors.push('挂图数量不符')
    for (const [i, ref] of refs.entries()) {
      if (ref.id !== shot.reference_images[i]?.asset_id || !ref.slot || !body.includes(ref.slot)) errors.push('参考槽位或顺序不符')
      if (profile.id === 'pixverse-v7@wavespeed' && !body.includes(`@image${i + 1} `)) errors.push('命名槽位缺空格')
    }
  }
  if (profile.timeline === 'required') {
    const ranges = [...body.matchAll(/(\d+)s?[-–](\d+)s/gu)]
    const expected = shot.action_phases.map(x => x.t)
    if (JSON.stringify(ranges.map(r => `${r[1]}-${r[2]}s`)) !== JSON.stringify(expected)) errors.push('时间区间与输入不一致')
    if (profile.id === 'pixverse-v7@wavespeed' && ranges.some(r => !body.includes(`[${r[1]}s-${r[2]}s]`))) errors.push('方括号时间码缺失')
  }
  return errors
}

export function runMatrix() {
  const rows = []
  for (const profile of vendorCapabilities()) {
    const choice = preferred[profile.id]
    if (!choice || !guides[profile.id] || !profile.modes.includes(choice[0])) throw new Error(`缺少档案示范：${profile.id}`)
    for (const mode of profile.modes) for (let i = 0; i < scenarios.length; i++) {
      const example = demo(profile, mode, i)
      const { shot, assets } = example
      const options = { vendor: profile.id, modality: mode, deliveryKind: 'prompt_text', audioMode: profile.supports_audio ? 'native_sync' : 'silent_for_dubbing', aspect: shot.aspect_ratio }
      const item = compileShotPrompt(shot, { ...options, assets })
      const pack = { project: { name: example.title }, shots: [shot], assets, prompts: [item] }
      pack.prompt_pack = buildStructuredPromptPack(pack, options)
      const segment = pack.prompt_pack.video_prompt_groups[0].segments[0]
      const markdown = renderPromptPackMarkdown(pack, options)
      const errors = [...item.errors, ...inspectText({ ...example, segment, markdown })]
      if (item.compiled_prompt !== segment.compiled_prompt) errors.push('审核与交付正文不一致')
      rows.push({ ...example, segment, markdown, errors, representative: i === 0 && choice[0] === mode })
    }
  }
  return rows
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rows = runMatrix()
  const failures = rows.filter(x => x.errors.length)
  const summary = { profiles: new Set(rows.map(x => x.profile.id)).size, modes: [...new Set(rows.map(x => x.mode))], scenarios: scenarios.length, total: rows.length, failed: failures.length, rendered: false }
  console.log(JSON.stringify(summary))
  for (const f of failures) console.error(`${f.profile.id} ${f.mode} ${f.title}: ${f.errors.join('；')}`)
  if (failures.length) process.exitCode = 1
}
