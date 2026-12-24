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
  const camera={shot_id,focal_length:'50mm',aperture:'f/8',focus_target:'箱盖锁扣',depth_of_field:'深景深，箱盖和台面同时清晰',camera_angle:'垂直俯拍',camera_height:'离台面一米',shot_size:'中景',composition:'手指与木箱同框',framing_must_include:['锁扣'],camera_motion:{primary:'static'},lighting:{key_light:'北窗冷光',fill_light:'雪地反光'},lighting_contrast:'中反差',light_quality:'柔光',shadow_detail:'右侧留浅影',color_temperature:'6500K'}
  const track={sfxRoute:'native',sfx:'微弱风声；钢琴单音落下',music:'钢琴单音落下',musicRoute:'post',speechRoute:'native',speaker:'店员',dialogue:line,mode:'voice_over'}
  const role=(role_id,data)=>({role_id,status:'DRAFT',model:'test/fixture',version:1,data})
  const source={title:'木箱',toneStyle:globalStyle,characters:[{id:'C1',name:'木匠'},{id:'C2',name:'店员'}],scenes:[],props:[],events:[{id:'E1',line:1,text:'放下木箱',dialogueIds:['D1']}],dialogues:[{id:'D1',eventId:'E1',speaker:'店员',characterId:'C2',mode:'voice_over',text:line}]}
  const records=[role('01',{}),role('02',{}),role('03',{characters:[{character_id:'C1',name:'木匠'},{character_id:'C2',name:'店员',voice_profile:{timbre:'清越'}}]}),
    role('04',{shots:[{shot_id,duration_sec:6,scene_id:'L1',dialogue:line,action:'导演动作备注',audience_focus:'人物目光',info_change:'揭示视线落点',sound_design:'静默等待回应',edit_cue:'视线停住后切',narrative_purpose:'导演说明不投喂',prop_handoff:'木匠放下木箱',spatial_lock}]}),role('05',{shot_camera_specs:[camera]}),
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
test('resolve only grounded source shot voice notes, keep the archive and quoted dialogue untouched',()=>{
  const input=sample()
  const actor=input.records[2].data.characters[1]
  actor.voice_profile.timbre='偏细清亮。原镜1叠加鼻音'
  const sourceEvent={id:'E1',text:'1. [特写] 放下木箱',action:'放下木箱'}
  input.source.events[0]={...input.source.events[0],...sourceEvent}
  const current=previewCrewArchive(input)
  assert.equal(current.clips[0].audio.timbre,'偏细清亮。本镜叠加鼻音')
  assert.doesNotMatch(current.clips[0].prompt,/原镜1/u)
  assert.match(actor.voice_profile.timbre,/原镜1/u)
  assert.equal(current.clips[0].dialogue,'放稳了吗？')
  input.source.events.push({...sourceEvent,id:'E2'})
  input.records[5].data.shot_performances[1].vocal_direction='原镜3中轻问'
  const ambiguous=previewCrewArchive(input)
  assert.deepEqual(ambiguous.issues.filter(i=>i.code==='sound_reference').map(i=>i.responsible_agent),['03','06'])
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

test('the schedule owns global rate but preserves delivery beats, ranges and quoted dialogue',()=>{
  for(const phrase of ['整体约每秒3.3字','每秒约3.8字','约每秒4.1字','平均语速为每秒4字']){
    const raw={tone:'中音，'+phrase+'，不拖腔。',rate:'3.8'}
    assert.equal(soundForShot(raw).tone,'中音，不拖腔。')
    assert.ok(raw.tone.includes(phrase))
    assert.equal(soundForShot({...raw,rate:'慢速'}).tone,raw.tone)
  }
  const tone='前段约每秒3.7字，末段每秒3字，保持“每秒3字”，每秒3至4字。'
  assert.equal(soundForShot({tone,rate:3.8}).tone,tone)
})
test('a verified adjacent handoff keeps the current grip and cannot pull in the following action',()=>{
 const resolve=prop_handoff=>actionFromCrew({prop_handoff},{action_sequence:{start:'他在听电话'}},[],{},x=>x,[],
   {previous:'CLIP_007',next:'CLIP_009'}).action
 const out=resolve('承接CLIP_007，电话仍由右手持稳贴右耳，左手保持空垂，不放下电话。放下双手留给CLIP_009。')
 assert.match(out,/承接上一镜，电话仍由右手持稳贴右耳/)
 assert.doesNotMatch(out,/CLIP_|放下双手/)
 for(const bad of ['承接CLIP_006，右手放下电话','放下双手留给CLIP_010','右手放下电话，左手松手留给CLIP_009'])
   assert.match(resolve(bad),/CLIP_/)
})
test('only suppress an ordered handoff already filmed for the same actor, object and hands',()=>{
  const prop_handoff='店主右手将铜杯搁稳在桌面后松手，左手离开桌沿，双手空着上前'
  const dir={prop_handoff,spatial_lock:{positions:[{character_id:'店主'},{character_id:'伙计'}]}}
  const cue='店主转头，右手把铜杯搁稳在桌面后松开，左手离开桌沿，起身，双手空着大步跨到伙计前方'
  const act=start=>actionFromCrew(dir,{action_sequence:{start}},[],{},id=>id).action
  assert.equal(act(cue),cue)
  for(const other of [cue.replace('店主','伙计'),cue.replace('右手','左手'),cue.replace('铜杯','木杯'),cue.replace('左手','伙计左手'),cue.replace('松开','没松开')])assert.ok(act(other).endsWith(prop_handoff),other)
})

test('director continuity proposals stay in review evidence, not after the video closing pose',()=>{
  const start='学徒转身，双手把木箱放到台面，待木箱放稳后松手'
  const v={action_sequence:{start,process:'学徒退开',end:'木箱留在台面'}}
  for(const tag of ['按衔接提案，','【衔接提案】','衔接提案：','根据衔接提案，']){
    const prop_handoff='店员接过钥匙； '+tag+'学徒把木箱放到台面，接稳才松手。师傅交还账本'
    const dir={prop_handoff}
    const r=actionFromCrew(dir,v,[],{},x=>x)
    assert.equal(r.action,start+'，学徒退开，木箱留在台面；店员接过钥匙；师傅交还账本')
    assert.equal(dir.prop_handoff,prop_handoff)
  }
})

test('a subject shared across a semicolon must match the author and every movement',()=>{
  const second='右手先把手套收进随身衣袋并松手，左手取出钥匙，右手协助打开后由左手持稳'
  const dir={prop_handoff:'店主左腋夹包；'+second,spatial_lock:{positions:[{character_id:'店主'},{character_id:'店员'}]}}
  const cue='店主反问时右手把手套收进衣袋并松开，左手取出钥匙，右手协助打开后由左手持稳，转向台面'
  const act=(start,d=dir)=>actionFromCrew(d,{action_sequence:{start}},[],{},id=>id).action
  assert.equal(act(cue),cue)
  for(const other of [cue.replace('店主','店员'),cue.replace('手套','票根'),cue.replace('松开','没松开'),
    cue.replace('左手取','右手取'),cue.replace('协助打开','伸手')])assert.ok(act(other).endsWith(second))
  for(const prior of ['店主看向店员；','店主左腋夹包。','旁边的人；',''])assert.ok(act(cue,{...dir,prop_handoff:prior+second}).endsWith(second))
})

test('a staged subject performs an already witnessed support and lift once, retaining shutter and hand constraints',()=>{
  const start='摄影师稳住胸前机身，左手轻擦眼角'
  const process='左掌回到镜头下方接稳，双手共同举机至眼前，镜筒落定'
  const end='取景器贴眼，右手握柄、左掌托稳镜头，右手食指停在快门按钮上而不下压，保持取景'
  const prop_handoff='左手回托镜头下方接稳后，双手共同举机，右手食指就位但不按快门'
  const act=(cue,extra={},ids=['摄影师'],plan={staging:{}})=>actionFromCrew({
    prop_handoff:cue,spatial_lock:{positions:ids.map(character_id=>({character_id}))}
  },{action_sequence:{start,process,end,...extra}},[],plan,x=>x).action
  const body=[start,process,end].join('，')
  assert.equal(act(prop_handoff),body)
  const dir={prop_handoff,spatial_lock:{positions:[{character_id:'C002'}]}}
  const named=aliases=>actionFromCrew(dir,{action_sequence:{start,process,end}},[],{staging:{}},
    ()=> '驻场摄影师',[{id:'C002',aliases}]).action
  assert.equal(named(['摄影师']),body)
  assert.ok(named(['摄影助理']).endsWith(prop_handoff))
  assert.equal(act('左掌回托镜头下方接稳后，双手共同举机至取景器贴眼'),body)
  for(const change of [{process:process.replace('左掌','右掌')},{process:process.replace('镜头','箱子')},
    {process:process.split('，').reverse().join('，')},{end:end.replace('不下压','按下')},{end:'取景器贴眼'}]){
    assert.ok(act(prop_handoff,change).endsWith(prop_handoff))
  }
  for(const cue of [prop_handoff.replace('左手','右手'),prop_handoff.replace('镜头','书本'),prop_handoff+'，松手',prop_handoff.replace('共同举机','共同举机至头顶')]){
    assert.ok(act(cue).endsWith(cue))
  }
  assert.ok(act(prop_handoff,{},['摄影师','助手']).endsWith(prop_handoff))
  assert.ok(act(prop_handoff,{},['摄影师'],{}).endsWith(prop_handoff))
})

test('an explicit facial direction is never prefixed with another body direction',async()=>{
  const {describeLock}=await import('../src/production/spatial-fields.mjs')
  const frame=facing=>describeLock({positions:[{character_id:'旅客',screen_side:'center',facing}],
    axis_id:'A',camera_anchor:'台前',camera_facing:'旅客',match_in:'抬眼',match_out:'微笑',reference_ids:[]})
  assert.match(frame('脸朝单反镜头'),/旅客在画中央，脸朝单反镜头/u)
  assert.match(frame('画右'),/旅客在画中央，身体朝画右/u)
  for(const s of ['头脸朝画左','左手掌心向右','顺街道朝画右','略朝左侧','双脚及身体斜朝画左','留在门前，侧身向右'])assert.ok(frame(s).includes('旅客在画中央，'+s))
  const unknown=describeLock({positions:[{character_id:'旅客',screen_side:'center',facing:'仰卧',gaze_target:'未交代'}],
    axis_id:'A',camera_anchor:'床边',camera_facing:'旅客',match_in:'闭眼',match_out:'仰卧',reference_ids:[]})
  assert.ok(unknown.includes('旅客在画中央，仰卧'))
  assert.doesNotMatch(unknown,/未交代|视线落向/)
})

test('an adjacent director ambience bridge is compiled before translation without touching the original notes',()=>{
  const raw={sfxRoute:'native',sfx:'延续CLIP_001的街角冷风底声，问句后留自然呼吸声；延续至 CLIP_003'}
  const fixed=soundForShot(raw,{previous:'CLIP_001',next:'CLIP_003'})
  assert.equal(fixed.sfx,'延续上一镜的街角冷风底声；问句后留自然呼吸声；延续至下一镜')
  assert.match(raw.sfx,/CLIP_001/)
  const other={...raw,sfx:'延续CLIP_010的夜风；“延续CLIP_001”'}
  assert.equal(soundForShot(other,{previous:'CLIP_001'}).sfx,other.sfx)
})

test('only explicit adjacent sound transitions may consume a cut label',()=>{
  const resolve=sfx=>soundForShot({sfxRoute:'native',sfx},{previous:'CLIP_001',next:'CLIP_003'}).sfx
  assert.equal(resolve('切CLIP_003时断开饭盒声；脚步留给CLIP_003；连续进入CLIP_003'),'切下一镜时断开饭盒声；脚步留给下一镜；连续进入下一镜')
  assert.equal(resolve('切CLIP_001时断开；“切CLIP_003”'),'切CLIP_001时断开；“切CLIP_003”')
})

test('only a full reviewed take keeps the handoff ledger out of the closing pose and still checks real actions',()=>{
 const input=sample(),v=input.records.at(-1),dir=input.records[3].data.shots[0]
 dir.prop_handoff='此前已在画外放下工具；木匠双手将木箱放到脚边，落稳松手'
 Object.assign(v,{auto_draft:true,generation_status:'completed',stage_reviewed:true})
 input.plannedClips[0].staging={windowSec:3,limit:1,timeline:[],camera:{primary:'static'}}
 const result=previewCrewArchive(input),c=result.clips[0]
 assert.equal(c.action,'木匠抱住木箱，木匠放下木箱，箱底停稳后松手')
 assert.equal(c.shotIR.director.prop_handoff,dir.prop_handoff)
 assert.ok(!result.issues.some(i=>i.code==='staging_conflict'))
 v.data.shots[0].action_sequence.物理过程='木匠放下木箱，转身走出'
 assert.ok(previewCrewArchive(input).issues.some(i=>i.code==='staging_conflict'))
 v.stage_reviewed=false
 assert.match(previewCrewArchive(input).clips[0].action,/落稳松手/)
})

test('project a single end hold, keeping motion, physical details and mismatched durations for review',async()=>{
 const {cameraPathForTake}=await import('../src/production/shot-master.mjs')
 const c={editSec:1.25,durationSec:4,clocks:{actionSec:1.25}}
 assert.equal(cameraPathForTake('固定，素材余段保持收势。',c),'固定。')
 assert.equal(cameraPathForTake('固定，余下2.75秒延续原位，焦点不变',c),'固定，焦点不变')
 for(const v of ['余下2.5秒延续原位','素材余段保持同向行走','素材余量延续收幅后离开','素材余段保持收势并回头','余下2.75秒保持手握票据的姿势']){
   assert.equal(cameraPathForTake('固定，'+v,c),'固定，'+v)
 }
 assert.equal(cameraPathForTake('固定，素材余段保持收势',{...c,editSec:4}),'固定，素材余段保持收势')
})

test('landmark light conflicts require mapped viewpoint, explicit direction, and direct source',async()=>{
 const {lightSourceConflict}=await import('../src/production/optics.mjs')
 const check=(key_light,landmark='西为画左、东为画右，巷口及送饭方向在东侧。',camera_side='A',camera_anchor='对侧巷边')=>
   lightSourceConflict({spatial_lock:{camera_anchor,camera_side}},{lighting:{key_light}},{landmark})
 const light='巷口自然柔光从画左前上方斜照两人'
 assert.match(check(light),/画右.*lighting.key_light/u)
 assert.match(check('延续画左前上方的巷口自然散射光'),/画右/u)
 for(const input of [['巷口自然柔光从画右侧照入'],['巷口自然柔光从画左反射到墙面'],['从人物左侧照入'],[light,'巷口在西侧'],[light,undefined,'B'],[light,undefined,'A','背向店门'],[light,'巷口在画右，巷口在画左。']])assert.equal(check(...input),undefined)
})

test('locked moving shot survives in the actual Seedance and H3 clipboard text exactly once',()=>{
  for(const vendor of ['seedance25@vercel-gateway','minimax-h3@api']){
    const input=sample(),cam=input.records[4].data.shot_camera_specs[0]
    input.options.vendor=vendor
    cam.camera_motion={primary:'缓慢推近',start_framing:'木箱与桌沿同框',speed:'前慢后稳',path:'箱底触桌时沿光轴前移',end_framing:'停在锁扣特写'}
    const result=previewCrewArchive(input)
    assert.deepEqual(result.issues.filter(i=>i.severity==='error'),[])
    const prompt=parsePack(result.markdown)[0].prompt
    assert.equal(prompt,result.clips[0].prompt)
    const camera=vendor.startsWith('minimax')?prompt.split('\n').find(line=>line.startsWith('summary:')):prompt
    for(const v of ['50mm','f/8','中景','工作台靠窗一角','台面正中','离台面一米','垂直俯拍','手指与木箱同框','箱盖锁扣',cam.depth_of_field,'北窗冷光','6500K',...Object.values(cam.camera_motion)]){
      assert.ok(camera?.includes(v),vendor+' '+v)
      assert.equal(prompt.split(v).length,2,v)
    }
    for(const word of ['50mm','箱盖锁扣',cam.depth_of_field,...Object.values(cam.camera_motion)]){
      const revised=previewCrewArchive({...input,finalPrompts:{K1:prompt.replace(word,'略')}})
      assert.ok(revised.issues.some(i=>i.code==='final_rejected'),word)
      assert.equal(revised.clips[0].prompt,prompt)
    }
  }
})

test('incomplete photography is assigned to 05 even for a single shot, fixed framing needs no made-up path',()=>{
  for(const key of ['focal_length','aperture','shot_size','focus_target','depth_of_field','camera_height','camera_angle','composition','framing_must_include','lighting','color_temperature','camera_motion','start_framing','speed','path','end_framing']){
    const input=sample(),cam=input.records[4].data.shot_camera_specs[0]
    cam.camera_motion={primary:'缓慢推近',start_framing:'木箱与桌沿同框',speed:'前慢后稳',path:'触桌后沿光轴前移',end_framing:'停在锁扣特写'}
    delete (key in cam?cam:cam.camera_motion)[key]
    const {issues}=previewCrewArchive(input)
    assert.ok(issues.some(i=>i.code==='optics' && i.severity==='error' && i.responsible_agent==='05'),key)
  }
  const input=sample()
  input.records[4].data.shot_camera_specs[0].camera_motion={primary:'固定机位',speed:'无'}
  assert.deepEqual(previewCrewArchive(input).issues.filter(i=>i.severity==='error'),[])
})
