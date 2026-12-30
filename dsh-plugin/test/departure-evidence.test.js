import assert from 'node:assert/strict'
import test from 'node:test'
import {departureReview} from '../src/crew/reframe-review.mjs'
import {resolveTransitions} from '../src/story-transitions.mjs'
const source={shot_id:'CLIP_001',scene_id:'L1',action:'他遣走同伴'}
const exit=()=>({...source,action:'同伴走出画面。',spatial_lock:{positions:[{character_id:'C1',exit_evidence:'走出画面'}],
 layout:{points:{起点:[0,0],留场:[2,0],离场:[-3,0]}},view:{eye:[1,-4],target:[0,0],hfov:70}}})
test('遣走后的离场证据与本轮视角同步复算，只提供投影',()=>{
 const row=exit(),saved=structuredClone(row)
 const first=departureReview([source],[row])
 assert.match(first,/"current":70.*\[70,\["center","right","left"\]\].*\[60,\["center","right","offscreen"\]\]/u)
 assert.deepEqual(saved,row)
 row.spatial_lock.view.hfov=50
 assert.match(departureReview([source],[row]),/"current":50.*\[50,\["center","offscreen","offscreen"\]\]/u)
})
test('跨场、重号、只下令未离开不能推定已出画',()=>{
 const row=exit()
 for(const rs of [[row,row],[{...row,scene_id:'L2'}],[{...row,action:'他下令遣走同伴。'}]])assert.equal(departureReview([source],rs),'')
 row.spatial_lock.view.hidden={起点:'门后'}
 assert.doesNotMatch(departureReview([source],[row]),/"projected"/u)
})
test('跨空行让审稿者只摘一段，程序仍拒收删除空行的引文',async()=>{
 const lines=['小李跑到院里。','他关上院门。']
 const body=lines.join('\n\n')
 const bible={world_and_assets:{core_props:[],characters:[{character_id:'C1',name:'小李'}]},
 visual_events:lines.map((source_quote,i)=>({event_id:'V'+i,source_quote,preconditions:{C1:'未载'},end_state:{C1:'在院里'}}))}
 for(const [text,quote,ok] of [[body,lines[0],true],[body,lines.join(''),false],[body,lines.join('').slice(1),false],[body+body,lines.join(''),false]]){
  const errors=[{message:'核对',transition:{from:0,to:1,key:'C1'}}]
  const out=await resolveTransitions({bridge:{completeJson:async r=>{assert.match(r.system,/只选一段/u);return {rows:[{id:'T1',kind:'conflict',quote,reason:'起点不明'}]}}},
    prose:{body:text},request:{},bible,errors,round:2,report(){}})
  assert.equal(out.length,0)
  assert.equal(errors[0].evidence?.quote,ok?lines[0]:undefined)
 }
})
