import test from "node:test"
import assert from "node:assert/strict"
import {profileFixture} from './story-profiles.test.js'
import { STORY_BIBLE_JSON_SCHEMA, developStory, dialogueRoom, estimateStorySeconds, narrativeLengthBand, validateStoryBible } from "../src/story-development.mjs"

const asset_bible=profileFixture()
asset_bible.scenes[0].name='地铁站'
asset_bible.scenes[0].en.name='Subway station'
Object.assign(asset_bible.props[0],{name:'钥匙',material:'黄铜',color:'金色',shape:'圆头',size:'6×2cm'})
Object.assign(asset_bible.props[0].en,{name:'Key',material:'brass',color:'gold',shape:'round'})
asset_bible.timeline=[{id:'T1',date:'1998-09-01',scene:'地铁站',characters:['林夏'],props:['钥匙'],changes:[]}]
const bible = {
  character_bios:[{name:'林夏',tier:'A',portrait:'瘦削直背',background:'站内工作',inner:'警觉却急于求证',relationships:'对站长有所保留',choice:'交出监控暴露自己的发现',behavior:'用工牌打开检修门',evidence:'林夏用自己的工牌'}],
  asset_bible,
  project_setup: { logline: "林夏必须在雨停前找到钥匙。", budget_lock: { max_a_tier_characters: 3, max_core_scenes: 2, max_core_props: 2 } },
  world_and_assets: {
    characters: [{ char_id: "CHAR_01", name: "林夏", visual_lock:'【人物锁】林夏｜26岁｜165cm｜瘦削直背｜圆脸细眉｜黑短发｜蓝衣｜Lin Xia, 26, 165cm, slim upright, round face, thin brows, short black hair, blue shirt', tier: "A", voice_profile: { education_and_vocab: "中学", sentence_habit: "短句", tone_to_others: {}, forbidden_words: [] } }],
    core_scenes: [{ scene_id: "LOC_01", name: "地铁站",visual_lock:'【场景锁】地铁站｜60×12×4m｜东门｜铁闸｜Station 60×12×4m, east door, iron gate' }],
    core_props: [{ prop_id: "PROP_01", name: "钥匙", physical_material: "黄铜",visual_lock:'【道具锁】钥匙｜6×2cm｜金色｜黄铜｜圆头｜Gold brass round key 6×2cm' }],
  },
  era_env_lock: {
    exact_era: "1998年秋",
    region_and_climate: "南方城市，梅雨已过",
    social_class_env: "城市工薪",
    visual_tone: "钠灯偏黄，潮湿水泥",
    era_tech_rules: { allowed_tech: ["BP机", "磁卡"], anachronism_blacklist: ["智能手机"] },
    era_dialogue_rules: { register: "简短、克制的九十年代口语", forbidden_terms: ["yyds"] },
  },
  five_act_narrative: {
    act_1_setup: `${"雨夜的地铁站空无一人。林夏发现一把没有主人的黄铜钥匙，检票闸门却在她面前反复打开。".repeat(4)}林夏：「谁的。」`,
    act_2_escalation: `${"她每次用钥匙都会看见三年前被删除的监控。站长拦住出口，把钥匙换成一把不能打开任何门的仿制品。".repeat(3)}站长：「放下。」`,
    act_3_twist: `${"仿制品边缘的裂纹暴露它只是黄铜外壳。真正的钥匙一直挂在林夏自己的工牌上，第一幕的工牌就是伏笔。".repeat(3)}林夏：『工牌一直在我身上。』`,
    act_4_climax: `${"林夏用自己的工牌打开检修门，把被调包的监控交还给站长。两人在关闭的闸门前停下。".repeat(3)}站长：「你早知道。」`,
    act_5_resolution: `${"雨停时闸门终于关闭。最后画面停在工牌反光里的另一双眼睛，留下谁还在看的悬念。".repeat(3)}林夏：「还有人。」`,
  },
  visual_events: [
    {
      event_id: "EV_01",
      description: "林夏用工牌打开检修门并交还监控",
      scene_id: "LOC_01",
      importance: "core",
      required_visual_evidence: ["林夏用工牌打开检修门"],
      required_characters: ["CHAR_01"],
      required_props: ["PROP_01"],
      required_actions: ["打开检修门"],
      preconditions: { gate: "closed" },
      end_state: { gate: "open" },
    },
  ],
}

