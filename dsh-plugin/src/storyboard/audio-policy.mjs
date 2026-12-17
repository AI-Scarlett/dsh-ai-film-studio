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
