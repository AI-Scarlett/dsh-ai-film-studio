import test from 'node:test'
import assert from 'node:assert/strict'
import {sourceRoleGuide,proseActionErrors} from '../src/story-utterances.mjs'
const draft={body:'陈安先发问。陈历向众人打听。',events:[],character_bios:[{name:'陈安'},{name:'陈历'}]}
const errors=(source,d=draft)=>proseActionErrors(source,d).filter(s=>s.includes('逐一询问'))
test('连续问答中先见全名，后续单姓加历问时核实断词及发问者',()=>{
 for(const variant of ['历','歴','歷']){
  const source='陈安问曰：「谁来？」陈'+variant+'问众人，咸云「不知」。'
  assert.match(sourceRoleGuide(source),/逐一询问/u)
  assert.match(errors(source)[0],/character_bios\[1\].name/u)
  assert.deepEqual(errors(source,{...draft,body:'陈安向众人逐一询问。',character_bios:[{name:'陈安'}]}),[])
 }
})
test('不拦另有姓名依据、引文内字样或无同姓前文的真实姓名',()=>{
 for(const source of ['陈安问曰：「陈历问众人。」','陈历问众人。','陈安问曰：「谁来？」陈历问众人。陈历遂归。','陈安问曰：「谁来？」陈历问他。','陈安问曰：「谁来？」赵历问众人。'])
  assert.deepEqual(errors(source),[])
})
import {retrospectiveGuide} from '../src/story-evidence.mjs'
test('追述旧因单独定位，不把人物后来的状态倒填进往事',()=>{
 const events=['仆人去世。','原来，仆人平日在店里帮忙。','他问：「原来他常去这里？」']
 assert.match(retrospectiveGuide(events),/从0计）1可能.*往事发生前.*死亡/u)
 assert.match(sourceRoleGuide('其人遂归。初其人常至此。'),/分条摘录/u)
 assert.equal(retrospectiveGuide(['原来他常去。','原来是他！','「原来他曾去过。」',null]),'')
})
test('长段无引号陈词不按动作扩写，短引语不触发',()=>{
 assert.match(sourceRoleGuide('常曰：'+'为政以德。'.repeat(18)),/不为凑段/u)
 assert.doesNotMatch(sourceRoleGuide('常曰：「为政以德。」'+'众人称是。'.repeat(18)),/不为凑段/u)
})
import {tableCycle,extractionReminders} from '../src/production/story-returns.mjs'
test('仅限已审故事中可回查的动作与道具表循环，旧编号和指令不交给新一轮',()=>{
 const story={body:'掌柜开门。',events:['掌柜开门。']}
 const cycle={code:'REPAIR_CYCLE'}
 const action={rule_id:'EVENT_STATE',status:'FAIL',field:'visual_events.0.required_actions',fix_instruction:'旧动作'}
 const prop={...action,field:'visual_events[0].required_props',fix_instruction:'P99'}
 assert.ok(tableCycle([cycle,action,prop],story))
 const system=extractionReminders([action,prop])
 assert.match(system,/required_actions.*required_props/u)
 assert.doesNotMatch(system,/P99|旧动作/u)
 for(const extra of [{field:'five_act_narrative'},{field:'visual_events.0.source_quote'},{field:'visual_events.1.required_props'},{status:'PASS'},{rule_id:'AI_MATERIAL_LOGIC_ERR'},{fix_instruction:''}])
  assert.equal(tableCycle([cycle,action,{...prop,...extra}],story),false)
 assert.equal(tableCycle([action,prop],story),false)
 assert.equal(tableCycle([cycle,action],{...story,body:'旧版'}),false)
})
