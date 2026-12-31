import test from 'node:test'
import assert from 'node:assert/strict'
import {directorOrder} from '../src/crew/director-order.mjs'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {ROLES} from '../src/crew/roles.mjs'
import {queueRoutes} from '../src/production/dispatch.mjs'

const shot_id='CLIP_002'
const shot={shot_id,dialogue_speaker:'成年儿子',dialogue_ids:['D2'],action:'她停下手。儿子画外音说；她拿起纸盒',
  staging:{speech:{startSec:1.25,endSec:4},timeline:[{cue:'停下手',endSec:1.25},{cue:'拿起纸盒',startSec:4,endSec:5}]}}
test('导演反应不能把发声前结束的唯一动作倒置，否定、别的发言人及未定时段不作推断',()=>{
  const check=(reaction,s=shot)=>directorOrder(s,{reaction}).map(([k])=>k)
  const bad='她在儿子开口后停下手；听完这句后拿起纸盒。'
  assert.deepEqual(check(bad),['reaction'])
  for(const note of ['在儿子开口前停下手','她在邻居说完后停下手','不能在儿子开口后停下手','她停下手，听完这句后拿起纸盒','她在儿子开口后停下手，随后再次停下手'])assert.deepEqual(check(note),[])
  assert.deepEqual(check(bad,{...shot,dialogue_ids:['D1','D2']}),[])
  assert.deepEqual(check(bad,{...shot,staging:{...shot.staging,speech:{startSec:0.25}}}),[])
})
test('两项预排间的表情不能延到第二项之后，允许微笑持续到收势',()=>{
  const s={character_ids:['C1'],dialogue_ids:[],action:'她把手覆在袋子上，望着天笑了。风吹动了袋子的一角。',
    staging:{timeline:[{cue:'把手覆在袋子上',endSec:1.25},{cue:'吹动了袋子的一角',startSec:1.25}]}}
  const order=action=>directorOrder(s,{action}).map(([field])=>field)
  assert.deepEqual(order('把手覆在袋子上；风吹动袋子一角；望着天微笑。'),['action'])
  assert.deepEqual(order('把手覆在袋子上，望着天微笑；风吹动袋子一角。'),[])
  assert.deepEqual(order('把手覆在袋子上；风吹动袋子一角；仍在微笑。'),[])
})
test('镜尾含糊的表情收势不可与表演意图相反地放行',async()=>{
  const run=async end=>reviewCrewBatch({role:ROLES.find(r=>r.id==='11'),batch:[shot],
    draft:{shots:[{shot_id,camera_intent:'固定双人中景',performance_intent:'父亲看着对方，保持浅笑。',
      action_sequence:{起势:'手指扶住茶杯',物理过程:'将茶杯推给客人',落点:end}}]},
    autoDraft:true,checkShot:()=>[],selection:{provider:'fixture',model:'offline'},
    bridge:{stageReview:true,completeJson:async()=>({decision:'pass',issues:[],patches:[]})}})
  await assert.rejects(run('父亲看着对方，浅笑收住。'),/笑容消退/)
  await run('父亲看着对方，保持柔和的浅笑。')
})
test('09 台账缺口定向返回原镜，未知镜号不得扩展至全片',()=>{
  const tasks=new Map(),route=id=>queueRoutes(tasks,'12',[{owner:'09',code:'missing_asset',message:'需补道具持有人状态',shot_ids:[id]}],{shots:[shot]},{'09':{generation_status:'completed'}})
  assert.equal(route('bad'),false)
  assert.equal(route(shot_id),true)
  assert.deepEqual([...tasks.get('09').keys()],[shot_id])
})

test('预排与开口同步的摇头不得在说话前收住',async()=>{
 const timed={shot_id,dialogue_ids:['D1'],dialogue_mode:'on_screen',staging:{speech:{startSec:0.25,endSec:3.1},timeline:[{kind:'gesture',cue:'摇摇头',startSec:0.25,endSec:1.25}]}}
 const run=async text=>reviewCrewBatch({role:ROLES.find(r=>r.id==='11'),batch:[timed],
    draft:{shots:[{shot_id,camera_intent:'固定双人中景',performance_intent:'女孩轻轻摇头',action_sequence:{起势:'她看向门外',物理过程:text,落点:'她微笑着停住'}}]},
    autoDraft:true,checkShot:()=>[],selection:{provider:'fixture',model:'offline'},
    bridge:{stageReview:true,completeJson:async()=>({decision:'pass',issues:[],patches:[]})}})
 await assert.rejects(run('她轻轻摇头，摇头收住时带起浅笑，并说出回应。'),/同步开始摇头/)
 await run('她一边摇头一边开口，摇头收住时还在说话。')
})

import {supportPolarity} from '../src/crew/director-order.mjs'
test('起幅未建立托扶时负面词不能要求保持接触，已接触与后续约束另核',()=>{
 const early='两人尚未建立托扶接触',loss='人物失去托扶接触'
 assert.ok(supportPolarity(early,loss))
 for(const [p,n] of [['已托扶',loss],[early,'提前搀扶'],[early,'行进中失去托扶接触'],['“'+early+'”',loss]])
   assert.equal(supportPolarity(p,n),'')
})
