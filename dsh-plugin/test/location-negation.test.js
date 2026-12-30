import {test} from 'node:test'
import assert from 'node:assert/strict'
import {locationFieldErrors,proseActionErrors} from '../src/story-utterances.mjs'
import {scriptCastGuard} from '../src/production/script-cast.mjs'
const source='《山居图》失传。郡中寺观无画处。'
const body='郡中寺观没有不见其画的地方。'
const findings=(seed,body)=>proseActionErrors(seed,{body,character_bios:[]},body)
test('同地同物从单一否定改成无处不见时须重核，不自动定夺原意',()=>{
 for(const [a,b] of [[source,body],['城中街巷无灯处。','城中街巷无处不见灯。'],['城南寺院无碑处。','城南寺院没有一处不见石碑。']]){
  const issues=findings(a,b)
  assert.equal(issues.length,1)
  assert.match(issues[0],/^body .*否定.*歧义.*事件/u)
 }
})
test('保留原句、不同地点或物件、重复地点、疑问、书名、引文不触发',()=>{
 for(const b of ['郡中寺观无画处。','城外寺观没有不见其画的地方。','郡中寺观没有不见其灯的地方。','郡中寺观没有不见其画的地方吗？','他道：「'+body+'」','他写下〈'+body+'〉。','若'+body])assert.deepEqual(findings(source,b),[])
 for(const a of ['他说：「郡中寺观无画处。」','郡中寺观无不画处。','郡中寺观无画处？','郡中寺观无画处。郡中寺观又遍布图画。','《郡中寺观无画处》记。','郡中寺观无画处，后来郡中寺观遍有画。'])assert.deepEqual(findings(a,body),[])
})
test('剧本同一事件的动作也核对，发言和后期层不在此处重写',()=>{
 const g=scriptCastGuard({original:source,story:source,world:{characters:[]},events:[{event_id:'V1',source_quote:'郡中寺观无画处。'}]})
 const check=(id,patch)=>g.check(id,{line:9,text:body,dialogueIds:[],...patch})
 assert.match(check('V1')||'',/^V1 第9行 .*否定/u)
 assert.equal(check('V2'),undefined)
 assert.equal(check('V1',{dialogueIds:['D1']}),undefined)
 assert.equal(check('V1',{post:true}),undefined)
})
test('古文概述不能占用一个无动作的场景，保留声名背景与有据的同段行动',()=>{
 const source='甲，郡中人也。以制陶擅其名。尝作青瓷。'
 const summary='甲是郡中人，以制陶闻名。'
 const action='他做了一件青瓷。'
 const compare=events=>proseActionErrors(source,{body:summary+action,events})
 assert.match(compare([summary,action])[0]||'',/^events\[0\].*声名.*动作/u)
 assert.deepEqual(compare([summary+action]),[])
 assert.deepEqual(compare(['甲拿起陶罐，以制陶闻名。',action]),[])
 assert.deepEqual(compare(['甲以制陶闻名，递出陶罐。',action]),[])
 assert.deepEqual(compare(['他回答：「我以制陶闻名。」',action]),[])
})
test('只改为处处都有仍需核实，正文依据和引文保留不受影响',()=>{
 assert.equal(findings(source,'郡中寺观皆有其画。').length,1)
 assert.deepEqual(findings(source,'郡中寺观皆有其画的传闻未获证实。'),[])
})
test('场景描述与可见证据中重新引入反义会分别退回，不误报其他物件',()=>{
 const event={source_quote:'郡中寺观无画处。',description:'郡中寺观也没有不见其画的地方。',required_visual_evidence:['郡中寺观皆有其画。'],required_actions:['郡中寺观无画处。']}
 const errors=locationFieldErrors(source,{visual_events:[event,{...event,source_quote:'另一处。'}]})
 assert.deepEqual(errors.map(r=>r.field),['visual_events[0].description','visual_events[0].required_visual_evidence'])
 assert.deepEqual(findings('市内街巷无水处。','市内街巷皆有汽水。'),[])
})
test('事件二次改写的可见证据与道具状态也须保留原文的否定范围',()=>{
 const event={source_quote:'郡中寺观无画处。',description:'郡中寺观无画处。',required_visual_evidence:['郡中寺观均见其画的情况'],required_actions:['呈现郡中寺观中处处可见其画'],end_state:{P1:'郡中寺观没有不见其画的地方。'}}
 const errors=locationFieldErrors(source,{visual_events:[event]})
 assert.deepEqual(errors.map(e=>e.field),['visual_events[0].required_visual_evidence','visual_events[0].required_actions','visual_events[0].end_state.P1'])
})
