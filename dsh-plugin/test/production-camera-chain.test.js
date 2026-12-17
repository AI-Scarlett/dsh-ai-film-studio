import test from 'node:test'
import assert from 'node:assert/strict'
import {planProduction} from '../src/production/plan.mjs'
import {opticsErrors} from '../src/production/optics.mjs'
import {parseSource} from '../src/production/source.mjs'

const text=['【角色1：旅客】','蓝外衣。','【角色2：店主】','灰外衣。','【场景A：店门】','两扇木门。','镜头 01：问路','参考资产：[角色1]+[场景A]','景别与运镜：侧面中景。','人物对话：旅客：“有人吗？”','动作：旅客敲门。','镜头 02：回应','参考资产：[角色2]+[场景A]','景别与运镜：门缝近景。','人物对话：无对白','动作：门缝由窄变宽，店主探头。'].join('\n')
const optics={focal_length:'50mm',aperture:'f/4',camera_height:'眼平',camera_angle:'平视',shot_size:'近景',framing_must_include:['门框','手'],camera_motion:{primary:'固定'}}
const locks=['C001','C002'].map((id,i)=>({axis_id:'entrance',camera_side:'A',camera_anchor:'店外左门柱前方两米',camera_facing:'门缝',cut_type:i?'reframe':'reestablish',transition_reason:'以敲门声接门缝特写',match_in:i?'门闭合':'旅客站定',match_out:i?'门开一线':'门闭合',positions:[{character_id:id,screen_side:i?'right':'left',facing:i?'外侧':'内侧',gaze_target:'门缝'}],reference_ids:[id,'L001'],door:{id:'front',active_leaf:'right',hinge_side:'right',swing:'inward',actor_id:id,actor_side:i?'inside':'outside',view_side:'outside',motion:i?'pull':'hold',from:'closed',to:i?'ajar':'closed'},optics}))

test('production does not certify an unplanned door; AI proposal, operator adoption and invalidation are separate',async()=>{
 const r=await planProduction({text})
 assert.equal(r.clips.length,2)
 assert.ok(r.clips.every(c=>c.spatial.blocked))
 assert.equal(r.execution.filter(e=>e.status==='not_run').length,12)
 const ctx={selection:{provider:'test',model:'mock'},bridge:{async completeJson({label,prompt}){
   const data=JSON.parse(prompt);const i=Number(data.id.slice(-1))-1
   if(label.includes('04 ·'))return {spatial_lock:locks[i]}
   if(label.includes('05 ·'))return {optics,issues:[]}
   return {passed:true,issues:[],compared:data.context.map(x=>x.id)}
 }}}
 const ids=r.clips.map(c=>c.id)
 await assert.rejects(()=>planProduction({text,polishIds:[ids[0]]},ctx),/机位/)
 const proposed=await planProduction({text,spatialIds:ids},ctx)
 assert.deepEqual(proposed.spatialCalls.map(c=>c.role),['04','08','05','12','04','08','05','12'])
 assert.ok(proposed.clips.every(c=>c.spatial.blocked && !c.spatial.lock))
 assert.deepEqual(proposed.clips.map(c=>c.spatialProposalIssues),[[],[]])
 const edits=Object.fromEntries(proposed.clips.map(c=>[c.id,{sourceHash:c.sourceHash,spatialLock:structuredClone(c.spatialProposal)}]))
 const accepted=await planProduction({text,edits})
 assert.deepEqual(accepted.issues.filter(i=>i.severity==='error'),[])
 assert.match(accepted.clips[1].spatial.slate,/50mm/)
 assert.equal(accepted.clips[1].spatial.doorState,'closed')
 assert.equal(accepted.clips[1].spatial.doorEnd,'ajar')
 assert.equal(accepted.approved,false)
 assert.ok(accepted.clips[1].prompt.includes(accepted.clips[1].spatial.continuity))
 for(const patch of [{motion:'push'},{hinge_side:'left'},{from:'open'}]) {
   const copy=structuredClone(edits);Object.assign(copy[ids[1]].spatialLock.door,patch)
   assert.equal((await planProduction({text,edits:copy})).clips[1].spatial.blocked,true)
 }
 const second=edits[ids[1]].spatialLock;second.camera_side='B'
 assert.equal((await planProduction({text,edits})).status,'blocked')
})

test('photography catches conflicting labels, vague sides and unsupported rotation; screen text is not dialogue',()=>{
 const row={...optics,camera_anchor:'摄影机位于左侧，45°仰拍',focal_length:'广角，20mm（长焦）',camera_motion:{primary:'前推接环绕720°'}}
 const errors=opticsErrors(row).join(';')
 for(const word of ['参照物','长焦','环绕'])assert.match(errors,new RegExp(word))
 assert.deepEqual(opticsErrors({...optics,camera_anchor:'演员正前方',focal_length:'85mm（长焦）',aperture:'f/2.0'}),[])
 const block=['【分镜 49 · 辅助镜头】','焦段：微距','光圈：f/2.8','机位：摄影机位于手机屏幕正上方约10cm，垂直俯拍。','运镜：固定','主体动作/表情：屏幕上写着：“门没锁。”'].join('\n')
 const source=parseSource(block+'\n'+block)
 assert.equal(source.shots[0].optics.aperture,'f/2.8');assert.equal(source.dialogues.length,0)
 assert.ok(source.issues.some(i=>i.message.includes('重复分镜')))
})
