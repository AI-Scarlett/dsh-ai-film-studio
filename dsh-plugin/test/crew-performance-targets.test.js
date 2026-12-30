import assert from 'node:assert/strict'
import test from 'node:test'
import {ROLES} from '../src/crew/roles.mjs'
import {performanceTargets,dependencies,sourceKey,autoDraftReadiness,coverageIssues} from '../src/crew/workflow.mjs'
import {runCrewRole,crewBatches,parseAutoDelivery} from '../src/crew/runner.mjs'

const pos=(character_id,screen_side)=>({character_id,screen_side,facing:'窗边',gaze_target:'窗外'})
const director=(...positions)=>({shot_id:'s',spatial_lock:{positions}})
const cast=['A','B','C','D','E'].map(character_id=>({character_id,name:`演员${character_id}`,aliases:[`角色${character_id}`]}))
const act=(character_id,action='看向窗外')=>({shot_id:'s',character_id,start_pose:'坐着',end_pose:'抬头',micro_timeline:[{time:'0-3s',action}]})
const deliver=rows=>JSON.stringify({shot_performances:rows})
const roster=req=>JSON.parse(req.prompt.match(/【逐镜交付名单】[^\n]*\n([^\n]+)/u)[1])[0]
function setup(shot,dir){
  const project={project_id:'synthetic',auto_draft:true,characters:cast,shots:[{shot_id:'s',scene_id:'lobby',beat_id:'event',action:'看向窗外',...shot}],analysis_reports:[{beats:[{beat_id:'event'}]}]}
  const outputs={},checkpoints=new Map(),events=[]
  const data=[{scene_blocks:[{}]},{overall_score:85},{characters:cast},{shots:[dir]}]
  for(const [i,role] of ROLES.slice(0,4).entries())outputs[role.id]={mode:'draft',version:1,generation_status:'completed',role_id:role.id,source_key:sourceKey(project,role),dependencies:dependencies(role,outputs),data:data[i]}
  const store={snapshot:()=>structuredClone(outputs),get:(_,id)=>outputs[id],recordCrewEvent:(_,id,e)=>events.push(e),
    saveCheckpoint:(_,id,key,v)=>checkpoints.set(key,structuredClone(v)),loadCheckpoint:(_,id,key)=>structuredClone(checkpoints.get(key)),clearCheckpoint:(_,id,key)=>checkpoints.delete(key),
    save:(_,id,v)=>outputs[id]={...v,version:1}}
  const call=complete=>runCrewRole({bridge:{complete},roleId:'06',project,model:{provider:'fixture',model:'offline'},store,autoDraft:true,skip_upstream_reason:'fixture'})
  return {call,outputs,project,events,checkpoints}
}

test('positions exclude only explicit offscreen non-speakers; a missing position or invalid side is not absence',()=>{
 const shot={character_ids:['A','B','C','D'],refs:['A','B','C','D','E']}
 const d=director(pos('A','left'),pos('B','offscreen'),pos('C','offscreen'),pos('C','right'))
 const t=performanceTargets(shot,d,cast)
 assert.deepEqual(t.required,['A','C','D']);assert.deepEqual(t.offscreen,['B']);assert.deepEqual(t.unresolved,['C','D'])
 assert.deepEqual(performanceTargets(shot,director(pos('B','outside')),cast).required,shot.character_ids)
 assert.deepEqual(performanceTargets({refs:['E']},director(pos('A','center')),cast).required,['A'])
 assert.deepEqual(performanceTargets(shot,director(),cast).required,shot.character_ids)
 assert.deepEqual(shot.character_ids,['A','B','C','D'])
})

test('offscreen sound is mandatory, even without a visual slot; explicit speaker survives an incorrect director override',async()=>{
 const shot={character_ids:['A','B'],refs:['A','B','C','D'],dialogue_character_id:'C',dialogue_mode:'voice_over',dialogue_speaker:'角色C',dialogue:'晚安。'}
 const d={...director(pos('A','left'),pos('B','offscreen'),pos('C','offscreen')),dialogue_character_id:'B'}
 const {call,outputs,project}=setup(shot,d)
 const {output}=await call(req=>{
   const t=roster(req);assert.deepEqual(t.deliver,['A','C']);assert.equal(t.speaker,'C');assert.equal(t.voiceOnly,true)
   const ctx=JSON.parse(req.prompt.split('【本阶段白名单上下文】')[1].split('\n')[1]);assert.deepEqual(ctx.shots[0].character_ids,t.deliver)
   return deliver([act('A'),act('C','仅画外音'),act('B','多余的演员'),act('D')])
 })
 assert.deepEqual(output.data.shot_performances.map(v=>v.character_id),['A','C']);assert.ok(autoDraftReadiness(project,outputs).ready.has('06'))
 outputs['06'].data.shot_performances.pop();assert.equal(autoDraftReadiness(project,outputs).problems['06'][0].code,'MISSING_PERFORMER')
 const alias=performanceTargets({...shot,dialogue_character_id:undefined},director(pos('C','offscreen')),cast);assert.equal(alias.speaker,'C')
 assert.deepEqual(performanceTargets({...shot,dialogue_mode:'on_screen'},d,cast).required,['A','C'])
 assert.equal(coverageIssues('06',{shot_performances:[act('A')]},[project.shots[0]]).includes('漏表演 s/B'),true)
})

