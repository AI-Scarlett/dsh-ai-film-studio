import test from 'node:test'
import assert from 'node:assert/strict'
import {planProduction} from '../src/production/plan.mjs'
import {opticsErrors,photographyOmissions} from '../src/production/optics.mjs'
import {parseSource} from '../src/production/source.mjs'

const text=['【角色1：旅客】','蓝外衣。','【角色2：店主】','灰外衣。','【场景A：店门】','两扇木门。','镜头 01：问路','参考资产：[角色1]+[场景A]','景别与运镜：侧面中景。','人物对话：旅客：“有人吗？”','动作：旅客敲门。','镜头 02：回应','参考资产：[角色2]+[场景A]','景别与运镜：门缝近景。','人物对话：无对白','动作：门缝由窄变宽，店主探头。'].join('\n')
const optics={camera_facing:'门缝',composition:'门框居中',focus_target:'门框',depth_of_field:'中等景深',lighting:'侧窗光',lighting_contrast:'中反差',light_quality:'柔光',shadow_detail:'右侧留浅影',color_temperature:'5200K',focal_length:'50mm',aperture:'f/4',camera_height:'眼平',camera_angle:'平视',shot_size:'近景',framing_must_include:['门框','手'],camera_motion:{primary:'固定'}}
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

import {directsCut} from '../src/production/audit.mjs'
test('a labelled ambience transition does not insert a visual cut or conceal one',()=>{
 const audio='环境音：夜巷声切至店内餐具轻响。'
 assert.equal(directsCut(audio),false)
 const bridge='环境音：保留窗口低环境声；老秦轻声近听；收口后再切至回溯场景声。'
 assert.equal(directsCut(bridge),false)
 assert.equal(directsCut(bridge.replace('回溯场景声','窗外近景')),true)
 assert.equal(directsCut(bridge+'收口后再切至厨房。'),true)
 assert.equal(directsCut('overall_soundscape: 走廊脚步声切到车流声'),false)
 for(const text of [audio+'随后切至门边。','画面切到街上。'+audio,'环境音：脚步声切至厨房近景和水声。','环境音：脚步声切到走廊。','脚步声切至店内餐具轻响。'])
   assert.equal(directsCut(text),true,text)
})
test('explicit still hold following a move and unambiguous aperture notes do not imply conflicting optics',()=>{
 const row={...optics,camera_anchor:'桌角A侧前方',spatial_lock:{camera_side:'A',axis_id:'desk'},aperture:'f/4。',camera_motion:{primary:'缓慢推进',start_framing:'门框全景',speed:'缓慢',end_framing:'门缝近景',path:'推进至门边停稳，随后保持固定。'}}
 for(const aperture of ['f/4。','f/11，配合门口暖光补足曝光。'])assert.deepEqual(opticsErrors({...row,aperture}),[])
 for(const aperture of ['f/4；切换f/8','f/0。','f/11，待定'])assert.match(opticsErrors({...row,aperture}).join(''),/光圈/)
 assert.match(opticsErrors({...row,camera_motion:{primary:'固定机位',path:'向前推进'}}).join(''),/固定机位/)
 assert.match(opticsErrors({...row,spatial_lock:{camera_side:'B',axis_id:'desk'}}).join(''),/侧拍/)
 assert.ok(!directsCut('不提前切到桌面，不另切物件特写'))
 assert.ok(directsCut('不提前切到桌面，抬手后切至近景'))
})

import {cropContinuityErrors} from '../src/production/optics.mjs'
test('an explicit fixed crop shares measured height and tilt, not every reverse cut or shared axis',()=>{
 const shot={shot_id:'CLIP_012',spatial_lock:{camera_anchor:'舞台侧面，沿CLIP_011单反光轴',cut_type:'reframe'}}
 const first={...optics,shot_id:'CLIP_011',camera_height:'镜头中心距地面约1.25米',camera_angle:'距柜台3.5米，光轴向下约18°'}
 const next={...optics,shot_id:'CLIP_012',camera_height:'距地面约1.22米，保持前镜高度',camera_angle:'沿上一镜约17°俯角'}
 const check=(c=next,s=shot,prev=first)=>cropContinuityErrors(s,c,prev)
 assert.equal(check().length,2)
 assert.deepEqual(check({...next,camera_height:'距地面125厘米，保持前镜高度',camera_angle:'约18°俯角'}),[])
 assert.deepEqual(check(next,{...shot,spatial_lock:{camera_anchor:'同一轴线反打'}}),[])
 assert.deepEqual(check(next,shot,{...first,shot_id:'CLIP_010'}),[])
 assert.deepEqual(check({...next,camera_motion:{primary:'缓推'}}),[])
 assert.deepEqual(check({...next,camera_height:'距台面1米，保持该高度',camera_angle:'先12°俯角再15°俯角'}),[])
})

