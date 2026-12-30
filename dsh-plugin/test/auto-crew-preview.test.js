import test from 'node:test'
import assert from 'node:assert/strict'
import {previewCrewArchive,crewReviewContext} from '../src/production/crew-preview.mjs'
import {parsePack} from '../src/production/audit.mjs'

const ids=['CLIP_001','CLIP_002']
const each=fn=>ids.map((shot_id,i)=>({shot_id,...fn(i)}))
const role=(role_id,data)=>({role_id,role_name:'测试岗'+role_id,version:1,run_id:'test-'+role_id,model:'fake/model',status:'DRAFT',data})
const turn='慢慢来。'
test('missing comparison partner does not mask a real change to a delivered line',()=>{
  const input=makeInput()
  input.records=input.records.filter(r=>r.role_id!=='11')
  input.deferMissing=true
  assert.ok(!previewCrewArchive(input).issues.some(i=>i.code==='dialogue_changed'))
  input.records.find(r=>r.role_id==='04').data.shots[0].dialogue='删改'
  assert.ok(previewCrewArchive(input).issues.some(i=>i.code==='dialogue_changed' && i.responsible_agent==='04'))
})
test('only the single copied block is needed for optics, blocking, sound and listening; editorial intent stays outside',()=>{
  const input=makeInput(),get=id=>input.records.find(r=>r.role_id===id).data
  Object.assign(get('04').shots[0],{narrative_purpose:'延迟线索揭晓',reaction:'同伴侧耳听',trigger:'上一拍响铃',sfx:'铜铃低鸣'})
  Object.assign(get('05').shot_camera_specs[0],{focus_target:'铜铃边缘',depth_of_field:'前景清楚后景柔虚',camera_motion:{primary:'缓慢推进',path:'沿工作台推至铃口'}})
  const r=previewCrewArchive(input);const body=parsePack(r.markdown)[0].prompt
  for(const t of ['50mm','f/4','眼平','平视','中近景','铜铃边缘','前景清楚后景柔虚','沿工作台推至铃口','工作台左角前方','同伴侧耳听','齿轮声','慢慢来。'])assert.ok(body.includes(t),t)
  assert.ok(!body.includes('延迟线索揭晓'));assert.ok(r.markdown.includes('延迟线索揭晓'))
  for(const field of ['50mm','f/4','铜铃边缘','沿工作台推至铃口']){
    const bad=previewCrewArchive({...input,finalPrompts:{CLIP_001:body.replaceAll(field,'')}})
    assert.equal(bad.clips[0].prompt,body);assert.ok(bad.issues.some(p=>p.code==='final_rejected'))
  }
})
function makeInput(){
  const source={title:'铜铃',toneStyle:'微暖自然光',dialogues:[{id:'D01',line:6,speaker:'小夏',text:turn,mode:'on_screen',characterId:'C001',eventId:'E1'}],events:[{id:'E1',dialogueIds:['D01'],line:6,text:'扭紧发条'},{id:'E2',line:7,text:'等钟响',dialogueIds:[],dependsOn:['E1']}],characters:[{id:'C001',name:'小夏'}],props:[],scenes:[]}
  const slots=['C001','L001','P001']
  const plannedClips=ids.map((id,i)=>({id,eventIds:['E'+(i+1)],dialogueIds:i?[]:['D01'],mode:i?'none':'on_screen',speaker:i?'':'小夏',durationSec:6,action:i?'等待':'拧紧发条',dialogue:i?'':turn,masterId:'M1',audio:{sfx:'齿轮声',sfxRoute:'native'}}))
  const records=[role('01',{logline:'修理旧钟。',scene_blocks:[{scene_block_id:'B1'}]}),role('02',{overall_score:83,issues:[]}),role('03',{characters:[{character_id:'C001',name:'小夏',voice_profile:{timbre:'清朗',speaking_rate:'slow'}}]}),role('04',{shots:each(i=>({audience_focus:'人物目光',info_change:'揭示视线落点',sound_design:'静默等待回应',edit_cue:'视线停住后切',scene_id:'L001',character_ids:['C001'],action:'等钟响',duration_sec:6,dialogue:i?'':turn,spatial_lock:{axis_id:'desk',camera_side:'A',camera_anchor:'工作台左角前方',camera_facing:'铜铃',cut_type:i?'match':'reestablish',match_in:i?'指尖离开':'手放桌上',match_out:i?'抬起头':'指尖离开',positions:[{character_id:'C001',screen_side:'left',facing:'桌面',gaze_target:'P001'}],reference_ids:slots}}))}),role('05',{shot_camera_specs:each(()=>({shot_size:'中近景',focal_length:'50mm',focus_target:'铜铃',depth_of_field:'浅景深',lighting_contrast:'中反差',light_quality:'柔光',shadow_detail:'右侧留浅影',color_temperature:'5400K',aperture:'f/4',camera_height:'眼平',camera_angle:'平视',framing_must_include:['铜铃'],camera_motion:{primary:'static'},composition:'铜铃在右',lighting:{key_light:'左侧天光'}}))}),role('06',{shot_performances:each(()=>({character_id:'C001',vocal_direction:'低声',micro_timeline:[{time:'0-2s',action:'目光微垂'}]}))}),role('07',{character_visual_assets:[{character_id:'C001',base_reference_sheet_spec:{consistency_anchor_prompt:'黑色短发',prompt_zh:'小夏三视图',prompt_en:'Xia three views'}}]}),role('08',{scenes:[{scene_id:'L001',scene_name:'钟表店',lighting_contrast:'中反差',light_quality:'柔光',shadow_detail:'右侧留浅影',light_source:'左侧天光',color_temperature:'5400K',lighting_purpose:'突出铜铃',image_prompts:{prompt:'门面空镜，左侧天光5400K，中反差柔光，右侧留浅影',prompt_en:'Store front, soft light from left at 5400K, medium contrast, faint shadow on right'}}]}),role('09',{props:[{prop_id:'P001',name:'铜铃',quantity:1,reference_sheet_spec:{prompt_zh:'黄铜铃',prompt_en:'Brass bell'}}]}),role('10',{image_tasks:each(()=>({reference_slots:slots.map(asset_id=>({asset_id})),prompt:'同一只钟'}))}),role('11',{shots:each(i=>({duration_sec:6,dialogue:i?'':turn,asset_refs:slots,action_sequence:{起势:'小夏凝视铜铃',物理过程:i?'静静等待':'拧紧发条',落点:i?'抬起头':'指尖离开'}}))})]
  return {source,plannedClips,records,mode:'auto',options:{allowUnreviewed:true}}
}
function reviewsOf(r){return role('12',{reviews:each(i=>({verdict:'APPROVED',issues:[],rework_tasks:[],visual_check:'画面读出人物抬头',audio_check:'静默留下反应时间',combined_check:'停顿后抬头交代反应',context_compared:ids,prompt_fingerprint:r.clips[i].fingerprint}))})}

