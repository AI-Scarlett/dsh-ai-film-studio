// native_audio is a derived per-clip flag, not the user's choice. Older plans
// also cached automatic silence in audio_mode; never carry that to another model.
export function resolveAudioMode(shot = {}, vendorId, requestedMode) {
  if (['mute','post'].includes(requestedMode) || (!requestedMode && ['mute','post'].includes(shot.audio_mode))) return 'silent_for_dubbing'
  if (requestedMode === 'silent_for_dubbing' || requestedMode === 'native_sync') return requestedMode
  const previous = shot.selected_vendor_profile || shot.vendor_id
  if (vendorId && ((previous && previous !== vendorId) ||
      (Object.keys(shot.audio_by_vendor || {}).length && !shot.audio_by_vendor[vendorId]))) return 'native_sync'
  return shot.audio_mode === 'silent_for_dubbing' ? 'silent_for_dubbing' : 'native_sync'
}

export function supportsNativeAudio(profile, hasLine) {
  return profile?.supports_audio === true && profile.audio?.native !== false && (!hasLine || profile.audio?.dialogue !== false)
}

export function clipAudioMode(shot, profile, requestedMode, hasLine) {
  if (!hasLine && !supportsNativeAudio(profile, false)) return 'silent_for_dubbing'
  return resolveAudioMode(shot, profile?.id, requestedMode)
}

export function dialogueText(shot = {}) {
  const value = shot.dialogue?.line ?? shot.dialogue?.text ?? shot.dialogue
  return String(value || (typeof shot.voice_over === 'string' ? shot.voice_over : ''))
}

const offscreen = /内心独白|内心声|心声|旁白|画外音?|独白|voice[-_ ]?over|off[-_ ]?screen|inner[-_ ]?monologue|narrat(?:ion|or)|\b(?:V\.?O|O\.?S)\b/iu
export function voiceOverPrefix(text) {
  const prefix = text.match(/^([^：:\n]{1,40})[：:]/u)?.[1]?.trim()
  return prefix && offscreen.test(prefix) ? prefix : ''
}

export function isVoiceOver(shot) {
  return Boolean(shot.voice_over || shot.is_os || shot.dialogue?.is_os || voiceOverPrefix(dialogueText(shot)) ||
    [shot.dialogue_mode, shot.dialogue?.mode, shot.dialogue?.type, shot.dialogue_type, shot.dialogue_speaker, shot.dialogue?.speaker, shot.speaker, shot.tone, shot.speech_tone].some(value => offscreen.test(value)))
}

// The native body encoder takes one voice per clip. The recording list
// can contain several. Never flatten distinct turns into the first voice.
export function nativeTurnConflict(shot={}){
  const rows=[shot.dialogues,shot.dialogue_lines,shot.dialogue].find(v=>Array.isArray(v)&&v.length)
  const description='原生对白有多位发言人或画内外切换，请按轮次拆镜并保留原句，或明确分轨后配'
  if(rows){
    const active=rows.filter(r=>typeof r==='string'?r.trim():r?.line||r?.text)
    const speakers=new Set(active.map(r=>String(r?.speaker||r?.character_id||'').replace(/^@/u,'')).filter(Boolean))
    const modes=new Set(active.map(r=>r?.mode||r?.dialogue_mode).filter(Boolean))
    if(speakers.size>1 || modes.size>1)return description
    if(active.length && !dialogueText(shot).trim())return '原生对白只提供了分句表，请生成带发言人和原句的逐镜对白'
  }
  const labels=new Set([...dialogueText(shot).matchAll(/(?:^|[\n；;｜|])\s*([\p{L}\p{N}_·]{1,20})[：:]/gu)].map(m=>m[1]))
  return labels.size>1?description:''
}
