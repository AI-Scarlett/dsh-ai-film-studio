import {test} from 'node:test'
import assert from 'node:assert/strict'
import {scriptCastGuard} from '../src/production/script-cast.mjs'
import {parseSource} from '../src/production/source.mjs'
import {buildMaster} from '../src/production/planner.mjs'

const poem='青衫走过青石桥，老马回头踏落花。'
const original='他赠诗曰：「'+poem+'」'
const quote='他赠诗：〈'+poem+'〉'
const event={event_id:'V2',speech:[],source_quote:quote,required_visual_evidence:['完整呈现诗文引文，作为文字而非现场发言。']}
const guard=(source=original,e=event)=>scriptCastGuard({story:quote,original:source,world:{characters:[]},events:[e]})
const action='他赠诗。',card='画内文字：'+poem
const parse=lines=>parseSource(['第1场','场景：赠诗处',...lines].join('\n'))
const check=(lines,g=guard())=>g.writing?.check('V2',parse(lines).events.filter(e=>e.line>2))
test('书面诗不能作为动作交给预排，拆到两行动作也应退回',()=>{
  assert.match(check([action+poem])||'',/动作/u)
  assert.match(check([action,...poem.split('，')])||'',/动作/u)
  assert.match(check([action+poem,card])||'',/动作/u)
})
test('明确要求全诗画内呈现时逐字核对后期文字及同事件动作锚点',()=>{
  for(const lines of [[action],[card,action],[action,card,card],[action,card.replace('马','牛')],[action,'片尾字幕：'+poem]])
    assert.match(check(lines)||'',/画内文字/u)
  assert.equal(check([action,card]),undefined)
  const source=parse([action,card])
  assert.deepEqual(source.postTasks.map(t=>t.text),[poem])
  const master=buildMaster(source)
  assert.ok(master.some(m=>m.eventIds.includes(source.postTasks[0].eventIds[0])))
  assert.ok(master.every(m=>!m.action.includes('老马')))
})
test('吟诵、有发言、无引用或未指定完整展示，不强制生成文字层',()=>{
  for(const g of [guard('他吟诗曰：「'+poem+'」'),guard(original,{...event,speech:[{text:poem}]}),
    guard(original,{...event,source_quote:'他赠诗。'}),guard(original,{...event,required_visual_evidence:['不完整呈现诗文']})])
    assert.equal(check([action],g),undefined)
})
test('同一书面事件已交全文，不能再将整句原诗列为动作',()=>{
  assert.match(check([action,'老马回头踏落花。',card])||'',/动作/u)
  assert.equal(guard().writing.check('V1',parse(['老马回头踏落花。']).events),undefined)
})
test('书信被指定全文展示时也须留在对应事件，普通来信不默认增设文字层',()=>{
  const text='见字如面，故人安好。'
  const story='她复书：〈'+text+'〉'
  const g=scriptCastGuard({story,original:'她复书曰：「'+text+'」',world:{characters:[]},events:[{...event,source_quote:story,required_visual_evidence:['完整展示信文。']}]})
  assert.match(check(['她复书。'],g)||'',/画内文字/u)
  assert.equal(check(['她复书。','画内文字：'+text],g),undefined)
})
test('说明写作内容的动作与单独表演诗句应区分',()=>{
  assert.equal(check(['他写下老马回头踏落花。',card]),undefined)
})