test('auto draft uses actual crew decisions and verifies delivered prompt, never equates preview with approval',()=>{
  const input=makeInput(),orig=structuredClone(input)
  const preview=previewCrewArchive(input)
  assert.deepEqual(input,orig)
  assert.deepEqual(preview.issues.filter(i=>i.severity==='error'),[])
  assert.ok(preview.clips.every(c=>c.reviewState==='pending'))
  const context=crewReviewContext(preview,ids[1])
  assert.equal(context.previous.shot_id,ids[0]);assert.equal(context.next,null)
  assert.equal(context.final_prompt,preview.clips[1].prompt)
  assert.ok(!JSON.stringify(context).includes(turn))
  assert.match(preview.markdown,/Brass bell/)
  for(const term of ['工作台左角前方','铜铃在右','左侧天光','50mm','f\/4','低声','清朗','目光微垂','齿轮声'])assert.ok(preview.clips[0].prompt.includes(term),term)
  assert.ok(!preview.markdown.includes('**投喂正文**'))
  input.options.allowUnreviewed=false
  assert.equal(previewCrewArchive(input).status,'blocked')
  input.records.push(reviewsOf(preview))
  const result=previewCrewArchive(input)
  assert.equal(result.status,'draft');assert.equal(result.approved,false)
  assert.deepEqual(parsePack(result.markdown).map(c=>c.prompt),result.clips.map(c=>c.prompt))
  assert.equal(result.coverage.covered,1);assert.equal(result.coverage.events.covered,2)
  assert.equal(JSON.parse(JSON.stringify(result)).clips[0].evidence['11'][0].version,'11-v1')
})

