import test from 'node:test'
import assert from 'node:assert/strict'
import {actionFromCrew,shotStyle,soundForShot} from '../src/production/shot-master.mjs'
import {previewCrewArchive,crewReviewContext} from '../src/production/crew-preview.mjs'
import {renderClip} from '../src/production/render.mjs'
import {parsePack,auditDelivery} from '../src/production/audit.mjs'

const globalStyle='手工纪实、浅景深虚化（shallow depth of field, creamy bokeh）、焦点在远山、暖黄吊灯、3200K、35mm胶片颗粒、真实木纹'
function sample(){
  const shot_id='K1',line='放稳了吗？'
  const positions=[{character_id:'C1',screen_side:'left',facing:'面向工作台',gaze_target:'木箱'},{character_id:'C2',screen_side:'offscreen',facing:'画面',gaze_target:'台面'}]
  const spatial_lock={axis_id:'table',camera_side:'A',camera_anchor:'工作台靠窗一角',camera_facing:'台面正中',positions,reference_ids:['C1','P1'],cut_type:'reestablish',transition_reason:'由门外进入车间',match_in:'前镜院中有人扛着长木板',match_out:'木箱停稳'}
  const camera={shot_id,focal_length:'50mm',aperture:'f/8',focus_target:'箱盖锁扣',depth_of_field:'深景深，箱盖和台面同时清晰',camera_angle:'垂直俯拍',camera_height:'离台面一米',shot_size:'中景',composition:'手指与木箱同框',framing_must_include:['锁扣'],camera_motion:{primary:'static'},lighting:{key_light:'北窗冷光',fill_light:'雪地反光'},color_temperature:'6500K'}
  const track={sfxRoute:'native',sfx:'微弱风声；钢琴单音落下',music:'钢琴单音落下',musicRoute:'post',speechRoute:'native',speaker:'店员',dialogue:line,mode:'voice_over'}
  const role=(role_id,data)=>({role_id,status:'DRAFT',model:'test/fixture',version:1,data})
  const source={title:'木箱',toneStyle:globalStyle,characters:[{id:'C1',name:'木匠'},{id:'C2',name:'店员'}],scenes:[],props:[],events:[{id:'E1',line:1,text:'放下木箱',dialogueIds:['D1']}],dialogues:[{id:'D1',eventId:'E1',speaker:'店员',characterId:'C2',mode:'voice_over',text:line}]}
  const records=[role('01',{}),role('02',{}),role('03',{characters:[{character_id:'C1',name:'木匠'},{character_id:'C2',name:'店员',voice_profile:{timbre:'清越'}}]}),
    role('04',{shots:[{shot_id,duration_sec:6,scene_id:'L1',dialogue:line,action:'导演动作备注',narrative_purpose:'导演说明不投喂',prop_handoff:'木匠放下木箱',spatial_lock}]}),role('05',{shot_camera_specs:[camera]}),
    role('06',{shot_performances:[{shot_id,character_id:'C1',micro_timeline:[{action:'放下木箱'}]},{shot_id,character_id:'C2',vocal_direction:'轻问',micro_timeline:[{action:'画外人伸手入画'}]}]}),
    role('07',{character_visual_assets:[{character_id:'C1',base_reference_sheet_spec:{prompt_zh:'木匠三视图',prompt_en:'carpenter'}}]}),role('08',{scenes:[]}),role('09',{props:[{prop_id:'P1',name:'木箱',reference_sheet_spec:{prompt_zh:'木箱三视图',prompt_en:'wooden box'}}]}),
    role('10',{image_tasks:[{shot_id,reference_slots:[{asset_id:'C1'},{asset_id:'P1'}]}]}),role('11',{shots:[{shot_id,duration_sec:6,dialogue:line,asset_refs:['C1','P1'],action_sequence:{起势:'木匠抱住木箱',物理过程:'木匠放下木箱',落点:'箱底停稳后松手'},camera_intent:'改为30mm且使用强烈暖光'}]})]
  return {mode:'auto',source,plannedClips:[{id:shot_id,durationSec:6,eventIds:['E1'],dialogueIds:['D1'],dialogue:line,speaker:'店员',mode:'voice_over',audio:track}],records,options:{allowUnreviewed:true}}
}
test('04 05 06 10 11 have one shared master and a complete one-copy payload without the previous framing',()=>{
  const input=sample(), backup=structuredClone(input),r=previewCrewArchive(input)
  assert.deepEqual(input,backup)
  assert.deepEqual(r.issues.filter(i=>i.severity==='error'),[])
  const c=r.clips[0],m=c.shotMaster,p=parsePack(r.markdown)[0].prompt
  assert.deepEqual(m,crewReviewContext(r,'K1').shot_master)
  assert.deepEqual(m.reference_ids,['C1','P1']);assert.equal(m.owner.camera,'05');assert.equal(m.owner.action,'11');assert.equal(m.sound.speaker,'店员')
  assert.equal(m.cut.in,'前镜院中有人扛着长木板');assert.equal(m.cut.out,'木箱停稳')
  for(const part of ['50mm','f/8','6500K','深景深','工作台靠窗一角','北窗冷光','箱盖锁扣','垂直俯拍','木匠放下木箱','箱底停稳后松手','画外音','放稳了吗？','微弱风声','真实木纹','35mm胶片颗粒'])assert.equal(p.split(part).length,2,part)
  assert.doesNotMatch(p,/浅景深|shallow|bokeh|暖黄吊灯|3200K|焦点在远山|30mm|钢琴|画外人伸手|前镜院中|导演动作|导演说明|身体朝面向/)
  assert.equal(r.tracks[0].music,'钢琴单音落下')
})
test('style verification accepts only the deterministic projection, even if both proposed tone and master are altered',()=>{
  const input=sample(),r=previewCrewArchive(input),c=r.clips[0]
  const tampered=structuredClone(c);tampered.prompt=c.prompt.replace(c.toneStyle,'鲜艳漫画风');tampered.toneStyle=tampered.shotMaster.style='鲜艳漫画风'
  assert.ok(auditDelivery(input.source,[tampered]).issues.some(i=>i.code==='style_changed'))
  const bad=previewCrewArchive({...input,finalPrompts:{K1:c.prompt.replace('北窗冷光','灯光')}})
  assert.ok(bad.issues.some(i=>i.code==='final_rejected'));assert.equal(bad.clips[0].prompt,c.prompt)
  assert.equal(shotStyle(globalStyle,{}),globalStyle)
  assert.match(shotStyle(globalStyle,{depth_of_field:'深景深'}),/暖黄吊灯、3200K/)
  assert.equal(shotStyle('35mm film grain, shallow depth of field, realistic texture',{depth_of_field:'deep focus'},'en'),'35mm film grain, realistic texture')
})
test('physical contact and live instrument audio remain; non-diegetic cues have a single route',()=>{
  const input=sample(),dir=input.records[3].data.shots[0],cam=input.records[4].data.shot_camera_specs[0]
  dir.spatial_lock.door={id:'entry',actor_id:'C1',actor_side:'inside',view_side:'outside',hinge_side:'right',active_leaf:'right',swing:'inward',motion:'pull',from:'closed',to:'ajar'}
  const c=previewCrewArchive(input).clips[0];assert.match(c.prompt,/右扇、右铰链、向内开/);assert.match(c.prompt,/木匠在门内拉/)
  assert.equal(soundForShot({musicRoute:'post',sfxRoute:'native',sfx:'室内现场钢琴演奏声；风声'}).sfx,'室内现场钢琴演奏声；风声')
  const r=actionFromCrew({prop_handoff:'店员接稳后木匠松手'}, {action_sequence:{起势:'托起',物理过程:'伸手',落点:'递出'}},[],{},x=>x)
  assert.match(r.action,/接稳后木匠松手/)
  cam.camera_motion={primary:'固定',secondary:'前推'}
  assert.ok(previewCrewArchive(input).issues.some(i=>i.code==='optics'))
})
test('vendor templates keep their native sections and do not import a stale supplied master',()=>{
  const input=sample(),c=previewCrewArchive(input).clips[0]; c.shotMaster.style='不应出现';c.shotMaster.action='无依据的覆盖'
  const h3=renderClip(input.source,{...c,durationSec:4},{vendor:'minimax-h3@api',modality:'ref_video'})
  assert.equal(h3.prompt.split('\n').length,6);assert.match(h3.prompt,/^summary: .*深景深.*影调风格/mu)
  assert.doesNotMatch(h3.prompt,/不应出现|无依据的覆盖/);assert.equal(h3.prompt.split('放稳了吗？').length,2)
})

