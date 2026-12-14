import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { validShotIR } from "./fixtures/shot-ir.mjs"
import { validateIntentSlots } from "../src/storyboard/intent-rules.mjs"
import { compileShotPrompt } from "../src/storyboard/video-prompt-compiler.mjs"
import {
  arbitrateGlobalStyle,
  computeDialogueMinDuration,
  lintCompiledPrompt,
} from "../src/storyboard/prompt-linter.mjs"

const zhVendor = "happywan@replicate"
const zhAssets = {
  characters: [{ id: "C1", name: "小禾" }],
  scenes: [{ id: "SCENE_01", name: "面馆" }],
  props: [],
}

function zhShot(overrides = {}) {
  return validShotIR({
    shot_id: "S_ZH_01",
    duration_sec: 8,
    shot_size: "近景",
    angle: "微俯视",
    camera: "固定机位",
    camera_motion: { primary: "static", relation: "simultaneous" },
    composition: "人物居中偏右，胸部以上清晰构图",
    image_description: "小禾站在柜台前，正面微仰起头看向面馆老板，神情专注",
    action: "小禾微微抬起右手指向门外",
    actions: [{
      action_id: "A1",
      actor_id: "C1",
      body_part: "右手",
      verb: "指向",
      target_id: "门外",
      source_position: "胸前",
      target_position: "斜上方",
      state_before: "手垂在胸前",
      state_after: "手指指向门外",
    }],
    action_phases: [
      {
        t: "0-4s",
        actor: "C1",
        action_id: "A1",
        moving_parts: ["右手", "嘴唇"],
        motion: "小禾抬起右手指向门外并开口说话",
        amplitude: "small",
        speed: "steady",
        still_parts: ["头部以外身体"],
        contact_points: ["左脚接触地面", "右脚接触地面"],
        start_posture: "standing",
        end_posture: "standing",
        support: "双脚支撑地面",
      },
      {
        t: "4-8s",
        actor: "C1",
        action_id: "A1",
        moving_parts: ["嘴唇", "眼神"],
        motion: "小禾保持手势说完台词，眼眶微红",
        amplitude: "small",
        speed: "steady",
        still_parts: ["双肩"],
        contact_points: ["右手举在胸前", "双脚站稳地面"],
        start_posture: "standing",
        end_posture: "standing",
        support: "双脚支撑地面",
      },
    ],
    subjects: [{
      id: "C1",
      asset_id: "C1",
      name: "小禾",
      count: 1,
      posture: "standing",
      support: "双脚支撑地面",
      contact_points: ["左脚接触地面", "右脚接触地面"],
    }],
    start_state: {
      position_facing: "柜台前正面朝向镜头",
      posture: "standing",
      held_props: [],
      characters: { C1: { position_facing: "柜台前正面朝向镜头", posture: "standing", held_props: [] } },
      props: {},
    },
    end_state: {
      position_facing: "柜台前正面朝向镜头",
      posture: "standing",
      held_props: [],
      characters: { C1: { position_facing: "柜台前正面朝向镜头", posture: "standing", held_props: [] } },
      props: {},
    },
    expression: "眼含泪光，神情急切",
    lighting: "灰白阴天自然散射光，面部柔和受光",
    dialogue: "老板叔叔，你还没看见我给爸爸画的画呢！",
    dialogue_mode: "on_screen",
    facial_orientation: "正面",
    dialogue_speaker: "小禾",
    voice_profile: { timbre: "清脆童声", speaking_rate: "normal" },
    ...overrides,
  })
}

test("Layer 1: on_screen lip-sync lock blocks wide framing, back orientation, and cutaways", () => {
  const wide = validateIntentSlots(zhShot({ shot_size: "全景" }), { durationSec: 8, modality: "t2v", assets: zhAssets })
  assert.match(wide.errors.join(" "), /on_screen 口型对白镜头景别仅允许特写、近景或中近景/)

  const back = validateIntentSlots(zhShot({ facial_orientation: "侧背", image_description: "小禾侧背低头贴画" }), { durationSec: 8, modality: "t2v", assets: zhAssets })
  assert.match(back.errors.join(" "), /正面或3\/4前侧/)

  const cutaway = validateIntentSlots(zhShot({ image_description: "小禾正面说话，眼泪掉在裤腿上" }), { durationSec: 8, modality: "t2v", assets: zhAssets })
  assert.match(cutaway.errors.join(" "), /禁止切镜或夹带手部\/脚部\/裤腿\/道具空镜/)
})