test('a tracked crossing cannot compile its landing as a static starting position',async()=>{
 const {describeLock}=await import('../src/production/spatial-fields.mjs')
 const person={character_id:'C1',screen_side:'right',facing:'由画左向右行进，停步后朝店门',gaze_target:'看向店门'}
 const lock={axis_id:'门前',camera_anchor:'巷口',camera_facing:'店门',reference_ids:['C1'],positions:[person],
   match_in:'爷爷从画左沿外墙走来，店门在画右前方。',match_out:'爷爷在画面中部偏右停稳。'}
 const render=()=>describeLock(lock,x=>x==='C1'?'爷爷':x,{positionsOnly:true})
 assert.match(render(),/爷爷起幅在画左，由画左向右行进/u)
 assert.match(render(),/收幅在画右/u)
 assert.doesNotMatch(render(),/爷爷在画右|身体朝由/u)
 person.facing='目光由画左向右移动'
 assert.match(render(),/爷爷在画右/u)
 assert.doesNotMatch(render(),/起幅在画左/u)
})

test('framing compiles complete pose and gaze clauses without adding a second predicate',async()=>{
 const {describeLock}=await import('../src/production/spatial-fields.mjs')
 const person={character_id:'爷爷',screen_side:'right',facing:'与小乐并肩，身体朝巷心',gaze_target:'从饭盒移向小乐'}
 const lock={axis_id:'巷口',camera_anchor:'门口',camera_facing:'巷心',reference_ids:[],positions:[person],match_in:'入画',match_out:'静止'}
 assert.equal(describeLock(lock,undefined,{positionsOnly:true}),'爷爷在画右，与小乐并肩，身体朝巷心，从饭盒移向小乐')
})

test('style, audio, substrings and template placeholders do not complete missing camera choices',()=>{
 const camera={...optics,camera_anchor:'窗沿左端'}
 for(const extra of [{focal_length:'微距'},{focal_length:'35mm胶片'},{focus_target:'待补'},{depth_of_field:'景深和清晰范围'},{camera_facing:'同上'},{camera:'推近',camera_motion:{primary:'static'}},{camera_motion:{primary:'缓推',path:'见备注'}}]){
   assert.ok(opticsErrors({...camera,...extra}).length,JSON.stringify(extra))
 }
 assert.deepEqual(opticsErrors({...camera,focal_length:'100mm微距'}),[])
 const lens={focal_length:'35mm',aperture:'f/4',depth_of_field:'门口清晰'}
 for(const text of ['135mm，f/40。“35mm，f/4，门口清晰。”','35mm胶片。影调风格：35mm，f/4，门口清晰。','overall_soundscape: 35mm, f/4 门口清晰']){
   assert.equal(photographyOmissions(text,lens).length,3)
 }
 assert.deepEqual(photographyOmissions('35mm，f/4，门口清晰。',lens),[])
})

import {cameraProjection} from '../src/production/crew-preview.mjs'
test('同场固定匹配可展开明确所指的前镜机位，不删除未证实标号、不改导演记录',()=>{
 const a={camera_anchor:'后台通道内，靠近南墙',camera_facing:'朝北看向入口',axis_id:'X',camera_side:'A',
   layout:{points:{入口:[0,0]}},view:{eye:[0,-2],target:[0,0],hfov:52}}
 const b={...a,cut_type:'match',camera_anchor:'沿用CLIP_001后台通道内的机位锚点',camera_facing:'沿用CLIP_001朝北看向入口'}
 const cam={camera_motion:{primary:'固定'}}
 const prev={id:'CLIP_001',shotIR:{director:{scene_id:'L',shot_id:'CLIP_001',spatial_lock:a},camera:cam}}
 const read=(lock={},scene_id='L',camera=cam)=>cameraProjection({scene_id,shot_id:'CLIP_002',spatial_lock:{...b,...lock}},camera,prev)
 assert.equal(read().camera_anchor,a.camera_anchor)
 assert.equal(read().camera_facing,a.camera_facing)
 assert.match(b.camera_anchor,/CLIP_001/)
 for(const item of [read({view:{...a.view,hfov:50}}),read({cut_type:'reframe'}),read({},'K'),
   read({camera_anchor:'沿用CLIP_009'}),read({camera_anchor:'沿用CLIP_001门外的机位锚点'}),read({},'L',{camera_motion:{primary:'跟拍'}})])
   assert.match(item.camera_anchor,/CLIP_/)
 assert.match(read({camera_facing:'沿用CLIP_001朝南看向入口'}).camera_facing,/CLIP_/)
})
