import test from 'node:test'
import assert from 'node:assert/strict'
import {planProduction} from '../src/production/plan.mjs'
import {auditDelivery,parsePack} from '../src/production/audit.mjs'
import {precheckDelivery} from '../src/production/delivery-precheck.mjs'

const line='主簿白：“群情欲府君先入廨。”'
const lines=[line,'陈曰：“武王式商容之闾，席不暇暖。','吾之礼贤，有何不可！”']
const text=['剧本正文',...lines.map(t=>'旁白：'+t)].join('\n')
const options={audioMode:'native_sync',modality:'t2v',vendor:'seedance25@vercel-gateway'}
const fence='\x60\x60\x60'
const block=(body,duration=8)=>['### 镜头 A｜'+duration+'秒',fence+'text','overall_soundscape: '+body,fence].join('\n')

test('nested narration and quotation halves survive native rendering and a fresh fenced import',async()=>{
  const result=await planProduction({text,options},{adaptive:true})
  assert.equal(result.status,'draft',JSON.stringify(result.issues))
  assert.deepEqual(parsePack(result.markdown).map(c=>c.dialogue),lines)
  const check=precheckDelivery(result.markdown,{full:true})
  assert.equal(check.ok,true,JSON.stringify(check.failures))
  const {originalAudit}=await planProduction({text,options,pack:result.markdown},{adaptive:true})
  assert.equal(originalAudit.ok,true,JSON.stringify(originalAudit.issues))
  assert.equal(originalAudit.coverage.dialogues.covered,lines.length)
  for(const [a,b] of [['主簿白','主簿道'],['群情','群臣'],['不可！””','不可！”']]){
    const altered=structuredClone(result.clips)
    const clip=altered.find(c=>c.prompt.includes(a))
    clip.prompt=clip.prompt.replace(a,b)
    assert.ok(auditDelivery(result.source,altered).issues.some(i=>i.code==='dialogue_changed'),a)
    const bad=parsePack(result.markdown.replaceAll(a,b))
    assert.ok(auditDelivery(result.source,bad).issues.some(i=>i.code==='dialogue_missing'),a)
  }
})

test('same-style inner turns retain their tails without swallowing a neighbouring turn or audio cue',()=>{
  for(const [a,b] of [['“','”'],['「','」'],['『','』']]){
    const nested='他说'+a+'进来'+b+'，又说'+a+'请坐'+b+'。'
    const sound='旁白：'+a+nested+b+'。甲：'+a+'好。'+b+'。环境音：落桶声避开“请坐”字头。'
    assert.equal(parsePack(block(sound))[0].dialogue,nested+'好。')
  }
  // The spoken attribution itself pushes this turn beyond three seconds.
  const rushed=parsePack(block('旁白：“主簿白：“进。””',3))
  assert.ok(auditDelivery({},rushed).issues.some(i=>i.code==='dialogue_too_long'))
  assert.equal(parsePack(block('旁白：“主簿白：“进。””甲：“好。”'))[0].dialogue,'主簿白：“进。”好。')
})

test('unit imports time the whole nested voice-over once and still flag short speech windows',()=>{
  const pack=['#### U1 [8s] [00:00–00:08]',fence+'text','[00:00-00:08] 0s-2s 旁白：“'+line+'”',fence].join('\n')
  const [u]=parsePack(pack)
  assert.deepEqual(u.turns.map(t=>t.text),[line])
  assert.deepEqual(u.speechWindows.map(w=>[w.text,w.start,w.end,w.voiceOver]),[[line,0,2,true]])
  assert.ok(u.unitIssues.some(i=>i.code==='speech_budget'))
})
