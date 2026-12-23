/** Per-model planning produces a new draft, never overwrites approved source shots. */
import { capabilityFor, normalizeModality } from './vendor-capabilities.mjs'
import { vendorAllowedDurations, snapDurationToAllowed } from './engine.mjs'
import { computeDialogueMinDuration, resolveDialogueMode } from './prompt-linter.mjs'
import { clipAudioMode, dialogueText as lineOf, supportsNativeAudio } from './audio-policy.mjs'
import { parseDurationInteger, retimePhases, recommendShotDuration } from './timing.mjs'
import {boardOpticsFields} from '../production/optics.mjs'
import { isDeepStrictEqual } from 'node:util'

const unique = values => [...new Set(values.filter(Boolean))]
const stamp = sec => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`
const invalid = message => Object.assign(new Error(message), { code: 'INVALID_CLIP_PLAN', status: 400 })

function speechSeconds(row, dialogue) {
  const min = computeDialogueMinDuration({ ...row, dialogue }).min_duration_sec
  // The Chinese pause estimator counts Latin letters rather than spoken words.
  const estimate = /\p{Script=Han}/u.test(dialogue) ? recommendShotDuration({ dialogue, tone: row.tone, rate: row.speech_rate, action: row.action }).needed_seconds : 0
  return Math.ceil(Math.max(min, estimate))
}

// Split only at source punctuation/word boundaries where possible; retain every character.
function dialogueParts(row, max) {
  const text = lineOf(row)
  if (!text || speechSeconds(row, text) <= max) return [text]
  const parts = []
  let current = ''
  for (const token of text.match(/[a-zA-Z0-9]+(?:['’][a-zA-Z]+)*|./gsu) || []) {
    if (speechSeconds(row, current + token) > max) {
      const boundary = Math.max(current.lastIndexOf('。'),current.lastIndexOf('，'),current.lastIndexOf('！'),current.lastIndexOf('？'),current.lastIndexOf('；'),current.lastIndexOf(' ')) + 1
      const split = boundary > current.length / 2 ? boundary : current.length
      if (!split) throw invalid(`${row.shot_id} 的对白无法放入单段 ${max} 秒，需调整语速或另配音`)
      parts.push(current.slice(0, split))
      current = current.slice(split)
    }
    current += token
  }
  if (current) parts.push(current)
  return parts
}

import {lockShots} from '../prop-counts.mjs'
import {referenceMode} from './modalities.mjs'
function canMerge(a, b, min, max) {
  if(a?.timeline_id!==b?.timeline_id || !isDeepStrictEqual(a?.prop_counts,b?.prop_counts) || !isDeepStrictEqual(a?.visual_specs,b?.visual_specs)) return false
  if (!a || a.duration_sec >= min || a.duration_sec + b.duration_sec > max) return false
  if (!a.scene_id || a.scene_id !== b.scene_id || !b.connect_prev || b.independent_start || b.start_frame_ref || a.end_frame_ref) return false
  if (a.dialogue || b.dialogue || a.handoff || b.handoff || /切|转场|闪回|cut/iu.test([b.transition,b.editing_transition?.in_cut,a.editing_transition?.out_cut].join(' '))) return false
  if (!a.action || !b.action || !a.camera || a.source_segments.length > 1) return false
  return ['camera','camera_motion','shot_size','angle','composition',...boardOpticsFields,'camera_spec','shot_camera_specs','spatial_lock','character_ids','prop_ids','characters','subjects','props','refs','lighting','tone_style','audio_mode','episode'].every(k => isDeepStrictEqual(a[k], b[k]))
    && (!a.end_state || !b.start_state || isDeepStrictEqual(a.end_state, b.start_state))
}

function resetIR(row, instruction) {
  for (const field of ['actions','action_sequence','action_phases','image_description','expression','reference_images','reference_videos','reference_audios','reference_assets']) delete row[field]
  row.needs_ir_regeneration = true
  row.planning_instruction = instruction
}

function mergeRows(a, b) {
  const row = { ...a, source_segments: [...a.source_segments, ...b.source_segments], duration_sec: a.duration_sec + b.duration_sec,
    action: `${a.action}；${b.action}`, end_state: b.end_state, end_frame_ref: b.end_frame_ref || '',
    script_anchor: [a.script_anchor,b.script_anchor].filter(Boolean).join('\n'), sfx: [a.sfx,b.sfx].filter(Boolean).join('；') }
  for (const field of ['source_shot_ids','event_ids','beat_ids','source_artifact_ids']) row[field] = unique([...(a[field] || []), ...(b[field] || [])])
  resetIR(row, '同场同机位的两个短动作按来源顺序衔接，保留各自落点，重新填写动作阶段。')
  return row
}

/** Plan for exactly one model. The caller may pass the same input to several independent plans. */
export function planClips(shots, { vendor, modality, assets = {}, duration_max, allowed_durations, audio_mode, audioMode = audio_mode } = {}) {
  const profile = typeof vendor === 'string' ? capabilityFor(vendor) : vendor
  if (!profile?.id || !Array.isArray(shots) || !shots.length) throw invalid('须提供有效模型和非空分镜清单')
  const allowed = (vendorAllowedDurations(profile) || []).filter(n => (!(Number(duration_max) > 0) || n <= Number(duration_max)) && (!allowed_durations || allowed_durations.includes(n)))
  if (!allowed.length) throw invalid(`${profile.id} 没有符合条件的可用时长`)
  const min = allowed[0], max = allowed.at(-1)
  const notices = [], rows = [], clips = [], output = [], ids = new Set()
  const known = new Set(['characters','scenes','props'].flatMap(kind => (assets?.[kind] || []).map(a => a.id || a.asset_id)))
  for (const [i, source] of lockShots(shots,assets.props).entries()) {
    if(source.quantity_errors.length) throw invalid(source.quantity_errors.join('；'))
    const row = structuredClone(source)
    row.shot_id = String(row.shot_id ?? row.id ?? `SHOT_${String(i+1).padStart(4,'0')}`).trim()
    if (!row.shot_id || ids.has(row.shot_id)) throw invalid(`镜号为空或重复：${row.shot_id}`)
    ids.add(row.shot_id)
    const mode = normalizeModality(modality || row.ai_mode || referenceMode(profile.modes))
    if (!profile.modes?.includes(mode)) throw invalid(`${profile.id} 不支持 ${modality || row.ai_mode}`)
    const inputDuration = row.duration_sec ?? row.duration_seconds
    const duration = inputDuration == null || inputDuration === '' ? Math.max(min, speechSeconds(row,lineOf(row)), Math.min(4,max)) : parseDurationInteger(inputDuration)
    if (inputDuration == null || inputDuration === '') {
      row.duration_estimated = true
      notices.push(`${row.shot_id} 未给时长，按台词和动作预估 ${duration} 秒，请核对`)
    }
    if (!Number.isSafeInteger(duration) || duration < 1 || duration > 86400) throw invalid(`${row.shot_id} 缺少可规划的时长`)
    for (const key of ['prompts','compiled_prompts','compilation_reports','retry_plan','prompt','prompt_rewrite','versions','approval_source','review_status','first_frame_image','last_frame_image','start_frame_prompt','end_frame_prompt','boundary_frames','source_version','field_sources','generation_status']) delete row[key]
    row.ai_mode = mode
    row.vendor_id = profile.id
    row.selected_vendor_profile = profile.id
    row.duration_sec = duration
    const hasLine = Boolean(lineOf(row).trim())
    row.audio_mode = clipAudioMode(source, profile, audioMode, hasLine)
    row.audio_by_vendor = {[profile.id]:row.audio_mode}
    row.native_audio = hasLine && row.audio_mode === 'native_sync'
    if (row.native_audio && !supportsNativeAudio(profile,true)) notices.push(`${row.shot_id}：${profile.id} 不支持原生音频对白，编译将阻断；请更换模型或显式选择静音（后期配音）`)
    row.source_shot_ids = Array.isArray(row.source_shot_ids) && row.source_shot_ids.length ? row.source_shot_ids : [row.shot_id]
    row.event_ids = unique([row.event_id,...(row.event_ids || [])])
    row.beat_ids = unique([row.beat_id,...(row.beat_ids || [])])
    row.dialogue_speaker ||= row.dialogue?.speaker || row.speaker || ''
    row.dialogue_mode = resolveDialogueMode(row)
    row.dialogue = lineOf(row)
    if (typeof row.voice_over === 'string') row.voice_over = true
    row.script_anchor ||= row.source_text || ''
    row.source_time_range = row.time_range
    row.source_segments = [{ shot_id: row.shot_id, duration_sec: duration, time_range: row.time_range, action: row.action, dialogue: row.dialogue, script_anchor: row.script_anchor, event_ids: row.event_ids, beat_ids: row.beat_ids }]
    for (const ref of row.refs || []) if (known.size && !known.has(String(ref).replace(/^@/,''))) notices.push(`${row.shot_id} 引用 ${ref} 需核对资产`)
    if (rows.at(-1)?.ai_mode === mode && canMerge(rows.at(-1), row, min, max)) {
      const merged = mergeRows(rows.pop(), row)
      notices.push(`${merged.source_shot_ids.join('、')} 同场连续短镜合并，须重建动作阶段`)
      rows.push(merged)
    } else rows.push(row)
  }
  let cursor = 0
  const remap = new Map()
  for (const row of rows) {
    const parts = dialogueParts(row,max)
    const count = Math.max(parts.length, Math.ceil(row.duration_sec / max))
    if(count>1 && row.prop_counts.some(s=>s.start_quantity!==s.end_quantity)) throw invalid(`${row.shot_id} 涉及数量变化，请先按事件拆镜，避免重复增减`)
    if (output.length + count > 1000) throw invalid('单次规划超过 1000 个片段，请按场次分批处理')
    const actions = String(row.action || '').split(/(?<=[。；;！!?？])/u).filter(Boolean)
    let remaining = row.duration_sec
    const durations = Array.from({length: count}, (_,i) => {
      // Never shorten the source; reserve enough remaining capacity while
      // balancing discrete durations (e.g. 20s on Veo can be 6+8+6).
      const needed = Math.max(speechSeconds(row,parts[i] || ''), remaining - (count-i-1)*max)
      const feasible = allowed.filter(n=>n>=needed)
      const chosen = feasible.length && snapDurationToAllowed(remaining/(count-i),feasible)
      if (!chosen) throw invalid(`${row.shot_id} 无可用时长，须重新分配台词`)
      remaining -= chosen
      return chosen
    })
    if (count > 1) notices.push(`${row.shot_id} 拆为 ${count} 个片段；按原文和前镜落点重新编排动作，不重复整镜`)
    if (durations.reduce((a,b)=>a+b,0) > row.duration_sec) notices.push(`${row.shot_id} 为容纳台词或适应模型时长，已延长为 ${durations.join('+')} 秒`)
    for (const [i,duration] of durations.entries()) {
      const item = structuredClone(row)
      if (count > 1) {
        item.shot_id = `${row.shot_id}_part${i+1}`
        if (ids.has(item.shot_id)) throw invalid(`拆分镜号已存在：${item.shot_id}`)
        ids.add(item.shot_id)
        item.dialogue = parts[i] || ''
        if (!item.dialogue) {
          item.dialogue_mode = 'none'
          item.dialogue_speaker = ''
          item.native_audio = false
          item.voice_over = false
          item.audio_mode = clipAudioMode(row,profile,audioMode,false)
          item.audio_by_vendor = {[profile.id]:item.audio_mode}
        }
        const start = Math.ceil(i*actions.length/count), end = Math.ceil((i+1)*actions.length/count)
        item.action = actions.slice(start,end).join('') || ''
        if (i) { delete item.start_state; item.connect_prev = true; item.prev_shot_id = output.at(-1).shot_id; item.start_frame_ref = ''; item.independent_start = false; delete item.transition }
        if (i < count-1) { delete item.end_state; item.end_frame_ref = '' }
        resetIR(item, `原镜 ${row.shot_id} 第 ${i+1}/${count} 段，按本段时长重建动作与边界；原始动作：${row.action || ''}。仅本段分配的对白可发声。${!item.action ? '动作栏留空，请承接上一片段补具体动作过程，不重复起势。' : ''}`)
      } else if (duration !== row.duration_sec) {
        item.action_phases = retimePhases(row.action_phases,row.duration_sec,duration)
        if (duration >= 8 && item.action_phases?.length === 1) {
          delete item.action_phases
          item.needs_ir_regeneration = true
          item.planning_instruction = '时长调整至8秒或以上，请根据原动作过程重新填写至少两个连续动作阶段。'
        }
      }
      if (item.prev_shot_id && remap.has(item.prev_shot_id)) {
        item.prev_shot_id = remap.get(item.prev_shot_id)
        if (item.start_frame_ref) item.start_frame_ref = `@${item.prev_shot_id}_尾帧`
      }
      item.shot_id_stable = item.shot_id
      item.shot_id_order = output.length+1
      item.clip_id = `CLIP_${String(output.length+1).padStart(4,'0')}`
      item.clip_index = i+1
      item.clip_count = count
      item.duration_sec = duration
      if ('duration_seconds' in item) item.duration_seconds = duration
      item.time_range = `${stamp(cursor)} - ${stamp(cursor + duration)}`
      item.review_status = 'draft'
      output.push(item)
      clips.push({clip_id:item.clip_id, vendor_id:profile.id, modality:item.ai_mode, shot_id:item.shot_id, source_shot_ids:[...item.source_shot_ids], duration_sec:duration, time_range:item.time_range, start_sec:cursor, end_sec:cursor+duration, dialogue:item.dialogue, needs_ir_regeneration:Boolean(item.needs_ir_regeneration)})
      cursor += duration
    }
    for (const segment of row.source_segments) remap.set(segment.shot_id,output.at(-1).shot_id)
  }
  return {shots:output,clips,notices}
}
