import {test} from 'node:test'
import assert from 'node:assert/strict'
import {scriptCastGuard} from '../src/production/script-cast.mjs'

const world={characters:[{character_id:'C1',name:'小林'}],core_props:[{prop_id:'P2',name:'笔'}]}
const event={event_id:'V4',required_characters:['C1'],source_quote:'小林索笔曰：「别迟了。」',required_props:['P2'],end_state:{P2:'索笔后，原文未交代笔的持有人或位置'}}
const guard=(change={},w=world)=>scriptCastGuard({world:w,events:[{...event,...change}]})
const row=text=>({line:15,text,dialogueIds:[]})
test('索取不等于接手，按事件、人物、实物及行号定位无据持有',()=>{
  const g=guard()
  for(const s of ['小林执笔，将末尾改掉。','小林接过了笔。','小林手持笔。','小林拿起笔。','小林索笔，随后接过笔。'])
    assert.match(g.check('V4',row(s))||'',/V4 第15行.*P2.*索取.*接手/u,s)
  assert.deepEqual(g.pendingTransfers,[{event_id:'V4',prop_id:'P2',name:'笔',quote:event.source_quote,after:event.end_state.P2}])
  const w={...world,core_props:[{id:'P2',name:'钥匙'}]}
  const key=guard({source_quote:'小林向他索要钥匙。',end_state:{P2:'钥匙是否交到小林手中未说明。'}},w)
  assert.match(key.check('V4',row('小林接过钥匙。'))||'',/P2/u)
})
test('不把否定、引语、词内同字、异事件和已有依据判为虚构接手',()=>{
  const g=guard()
  for(const s of ['小林索笔。','小林未执笔。','小林执笔人选尚未定。','小林拿起笔记本。','小林试图拿起笔。','小林欲执笔。','小林说他接过笔。','题字〈小林执笔〉。','小林执笔的画像。','他接过笔。'])
    assert.equal(g.check('V4',row(s)),undefined,s)
  const r=row('小林接过笔。')
  assert.equal(g.check('V2',r),undefined)
  for(const d of [{post:true},{dialogueIds:['D1']}])assert.equal(g.check('V4',{...r,...d}),undefined)
  for(const change of [{required_props:[]},{required_characters:['C1','C2']},{source_quote:'小林搜索笔。'},{source_quote:'小林索笔，接过笔。'},{source_quote:'小林说「索笔」。'},{end_state:{P2:'小林已接过笔，位置未知'}},{end_state:{P2:'小林持笔，原文未交代具体位置'}},{source_quote:'小林索笔，侍者递给他。'},{source_quote:'小林挥笔。'}]){
    assert.equal(guard(change).check('V4',r),undefined,JSON.stringify(change))
  }
})
