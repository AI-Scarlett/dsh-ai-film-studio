import test from "node:test"
import assert from "node:assert/strict"
import {
  auditShotTiming,
  estimateDialogueTiming,
  inferTone,
  normalizeShotDuration,
  parseDurationInteger,
  recommendShotDuration,
} from "../src/storyboard/timing.mjs"

test("a short line is timed at normal Chinese speech rate", () => {
  const timing = estimateDialogueTiming("顾言：你来了。")
  assert.equal(timing.characters, 3)
  assert.equal(timing.rate, 4.2)
  assert.ok(timing.total_seconds > 0.5 && timing.total_seconds < 2)
  assert.equal(timing.tone, "平静")
})

test("tone and punctuation change the speech estimate", () => {
  assert.equal(inferTone("顾言：你……真的要走？"), "哽咽")
  assert.equal(inferTone("赵明：给我滚！"), "爆发")
  const slow = estimateDialogueTiming("顾言：你……真的要走？", { tone: "哽咽" })
  const fast = estimateDialogueTiming("顾言：你……真的要走？", { tone: "急促" })
  assert.ok(slow.total_seconds > fast.total_seconds)
})

test("a line longer than the duration budget is flagged", () => {
  const dialogue = "赵明：这可是乐团首席当年用过的定制琴箱，德国进口胡桃木的，你一个打杂的实习生敢偷公司资产？"
  const recommendation = recommendShotDuration({
    dialogue,
    action: "赵明一把夺过琴箱，掀开盖子",
    budget: { min: 3, max: 5 },
  })
  assert.equal(recommendation.over_budget, true)
  assert.ok(recommendation.needed_seconds > 5)
  const audit = auditShotTiming({
    dialogue,
    action: "赵明一把夺过琴箱，掀开盖子",
    duration_sec: 4,
    budget: { min: 3, max: 5 },
  })
  assert.equal(audit.warning, true)
  assert.ok(audit.shortfall_seconds > 0)
})

test("shot duration helpers constrain durations to integer seconds without decimals", () => {
  assert.equal(parseDurationInteger(4.4), 4)
  assert.equal(parseDurationInteger(4.6), 5)
  assert.equal(parseDurationInteger("3.7s"), 4)
  assert.equal(parseDurationInteger("5秒"), 5)
  assert.equal(normalizeShotDuration(3.6, { min: 2, max: 5 }), 4)
  assert.equal(normalizeShotDuration(9.8, { min: 3, max: 5 }), 5)
  assert.equal(normalizeShotDuration(0.2, { min: 2, max: 5 }), 3)
  const audit = auditShotTiming({
    dialogue: "顾言：好。",
    action: "顾言点头",
    duration_sec: "4.5s",
    budget: { min: 3, max: 5 },
  })
  assert.equal(audit.duration_seconds, 5)
  assert.equal(Number.isInteger(audit.duration_seconds), true)
  assert.equal(Number.isInteger(audit.recommended_seconds), true)
})