test('model candidate cannot reuse old review or drop a line and failures do not destroy healthy siblings',()=>{
  const input=makeInput(),r=previewCrewArchive(input)
  input.records.push(reviewsOf(r));input.finalPrompts={[ids[0]]:r.clips[0].prompt.replace('拧紧发条','轻轻拧紧发条')}
  let x=previewCrewArchive(input)
  assert.equal(x.clips[0].finalApplied,true,JSON.stringify(x.issues))
  assert.equal(x.clips[0].reviewState,'unverified')
  assert.equal(x.clips[1].draftState,'draft')
  input.finalPrompts[ids[0]]=r.clips[0].prompt.replace(turn,'再见。')
  x=previewCrewArchive(input)
  assert.equal(x.clips[0].prompt,r.clips[0].prompt)
  assert.ok(x.issues.some(f=>f.code==='final_rejected'))
  assert.equal(x.status,'blocked');assert.equal(x.clips[1].draftState,'draft')
  input.records.at(-1).data.reviews[1].verdict='REVISION_REQUIRED'
  input.records.at(-1).data.reviews[1].rework_tasks=[{rework_id:'FIX01',revision_instruction:'补视线',responsible_agent:'06'}]
  x=previewCrewArchive(input)
  assert.equal(x.clips[1].reviewState,'rework');assert.match(x.markdown,/FIX01/)
})

test('auto draft isolates missing data, unsupported vendor and bad tool response; plan fallback is explicit',()=>{
  const input=makeInput()
  input.records.at(-1).data.shots.pop()
  input.records.push({role_id:'12',generation_status:'failed'})
  const x=previewCrewArchive(input)
  assert.equal(x.clips[1].sourceKind,'plan_fallback')
  assert.equal(x.clips[1].draftState,'blocked');assert.equal(x.clips[0].draftState,'pending')
  assert.match(x.markdown,/11号动作缺失/);assert.equal(x.clips.length,2)
  input.records.push(reviewsOf(x))
  assert.equal(previewCrewArchive(input).clips[1].reviewState,'unverified')
  const broken=previewCrewArchive({...input,records:[],options:{vendor:'bad'}})
  assert.equal(broken.status,'blocked');assert.equal(parsePack(broken.markdown).length,2)
})

test('voiceover direction never comes from a silent listener',()=>{
  const input=makeInput()
  input.plannedClips[0].mode='voice_over'
  input.source.dialogues[0].mode='voice_over'
  input.records[5].data.shot_performances[0].character_id='C002'
  input.records[5].data.shot_performances[0].vocal_direction='绝不说话'
  const x=previewCrewArchive(input)
  assert.doesNotMatch(x.clips[0].prompt,/绝不说话/)
  assert.match(x.clips[0].prompt,/画外音/)
})