test('retain good rows and only request missing or malformed people; extra rows cannot replace accepted values',async()=>{
 const {call}=setup({character_ids:['A','B','C']},director(pos('A','left'),pos('B','center'),pos('C','right')))
 const seen=[]
 const {output}=await call(req=>{
   const t=roster(req);seen.push(t.deliver)
   assert.deepEqual(JSON.parse(req.prompt.split('【本阶段白名单上下文】')[1].split('\n')[1]).shots[0].character_ids,t.deliver)
   if(seen.length===1)return deliver([act('A','第一次'),{...act('C'),micro_timeline:[]}])
   if(seen.length===2)return deliver([act('A','覆盖不应生效'),act('B'),act('C'),act('C','冲突')])
   return deliver([act('C','第三次')])
 })
 assert.deepEqual(seen,[['A','B','C'],['B','C'],['C']]);assert.equal(output.delivery_progress.completed_items,1)
 assert.deepEqual(output.data.shot_performances.map(r=>r.micro_timeline[0].action),['第一次','看向窗外','第三次'])
 assert.deepEqual(output.raw_batches[0].accepted_ids,[]);assert.deepEqual(output.raw_batches[0].accepted_people,[['s','A']]);assert.deepEqual(output.missing_performers,[])
})

test('offscreen references alone cannot invent a visible actor for an empty scene',async()=>{
 const {call}=setup({character_ids:['A'],refs:['A','B']},director(pos('A','offscreen')))
 const {output}=await call(req=>{assert.deepEqual(roster(req).deliver,[]);return deliver([act('','门帘轻动')])})
 assert.equal(output.generation_status,'completed');assert.equal(output.data.shot_performances[0].character_id,'')
})

test('checkpoint is per person but not a full shot until all actors are recovered',async()=>{
 const {call,checkpoints,outputs}=setup({character_ids:['A','B']},director(pos('A','left'),pos('B','right')))
 const first=await call(()=>deliver([act('A')]))
 assert.equal(first.output.generation_status,'partial');assert.equal(first.output.delivery_progress.completed_items,0);assert.deepEqual(first.output.missing,['s']);assert.deepEqual(first.output.missing_performers,[{shot_id:'s',ids:['B']}]);assert.equal(outputs['06'],undefined);assert.equal(checkpoints.size,1)
 const final=await call(req=>{assert.deepEqual(roster(req).deliver,['B']);return deliver([act('B')])})
 assert.equal(final.output.generation_status,'completed');assert.equal(final.output.data.shot_performances.length,2);assert.equal(checkpoints.size,0);assert.ok(final.output.batch_errors.length>0)
})

test('06 batch weight and token allowance reflect real performance rows instead of the number of plates',async()=>{
 const actors=cast.map(c=>c.character_id),shot={character_ids:actors},d=director(...actors.map(id=>pos(id,'left')))
 const all=Array.from({length:4},(_,i)=>({...shot,...d,shot_id:`s${i}`}))
 const solo=all.map(s=>({...s,spatial_lock:{positions:actors.map((id,i)=>pos(id,i?'offscreen':'center'))}}))
 assert.ok(crewBatches(solo,'06',{auto_draft:true}).length<crewBatches(all,'06',{auto_draft:true}).length)
 const {call}=setup(shot,d);const r=await call(req=>{assert.ok(req.maxTokens>2048);return deliver(actors.map(id=>act(id)))})
 assert.equal(r.output.generation_status,'completed')
})

test('invalid outer JSON never masquerades as missing shots; strict path still accepts one complete fenced payload',async()=>{
 const role=ROLES.find(r=>r.id==='11'),body=JSON.stringify({shots:[{shot_id:'s'}]})
 for(const raw of [body.slice(0,-2),'[{"shots":[]}]','{"bad":'+body+'} trailing',body+body,'{"shots":[],"also":'+body])assert.throws(()=>parseAutoDelivery(raw,role),{code:'LLM_BAD_JSON'})
 assert.deepEqual(parseAutoDelivery('```json\n'+body+'\n```',role),JSON.parse(body))
 const {call,events}=setup({character_ids:['A']},director(pos('A','center')))
 const calls=[]
 const result=await call(req=>{
   calls.push([!!req.repair,req.prompt.includes('顶层 shot_performances 数组')])
   return req.retries===0?deliver([act('A')]).slice(0,-2):deliver([act('A')])
 })
 assert.deepEqual(calls,[[false,false],[true,true]])
 assert.equal(result.output.raw_batches[0].error,'LLM_BAD_JSON');assert.equal(events[0].status,'invalid_json');assert.deepEqual(result.output.batch_errors,[])
})

test('仅画外发声的人不用站位，有视觉任务或错误站位时仍须核对',()=>{
 const voice={character_ids:['A'],dialogue_character_id:'C',dialogue_mode:'voice_over',dialogue:'明天见。'}
 const target=performanceTargets(voice,director(pos('A','left')),cast)
 assert.deepEqual(target.required,['A','C'])
 assert.deepEqual(target.unresolved,[])
 assert.deepEqual(target.visible,['A'])
 assert.deepEqual(target.offscreen,[])
 for(const shot of [{...voice,character_ids:['A','C']},{...voice,dialogue_mode:'on_screen'}]){
  assert.deepEqual(performanceTargets(shot,director(pos('A','left')),cast).unresolved,['C'])
 }
 assert.deepEqual(performanceTargets(voice,director(pos('A','left'),pos('C','?')),cast).unresolved,['C'])
})
