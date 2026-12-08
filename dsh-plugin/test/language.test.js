import test from "node:test"
import assert from "node:assert/strict"
import { buildLanguageBrief, GENRE_PROFILES, GENRE_STORIES, RULE_GENRE_MAP, STYLE_GUIDES, resolveGenreProfile } from "../src/storyboard/language.mjs"

test("the shot-language library covers 20 reference genres plus 3 rule-genre extensions", () => {
  assert.equal(GENRE_PROFILES.length, 23)
  assert.equal(Object.keys(RULE_GENRE_MAP).length, 23)
  assert.ok(GENRE_PROFILES.some((item) => item.id === "revenge"))
  assert.ok(GENRE_PROFILES.some((item) => item.id === "suspense"))
  assert.ok(GENRE_STORIES.family.story.includes("家庭"))
  assert.ok(GENRE_STORIES.revenge.conflict.length > 0)
  for (const profile of GENRE_PROFILES) {
    assert.ok(GENRE_STORIES[profile.id]?.story, `missing story for ${profile.id}`)
  }
  assert.equal(Object.keys(STYLE_GUIDES).length, 10)
  assert.ok(STYLE_GUIDES["01_modern_urban"].story.includes("霸总"))
  for (const profileId of Object.values(RULE_GENRE_MAP)) {
    assert.ok(GENRE_PROFILES.some((item) => item.id === profileId), `missing profile ${profileId}`)
  }
  for (const [ruleId, profileId] of Object.entries(RULE_GENRE_MAP)) {
    assert.equal(resolveGenreProfile({ genreIds: [ruleId] }).id, profileId)
  }
})

test("a selected rule genre resolves to a shot-language profile", () => {
  const revenge = resolveGenreProfile({ genreIds: ["02_revenge_slap"] })
  assert.equal(revenge.id, "revenge")
  const ancient = resolveGenreProfile({ genreIds: [], genreNames: ["古装权谋 / 宫斗"] })
  assert.equal(ancient.id, "palace_intrigue")
  const family = resolveGenreProfile({ genreIds: ["01_family_ethics"] })
  assert.equal(family.id, "family")
})

test("the language brief states baseline, emotion override and per-shot reasoning", () => {
  const brief = buildLanguageBrief({ genreIds: ["02_revenge_slap"], styleId: "01_modern_urban", emotion: "愤怒" })
  assert.match(brief, /题材视觉基线/)
  assert.match(brief, /故事=/)
  assert.match(brief, /核心冲突=/)
  assert.match(brief, /景别基线/)
  assert.match(brief, /适合故事=/)
  assert.match(brief, /情绪→镜头映射/)
  assert.match(brief, /本镜情绪.*愤怒/)
  assert.match(brief, /题材只给视觉基线/)
  assert.match(brief, /language_reason/)
})