test('declared state variants are projected only when used; music timeline and all performers survive',()=>{
  const input=makeInput()
  input.musicTimeline=[{startSec:0,endSec:12,route:'post',music:'弦乐弱起'}]
  input.plannedAssets=['open','closed'].map(state=>({id:'P001:'+state,name:'铜铃'+state,parentId:'P001',kind:'variant',prompt:'由原铃定向衍生'}))
  input.records[9].data.image_tasks[0].reference_slots[2].asset_id='P001:open'
  input.records[10].data.shots[0].asset_refs[2]='P001:open'
  input.records[5].data.shot_performances.push({shot_id:ids[0],character_id:'C002',start_pose:'弯腰',end_pose:'站直'})
  const x=previewCrewArchive(input)
  assert.equal(x.clips[0].performances.length,2)
  assert.deepEqual(x.clips[0].referenceList.map(v=>v.id),['C001','L001','P001:open'])
  assert.match(x.markdown,/由原铃定向衍生/);assert.doesNotMatch(x.markdown,/铜铃closed/)
  assert.match(x.markdown,/弦乐弱起/)
})

test('review of the raw plan does not count as evidence of the delivered text',()=>{
  const input=makeInput(),pre=previewCrewArchive(input)
  const review=reviewsOf(pre)
  for(const [i,r] of review.data.reviews.entries()){
    delete r.prompt_fingerprint
    r.prompt_quote=i?pre.clips[i].prompt.slice(5,20):'并未出现在该镜最终正文的自编证明'
  }
  input.records.push(review)
  const x=previewCrewArchive(input)
  assert.equal(x.clips[0].draftState,'blocked');assert.equal(x.clips[1].reviewState,'model_reviewed')
  assert.match(x.markdown,/review_evidence/)
})

test('bilingual prop validation allows only the matching literal denomination',()=>{
  function rejected(en,zh='银色硬币，面额“5角”'){
    const input=makeInput()
    input.records.find(r=>r.role_id==='09').data.props[0].reference_sheet_spec={prompt_zh:zh,prompt_en:en}
    return previewCrewArchive(input).issues.some(i=>i.code==='asset_bilingual')
  }
  assert.equal(rejected('Coin, legible denomination “5角”, plain white background.'),false)
  for(const en of ['Coin, denomination “1元”.','Coin, denomination 5角.','Coin, denomination “5角”, 白底.','Coin with “5角”.'])assert.ok(rejected(en))
  assert.ok(rejected('Coin, denomination “5角”.','硬币标有“15角”'))
  assert.ok(rejected('Coin, denomination “白色背景”.','硬币，“白色背景”'))
})

test('sound cues resolve only a verified adjacent ID, leaving dialogue and original rows intact',()=>{
 const input=makeInput()
 const cues=['低微金属声接至CLIP_002','承接 CLIP_001 的齿轮声']
 for(const [i,c] of input.plannedClips.entries())c.audio.sfx=cues[i]
 const p=previewCrewArchive(input)
 assert.equal(p.clips[0].audio.sfx,'低微金属声接至下一镜')
 assert.equal(p.clips[1].audio.sfx,'承接上一镜的齿轮声')
 assert.deepEqual(input.plannedClips.map(c=>c.audio.sfx),cues)
 assert.ok(!p.clips.some(c=>c.prompt.includes('CLIP_')))
 assert.equal(p.clips[0].dialogue,turn)
 assert.deepEqual(p.issues.filter(i=>i.severity==='error'),[])
 input.plannedClips[0].audio.sfx='低微金属声接至CLIP_099；“接至CLIP_002”'
 assert.equal(previewCrewArchive(input).clips[0].audio.sfx,input.plannedClips[0].audio.sfx)
})

