import test from 'node:test'
import assert from 'node:assert/strict'
import {bioErrors,bioRules,bioReview} from '../src/story-biographies.mjs'
const body='小秋说起她的同学小周。'
const role={name:'小周',tier:'B',inner:'',choice:'原文只写他被提及，未写他作出选择或采取行动。',behavior:'原文只记其身份并由小秋提及，未写他出场或采取行动。',evidence:'同学小周'}
const lead={name:'小秋',tier:'A',portrait:'声音轻',inner:'念旧',relationships:'思念同学',choice:'向家人谈起小周',behavior:'提及小周',evidence:'小秋说起'}
const errors=overrides=>bioErrors([lead,{...role,...overrides}],body)
test('仅提及且明说没有选择行为依据，不能充作重要配角的个人选择',()=>{
 for(const choice of [role.choice,'原文未交代其取舍。','仅被提及，未说明本人选择。']){
  const e=errors({choice})
  assert.equal(e.length,1)
  assert.match(e[0],/^character_bios\[1\].*仅被提及/u)
 }
 assert.match(bioRules,/仅被提及/u)
 assert.match(bioReview,/关系方向/u)
})
test('仅提及的功能角色、原文有行动或理解依据、存在选择但结果未载均不自动判错',()=>{
 for(const patch of [{tier:'C'},{inner:'怕触及往事'},{behavior:'未曾上前，却在门外守了一夜。'},{choice:'他决定投信，未交代是否送达。'},{choice:'他无从选择，只能应命。'},{choice:'未交代其选择，但他没有离开。'}])
  assert.deepEqual(errors(patch),[])
})