test("Story Bible request carries a machine-readable JSON Schema alongside a strict prompt contract", async () => {
  assert.equal(STORY_BIBLE_JSON_SCHEMA.name, "film_story_bible")
  assert.ok(STORY_BIBLE_JSON_SCHEMA.schema.properties.five_act_narrative.required.includes("act_5_resolution"))
  const received = []
  const bridge = { completeJson: async (request) => {
    received.push(request)
    if (String(request.label || "").includes("责编")) return { checks: ["DRAMA_SLOW_OPENING", "DRAMA_TALK_ONLY", "DRAMA_NO_FORESHADOW", "DRAMA_FLAT_ENDING", "AI_BUDGET_EXCEEDED", "AI_PHYSICS_PITFALL", "AI_MATERIAL_LOGIC_ERR", "AI_SAFETY_VIOLATION", "AI_ERA_ANACHRONISM"].map((rule_id) => ({ rule_id, status: "PASS", evidence: rule_id==="DRAMA_FLAT_ENDING"?"雨停时闸门终于关闭":"雨夜", fix_instruction: "" })), summary_feedback: "通过" }
    if (String(request.label || "").includes("节拍")) return { beat_sheet: [{ beat_id: "B01", event_ids:["EV_01"], episode_no: 1, involved_scene_id: "LOC_01", involved_prop_ids: ["PROP_01"], key_event:"林夏打开检修门", cliffhanger: "谁在看" }], episode_outlines: [{episode_no:1,summary:"雨夜寻找钥匙"}] }
    return structuredClone(bible)
  } }
  const result = await developStory(bridge, { logline_idea: "雨夜钥匙", episode_count: 1, duration: "60-90 秒" })
  assert.equal(result.status, "COMPLETED")
  assert.deepEqual(received[0].responseFormat.json_schema, STORY_BIBLE_JSON_SCHEMA)
  assert.equal(received[0].temperature, 0.15)
  assert.match(received.find(r=>r.label.includes("责编")).system,/只计 world_and_assets\.core_props.*props 是全量清单/u)
})

test("story bible precheck blocks screenplay language and illegal budgets", () => {
  assert.equal(validateStoryBible(bible, { episode_count: 1, duration: "60-90 秒" }).ok, true)
  const illegal = structuredClone(bible)
  illegal.five_act_narrative.act_1_setup = "第1场 内景。特写推镜头。"
  assert.equal(validateStoryBible(illegal, { episode_count: 1, duration: "60-90 秒" }).ok, false)
})

test("story development keeps developer and reviewer calls independent and locks the bible", async () => {
  const calls = []
  const bridge = { completeJson: async (request) => {
    calls.push(request.label)
    if (request.label.includes("责编")) {
      return { checks: ["DRAMA_SLOW_OPENING", "DRAMA_TALK_ONLY", "DRAMA_NO_FORESHADOW", "DRAMA_FLAT_ENDING", "AI_BUDGET_EXCEEDED", "AI_PHYSICS_PITFALL", "AI_MATERIAL_LOGIC_ERR", "AI_SAFETY_VIOLATION", "AI_ERA_ANACHRONISM"].map((rule_id) => ({ rule_id, status: "PASS", evidence:rule_id==="DRAMA_FLAT_ENDING"?"雨停时闸门终于关闭":"雨夜" })), summary_feedback: "通过" }
    }
    if (request.label.includes("节拍")) {
      return { beat_sheet: [{ beat_id: "B01", event_ids:["EV_01"], episode_no: 1, involved_scene_id: "LOC_01", involved_prop_ids: ["PROP_01"], key_event: "林夏打开检修门。", cliffhanger: "工牌里还有一双眼睛。" }], episode_outlines: [{ episode_no: 1, ending_cliffhanger: "谁在看。" }] }
    }
    return structuredClone(bible)
  } }
  const stages = []
  const result = await developStory(bridge, { logline_idea: "雨夜钥匙", episode_count: 1, duration: "60-90 秒" }, { onProgress: (progress) => stages.push(progress.stage) })
  assert.equal(result.status, "COMPLETED")
  assert.equal(result.bible.is_locked, true)
  assert.deepEqual(result.handoff.screenwriter.bible.character_bios,bible.character_bios)
  assert.ok(result.bible.bio_version)
  assert.deepEqual(stages, ["INIT", "DRAFTING_BIBLE", "PRE_CHECK", "GATE0_REVIEW", "STRUCTURING", "COMPLETED"])
  assert.ok(calls.some((label) => label.startsWith("故事策划师")))
  assert.ok(calls.some((label) => label.startsWith("故事责编")))
})

test("story time adds silent action, dialogue and monologue instead of counting every character", () => {
  const band = narrativeLengthBand({ episode_count: 1, duration: "3-5 分钟" })
  assert.equal(band.dialogue.min, 189)
  assert.equal(band.dialogue.max, 693)
  assert.equal(band.monologue.max, 216)
  const sample = "林夏推开门。「是你。」站长：「不是。」"
  const timing = estimateStorySeconds({ action: 22, dialogue: 5, monologue: 5 })
  assert.ok(Math.abs(timing.totalSeconds - (22 / 12 + 5 / 4.2 + 5 / 3.6)) < 0.01)
  const fitted = validateStoryBible(bible, { episode_count: 1, duration: "60-90 秒" })
  assert.equal(fitted.ok, true, JSON.stringify(fitted.errors))
  const tooLong = validateStoryBible(bible, { episode_count: 1, duration: "20-30 秒" })
  assert.equal(tooLong.ok, false)
  assert.ok(tooLong.errors.some((item) => item.code === "LENGTH" || item.code === "DIALOGUE_LENGTH"))
  const talky = structuredClone(bible)
  talky.five_act_narrative.act_1_setup += "林夏：「我看见你手里拿着那把钥匙。」"
  const visual = validateStoryBible(talky, { episode_count: 1, duration: "60-90 秒", genre: "家庭伦理" })
  assert.ok(visual.errors.some((item) => item.code === "VISUAL_SPEECH"))
  const phone = structuredClone(bible)
  phone.five_act_narrative.act_1_setup += "林夏对着听筒：「车站有人。」"
  const allowed = validateStoryBible(phone, { episode_count: 1, duration: "60-90 秒", genre: "悬疑" })
  assert.equal(allowed.errors.some((item) => item.code === "VISUAL_SPEECH"), false)
  assert.equal(dialogueRoom({ genre: "古装权谋" }).turn, 28)
  assert.equal(dialogueRoom({ genre: "古装权谋" }).hardTurn, 40)
  assert.equal(dialogueRoom({ genre: "热血打斗" }).turn, 12)
  assert.equal(dialogueRoom({ genre: "家庭伦理" }).turn, 24)
  void sample
})

