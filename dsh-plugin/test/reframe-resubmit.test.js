import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewStage} from '../src/stage-review.mjs'
const row=(shot_id,ids)=>({shot_id,scene_id:'L1',spatial_lock:{view:{eye:[0,-5],target:[0,0],hfov:90},layout:{points:{A:[0,0],B:[-2,0]}},
 positions:ids.map(id=>({character_id:id,world_mark:id,screen_side:'auto'})),reference_ids:ids}})
const draft={shots:[row('CLIP_001',['A','B']),row('CLIP_002',['A'])]}
const issue='CLIP_002 B 仍在取景内的B，请保留该人物或核实遮挡、出画和实际离场依据'
const view={path:['shots',1,'spatial_lock','view','hfov'],value:30,basis:'creative'}
const append=(key,value)=>({path:['shots',1,'spatial_lock','positions',1,key],value,basis:'source'})
const repair=patches=>({decision:'repair',issues:[issue],patches})
const mixed=repair([view,append('character_id','B'),append('world_mark','B'),append('screen_side','auto')])
const pass={decision:'pass',issues:[],patches:[]}
function run(answers,seen,opts={}){
 return reviewStage({stage:'crew_director',role_id:'04',selection:{provider:'local',model:'test'},draft,
  validate:d=>d.shots[1].spatial_lock.view.hfov===30?[]:[issue],allowPatch:()=>true,verifyLastRepair:true,
  redesignScope:{key:'shots',ids:draft.shots.map(x=>x.shot_id)},
  bridge:{stageReview:true,completeJson:async req=>{seen.push(JSON.parse(req.prompt));return answers.shift()}},...opts})
}
test('视角能使遗漏站位出画时拒收整批，独立重交视角后仍须复核',async()=>{
 const seen=[],before=structuredClone(draft)
 const result=await run([mixed,repair([view]),pass],seen)
 assert.equal(seen.length,3)
 assert.deepEqual(seen[1].draft,before)
 assert.match(seen[1].feedback.join(),/整批未应用.*hfov.*positions/u)
 assert.ok(seen[1].feedback.join().includes(JSON.stringify(['CLIP_002',30,[['A','center'],['B','offscreen']]])))
 assert.deepEqual(seen[2].draft,result.draft)
 assert.equal(result.draft.shots[1].spatial_lock.view.hfov,30)
 assert.equal(result.draft.shots[1].spatial_lock.positions.length,1)
 assert.deepEqual(draft,before)
 assert.equal(result.report.changes.length,1)
})
test('再次扩表、越权或几何冲突仍定向重做，不追加复核额度',async()=>{
 const seen=[]
 const structural=e=>e.report?.redesign?.reason==='structure'
 await assert.rejects(run([mixed,mixed],seen),structural)
 assert.equal(seen.length,2)
 for(const edit of [
  a=>a.patches[0].value=75,a=>a.patches[1].value='X',a=>a.patches[2].value='A',
  a=>a.patches.push(append('id','B')),a=>a.patches.push(view)
 ]){
  const answer=structuredClone(mixed),seen=[];edit(answer)
  await assert.rejects(run([answer],seen),structural)
  assert.equal(seen.length,1)
 }
 for(const opts of [{allowPatch:()=>false},{validate:()=>[issue]},{verifyLastRepair:false}]){
  const seen=[]
  await assert.rejects(run([mixed],seen,opts),structural)
  assert.equal(seen.length,1)
 }
})