test('10 owns slot ordering; mismatched 11 is blocked but cannot silently swap roles',()=>{
  const input=sample();input.records.at(-1).data.shots[0].asset_refs.reverse()
  const result=previewCrewArchive(input)
  assert.deepEqual(result.clips[0].shotMaster.reference_ids,['C1','P1'])
  assert.deepEqual(result.clips[0].referenceList.map(r=>r.id),['C1','P1'])
  assert.ok(result.issues.some(i=>i.code==='reference_gap' && i.responsible_agent==='11'))
  assert.equal(result.status,'blocked')
})
test('preserve an occupied hand on a match cut; never prefix a speaker to a voice-over description',()=>{
  const input=sample(),dir=input.records[3].data.shots[0]
  Object.assign(dir.spatial_lock,{cut_type:'match',match_in:'木匠左手握住左侧提梁'})
  input.records[5].data.shot_performances[0].listening_response='店员画外发问，木匠停下'
  const clip=previewCrewArchive(input).clips[0]
  assert.match(clip.prompt,/木匠左手握住左侧提梁/u)
  assert.doesNotMatch(clip.prompt,/木匠店员|木匠画外发问/u)
  const altered=previewCrewArchive({...input,finalPrompts:{K1:clip.prompt.replace('木匠左手握住左侧提梁','改用右手')}})
  assert.ok(altered.issues.some(i=>i.code==='final_rejected'))
})
