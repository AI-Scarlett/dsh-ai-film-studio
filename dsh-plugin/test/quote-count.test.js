import test from 'node:test'
import assert from 'node:assert/strict'
import {quoteCountBrief} from '../src/crew/quote-count.mjs'

const quote='A fixed point at the end.'
const row={shot_id:'C1',verdict:'REVISION_REQUIRED',issues:[{severity:'B',evidence:'“'+quote+'”与“'+quote+'”',responsible_agent:'06'}]}
const texts=(body=quote)=>new Map([['C1',body],['C2',quote]])
test('同一退回引文只在本镜出现一次，保留证据和结论，不向系统规则写入原句',()=>{
  const before=structuredClone(row)
  const brief=quoteCountBrief([row],texts())
  assert.ok(brief.includes('[[0,0,0,'+(quote.length+3)+',0]]'))
  assert.ok(!brief.includes(quote))
  assert.deepEqual(row,before)
})
test('已通过、真重复、引文缺失或非阻断项都不应提示重复引证',()=>{
  for(const body of [quote+quote,'另一句'])assert.equal(quoteCountBrief([row],texts(body)),'')
  for(const change of [{verdict:'APPROVED'},{issues:[{...row.issues[0],severity:'C'}]},{shot_id:'missing'}])
    assert.equal(quoteCountBrief([{...row,...change}],texts()),'')
})

import {misquotedChecks} from '../src/crew/quote-count.mjs'
test('调度评语误作最终正文引文只给出分析字段路径，不把来源或证据交给补丁',()=>{
 const text=new Map([['A','演员看向身旁']])
 const rows=[{shot_id:'A',combined_check:'“看向身旁”',visual_check:'“错误引文”',issues:[{evidence:'“不能改”'}]}]
 const hint=misquotedChecks(rows,text)
 assert.match(hint,/reviews",0,"visual_check".*只读记录/)
 assert.doesNotMatch(hint,/错误引文|不能改|combined_check/)
 assert.equal(misquotedChecks(rows,new Map([['A','错误引文，看向身旁']])),'')
})