test("Layer 1: framing-bodypart-cameraAngle mutual exclusion catches close-up feet and low-angle look-up", () => {
  const feetInCloseUp = validateIntentSlots(
    zhShot({ image_description: "近景拍小禾双脚接触地面站在门前" }),
    { durationSec: 8, modality: "t2v", assets: zhAssets }
  )
  assert.match(feetInCloseUp.errors.join(" "), /景别裁切越界/)

  const lowAngleLookUp = validateIntentSlots(
    zhShot({ angle: "仰视", image_description: "小禾仰起头看向面馆老板" }),
    { durationSec: 8, modality: "t2v", assets: zhAssets }
  )
  assert.match(lowAngleLookUp.errors.join(" "), /机位与视线物理互斥/)

  const highAngleLookDown = validateIntentSlots(
    zhShot({ angle: "俯视", image_description: "小禾低头看墓碑，需要拍清面部表情" }),
    { durationSec: 8, modality: "t2v", assets: zhAssets }
  )
  assert.match(highAngleLookDown.errors.join(" "), /机位与视线物理互斥/)
})

test("Layer 1: dialogue-duration pacing rejects 18 chars in 3s and 43 chars in 15s", () => {
  const line18 = "老板叔叔你还没看见我给爸爸画的画呢呀" // 18 Chinese chars
  const pacing18 = computeDialogueMinDuration(zhShot({ dialogue: line18, voice_profile: { timbre: "儿童哭腔", speaking_rate: "slow" } }))
  assert.equal(pacing18.char_count, 18)
  assert.equal(pacing18.min_duration_sec, 7.5)

  const shortShot = validateIntentSlots(
    zhShot({ duration_sec: 3, dialogue: line18, voice_profile: { timbre: "儿童哭腔", speaking_rate: "slow" } }),
    { durationSec: 3, modality: "t2v", assets: zhAssets }
  )
  assert.match(shortShot.errors.join(" "), /台词时长超载/)

  const line43 = "爸爸你不是说过等秋天叶子黄了就回来接我吗我每天都在路口等你为什么到现在还不回家呀我都把画贴好了" // 45 chars
  const longOverload = validateIntentSlots(
    zhShot({ duration_sec: 15, dialogue: line43, voice_profile: { timbre: "儿童哭腔", speaking_rate: "slow" } }),
    { durationSec: 15, modality: "t2v", assets: zhAssets }
  )
  assert.match(longOverload.errors.join(" "), /台词时长超载/)
})

test("Layer 2: compiler eliminates skeleton raw-concat, localizes enums, separates negatives, and arbitrates global style", () => {
  const conflictingGlobal = "深秋金黄色调，电影剧照，极度丝滑切镜，多机位切换，写实电影质感，35mm柯达胶片颗粒，浅景深，真实皮肤质感，超高画质8K"
  const shot = zhShot({
    global_style: conflictingGlobal,
    dialogue: "你还没看见呢“", // intentionally malformed quote in raw input to verify normalization
  })
  const compiled = compileShotPrompt(shot, {
    vendor: zhVendor,
    modality: "t2v",
    assets: zhAssets,
  })
  assert.equal(compiled.status, "success", JSON.stringify(compiled.errors))
  const text = compiled.compiled_prompt
  // No raw skeleton or below-waist leakage in close-up
  assert.doesNotMatch(text, /保持静止的部位为|双脚支撑地面|左脚接触地面|右脚接触地面/)
  // No raw English enum leaks
  assert.doesNotMatch(text, /\b(normal|small|steady|standing|on_screen)\b/)
  assert.match(text, /正常语速/)
  // Global style conflict stripped and compressed
  assert.doesNotMatch(text, /深秋金黄色调|电影剧照|极度丝滑切镜|多机位/)
  // Lip-sync dynamic trigger + tail tag + paired Chinese quotes
  assert.match(text, /嘴唇清晰张合，自然的眨眼与呼吸微动/)
  assert.match(text, /“你还没看见呢”/)
  assert.match(text, /人物真实同步张嘴说话，口型与语音精准匹配，非画外音旁白/)
  // Negative anti-duplication moved out of positive prompt
  assert.doesNotMatch(text, /不出现分身|镜像或重复主体/)
  assert.match(text, /单人画面/)
  assert.match(compiled.negative_prompt || "", /不出现分身/)
})

