import {speechBudget} from '../production/dialogue-lines.mjs'
import {lostActions} from '../production/clip-evidence.mjs'
import {editSegments} from '../production/edit-map.mjs'
import { actionLimit, countActions, stagePerformance } from "./staging.mjs"
export { actionLimit }
import { referenceErrors,deriveReferenceRole } from "./reference-policy.mjs"
import {
  DIALOGUE_MODES,
  resolveDialogueMode,
  isCloseFraming,
  isDetailCloseFraming,
  isFaceCloseFraming,
  visualText,
  isBelowWaistText,
  WIDE_FRAMING_PATTERN,
  BACK_ORIENTATION_PATTERN,
  LOW_ANGLE_PATTERN,
  HIGH_ANGLE_PATTERN,
  LOOK_UP_PATTERN,
  LOOK_DOWN_PATTERN,
  CUTAWAY_PATTERN,
  computeDialogueMinDuration,
} from "./prompt-linter.mjs"

export const ACTION_KEYS = ["action_id","actor_id","verb","body_part","target_id","source_position","target_position","state_before","state_after"]
export const POSTURES = {standing:"站立",sitting:"坐姿",crouching:"蹲姿",lying:"躺卧",walking:"行走",running:"跑动"}
export const MOVES = {push:"推近",slow_push:"缓慢推近",fast_push:"快速推近",pull:"缓慢拉远",pan:"水平摇摄",tilt:"垂直摇摄",track:"横向移动",handheld_track:"手持跟拍",follow:"跟拍",orbit:"环绕",crane:"升降",aerial:"航拍",drone:"无人机航拍",slider:"滑轨移动",dolly:"轨道车移动",zoom:"变焦",rack_focus:"焦点转移",static:"固定机位"}
export const slotRules = () => [
  "只填镜头数据，禁止写最终提示词。actions 非空，每条逐项填写 "+ACTION_KEYS.join("、")+"，标识须引用已登记人物或物体。2–3秒最多1个主动作，4–5秒最多2个，6–8秒最多3个。静景用环境动态作为主体。",
  "先选一个观众要看清的变化，按起态、受力或移动、到位、看清结果安排时间。取放和交接留出手与物件接触的时间，伸手至接稳是一个过程。对白、眼神、呼吸可与相容动作同步，吞咽与开口分时。预留约0.25秒起幅、0.35–0.5秒落幅。主动作配额是上限，不为填满秒数添动作。",
  "固定机位优先拍口型与精细交接。需要跟随走位时同向跟拍，人物到达先停稳再交接。反应推近先看到触发再动，停在眼神落点。一个主运动，写清起点、终点与可见范围。空间或注意力目标变化时在稳定落点换镜。",
  "subjects 每项填 asset_id、name、count、posture、support 和 contact_points。人体姿态限 "+Object.keys(POSTURES).join("/")+"。环境主体标明 kind=environment。",
  "camera_motion 必填 primary、relation（simultaneous/sequential），可选 secondary、stabilizer，主次运镜限 "+Object.keys(MOVES).join("/")+"，固定与移动互斥。起落状态写明位置、朝向、姿态、持物，禁止写不变或如前。",
  "有台词提供 dialogue_mode（on_screen/voice_over/none）、dialogue_speaker、voice_profile.timbre、voice_profile.speaking_rate；on_screen 口型镜头限特写/近景/中近景且正面/3/4前侧、禁止切镜与手脚空镜；面部近景/特写不得描写腰部以下，手脚或道具特写须明确主体，局部上摇须写清起点和落点；仰头禁用仰视、低头禁用俯视；台词最低时长=1.5s+ceil(字数/语速)。无台词 native_audio=false。"
].join("\n")
const text = value => typeof value === "object" && value ? Object.values(value).map(text).join(" ") : String(value ?? "").trim()
const norm = value => String(value || "").replace(/^@/,"")
export function validateIntentSlots(shot,{durationSec,modality,isSpecialDuration,capability,audioMode,assets,deliveryKind="api_request_package"}={}) {
  const errors=[],warnings=[]
  const subjects = Array.isArray(shot.subjects) ? shot.subjects.filter(Boolean) : []
  const actions = Array.isArray(shot.actions) ? shot.actions : []
  const phases = Array.isArray(shot.action_phases) ? shot.action_phases : []
  const refs = Array.isArray(shot.reference_images) ? shot.reference_images : []
  const ids = new Set(subjects.flatMap(s=>[s?.asset_id,s?.id,s?.name]).filter(Boolean).map(norm))
  const targets = new Set([...ids,...(Array.isArray(shot.prop_ids)?shot.prop_ids:[]).map(norm),...(Array.isArray(shot.refs)?shot.refs:[]).map(norm),
    ...(assets?.props || []).flatMap(a=>[a.id,a.prop_id,a.name]).filter(Boolean).map(norm)])
  if (!actions.length) errors.push("actions[] 缺失，静态场景也须指定可观察的环境动作")
  const sceneText = text([shot.action,shot.image_description,shot.environment_motion])
  if (/静止不动|静止|没有动作|无主要动作|完全不动|stillness|motionless/iu.test(sceneText)
    && !text(shot.environment_motion)) errors.push("静止镜头必须补充 environment_motion，不能只写主体不动")
  const windowSec=Math.min(Number(shot.edit_sec??durationSec),Number(durationSec))
  if(shot.edit_sec!=null && (!Number.isFinite(shot.edit_sec) || shot.edit_sec<=0 || shot.edit_sec>durationSec))errors.push('取用时长须为正数，且不能超过生成时长')
  const limit=Math.min(actionLimit(windowSec),capability?.max_actions??3)
  if(countActions(shot)>limit)errors.push("超出本镜时长动作预算，须拆镜")
  if(windowSec>0 && !isSpecialDuration){
    const verbs=actions.map(a=>a?.verb||a?.motion||'').join('，')
    const options={windowSec,sequential:shot.camera_motion?.relation==='sequential',sourceMove:shot.camera_motion?.primary || shot.camera,framing:shot.shot_size,locked:true}
    const seconds=Math.max(...[shot.action,verbs].map(action=>stagePerformance({...options,action}).minimumSec))
    if(seconds>windowSec)errors.push('动作与运镜含起落幅预计至少需 '+seconds+' 秒，取用 '+windowSec+' 秒，先简化运镜或按落点拆镜')
  }
  const seen=new Set()
  for (const [i,a] of actions.entries()) {
    if (!a || typeof a!=="object") {errors.push("actions["+i+"] 须是结构化动作");continue}
    for (const field of ACTION_KEYS) if (typeof a[field] !== "string" || !a[field].trim()) errors.push("actions["+i+"]."+field+" 缺失")
    if (seen.has(a.action_id)) errors.push("action_id 重复")
    seen.add(a.action_id)
    if (!ids.has(norm(a.actor_id))) errors.push("动作主体未定义 "+a.actor_id)
    if (!targets.has(norm(a.target_id)) && /^(?:@|[A-Z]+_)/.test(a.target_id || "")) errors.push("动作目标未登记 "+a.target_id)
    if (/拘谨|克制|悲伤|伤心|愤怒|紧张|优雅|情绪|双手动作/.test(a.verb+" "+a.body_part)) errors.push("情绪或含糊描述不能代替动作")
    if (i>0 && text(actions[i-1]?.state_after)!==text(a.state_before) && !/handoff|交接|递给|接过/.test(a.verb)) errors.push("相邻动作起落状态不衔接")
  }
  const phaseIds = phases.map(p=>p?.action_id)
  if (phases.length && (phaseIds.some(id=>!seen.has(id)) || JSON.stringify(phaseIds.filter((id,i)=>id!==phaseIds[i-1]))!==JSON.stringify(actions.map(a=>a?.action_id)))) errors.push("时间轴与 actions 顺序或覆盖不一致")
  for (const p of phases) {
    const a = actions.find(row=>row?.action_id===p?.action_id)
    if (a && norm(p?.actor)!==norm(a.actor_id)) errors.push("时间轴动作主体不一致")
    if (p?.start_posture && !Object.hasOwn(POSTURES,p.start_posture) || p?.end_posture && !Object.hasOwn(POSTURES,p.end_posture)) errors.push("时间轴姿态枚举无效")
  }
  if (phases.length>=3 && new Set(phases.map(p=>text(p?.contact_points))).size===1) errors.push("各阶段接触点重复，请按实际动作更新")
  const description = text([shot.action,shot.image_description,shot.start_state,shot.end_state])
  const actionFor = (subject) => {
    const key = norm(subject.asset_id || subject.id || subject.name)
    const matched = actions.filter((action) => norm(action?.actor_id) === key).map((action) => text([action.verb, action.body_part, action.target_id]))
    const subjectName = String(subject.name || subject.display_name || "").trim()
    const clauses = String(shot.image_description || "").split(/[，,。；;\n]/u).map(value=>value.trim()).filter(Boolean)
    const matchedClauses = subjectName ? clauses.filter(value => value.includes(subjectName)) : []
    const descriptionForSubject = matchedClauses.length ? matchedClauses.join(" ")
      : human.length === 1 ? String(shot.image_description || "") : ""
    return [descriptionForSubject,...matched].filter(Boolean).join(" ")
  }
  if (/不变|同位置|如前|同上|unchanged|as before|same position/i.test(text([shot.start_state,shot.end_state,actions,phases]))) errors.push("起落状态必须具体，禁止不变、同位置、如前")
  for (const key of ["start_state","end_state"]) {
    const state=shot[key]
    if (typeof state==="object" && state && (!text(state.position_facing || state.position) || !text(state.posture) || !Object.hasOwn(state,"held_props"))) errors.push(key+" 须有站位朝向、姿态、持物")
    if (typeof state==="string" && state.trim().length<5) errors.push(key+" 缺乏可执行的状态描述")
  }
  const human = subjects.filter(s=>!["environment","object","prop","vehicle","voice"].includes(s.kind))
  for (const subject of human) {
    if (!Object.hasOwn(POSTURES,subject.posture)) errors.push("姿态枚举无效 "+subject.posture)
    if (!subject.support || !subject.contact_points?.length) errors.push("主体缺少支撑面或接触点")
    const ownAction = actionFor(subject)
    if (["crouching","sitting"].includes(subject.posture) && /\bstanding\b|站立/i.test(ownAction) && !/起身|站起|坐下|蹲下|stands up|sits down/i.test(ownAction)) errors.push(`主体 ${subject.name || subject.asset_id || subject.id} 姿态与站立动作冲突`)
    if (subject.posture==="standing" && /蹲|坐姿|坐着|坐在|crouching|seated|sitting/i.test(ownAction) && !/起身|站起|坐下|蹲下|stands up|sits down/i.test(ownAction)) errors.push(`主体 ${subject.name || subject.asset_id || subject.id} 蹲坐姿态与 standing 冲突`)
    if (subject.count!==1) errors.push("具名人物须逐一登记，每个主体只能出现一次")
  }
  if (/写字|书写|拿杯|扶拐杖|writing|holds? a cup/i.test(description)) {
    if (/远景|long shot|extreme wide/i.test(shot.shot_size)) errors.push("精细手部动作禁止使用远景")
    if (!/手|hand/i.test(text([shot.framing_must_include,shot.composition])) || !/手|hand/i.test(text(subjects.map(s=>s.contact_points)))) warnings.push("精细动作须确认手部构图与目标物接触")
  }
  const shotPlan = visualText([shot.shot_size,shot.camera,shot.action,shot.image_description,phases])
    .replace(/(?:上摇|上移|向上摇|向上移)到/gu,'上摇至')
  if (/(特写|近景|远景|全景).{0,8}(转|切|变|到).{0,5}(特写|近景|远景|全景)|溶解|分屏|蒙太奇/.test(shotPlan)) errors.push("单镜不得变景别或出现转场")
  const dialogue=text(shot.dialogue?.line ?? shot.dialogue?.text ?? shot.dialogue)
  const native = audioMode!=="silent_for_dubbing" && (shot.native_audio===true || Boolean(dialogue) && shot.native_audio!==false)
  const rawDialogueMode = String(shot.dialogue_mode ?? shot.dialogue?.mode ?? "").trim().toLowerCase()
  if (rawDialogueMode && !DIALOGUE_MODES.includes(rawDialogueMode)) {
    errors.push("dialogue_mode 必须为 on_screen、voice_over 或 none")
  }
  const dialogueMode = resolveDialogueMode(shot)
  if (!dialogue && (shot.native_audio || /开口(?:说|道)?|张嘴说|begins? to speak/i.test(description))) errors.push("无台词不可开口或开启 native_audio")
  if (native && (!shot.voice_profile?.timbre || !shot.voice_profile?.speaking_rate || !shot.dialogue_speaker)) errors.push("原生对白缺少说话人、音色或语速")
  if (dialogue && isSpecialDuration && !Number.isFinite(capability?.max_duration_sec)) errors.push("特殊时长缺少对白可行性上限")
  // An off-screen speaker need not appear in visual references. The native
  // speaker, timbre and rate checks above apply to both kinds of speech.

  // 分镜层硬约束 1：口型镜头隔离原则（On-Screen Lip-Sync Lock）
  if (dialogue && audioMode !== "silent_for_dubbing" && shot.native_audio !== false && dialogueMode !== "voice_over") {
    if (dialogueMode === "on_screen") {
      if (!isCloseFraming(shot.shot_size)) {
        errors.push("on_screen 口型对白镜头景别仅允许特写、近景或中近景，禁止使用全景、远景或中景")
      }
      const orientationText = text([shot.facial_orientation, shot.face_orientation, shot.image_description, shot.action, shot.start_state, shot.end_state])
      if (BACK_ORIENTATION_PATTERN.test(orientationText)) {
        errors.push("on_screen 口型对白镜头人物面部须为正面或3/4前侧，禁止背对/侧背说话；请切换为 voice_over 或拆镜")
      }
      const shotPurityText = text([shot.image_description, shot.action, shot.camera, shot.transition, phases])
      if (CUTAWAY_PATTERN.test(visualText(shotPurityText)) || isDetailCloseFraming(shot)) {
        errors.push("on_screen 口型对白镜头禁止切镜或夹带手部/脚部/裤腿/道具空镜，请拆为独立空镜 Beat")
      }
    } else if (WIDE_FRAMING_PATTERN.test(String(shot.shot_size || ""))) {
      errors.push("口型对白镜头禁止使用全景或远景，请改用特写/近景/中近景或标注 voice_over")
    }
  }

  // 分镜层硬约束 2：景别–部位–机位三角互斥校验
  const visibleFramingText = visualText([shot.image_description, shot.action, shot.composition])
  const lipSyncClose = native && dialogueMode === 'on_screen' && isCloseFraming(shot.shot_size)
  if ((isFaceCloseFraming(shot) || lipSyncClose) && isBelowWaistText(visibleFramingText)) {
    errors.push(`景别裁切越界：${shot.shot_size}仅允许描写胸部/肩部以上，严禁出现腰部以下（双脚、膝盖、裤腿、鞋子等）；如需站姿/蹲姿请升级为中景或全景`)
  }
  const angleText = text([shot.angle, shot.camera_angle])
  const gazeText = text([shot.image_description, shot.action, shot.expression, actions])
  if (LOW_ANGLE_PATTERN.test(angleText) && LOOK_UP_PATTERN.test(gazeText)) {
    errors.push("机位与视线物理互斥：角色仰头向上看时禁止使用仰视/仰拍机位，请改为微俯视或平视偏高")
  }
  if (HIGH_ANGLE_PATTERN.test(angleText) && LOOK_DOWN_PATTERN.test(gazeText)) {
    errors.push("机位与视线物理互斥：角色低头看下方且需拍清面部时禁止使用俯视/俯拍机位，请改为平视偏低或微仰视")
  }

  const cut=shot.edit_sec??durationSec
  if(!isSpecialDuration && (shot.edit_sec!=null || shot.source_takes!=null || shot.speech_window!==undefined)){
    if(!Number.isFinite(cut) || cut<=0 || cut>durationSec+.0005)errors.push('剪入长度无效或超过素材时长')
    const takes=editSegments({durationSec,editSec:cut,startSec:0,endSec:cut,editRecord:{takes:shot.source_takes}},message=>errors.push(message))
    const phases=(Array.isArray(shot.action_phases)?shot.action_phases:[]).flatMap(p=>{
      const m=String(p?.t||'').match(/^(\d+(?:\.\d+)?)s?\s*[-–—~至]\s*(\d+(?:\.\d+)?)s?$/iu)
      return m?[{start:+m[1],end:+m[2],body:String(p.motion||'')}]:[]
    })
    for(const p of lostActions(phases,takes.map(t=>t.source)))
      errors.push('动作段 '+p.start+'–'+p.end+'s 未剪入，请调整取用或明示尾帧保持')
    const w=shot.speech_window
    if(w!==undefined && (![w?.startSec,w?.endSec].every(Number.isFinite) || w.startSec<0 || w.endSec<=w.startSec || w.endSec>cut+.0005))
      errors.push('镜内发声窗口超出成片取用范围或无效')
    else if(native){
      const budget=speechBudget(dialogue,w?w.endSec-w.startSec:cut,shot.speaking_rate||shot.voice_profile?.speaking_rate)
      if(budget.extreme)errors.push(budget.message)
    }
  }
  // 分镜层硬约束 3：台词字数与时长硬算式（Dialogue-Duration Pacing）
  if (dialogue && audioMode !== "silent_for_dubbing" && shot.native_audio !== false && !isSpecialDuration && Number.isFinite(Number(durationSec)) && Number(durationSec) > 0) {
    const pacing = computeDialogueMinDuration(shot)
    if (pacing.has_dialogue && Number(durationSec) < pacing.min_duration_sec) {
      errors.push(`台词时长超载：${pacing.char_count}字台词最低需 ${pacing.min_duration_sec}s（含${pacing.buffer_sec}s起幅缓冲），当前镜头仅 ${durationSec}s，请延长时长或拆分为独立镜头`)
    }
  }
  if (shot.text_in_frame && !["post","first_frame"].includes(shot.text_delivery)) errors.push("画面文字须选择后期或已带字首帧")
  if (shot.text_in_frame && (shot.no_text || shot.text_delivery==="first_frame" && !shot.first_frame_image)) errors.push("画面文字与禁字要求或首帧冲突")
  if (["ref_video","multi_ref"].includes(modality)) {
    if (!refs.length) errors.push("参考模式缺少参考图")
    const people = new Set(refs.filter(r=>deriveReferenceRole(r).startsWith("identity")).map(r=>norm(r.character_id || r.asset_id)))
    if (human.some(s=>!people.has(norm(s.asset_id || s.id))) || people.size!==human.length) errors.push("主体与人物参考图数量或身份不匹配")
  }
  for (const ref of refs) if (!["t2v","start_end","i2v"].includes(modality)) {
    if (deliveryKind === "prompt_text") {
      if (!String(ref.asset_id || ref.id || "").trim()) errors.push("提示词文本参考资产缺少 asset_id")
      if (!String(ref.name || ref.display_name || ref.description || ref.visual_description || ref.appearance || "").trim()) errors.push("提示词文本参考资产缺少语义描述")
      if (ref.status === 'rejected' || ref.invalidated_at || ref.prompt_quality?.valid === false) errors.push('提示词参考资产未通过审核或已失效')
      else if (ref.status !== 'approved') warnings.push('仅为参考图规划，生成视频前须审核并上传对应素材')
    } else errors.push(...referenceErrors(ref))
  }
  for (const kind of ["videos","audios"]) for (const asset of shot["reference_"+kind] || []) errors.push(...referenceErrors(asset,kind))
  return {errors,warnings}
}
