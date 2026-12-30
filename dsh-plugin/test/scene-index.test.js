import test from 'node:test'
import assert from 'node:assert/strict'
import {parseSource} from '../src/production/source.mjs'
import {writerBrief,writerFacts} from '../src/crew/writer-contract.mjs'

test('分场设定随首个动作保留登记号，发言编号只引用已登记台词',()=>{
  const writer_source=parseSource('第1场\n场景：旧仓库\n方林坐下。\n方林：“到了。”\n方林看表。')
  const p={writer_source}
  const f=writerFacts(p)
  assert.equal(f.beats[0].action,'场景：旧仓库')
  assert.match(writerBrief(p),/场次索引.*E001.*E002.*E003.*E004.*after_dialogue_id/u)
  assert.doesNotMatch(writerBrief(p,['E003','E004']),/场次索引/u)
})
