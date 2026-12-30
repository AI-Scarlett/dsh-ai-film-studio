import test from 'node:test'
import assert from 'node:assert/strict'
import {planProduction} from '../src/production/plan.mjs'
import {translateBatch} from '../src/production/prompt-translation.mjs'
import {screenText,spatialBodyErrors} from '../src/production/scene-space.mjs'

const lock={layout:{points:{前排:[0,1],台上:[0,3]},furniture:[],slots:[],landmarks:[]},
  view:{eye:[0,0],target:[0,2],hfov:60},positions:[{character_id:'甲',world_mark:'前排'},{character_id:'乙',world_mark:'台上'}]}
const missing='Camera on the south-center axis. Scene center visible. Jia in frame in the near foreground, Yi in the far background.'
const full='Jia at screen center in the near foreground, Yi at screen center in the far background.'
const selection={provider:'fixture',model:'offline'}
const passage=screenText(lock)
async function run(withMap){
  const pack=await planProduction({text:'《小舞台》\n第一场 内 礼堂 日\n小夏抬起头。\n小夏：“早。”',options:{vendor:'veo31@gateway',modality:'multi_ref'}},{adaptive:true})
  const c=pack.clips[0]
  if(withMap)c.spatial={...c.spatial,lock}
  const prefix=withMap?passage:'小厅中央有灯'
  c.prompt=c.prompt.replace('小夏抬起头',prefix+'。小夏抬起头')
  const drafts=[],checks=[],accepted=[]
  const bridge={stageReview:true,async completeJson({prompt,system}){
    const input=JSON.parse(prompt)
    if(input.stage==='automatic_prompt'){
      checks.push(input)
      return {decision:'pass',issues:[],patches:[]}
    }
    drafts.push({system,...input.shots[0]})
    const replacement=withMap?(drafts.length===1?missing:full):'A lamp in the center of the room.'
    return {shots:input.shots.map(s=>({shot_id:s.shot_id,prompt:s.compiled_prompt.replace(prefix+'。',replacement+' ').replace(/小夏抬起头|小夏/gu,'Xia')}))}
  }}
  const failures=await translateBatch({batch:[c],source:pack.source,options:pack.options,bridge,selection,onAccepted:rows=>accepted.push(...rows)})
  return {failures,drafts,checks,accepted}
}
test('a centered room, in-frame label, camera axis or near/far depth cannot stand in for screen center',()=>{
  assert.match(passage,/甲（前排）在画中近处，乙（台上）在画中远处/)
  assert.match(spatialBodyErrors(missing,lock,x=>x,'en').join(),/缺 screen center/)
  assert.deepEqual(spatialBodyErrors(full,lock,x=>x,'en'),[])
})
test('both translation attempts receive the center distinction before independent review, retaining cast safeguards',async()=>{
  const {failures,drafts,checks,accepted}=await run(true)
  assert.deepEqual(failures,[])
  assert.equal(drafts.length,2)
  for(const req of drafts){
    assert.match(req.system,/每个“在画中”.*screen center.*near.*far.*scene center/)
    assert.match(req.system,/缺少人物小传/)
  }
  assert.match(drafts[1].errors.join(),/缺 screen center/)
  assert.equal(checks.length,1)
  assert.equal(accepted.length,1)
  assert.ok(accepted[0].prompt.includes(full))
})
test('a location-only note does not change the translation instructions',async()=>{
  const {drafts,failures}=await run(false)
  assert.deepEqual(failures,[])
  assert.doesNotMatch(drafts[0].system,/每个“在画中”/)
  assert.match(drafts[0].system,/缺少人物小传/)
})

test('禁止把没有对白扩大为全程静音，保留环境声',async()=>{
  const pack=await planProduction({text:'《小舞台》\n第一场 内 礼堂 日\n小夏抬起头。',options:{vendor:'veo31@gateway',modality:'multi_ref'}},{adaptive:true})
  const c=pack.clips[0],systems=[]
  if(!c.prompt.includes('No dialogue'))c.prompt+=' No dialogue.'
  const bridge={stageReview:true,async completeJson({prompt,system}){
    const input=JSON.parse(prompt)
    if(input.stage==='automatic_prompt')return {decision:'pass',issues:[],patches:[]}
    systems.push(system)
    return {shots:input.shots.map(s=>({shot_id:s.shot_id,prompt:s.compiled_prompt.replace(/小夏抬起头|小夏/gu,'Xia')}))}
  }}
  await translateBatch({batch:[c],source:pack.source,options:pack.options,bridge,selection,onAccepted:()=>{}})
  assert.match(systems[0],/No dialogue 只指无人声对白.*环境声.*silent throughout/)
})

test('翻译和译审同样保留提案状态与门的通行属性，和当下动作分别核对',async()=>{
  const pack=await planProduction({text:'《旧房》\n第一场 内 老屋 日\n青姨抬起头。\n青姨：“早。”',options:{vendor:'veo31@gateway',modality:'multi_ref'}},{adaptive:true})
  const c=pack.clips[0], extra='音色未定，可逆提案。可通行，门仍关闭。'
  c.prompt=extra+c.prompt
  const systems=[]
  const bridge={stageReview:true,async completeJson({prompt,system}){
    systems.push(system)
    const input=JSON.parse(prompt)
    if(input.stage)return {decision:'pass',issues:[],patches:[]}
    return {shots:input.shots.map(s=>({shot_id:s.shot_id,prompt:s.compiled_prompt.replace(extra,'Proposed voice. The door is passable but closed. ').replace(/青姨抬起头|青姨/gu,'Qing')}))}
  }}
  const failures=await translateBatch({batch:[c],source:pack.source,options:pack.options,bridge,selection,onAccepted:()=>{}})
  assert.deepEqual(failures,[])
  assert.equal(systems.length,2)
  for(const s of systems)assert.match(s,/proposed voice.*passable.*不可|proposed voice.*passable.*通行/u)
})