test("Layer 2: arbitrateGlobalStyle compresses prefix to <= 35 Chinese chars", () => {
  const out = arbitrateGlobalStyle(
    "深秋金黄色调，电影剧照，极度丝滑切镜，写实电影质感，35mm柯达胶片颗粒，浅景深，真实皮肤质感，极高细节纹理，自然微光层次",
    { lighting: "灰白阴天光", camera: "固定机位", dialogue_mode: "on_screen", dialogue: "你好" },
    "zh"
  )
  assert.ok([...out].length <= 35, `Expected <= 35 chars, got ${[...out].length}: ${out}`)
  assert.doesNotMatch(out, /深秋金黄|电影剧照|丝滑切镜/)
})

test("Layer 2: lintCompiledPrompt catches unclosed quotes, duplicate nouns, enums, cross-layer conflicts, and anchor drift", () => {
  const unclosed = lintCompiledPrompt("小禾说道：你还没看见呢“", {}, { lang: "zh" })
  assert.equal(unclosed.ok, false)
  assert.match(unclosed.errors.join(" "), /引号未闭合/)

  const duplicate = lintCompiledPrompt("小禾抬头看向老板老板，神情紧张。", {}, { lang: "zh" })
  assert.equal(duplicate.ok, false)
  assert.match(duplicate.errors.join(" "), /槽位重复词：老板老板/)

  const enumLeak = lintCompiledPrompt("小禾 normal 开口说道：“你好”", {}, { lang: "zh" })
  assert.equal(enumLeak.ok, false)
  assert.match(enumLeak.errors.join(" "), /英文枚举：normal/)

  const crossConflict = lintCompiledPrompt("近景，仰视，小禾仰起头，双脚接触地面，电影剧照，保持静止，开口说道：“你好”，不出现分身。", { shot_size: "近景" }, { lang: "zh" })
  assert.equal(crossConflict.ok, false)
  assert.match(crossConflict.errors.join(" "), /景别与身体描写冲突/)
  assert.match(crossConflict.errors.join(" "), /机位与视线冲突/)
  assert.match(crossConflict.errors.join(" "), /口型与静态词冲突/)
  assert.match(crossConflict.errors.join(" "), /正负向词未隔离/)

  const anchorDrift = lintCompiledPrompt(
    "@[char_xiaohe] 开口说道：“你好”，音色 @[voice_boss]",
    { dialogue_speaker: "小禾", subjects: [{ asset_id: "C1", name: "小禾" }], voice_profile: { character_id: "C2" } },
    { lang: "zh" }
  )
  assert.equal(anchorDrift.ok, false)
  assert.match(anchorDrift.errors.join(" "), /锚点一致性冲突/)
})

test("Layer 3: roles 04/12 carry storyboard lock and role 11 carries compiler lock cleanly separated", async () => {
  const roles = JSON.parse(await readFile(new URL("../src/crew/data/roles.json", import.meta.url), "utf8"))
  const r04 = roles.find((r) => r.id === "04")
  const r11 = roles.find((r) => r.id === "11")
  const r12 = roles.find((r) => r.id === "12")
  assert.match(r04.system, /\[分镜层硬约束：口型与空间一致性\]/)
  assert.doesNotMatch(r04.system, /\[视频提示词编译硬约束：自然语言与口型触发\]/)
  assert.match(r12.system, /\[分镜层硬约束：口型与空间一致性\]/)
  assert.match(r11.system, /\[视频提示词编译硬约束：自然语言与口型触发\]/)
  assert.doesNotMatch(r11.system, /\[分镜层硬约束：口型与空间一致性\]/)
})
