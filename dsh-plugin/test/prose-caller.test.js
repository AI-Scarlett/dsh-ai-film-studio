import assert from 'node:assert/strict'
import test from 'node:test'
import * as words from '../src/story-utterances.mjs'
import {checkExtraction} from '../src/story-evidence.mjs'

const seed='客人说：「来吧。」每呼小青，鸟便应声而至。'
const body='客人说：「来吧。」有人呼「小青」，鸟便应声而至。'
test('原文仅叙述呼名应答，新添匿名引语须退回核对，不把称名者猜成被呼者',()=>{
 const errors=words.addedCallErrors(seed,body)
 assert.equal(errors.length,1)
 assert.match(errors[0],/第2条.*呼名.*叙述.*应答/u)
 for(const input of [body,'每呼小青，鸟便应声而至。','客人说：「每呼小青，鸟便应声而至。」','客人说：「来吧。」每呼小青，船便开了。'])
  assert.deepEqual(words.addedCallErrors(input,body),[])
 for(const draft of [seed,'客人说：「来吧。」有人呼「小青」，他没有回答。','客人说：「来吧。」有人呼「小红」，鸟便应声而至。'])
  assert.deepEqual(words.addedCallErrors(seed,draft),[])
})

const world_and_assets={characters:['客人','小青','呼唤者'].map(name=>({name,motivation:'呼唤'})),core_scenes:[{}]}
const verify=(speaker,custom=body,locked,split=false)=>{
 const speech=split?[{speaker,text:'小'},{speaker,text:'青'}]:[{speaker,text:'小青'}]
 return checkExtraction({world_and_assets,visual_events:[{speech:[{speaker:'客人',text:'来吧。'}]},{speech}]},{body:custom,locked,events:['来吧','小青']})
}
test('匿名呼名后应声的场景，登记姓名匹配不证明发言者，完整句和分段都检查',()=>{
 for(const split of [false,true]){
  const errors=verify('小青',body,undefined,split)
  assert.equal(errors.length,1)
  assert.match(errors[0].field,split?/^visual_events\.1\.speech$/u:/^visual_events\.1\.speech\.0\.speaker$/u)
  assert.match(errors[0].message,/呼唤者.*被呼/u)
 }
 assert.deepEqual(verify('呼唤者'),[])
 assert.deepEqual(verify('小青',body.replace('有人呼','小青自言自语：')),[])
 assert.deepEqual(verify('小青',body,[{speaker:'小青',text:'小青'}]),[])
})
