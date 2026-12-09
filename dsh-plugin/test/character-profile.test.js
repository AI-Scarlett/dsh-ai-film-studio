import test from "node:test"
import assert from "node:assert/strict"
import {
  CULTURAL_STYLE_PRESETS,
  ETHNICITY_PRESETS,
  culturalStyleAttireHint,
  ethnicityVisualHint,
  formatCharacterProfileLine,
  formatWorldDefaultsBrief,
  hasWorldDefaults,
  normalizeWorldDefaults,
  resolveCharacterProfile,
} from "../src/character-profile.mjs"

test("normalizeWorldDefaults extracts ethnicity and cultural_style aliases", () => {
  assert.deepEqual(normalizeWorldDefaults(null), { ethnicity: "", cultural_style: "" })
  assert.deepEqual(
    normalizeWorldDefaults({ world_defaults: { default_ethnicity: " 东亚裔 / 黄种人 ", costume_style: " 现代都市商务 " } }),
    { ethnicity: "东亚裔 / 黄种人", cultural_style: "现代都市商务" },
  )
  assert.equal(hasWorldDefaults({ ethnicity: "精灵" }), true)
  assert.equal(hasWorldDefaults({}), false)
})

test("resolveCharacterProfile applies character overrides over project world defaults", () => {
  const defaults = { ethnicity: "东亚裔 / 黄种人", cultural_style: "现代都市商务" }
  const inherited = resolveCharacterProfile({ name: "林晚" }, defaults)
  assert.deepEqual(inherited, {
    ethnicity: "东亚裔 / 黄种人",
    cultural_style: "现代都市商务",
    ethnicity_source: "project_default",
    cultural_style_source: "project_default",
  })

  const overridden = resolveCharacterProfile({
    name: "塔里克",
    ethnicity: "中东 / 阿拉伯裔",
    cultural_style: "现代街头休闲",
  }, defaults)
  assert.deepEqual(overridden, {
    ethnicity: "中东 / 阿拉伯裔",
    cultural_style: "现代街头休闲",
    ethnicity_source: "character",
    cultural_style_source: "character",
  })

  const fromCrew07 = resolveCharacterProfile({
    visual_dna_locked: { ethnicity: "精灵" },
    base_reference_sheet_spec: { cultural_style: "西幻贵族 / 骑士铠甲" },
  }, defaults)
  assert.equal(fromCrew07.ethnicity, "精灵")
  assert.equal(fromCrew07.cultural_style, "西幻贵族 / 骑士铠甲")
})

test("preset hints and formatted briefs materialize concrete visual anchors", () => {
  assert.ok(ETHNICITY_PRESETS.length >= 10)
  assert.ok(CULTURAL_STYLE_PRESETS.length >= 8)
  assert.match(ethnicityVisualHint("中东 / 阿拉伯裔"), /小麦色皮肤/)
  assert.match(ethnicityVisualHint("阿拉伯人"), /深邃眼窝/)
  assert.match(culturalStyleAttireHint("中东传统服饰"), /坎杜拉长袍/)

  const brief = formatWorldDefaultsBrief({ ethnicity: "中东 / 阿拉伯裔", cultural_style: "现代都市商务" })
  assert.match(brief, /默认生物族裔\/物种：中东 \/ 阿拉伯裔/)
  assert.match(brief, /参考骨相\/肤色锚点/)
  assert.match(brief, /默认地域文化\/时代服饰体系：现代都市商务/)
  assert.match(brief, /参考服饰体系/)

  const line = formatCharacterProfileLine({ ethnicity: "欧美高加索 / 白种人" }, { cultural_style: "赛博朋克 / 未来机能风" })
  assert.equal(line, "族裔=欧美高加索 / 白种人｜文化服饰=赛博朋克 / 未来机能风")
})
