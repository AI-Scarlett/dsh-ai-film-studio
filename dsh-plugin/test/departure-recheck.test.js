import test from 'node:test'
import assert from 'node:assert/strict'
import {actionDemand,stagingDefects} from '../src/storyboard/staging.mjs'
import {reviewStage} from '../src/stage-review.mjs'

test('走出画外后用原文解释离场不算第二次行走，保留其他目的地和真实动作',()=>{
  const cue='离开会场而归'
  const stage={limit:1,windowSec:3.124,timeline:[{kind:'travel',cue}]}
  const action='甲从原位离开并走出画外，表现其'+cue+'。'
  assert.deepEqual(stagingDefects(stage,{action}),[])
  assert.deepEqual(actionDemand(stage,action).beats.map(x=>[x.verb,x.ms]),[['走出',2200]])
  for(const value of [action.replace('表现其','乙'),action.replace('表现其','随后'),action.replace('画外','大门'),action.replace('其','其再次'),action+'随后转身。']){
    assert.ok(stagingDefects(stage,{action:value}).length,value)
  }
  assert.ok(stagingDefects({...stage,timeline:[...stage.timeline,{kind:'travel',cue:'走出'}]},{action}).length)
  assert.ok(stagingDefects({...stage,windowSec:2.6},{action}).length)
})

for(const mode of ['reject','action','widen']){
 test('复核按当前生效机位重算画外依据 '+mode,async()=>{
  const shot={shot_id:'V1',action:'原动作',spatial_lock:{layout:{points:{原位:[2,0]}},view:{eye:[0,-4],target:[0,0],hfov:90},positions:[{character_id:'B',screen_side:'auto',world_mark:'原位'}]}}
  const seen=[]
  const patch=(path,value)=>({decision:'repair',issues:['核实取景'],patches:[{basis:'creative',path:['shots',0,...path],value}]})
  const lens=['spatial_lock','view','hfov']
  const bridge={stageReview:true,completeJson:async r=>{
   seen.push(JSON.parse(r.prompt))
   if(seen.length===1)return patch(lens,20)
   if(seen.length===2)return mode==='widen'?patch(lens,90):patch(['action'],mode)
   return {decision:'pass',issues:[],patches:[]}
  }}
  const result=await reviewStage({bridge,stage:'crew_director',role_id:'04',selection:{provider:'test',model:'fixture'},
    validate:d=>d.shots[0].action==='reject'?['动作超时']:[],draft:{shots:[shot]},allowPatch:()=>true,
    verifyLastRepair:true,redesignScope:{key:'shots',ids:['V1']}})
  assert.equal(result.report.status,'passed')
  const shown=i=>seen[i].feedback.filter(f=>f.includes('["V1","B","原位",[2,0]]')).length
  assert.equal(shown(0),0)
  assert.equal(shown(1),1)
  assert.equal(shown(2),mode==='widen'?0:1)
  if(mode==='reject')assert.ok(seen[2].feedback.includes('动作超时'))
 })
}
