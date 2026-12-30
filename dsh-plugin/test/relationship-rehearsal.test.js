import test from 'node:test'
import assert from 'node:assert/strict'
import {autoCrewFields,autoCrewSchema} from '../src/crew/judgement.mjs'
import {ROLES} from '../src/crew/roles.mjs'
import {buildSystemPrompt} from '../src/crew/system-prompt.mjs'
import {castTargets,checkLiteraryEvidence} from '../src/literary-review.mjs'

test('03 automatic prompt separates initial goals, later choices and each side of a relationship',()=>{
  const role=ROLES.find(r=>r.id==='03')
  const prompt=buildSystemPrompt({role,project:{auto_draft:true}})
  const draft=JSON.parse(prompt.split('\n').find(line=>line.startsWith('{"status":')))
  assert.equal(draft.status,'REVIEW')
  assert.deepEqual(autoCrewFields(role.id),['characters','relations'])
  const [person]=draft.characters
  for(const value of [person.behavior,person.distinctive_details,person.psychology.desire,
    person.psychology.fear,person.psychology.arc,person.voice_profile.voice_id,
    person.voice_profile.timbre,person.voice_profile.basis])assert.equal(value,'')
  for(const key of ['actual_relation','knowledge_boundary','power_balance','public_goals',
    'unspoken_concerns','change_trigger'])assert.equal(draft.relations[0][key],'',key)
  assert.match(prompt,/换人测试.*独角戏.*不虚构对手/u)
  assert.match(prompt,/开场可证.*不能倒填/u)
  assert.match(prompt,/双方在触发前后.*触发在先.*反应在后/u)
  assert.match(prompt,/缺证.*原文未明/u)
  assert.match(prompt,/跨镜稳定的音色.*禁用镜号.*不替无声者加台词/u)
  for(const other of ROLES.filter(r=>r.id!==role.id)){
    assert.doesNotMatch(autoCrewSchema(other.id),/knowledge_boundary|unspoken_concerns/u)
  }
})

test('03 review can cite an observed action and still rejects invented or missing evidence',()=>{
  const template=JSON.parse(autoCrewSchema('03').split('\n')[0]).characters[0]
  const targets=castTargets([
    {...template,tier:'A',name:'拾荒人',behavior:'把半张票递进窗口'},
    {...template,tier:'B',name:'售票员',behavior:'揭开验票机上的红纸'}
  ])
  const checks=[
    ['C1','半张票','只有捡票的人不确定票是否有效','听到拒收后仍递出票，冒着被误会的风险'],
    ['C2','揭开验票机','售票员才能解开封条重新验票','看到残票后破例开机，需独自解释封条破损']
  ]
  const verified=checkLiteraryEvidence(targets,checks)
  assert.deepEqual(verified.map(r=>r.quote),['半张票','揭开验票机'])
  assert.match(checkLiteraryEvidence(targets,[[checks[0][0],'完整车票',...checks[0].slice(2)],checks[1]]),/C1.*引文/u)
  assert.match(checkLiteraryEvidence(targets,[checks[0],checks[1].slice(0,3)]),/C2/u)
})