test('a precise photographic angle does not override a vague director anchor on resumed drafts',()=>{
  const input=makeInput(),get=id=>input.records.find(r=>r.role_id===id).data
  const lock=get('04').shots[0].spatial_lock
  lock.camera_anchor='工作台边，小夏侧前方与肩膀平齐'
  const camera=get('05').shot_camera_specs[0]
  camera.camera_angle='摄影机在小夏右侧前方，约60度'
  camera.aperture='f/0'
  const issues=()=>previewCrewArchive(input).issues.filter(i=>i.clipId===ids[0] && ['optics','camera_anchor'].includes(i.code)).map(i=>[i.code,i.responsible_agent])
  assert.deepEqual(issues(),[['camera_anchor','04'],['optics','05']])
  lock.camera_anchor='工作台边A侧，小夏侧前方与肩膀平齐'
  assert.deepEqual(issues(),[['optics','05']])
  camera.aperture='f/4'
  assert.deepEqual(issues(),[])
})

test('a photographed scene notice needs the same literal in both descriptions and the source',()=>{
 const input=makeInput()
 const pair=input.records.find(r=>r.role_id==='08').data.scenes[0].image_prompts
 input.source.events[1].text='白纸写着〈店铺转让 有意者电联〉。'
 pair.prompt='白纸黑字「店铺转让 有意者电联」'
 pair.prompt_en='White notice bearing the Chinese text “店铺转让 有意者电联”.'
 const invalid=()=>previewCrewArchive(input).issues.some(i=>i.code==='asset_bilingual')
 assert.equal(invalid(),false)
 pair.prompt_en+=' 禁止出现人物'
 assert.equal(invalid(),true)
 pair.prompt_en='Notice with the words “店铺转让 有意者电联”.'
 pair.prompt='门上告示'
 assert.equal(invalid(),true)
 pair.prompt='白纸写着“店铺转让 有意者电联”'
 input.source.events[1].text='白纸写着〈今日休息〉。'
 assert.equal(invalid(),true)
})

test('archive replay rejects missing screenings, lighting drift, and copied prompts with erased light details',()=>{
 const input=makeInput(),initial=previewCrewArchive(input)
 const reviews=reviewsOf(initial)
 input.records.push(reviews)
 delete reviews.data.reviews[0].combined_check
 let r=previewCrewArchive(input)
 assert.equal(r.clips[0].reviewState,'unverified')
 assert.ok(r.issues.some(i=>i.code==='review_evidence' && i.responsible_agent==='12'))
 const body=initial.clips[0].prompt
 for(const term of ['中反差','柔光','右侧留浅影']){
   assert.ok(body.includes(term))
   const edited=previewCrewArchive({...input,finalPrompts:{CLIP_001:body.replaceAll(term,'')}})
   assert.ok(edited.issues.some(p=>p.code==='final_rejected'))
   assert.equal(edited.clips[0].prompt,body)
 }
 input.records.find(r=>r.role_id==='05').data.shot_camera_specs[1].light_quality='硬光'
 r=previewCrewArchive(input)
 assert.ok(r.issues.some(i=>i.responsible_agent==='05' && i.message.includes('lighting_change')))
})

test('same-version character duplicates differ from a conflict between two submissions',()=>{
  const person={character_id:'C001',name:'梁叔'}
  for(const row of [person,{character_id:'@C001',name:'梁伯'}]){
    const input=makeInput()
    input.records=input.records.filter(r=>r.role_id!=='03')
    input.records.push(role('03',{characters:[person,row]}))
    const out=previewCrewArchive(input)
    assert(out.issues.some(i=>i.code==='duplicate_character_id' && i.responsible_agent==='03' && i.severity==='error' && /C001.*重复/.test(i.message)))
    assert(!out.issues.some(i=>i.code==='version_conflict' && i.responsible_agent==='03'))
    assert.equal(input.records.at(-1).data.characters.length,2)
  }
  const input=makeInput()
  input.records=input.records.filter(r=>r.role_id!=='03')
  input.records.push(role('03',{characters:[person]}),{...role('03',{characters:[{...person,name:'梁伯'}]}),version:2})
  const out=previewCrewArchive(input)
  assert(!out.issues.some(i=>i.code==='duplicate_character_id'))
  assert(out.issues.some(i=>i.code==='version_conflict' && /03-v2.*03-v1/.test(i.message)))
})