test("story bible rejects a vague era and locked slang", () => {
  const illegal = structuredClone(bible)
  illegal.era_env_lock.exact_era = "现代"
  illegal.five_act_narrative.act_5_resolution = `${illegal.five_act_narrative.act_5_resolution} 弹幕都在刷 yyds。`
  const result = validateStoryBible(illegal, { episode_count: 1, duration: "60-90 秒" })
  assert.equal(result.ok, false)
  assert.ok(result.errors.some((item) => item.code === "VAGUE_ERA"))
  assert.ok(result.errors.some((item) => item.code === "ERA_LEXICON"))
})

test("gate 0 aborts after two failed reviews", async () => {
  let reviews = 0
  const bridge = { completeJson: async (request) => {
    if (request.label.includes("责编")) {
      reviews += 1
      return { checks: [{ rule_id: "DRAMA_FLAT_ENDING", status: "FAIL", evidence: "雨停", fix_instruction: "结尾停在工牌反光里的未知眼睛，不要把闸门关上。" }], summary_feedback: "结尾太平" }
    }
    return structuredClone(bible)
  } }
  const result = await developStory(bridge, { logline_idea: "雨夜钥匙", episode_count: 1, duration: "60-90 秒" })
  assert.equal(result.status, "ABORTED")
  assert.equal(result.reason, "GATE0")
  assert.equal(reviews, 2)
  assert.equal(result.review.checks.length, 9)
  assert.ok(result.review.checks.some((item) => item.rule_id === "AI_ERA_ANACHRONISM" && item.status === "FAIL"))
})

test('an authored story survives act segmentation and its cast cannot be replaced by an extractor',async()=>{
  const {bioVersion}=await import('../src/story-biographies.mjs')
  const {narrativeText}=await import('../src/story-development.mjs')
  const body=narrativeText(bible.five_act_narrative).replaceAll('\n','')
  const story={body,character_bios:bible.character_bios,bio_version:bioVersion(body,bible.character_bios)}
  const project={logline_idea:body,story,duration:'60-90 秒'}
  const seen=[]
  const bridge={completeJson:async r=>{
    seen.push(r.label)
    if(r.label.includes('责编'))return {checks:['DRAMA_SLOW_OPENING','DRAMA_TALK_ONLY','DRAMA_NO_FORESHADOW','DRAMA_FLAT_ENDING','AI_BUDGET_EXCEEDED','AI_PHYSICS_PITFALL','AI_MATERIAL_LOGIC_ERR','AI_SAFETY_VIOLATION','AI_ERA_ANACHRONISM'].map((rule_id,i)=>({rule_id,status:'PASS',evidence:i===3?'雨停时闸门终于关闭':'雨夜'}))}
    if(r.label.includes('节拍'))return {beat_sheet:[{beat_id:'B01',event_ids:['EV_01'],episode_no:1,involved_scene_id:'LOC_01',involved_prop_ids:['PROP_01'],key_event:'林夏打开检修门。',cliffhanger:'工牌里还有一双眼睛。'}],episode_outlines:[{episode_no:1,ending_cliffhanger:'谁在看。'}]}
    if(seen.length===1){
      assert.ok(!r.responseFormat.json_schema.schema.required.includes('character_bios'))
      assert.equal(r.responseFormat.json_schema.schema.properties.character_bios,undefined)
      const other=structuredClone(bible)
      other.character_bios[0].inner='另一个人'
      other.five_act_narrative[Object.keys(other.five_act_narrative)[0]]+='私自换了结局。'
      return other
    }
    assert.match(r.prompt,/逐字分幕/)
    return {patches:[{field:'five_act_narrative',value:bible.five_act_narrative}]}
  }}
  const result=await developStory(bridge,project)
  assert.equal(result.status,'COMPLETED',JSON.stringify(result.failed_items))
  assert.equal(result.bible.bio_version,story.bio_version)
  assert.equal(result.bible.story_body,story.body)
  assert.deepEqual(result.bible.character_bios,story.character_bios)
  assert.equal(seen.length,4)
  result.bible.character_bios[0].inner='另一版'
  assert.ok(validateStoryBible(result.bible,result.input).errors.some(e=>e.code==='CHARACTER_BIOS'))
})
