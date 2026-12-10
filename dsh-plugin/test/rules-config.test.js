import test from "node:test"
import assert from "node:assert/strict"
import { buildShortDramaLawsText, resolveDialogueBudget, resolveDurationPolicy } from "../src/rules-config.mjs"

test("one genre table supplies dialogue ceilings and golden-finger policy", () => {
  const intrigue = resolveDialogueBudget("古装权谋")
  assert.deepEqual(
    [intrigue.targetTurn, intrigue.maxExchange, intrigue.hardTurn, intrigue.requireGoldenFinger],
    [28, 56, 40, false],
  )
  const family = resolveDialogueBudget("家庭伦理")
  assert.equal(family.requireGoldenFinger, false)
  assert.equal(family.targetTurn, 24)
  const revenge = resolveDialogueBudget("复仇爽剧")
  assert.equal(revenge.requireGoldenFinger, true)
  assert.match(buildShortDramaLawsText("都市情感"), /不要求金手指/)
  assert.doesNotMatch(buildShortDramaLawsText("重生"), /不要求金手指/)
})

test("duration policy keeps auto flexible and honors an explicit shot budget", () => {
  assert.equal(resolveDurationPolicy("auto").max, 15)
  assert.equal(resolveDurationPolicy("3-5s").max, 5)
  assert.equal(resolveDurationPolicy("6-8s", 12).max, 12)
})
