import {reviewStage} from '../src/stage-review.mjs'
import {spaceErrors} from '../src/production/scene-space.mjs'
import {parseSource} from '../src/production/source.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
test('director sees remaining errors after partial repair, not stale instructions to reframe a corrected clip',async()=>{
 const seen=[],ids=['CLIP_003','CLIP_006']
 const bridge={stageReview:true,completeJson:async req=>{
  const i=seen.length
  seen.push(JSON.parse(req.prompt))
  if(i===2)return {decision:'pass',issues:[],patches:[]}
  return {decision:'repair',issues:i?['CLIP_006 修正持物']:['CLIP_003 扩大视角','CLIP_006 修正持物','CLIP_003 对照 CLIP_006','核实整体'],
    patches:[{path:['shots',i,'action'],value:'修正',basis:'source'}]}
 }}
 await reviewStage({bridge,selection:{provider:'local',model:'test'},role_id:'04',stage:'crew_director',
  verifyLastRepair:true,draft:{shots:ids.map(shot_id=>({shot_id,action:'原值'}))},allowPatch:()=>true,
  validate:r=>r.shots.filter(s=>s.action==='原值').map(s=>s.shot_id+' 待修正')})
 assert.deepEqual(seen[1].errors,['CLIP_006 待修正'])
 assert.deepEqual(seen[1].feedback.slice(1),['CLIP_006 修正持物','CLIP_003 对照 CLIP_006','核实整体'])
 assert.equal(seen.length,3)
})
test('invalid director coordinates report the field and distinguish height, angle and degenerate axes',()=>{
 const errors=view=>spaceErrors({scene_id:'L',spatial_lock:{layout:{points:{基点:[0,0]}},view}}).join('|')
 assert.match(errors({eye:[0,1,2],target:[1,2],hfov:30}),/view.eye 只用平面二维/)
 assert.match(errors({eye:[0,1],target:[1,2],hfov:200}),/view.hfov/)
 assert.match(errors({eye:[0,1],target:[0,1],hfov:60}),/光轴退化/)
})
test('numbered lock tags are not spoken and do not change the literal quotation',()=>{
 const doc=parseSource('甲：“保留 LOCKED #2。” `LOCKED #2`\n乙：“我知道。”')
 assert.equal(doc.dialogues[0].text,'保留 LOCKED #2。')
 assert.equal(doc.dialogues[0].locked,true)
 assert.equal(doc.dialogues[1].locked,undefined)
})
test('a leaf-only patch limitation on an unplanned extra ref reissues exactly one director shot, never approval',async()=>{
 const ask='CLIP_003 额外挂图超出预排，受叶字段补丁限制，无法删除数组成员。'
 const run=(msg,errs)=>reviewStage({stage:'crew_director',role_id:'04',selection:{provider:'local',model:'test'},
   draft:{shots:[{shot_id:'CLIP_003'},{shot_id:'CLIP_009'}]},redesignScope:{key:'shots',ids:['CLIP_003','CLIP_009']},
   validate:()=>errs,bridge:{stageReview:true,completeJson:async()=>({decision:'clarify',issues:[msg],patches:[]})}})
 const errors=['CLIP_003 本片参考超出预排清单','CLIP_003 本片站位超出登记人物']
 await assert.rejects(run(ask,errors),e=>e.code==='STAGE_REVIEW_BLOCKED'&&e.report.redesign.ids.join('')==='CLIP_003')
 for(const [msg,errs] of [[ask,[]],[ask,[...errors,'CLIP_009 未交对白']],[ask+'原稿要求保留。',errors],['请确认用户意图',errors]]){
   await assert.rejects(run(msg,errs),e=>e.code==='STAGE_NEEDS_CONFIRMATION'&&!e.report.redesign)
 }
})

test('only verified out-of-plan positions can trigger non-adjacent shot resubmission',async()=>{
 const ids=['CLIP_002','CLIP_003','CLIP_004']
 const ask='CLIP_002、CLIP_004：C001 不在本片 character_ids，删除该 positions 项会改动数组而非叶字段，保留则无法消除错误。请裁决能否保留画外站位。'
 const errors=[ids[0],ids[2]].map(id=>id+' 本片站位超出登记人物，画外人物必须已登记并明确标记 offscreen。C001 不在本片 character_ids ["C002"]。保留实际站位，按原稿核对本镜取景，不得补挂参考。')
 const run=(msg,errs=errors)=>reviewStage({stage:'crew_director',role_id:'04',selection:{provider:'local',model:'test'},
   draft:{shots:ids.map(shot_id=>({shot_id}))},redesignScope:{key:'shots',ids},
   validate:()=>errs,bridge:{stageReview:true,completeJson:async()=>({decision:'clarify',issues:[msg],patches:[]})}})
 await assert.rejects(run(ask),e=>e.code==='STAGE_REVIEW_BLOCKED' &&
   e.report.redesign.ids.join(',')==='CLIP_002,CLIP_004' && e.report.originalClarification[0]===ask)
 for(const [msg,errs] of [[ask,[]],[ask,errors.slice(1)],[ask,[...errors,'CLIP_003 未交对白']],
   [ask+'原稿要求保留。'],[ask+'请用户确认。'],[ask.replace('004','003')],[ask.replace('004','999')],
   [ask.replace('C001','C002')],[ask.replace('叶字段','正常字段')],[ask,errors.map(s=>s.replace('C001','C003'))]]){
   await assert.rejects(run(msg,errs),e=>e.code==='STAGE_NEEDS_CONFIRMATION'&&!e.report.redesign)
 }
})

test('restore the shot source after a compact correction request for movement evidence',async()=>{
 const reqs=[]
 const bridge={stageReview:true,completeJson:async q=>{
   const r=JSON.parse(q.prompt);reqs.push(r)
   if(reqs.length===1)return {decision:'route',issues:['CLIP_004 站位'],tickets:[],patches:[]}
   if(reqs.length===2)return {decision:'clarify',issues:['CLIP_004 的站位变更及 move_evidence 未提供原镜内容，无法核实是否确有换座。'],patches:[]}
   if(reqs.length===3)return {decision:'repair',issue_ids:['I1'],issues:['CLIP_004 站位'],patches:[{path:['note'],basis:'source',value:'原地'}]}
   return {decision:'pass',issues:[],patches:[]}
 }}
 const x=await reviewStage({stage:'crew_director',bridge,selection:{provider:'local',model:'test'},role_id:'04',
   ticketScope:{ids:['CLIP_004'],owners:[]},source:'原镜',draft:{note:'移动'},verifyLastRepair:true})
 assert.equal(reqs[1].draft,undefined)
 assert.equal(reqs[2].draft.note,'移动')
 assert.deepEqual(reqs[2].correction.issue_ids,['I1'])
 assert.equal(reqs[2].source,'原镜')
 assert.equal(reqs[3].draft.note,'原地')
 assert.equal(x.report.contextRestored,true)
 assert.equal(x.report.status,'passed')
})
