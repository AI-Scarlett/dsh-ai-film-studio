import assert from 'node:assert/strict'
import test from 'node:test'
import {timingEvidence} from '../src/story-development.mjs'
import {eventClock} from '../src/story-evidence.mjs'
const short='我'.repeat(59)+'𠮷', long=short+'。'
const event={source_quote:long,description:'他开口。',speech:[{speaker:'小秋',text:short}]}
test('六十一字事件保留全文和实际发言时长，不作为短引文自动解引用',()=>{
 const rows=[{...event,source_quote:short},event]
 const {references,context}=timingEvidence(rows,long)
 assert.equal(context.timing_sources['event:2'],long)
 assert.deepEqual(context.timing_details['event:2'],eventClock(event))
 assert.ok(context.timing_details['event:2'].speechSec>0)
 assert.deepEqual([...references],[['event:1',short]])
 assert.deepEqual(timingEvidence([event],long).context.timing_sources,{'event:1':long})
})
test('缺失、错字、纯数字和正文外长句均不能加入计时依据，原序号不前移',()=>{
 const rows=[{}, {source_quote:long+'错'}, {source_quote:'123'}, event]
 const {references,context}=timingEvidence(rows,long+'123')
 assert.deepEqual(context.timing_sources,{'event:4':long})
 assert.equal(references.size,0)
 assert.deepEqual(timingEvidence([{source_quote:short}],long).context,{timing_sources:{'event:1':short}})
})
