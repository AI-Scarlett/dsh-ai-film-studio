import { contentHash, PROMPT_COMPILER_VERSION, PRODUCTION_RULES_VERSION } from '../production-spec.mjs'
import { dialogueContent, forbiddenBody, resolver } from './prompt-body.mjs'
import { lintCompiledPrompt, resolveDialogueMode } from './prompt-linter.mjs'
import { promptDialectFor, checkPromptLimit } from './prompt-dialect.mjs'
import { lintPromptPackSegment } from '../exporters/final-prompt.mjs'

// Exclude generated artifacts, timestamps and review records: saving an accepted
// prompt cannot change the very signature that decides whether it is reusable.
export function shotFacts(shot = {}) {
  const keys = ['shot_id','event_id','beat_id','scene_id','duration_sec','shot_size','angle','camera','camera_motion',
    'composition','image_description','action','actions','action_phases','handoff','subjects','start_state','end_state',
    'dialogue','dialogue_mode','dialogue_speaker','speaker','voice_over','voice_profile','native_audio','expression',
    'performance','lighting','global_env_lock','sfx','music','tone_style','global_style','script_anchor','character_ids',
    'prop_ids','refs','prev_shot_id','start_frame_ref','end_frame_ref','first_frame_sha256','last_frame_sha256',
    'text_in_frame','text_delivery','negative_prompt','facial_orientation','speech_rate','source_version']
  return Object.fromEntries(keys.filter(k => shot[k] !== undefined).map(k=>[k,shot[k]]))
}

export function rewriteFingerprint(shot, draft, context) {
  return contentHash({compiler:PROMPT_COMPILER_VERSION, rules:PRODUCTION_RULES_VERSION, facts:shotFacts(shot), draft, context})
}

const quoted = /“([^”\n]*)”|「([^」\n]*)」|"([^"\n]*)"/gu
const compact = value => String(value ?? '').normalize('NFKC').replace(/[\s。.,，；;、]+/gu,'').toLowerCase()
function lockedContent(text, shot, segment, lang, assets) {
  const errors = []
  const line = dialogueContent(shot)
  const silent = (segment.audio_mode || shot.audio_mode) === 'silent_for_dubbing'
  const lines = [...text.matchAll(quoted)].map(m=>m[1] ?? m[2] ?? m[3])
  const visual = text.replace(quoted, '')
  const render = resolver(shot,assets,lang)
  const translated = word => lang === 'en' && /\p{Script=Han}/u.test(word)
  if (line && !silent) {
    if (lines.length !== 1 || lines[0] !== line) errors.push('对白必须逐字保留且不得增加或重复说话内容')
    const speaker = render(shot.dialogue_speaker || shot.speaker || shot.dialogue?.speaker)
    if (speaker && !translated(speaker) && !text.slice(0,text.indexOf(line)).includes(speaker)) errors.push('对白缺失原说话人')
    if (resolveDialogueMode(shot)==='voice_over' || shot.voice_over) {
      if (!/画外音|旁白|voice[- ]?over|off[- ]?screen/iu.test(visual)) errors.push('画外音标记丢失')
    } else if (!/口型|唇|开口|说|问|喊|lip|speak|says?|asks?|whispers?/iu.test(visual)) errors.push('画内对白缺失说话动作')
  } else if (lines.length || (line && text.includes(line)) || /开口说|张嘴说|说道|\bsays?\b/iu.test(visual)) errors.push('无对白或后期配音镜头不得添加对白')
  const tone = segment.tone_style || shot.tone_style
  if (tone && !(lang==='en' && /\p{Script=Han}/u.test(tone))) {
    const actual = visual.match(/(?:影调风格|Tone & Style)[：:]\s*([^\n]+)/iu)?.[1] || ''
    if (compact(actual)!==compact(tone)) errors.push('改写改变了锁定影调风格')
  }
  const body = compact(visual.replace(/(?:影调风格|Tone & Style)[：:].*/giu,''))
  // Keep checking English anchors even if a different field needs translation.
  // Cross-language facts are compared in the separate semantic review.
  {
    for (const subject of shot.subjects || []) {
      if (subject.kind==='voice' || !subject.name || translated(subject.name)) continue
      const ref = (segment.reference_list || []).find(r=>r.id===subject.asset_id)
      if (!body.includes(compact(subject.name)) && !(ref?.slot && visual.includes(ref.slot))) errors.push(`主体丢失：${subject.name}`)
    }
    let cursor = 0
    for (const action of shot.actions || []) {
      const verb = compact(render(action?.verb || action))
      if (!translated(verb)) {
        const index = body.indexOf(verb,cursor)
        if (index<0) errors.push(`关键动作缺失或乱序：${verb}`)
        else cursor=index+verb.length
      }
      for (const key of ['body_part','target_id']) {
        const anchor = compact(render(action?.[key]))
        if (anchor && !translated(anchor) && !body.includes(anchor)) errors.push(`关键动作对象或部位丢失：${anchor}`)
      }
    }
    for (const id of shot.prop_ids || []) if (!translated(render(id)) && !body.includes(compact(render(id)))) errors.push(`道具丢失：${render(id)}`)
  }
  if (shot.camera_motion?.primary==='static' && /推近|横摇|拉远|跟拍|环绕|dolly|pan left|push[- ]in|zoom in/iu.test(visual)) errors.push('固定机位被改成运动镜头')
  return errors
}

import {countErrors} from '../prop-counts.mjs'
import {checkWorldRewrite} from './visual-world.mjs'
import {shotTerms} from '../visual-lock.mjs'
export function validateRewrittenPrompt({text,segment={},capability={},dialect,modality,shot=segment,assets={}}={}) {
  const value = String(text ?? '').trim()
  if (!value) return {ok:false,errors:['改写结果为空']}
  const mode = modality || segment.mode || segment.modality || shot.ai_mode
  const d = dialect || segment.prompt_dialect || promptDialectFor(capability,mode)
  const measure = checkPromptLimit(value,capability,mode)
  const format = lintPromptPackSegment({...segment,mode,duration_sec:segment.duration_sec ?? shot.duration_sec,compiled_prompt:value,prompt_measure:measure,prompt_dialect:d})
  const lint = lintCompiledPrompt(value,shot,{lang:d.lang})
  const errors = [...new Set([...format.errors,...lint.errors,...forbiddenBody(value.replace(quoted,'')),...lockedContent(value,shot,segment,d.lang,assets)])]
  errors.push(...countErrors(value,segment.prop_counts || shot.prop_counts,d.lang))
  errors.push(...checkWorldRewrite(value,segment.world_defaults || shot.world_defaults,d.lang))
  for(const term of shotTerms(shot,d.lang==='en')) if(!value.includes(term)) errors.push(`改写丢失视觉设定：${term}`)
  return {ok:!errors.length,errors,format_check:format,prompt_lint:lint,prompt_measure:measure}
}
