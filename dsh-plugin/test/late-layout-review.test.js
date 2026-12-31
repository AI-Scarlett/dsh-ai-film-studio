import {reviewStage} from '../src/stage-review.mjs'
import {strict as assert} from 'node:assert'
import test from 'node:test'
const ids=['CLIP_001','CLIP_002']
const point=i=>({path:['shots',i,'spatial_lock','layout','points','落点'],value:[0.4,0],basis:'creative'})
function check(edit=()=>{},last='pass',conflict=false){
  const draft={shots:ids.map(shot_id=>({shot_id,scene_id:'L1',camera:'待核实',
    spatial_lock:{layout:{points:{落点:[1,0]}}}}))}
  let n=0
  return reviewStage({stage:'crew_director',role_id:'04',selection:{model:'offline'},draft,
    redesignScope:{key:'shots',ids},allowPatch:()=>true,verifyLastRepair:true,
    validate:o=>conflict && o.shots[0].spatial_lock.layout.points.落点[0]===0.4?['冲突']:[],
    bridge:{stageReview:true,completeJson:async({prompt})=>{
      n++
      const patches=ids.map((_,i)=>point(i))
      if(n===4)edit(patches)
      if(n===5){
        assert.equal(JSON.parse(prompt).draft.shots[0].spatial_lock.layout.points.落点[0],0.4)
        if(last==='pass')return {decision:'pass',issues:[],patches:[]}
      }
      return {decision:'repair',issues:['复查构图'],patches:n<4?
        [{path:['shots',0,'camera'],value:'第'+n+'版构图',basis:'creative'}]:patches}
    }}})
}
test('末轮相同点位的完整修复须重新读稿，不能以改代审',async()=>{
  const {report}=await check()
  assert.equal(report.attempts,5)
  assert.equal(report.sharedLayoutRechecks,1)
  assert.equal(report.changes.length,4)
  await assert.rejects(check(undefined,'repair'),{code:'STAGE_REVIEW_BLOCKED'})
  await assert.rejects(check(undefined,'pass',true),{code:'STAGE_REVIEW_BLOCKED'})
})
test('缺镜、重复、来源不明、错字段、不同坐标或无变化不追加确认',async()=>{
  for(const edit of [p=>p.pop(),p=>p.push(point(1)),p=>p[0].basis='source',p=>p[1].path[5]='另一个点',
    p=>p[1].value=[0,1],p=>p.forEach(a=>a.value=[1,0])]){
    await assert.rejects(check(edit),e=>e.code==='STAGE_REVIEW_BLOCKED' && e.report.attempts===4)
  }
})
test('跨镜补足未说明的窗户开合仍需复验，不得改写原有方式或重复派单',async()=>{
  const call=(operation,last)=>reviewStage({stage:'crew_director',role_id:'04',selection:{model:'offline'},
    draft:{shots:ids.map(shot_id=>({shot_id,scene_id:'L1',camera:'待核实',
      spatial_lock:{layout:{points:{落点:[1,0]},openings:[{place:'北窗',kind:'窗',operation,passable:false}]}}}))},
    allowPatch:()=>true,redesignScope:{key:'shots',ids},verifyLastRepair:true,
    bridge:{stageReview:true,completeJson:async({prompt})=>{
      const {round=1}=JSON.parse(prompt)
      if(round===6 && last==='pass')return {decision:'pass',issues:[],patches:[]}
      return {decision:'repair',issues:['核实坐标与窗户'],patches:round<4?
        [{path:['shots',0,'camera'],value:'第'+round+'次调整',basis:'creative'}]:
        round===4?ids.map((_,i)=>point(i)):ids.map((_,i)=>({
          path:['shots',i,'spatial_lock','layout','openings',0,'operation'],basis:'creative',value:'固定'}))}
    }}})
  const {report,draft}=await call('原文未说明开合方式','pass')
  assert.equal(report.attempts,6)
  assert.equal(report.sharedLayoutRechecks,2)
  assert.equal(draft.shots[0].spatial_lock.layout.openings[0].operation,'固定')
  await assert.rejects(call('推拉','pass'),{code:'STAGE_REVIEW_BLOCKED'})
  await assert.rejects(call('未说明','repair'),{code:'STAGE_REVIEW_BLOCKED'})
})
test('复验末轮可逐字还原本镜动作一次，不能借用邻镜、改写或免除复查',async()=>{
  const sourceActions=[{id:ids[0],action:'姜琴拎起水桶。'},{id:ids[1],action:'姜琴把桶放下，擦了擦手。'}]
  const run=async(value,pass=true)=>reviewStage({stage:'crew_director',role_id:'04',selection:{model:'offline'},
    sourceActions,allowPatch:()=>true,redesignScope:{key:'shots',ids},verifyLastRepair:true,
    draft:{shots:ids.map(shot_id=>({shot_id,action:'姜琴先擦手。',camera:'初稿'}))},
    bridge:{stageReview:true,completeJson:async({prompt})=>{
      const {round=1,draft}=JSON.parse(prompt)
      if(round===5 && pass){
        const {feedback}=JSON.parse(prompt)
        assert.equal(draft.shots[1].action,sourceActions[1].action)
        assert.deepEqual(JSON.parse(feedback[1]),[[ids[1],sourceActions[1].action,draft.shots[1].action]])
        assert.ok(!feedback.includes('动作顺序'))
        return {decision:'pass',issues:[],patches:[]}
      }
      return {decision:'repair',issues:['动作顺序'],patches:[round<4?
        {path:['shots',0,'camera'],basis:'creative',value:'第'+round+'版'}:
        {path:['shots',1,'action'],basis:'source',value}]}
    }}})
  assert.equal((await run(sourceActions[1].action)).report.sourceActionRecheck,true)
  for(const v of ['姜琴放下桶。',sourceActions[0].action,'姜琴先擦手。']){
    await assert.rejects(run(v),{code:'STAGE_REVIEW_BLOCKED'})
  }
  await assert.rejects(run(sourceActions[1].action,false),{code:'STAGE_REVIEW_BLOCKED'})
})

test('同场点位变更后只引用当前值，不能把旧稿的坐标冲突送回复核',async()=>{
  const draft={shots:ids.map(shot_id=>({shot_id,scene_id:'L1',spatial_lock:{layout:{points:{落点:[1,0],中心:[1,0]}}}}))}
  let n=0
  const {report}=await reviewStage({stage:'crew_director',role_id:'04',selection:{model:'offline'},draft,
    redesignScope:{key:'shots',ids},allowPatch:()=>true,verifyLastRepair:true,
    bridge:{stageReview:true,completeJson:async({prompt})=>{
      if(!n++)return {decision:'repair',issues:['两点仍重叠'],patches:ids.map((_,i)=>point(i))}
      const {feedback}=JSON.parse(prompt)
      assert.ok(!feedback.join('').includes('两点仍重叠'))
      assert.deepEqual(JSON.parse(feedback[1]),[[ids,{落点:[0.4,0],中心:[1,0]}]])
      return {decision:'pass',issues:[],patches:[]}
    }}})
  assert.equal(report.attempts,2)
})
test('换位被拒后，复核能看见撤回的提案及现稿区别，不能保留无依据的站位',async()=>{
  const draft={shots:ids.map(shot_id=>({shot_id,spatial_lock:{positions:[{world_mark:'坐位'}]}}))}
  const {draft:after,report}=await reviewStage({stage:'crew_director',role_id:'04',selection:{model:'offline'},draft,
    redesignScope:{key:"shots",ids},allowPatch:()=>true,verifyLastRepair:true,validate:v=>v.shots[0].spatial_lock.positions[0].world_mark==='坐位'?[]:['缺少 move_evidence'],
    bridge:{stageReview:true,completeJson:async({prompt})=>{
      const {draft:current,feedback}=JSON.parse(prompt)
      if(!feedback.length)return {decision:'repair',issues:['核实前一站位'],patches:[
        {path:['shots',0,'spatial_lock','positions',0,'world_mark'],value:'椅旁',basis:'creative'}]}
      assert.match(feedback.join(''),/撤回.*椅旁/)
      assert.deepEqual(current,draft)
      return {decision:'pass',issues:[],patches:[]}
    }}})
  assert.deepEqual(after,draft)
  assert.equal(report.changes.length,0)
})

function planAddition(change=()=>{},allowPatch=()=>true,validate=()=>[]){
  const draft={shots:ids.map(shot_id=>({shot_id,scene_id:'L1',spatial_lock:{positions:[{world_mark:'坐位'}],
    layout:{points:{坐位:[1,0],窗:[0,2]}}}}))}
  const patches=ids.map((_,i)=>({path:['shots',i,'spatial_lock','layout','points'],
    value:{坐位:[1,0],窗:[0,2],站位:[1,1]},basis:'creative'}))
  patches.push({path:['shots',0,'spatial_lock','positions',0,'world_mark'],value:'站位',basis:'creative'},
    {path:['shots',1,'spatial_lock','positions',0,'move_evidence'],value:'她坐下',basis:'source'})
  change(patches,draft)
  return reviewStage({stage:'crew_director',role_id:'04',selection:{model:'offline'},draft,
    redesignScope:{key:'shots',ids},allowPatch,verifyLastRepair:true,validate,
    bridge:{stageReview:true,completeJson:async({prompt})=>{
      if(JSON.parse(prompt).draft.shots[0].spatial_lock.layout.points.站位)return {decision:'pass',issues:[],patches:[]}
      return {decision:'repair',issues:['核实站位'],patches}
    }}})
}
test('同场整表只新增一个确实使用的站位，转成叶字段再验证和复核',async()=>{
  const {draft,report}=await planAddition()
  assert.equal(report.attempts,2)
  assert.equal(report.pointProjections,1)
  assert.deepEqual(draft.shots[0].spatial_lock.layout.points,{坐位:[1,0],窗:[0,2],站位:[1,1]})
  assert.equal(draft.shots[1].spatial_lock.positions[0].move_evidence,'她坐下')
  assert.equal(report.changes[0].fields[0].path.at(-1),'站位')
})
test('整表变更旧点、锁定、缺镜、坐标不一、未用点、非法字段及证据不符均不能写入',async()=>{
  for(const change of [p=>delete p[0].value.窗,p=>p[0].value.窗=[1,2],p=>p[0].value.站位=[1,2],
    p=>p.shift(),p=>p.splice(2,1),p=>p[0].value.构图=[1,2],p=>p[0].basis='source',
    p=>p[0].value.站位=[1,2,3],(_,d)=>d.shots[1].locked=true,(_,d)=>d.shots[1].scene_id='L2']){
    await assert.rejects(planAddition(change),{code:'STAGE_REVIEW_BLOCKED'})
  }
  await assert.rejects(planAddition(undefined,path=>path.at(-1)!=='站位'),{code:'STAGE_REVIEW_BLOCKED'})
  await assert.rejects(planAddition(undefined,undefined,d=>d.shots[0].spatial_lock.layout.points.站位?['引文不符']:[]),{code:'STAGE_REVIEW_BLOCKED'})
})

test('同场连续位移可一次补齐沿途各点，必须有同人原动作、完整引用和一致坐标',async()=>{
  const route=(patches,draft)=>{
    for(const s of draft.shots)s.spatial_lock.positions[0].character_id='C1'
    draft.shots[1].action='她移到门口'
    for(const p of patches.slice(0,2))p.value.门口=[2,1]
    patches.at(-1).value='移到门口'
    patches.push({path:['shots',1,'spatial_lock','positions',0,'world_mark'],value:'门口',basis:'creative'})
  }
  const {draft,report}=await planAddition(route)
  assert.equal(report.attempts,2)
  assert.deepEqual(draft.shots.map(s=>s.spatial_lock.positions[0].world_mark),['站位','门口'])
  for(const change of [p=>p.pop(),p=>p[0].value.门口=[2,2],p=>p[3].value='挪到门口',
    p=>p[3].basis='creative',(_,d)=>d.shots[1].spatial_lock.positions[0].character_id='C2',
    p=>p[0].value.门口=p[1].value.门口=[1,1]]){
    await assert.rejects(planAddition((p,d)=>{route(p,d);change(p,d)}),{code:'STAGE_REVIEW_BLOCKED'})
  }
})
