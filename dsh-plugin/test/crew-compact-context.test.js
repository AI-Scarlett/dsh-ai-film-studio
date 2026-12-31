import test from 'node:test'
import assert from 'node:assert/strict'
import {ROLES,buildCrewContext,buildCrewPrompt} from '../src/crew/roles.mjs'
import {judgementFor,autoCrewFields} from '../src/crew/judgement.mjs'
import {buildSystemPrompt,auditSystemPromptCompliance} from '../src/crew/system-prompt.mjs'
import {assertContextReady} from '../src/context-manager.mjs'

const role=id=>ROLES.find(r=>r.id===id)
function fixture() {
  const shots=[1,2].map(i=>({shot_id:`S${i}`,beat_id:`B${i}`,scene_id:`L${i}`,
    refs:[`C${i}`,`P${i}:open`],prop_ids:[`P${i}:open`],character_ids:[`C${i}`],
    visual_specs:[{id:`P${i}:open`,parentId:`P${i}`,state:'展开',kind:'variant'}],
    dialogue:`原句${i}`,dialogue_speaker:`说话人${i}`,action:`本镜行动${i}`,raw:'不应传递',source_location:i}))
  const project={auto_draft:true,project_id:'p',shots,crew_batch:{role_id:'11',shot_ids:['S2'],attempt:1},
    screenplays:[{version:2,body:'整份剧本只供前期岗位'}],analysis_reports:[{screenplay_version:2,beats:[{beat_id:'B1',action:'其他节拍'},{beat_id:'B2',action:'目标节拍'}]}],
    assets:{characters:[],scenes:[],props:[]},camera_plan:{shots:[{shot_id:'S1',camera:'已替代旧方案'}]},
    previous_shot:{...shots[0],end_state:'抬头停住',compiled_prompt:'前镜正文不要泄漏'},next_shot:{shot_id:'S3',start_state:'摇头',compiled_prompt:'后镜正文不要泄漏'},
    final_segments:shots.map((s,i)=>({shot_id:s.shot_id,compiled_prompt:`镜头成稿${i+1}可回读`,reference_list:[{id:`C${i+1}`,slot:'@图1'}],prompt_fingerprint:`hash${i+1}`})),
    audio_tracks:shots.map((s,i)=>({shot_id:s.shot_id,speaker:s.dialogue_speaker,tone:`语气${i+1}`}))}
  const both=fn=>shots.map((s,i)=>({shot_id:s.shot_id,...fn(i+1)}))
  const outputs={
    '03':{data:{characters:[1,2].map(i=>({character_id:`C${i}`,name:`说话人${i}`,voice_profile:{timbre:`声音${i}`}}))}},
    '04':{data:{shots:both(i=>({spatial_lock:{axis_id:`轴线${i}`}}))}},
    '05':{data:{shot_camera_specs:both(i=>({focal_length:`镜头参数${i}`,camera_motion:{primary:'track',path:'桌边向左'}}))}},
    '06':{data:{shot_performances:both(i=>({character_id:`C${i}`,end_pose:`表演落点${i}`}))}},
    '07':{data:{character_visual_assets:[1,2].map(i=>({character_id:`C${i}`,base_reference_sheet_spec:{prompt_zh:`造型${i}`},file:'仅限本机',path:'file.txt'}))}},
    '08':{data:{scenes:[1,2].map(i=>({scene_id:`L${i}`,image_prompts:{prompt:`空镜${i}`}}))}},
    '09':{data:{props:[1,2].map(i=>({prop_id:`P${i}`,reference_sheet_spec:{prompt_zh:`道具${i}`}}))}},
    '10':{data:{image_tasks:both(i=>({reference_slots:[{asset_id:`P${i}:open`},{asset_id:`C${i}`}],prompt:'不重复读图片正文'}))}},
    '11':{data:{shots:both(i=>({camera_intent:`本镜意图${i}`})),raw:'独立审校记录',production_constraint_audit:{text:'无关审核长文'.repeat(500)}}},
  }
  return {project,outputs}
}

test('all 12 roles have distinct compact JSON contracts, not formal gates or localized wrapper keys',()=>{
  for (const r of ROLES) {
    const auto=buildSystemPrompt({role:r,project:{auto_draft:true}}),formal=buildSystemPrompt({role:r})
    assert.ok(auditSystemPromptCompliance(auto).ok,r.id)
    assert.ok(auto.length<formal.length,r.id)
    assert.ok(auto.includes(judgementFor(r.id).reverse))
    assert.ok(!auto.includes(r.output) && !formal.includes(r.output))
    assert.doesNotMatch(auto+formal,/每批\s*8\s*镜/u)
    const template=JSON.parse(auto.split('\n').find(row=>row.startsWith('{"status":')))
    for (const key of autoCrewFields(r.id)) assert.ok(Object.hasOwn(template,key),r.id+' '+key)
    assert.equal(template.status,'REVIEW')
  }
  assert.match(buildSystemPrompt({role:role('06'),project:{auto_draft:true}}),/每位画内人物各一行/)
  assert.match(buildSystemPrompt({role:role('10'),project:{auto_draft:true}}),/变体图 ID 与序号/)
  assert.match(buildSystemPrompt({role:role('12'),project:{auto_draft:true}}),/prompt_quote.*8字/)
})

test('09 gets all shot IDs and beats; 07 can report an empty cast without inventing anyone',()=>{
  const {project,outputs}=fixture();delete project.crew_batch
  const result=assertContextReady(buildCrewContext(role('09'),project,{outputs}))
  assert.deepEqual(result.context.shots.map(s=>s.shot_id),['S1','S2'])
  assert.deepEqual(result.context.beats.map(b=>b.beat_id),['B1','B2'])
  assert.deepEqual(assertContextReady(buildCrewContext(role('07'),project)).context.characters,[])
  assert.doesNotMatch(buildCrewPrompt(role('09'),{project,outputs}),/整份剧本只供前期岗位|中文交付标题|story_bible/)
})

test('11 receives one copy of the selected references, motion, voice and timing, not all scripts and audit history',()=>{
  const {project,outputs}=fixture()
  const result=assertContextReady(buildCrewContext(role('11'),project,{outputs}))
  const prompt=buildCrewPrompt(role('11'),{project,outputs,context:result})
  assert.deepEqual(result.context.image_tasks[0].reference_slots.map(r=>r.asset_id),['P2:open','C2'])
  for(const marker of ['原句2','声音2','语气2','空镜2','道具2','造型2','镜头参数2','表演落点2','抬头停住','摇头','桌边向左']) {
    assert.equal(prompt.split(marker).length,2,marker)
  }
  assert.doesNotMatch(prompt,/镜头参数1|表演落点1|声音1|空镜1|道具1|造型1|语气1|整份剧本只供前期岗位|不应传递|仅限本机|file\.txt|镜头成稿|前镜正文|后镜正文|不重复读图片正文/)
})

test('12 scopes the actual final text to its batch and rejects absent or ambiguous compiled evidence',()=>{
  const {project,outputs}=fixture()
  const check=()=>buildCrewContext(role('12'),project,{outputs})
  const prompt=buildCrewPrompt(role('12'),{project,outputs,context:assertContextReady(check())})
  assert.match(prompt,/镜头成稿2可回读/);assert.match(prompt,/hash2/);assert.match(prompt,/抬头停住/)
  assert.doesNotMatch(prompt,/镜头成稿1可回读|hash1|无关审核长文|独立审校记录|整份剧本只供前期岗位|前镜正文|后镜正文/)
  project.final_segments.push({...project.final_segments[1]})
  assert.throws(()=>assertContextReady(check(),{allowPartial:true}),/final_segments:S2/)
  project.final_segments=[]
  assert.throws(()=>assertContextReady(check(),{allowPartial:true}),/final_segments/)
})

test('终审按镜读取已提交的表演微动作，不带其他镜或角色原始资料',()=>{
  const {project,outputs}=fixture()
  for(const [i,row] of outputs['06'].data.shot_performances.entries()){
    row.start_pose='双手端碗'+i
    row.micro_timeline=[{time:'1–2s',action:'呼气'+i,internal:'未授权资料'}]
  }
  const result=assertContextReady(buildCrewContext(role('12'),project,{outputs}))
  const prompt=buildCrewPrompt(role('12'),{project,outputs,context:result})
  assert.match(prompt,/呼气1/)
  assert.match(prompt,/双手端碗1/)
  assert.match(prompt,/表演落点2/)
  assert.doesNotMatch(prompt,/呼气0|未授权资料|表演落点1/)
})

test('画外音关联的原文设定随当镜交终审，防止把有依据的译文判为虚构',()=>{
  const {project,outputs}=fixture()
  const master=style=>({sound:{mode:'voice_over'},style})
  project.final_segments[0].shot_master=master('前镜设定不要带来')
  project.final_segments[1].shot_master=master('那把伞是她小时候用过的')
  const result=assertContextReady(buildCrewContext(role('12'),project,{outputs}))
  const prompt=buildCrewPrompt(role('12'),{project,outputs,context:result})
  assert.match(prompt,/那把伞是她小时候用过的/)
  assert.doesNotMatch(prompt,/前镜设定不要带来/)
})

test('对白镜与无声镜均可回溯影调内的角色设定，不泄漏相邻镜和过长内容',()=>{
  const {project,outputs}=fixture()
  for(const mode of ['on_screen','silent']){
    project.final_segments[0].shot_master={sound:{mode},style:'非本批的身份设定'}
    project.final_segments[1].shot_master={sound:{mode},style:'独居的年长邻居'}
    const build=()=>buildCrewPrompt(role('12'),{project,outputs,
      context:assertContextReady(buildCrewContext(role('12'),project,{outputs}))})
    const ready=build()
    assert.match(ready,/独居的年长邻居/)
    assert.doesNotMatch(ready,/非本批的身份设定/)
    project.final_segments[1].shot_master.style='重复文字'.repeat(200)
    assert.doesNotMatch(build(),/重复文字/)
  }
})

test('07 造型稿与独审共享当版已审正文、年代和人物细节，不载入镜头分配或原始档案',()=>{
  const {project,outputs}=fixture()
  const story='院门开了。客人摘下草帽。'
  project.story_handoff={story,events:[{secret:'无关工单'}]}
  project.story_development={status:'COMPLETED',review:{passed:true},input:{logline_idea:story},
    bible:{era_env_lock:{exact_era:'唐代，具体年份不详',social_class_env:'客人为行商',untrusted:'无关字段'}}}
  outputs['03'].data.characters[0].distinctive_details='草帽边缘有一条裂纹'
  for(const review of [true,false]){
    const prompt=buildCrewPrompt(role('07'),{project,outputs,review})
    assert.ok(prompt.includes(story))
    assert.match(prompt,/唐代，具体年份不详/u)
    assert.match(prompt,/草帽边缘有一条裂纹/u)
    assert.match(prompt,/造型基准.*逐镜/u)
    assert.match(prompt,/age_appearance.*consistency_anchor_prompt.*年龄未明.*成年.*已明确/u)
    assert.doesNotMatch(prompt,/无关工单|无关字段|本镜行动|整份剧本只供前期岗位/u)
  }
  for(const mutate of [p=>delete p.story_handoff,p=>p.story_handoff.story='过期正文',p=>p.story_development.review.passed=false]){
    const copy=structuredClone(project)
    mutate(copy)
    const ctx=buildCrewContext(role('07'),copy,{outputs}).context
    assert.equal(ctx.appearance_evidence,undefined)
  }
})

test('已审正文变化使 07 基准失效，不能注入替代依据或忽略过长材料',async()=>{
  const {sourceKey}=await import('../src/crew/workflow.mjs')
  const {project,outputs}=fixture()
  const story='已审的外观事实。'.repeat(250)
  project.story_handoff={story}
  project.story_development={status:'COMPLETED',review:{passed:true},input:{logline_idea:story},bible:{}}
  const key=sourceKey(project,role('07'))
  const ctx=buildCrewContext(role('07'),project,{outputs,maxBytes:1200})
  assert.equal(ctx.status,'blocked')
  project.story_handoff.story='替换内容'
  project.appearance_evidence={story:'不应带入的资料'}
  assert.notEqual(sourceKey(project,role('07')),key)
  assert.equal(buildCrewContext(role('07'),project,{outputs}).context.appearance_evidence,undefined)
})

test('11 复用依据包含已审本镜画外持物，排除跨镜正文、灯位和未审指令',()=>{
 const {project,outputs}=fixture(),image=outputs['10']
 const row=image.data.image_tasks[1]
 Object.assign(row,{task_type:'I2V_KEYFRAME',prompt:'仍持有单枝花，但花在画外；画外西南侧暖色主光。画内有桌子。'})
 Object.assign(image.data.image_tasks[0],{task_type:'I2V_KEYFRAME',prompt:'另一镜画外的水杯。'})
 const read=()=>buildCrewPrompt(role('11'),{project,outputs})
 assert.doesNotMatch(read(),/仍持有单枝花/)
 image.stage_reviewed=true
 const before=read()
 assert.match(before,/仍持有单枝花，但花在画外/)
 assert.doesNotMatch(before,/另一镜画外的水杯|画外西南侧暖色主光|画内有桌子/)
 row.prompt=row.prompt.replace('有桌子','有椅子')
 assert.equal(read(),before)
 row.prompt=row.prompt.replace('花在画外','花在画内')
 assert.notEqual(read(),before)
})

import {contextTrack,reviewedCaptions} from '../src/production/report.mjs'
test('监制只收到当前镜实际导出的后期字幕，时窗不符、排时失败或正文缺漏不能作为依据',()=>{
 const {project,outputs}=fixture()
 const cards=[{at:'opening',text:'前段背景'},{at:'closing',text:'台下近三千人鼓掌。'}]
 const clips=[{id:'S1',startSec:0,endSec:4},{id:'S2',startSec:4,endSec:8}]
 const track=contextTrack(cards,clips)
 const candidate={clips,contextTrack:track,markdown:track.join('\n')}
 const map=reviewedCaptions(cards,candidate)
 for(const s of project.final_segments)s.post_captions=map.get(s.shot_id)
 const context=assertContextReady(buildCrewContext(role('12'),project,{outputs}))
 const prompt=buildCrewPrompt(role('12'),{project,outputs,context})
 assert.match(prompt,/台下近三千人鼓掌/)
 assert.doesNotMatch(prompt,/前段背景/)
 assert.deepEqual(map.get('S2'),[{from:6,to:8,text:cards[1].text}])
 for(const bad of [{markdown:track[0]},{issues:[{code:'caption_schedule'}]},{contextTrack:track.slice(1)}])
   assert.equal(reviewedCaptions(cards,{...candidate,...bad}).size,0)
})

test('监制按当镜原生轨逐字回读音效和入点，不把未采用音轨或前镜编入摘录',()=>{
 const {project,outputs}=fixture()
 const seg=project.final_segments[1]
 const fx='约1.75秒起，画外掌声'
 seg.compiled_prompt+='。环境音：'+fx+'。'
 project.final_segments[0].shot_master={sound:{sfx:'之前的门铃声',sfxRoute:'native'}}
 const get=(sfx,sfxRoute='native')=>{
   seg.shot_master={sound:{sfx,sfxRoute,musicRoute:'post',music:'隐藏配乐'}}
   const prompt=buildCrewPrompt(role('12'),{project,outputs,context:assertContextReady(buildCrewContext(role('12'),project,{outputs}))})
   assert.doesNotMatch(prompt,/之前的门铃声|隐藏配乐/)
   return prompt.split(fx).length-1
 }
 assert.equal(get(fx),2)
 assert.equal(get(fx,'post'),1)
 assert.equal(get(fx,'none'),1)
 assert.equal(get('退回的脚步声'),1)
 assert.doesNotMatch(judgementFor('12').reverse,/只听声音核身份/)
})

test('监制逐镜核对09登记，不从后镜证书持有状态倒推前镜或虚构交接',()=>{
 const {project,outputs}=fixture()
 project.crew_batch={role_id:'12',shot_ids:['S1','S2'],attempt:1}
 project.final_segments[0].compiled_prompt='卷轴证书本镜不入画。'
 project.final_segments[1].compiled_prompt='卷轴证书已在学生手中。'
 outputs['09']={stage_reviewed:true,data:{props:[{prop_id:'P2',name:'卷轴证书',
   state_timeline:[{shot_id:'S2',holder:'C2',condition:'持有',raw:'多余字段'}]}]}}
 const build=()=>assertContextReady(buildCrewContext(role('12'),project,{outputs}))
 const ready=build()
 const prompt=buildCrewPrompt(role('12'),{project,outputs,context:ready})
 assert.match(prompt,/"sameShot":\s*\[\]/)
 assert.match(prompt,/"sameShot":\s*\[\s*\{\s*"shot_id":\s*"S2"/)
 outputs['09'].stage_reviewed=false
 assert.doesNotMatch(buildCrewPrompt(role('12'),{project,outputs,context:build()}),/sameShot/)
})

test('一条跨镜字幕只导出一次，复核按编号索引，实际重复不可作为已核验字幕',async()=>{
 const {captionReadback}=await import('../src/crew/reframe-review.mjs')
 const cards=[{at:'opening',text:'他只好辍学，到杂货店打工。'}]
 const clips=[{id:'S1',startSec:0,endSec:2},{id:'S2',startSec:2,endSec:6}]
 const track=contextTrack(cards,clips)
 const candidate={clips,contextTrack:track,markdown:track[0]}
 const map=reviewedCaptions(cards,candidate)
 const rows=clips.map(c=>({shot_id:c.id,compiled_prompt:'无声',post_captions:map.get(c.id)}))
 assert.equal(rows[0].post_captions[0].cue_id,rows[1].post_captions[0].cue_id)
 const summary=captionReadback(rows,rows)
 assert.match(summary,/跨镜字幕仅导出一次.*SUB_1/)
 assert.equal(summary.split(cards[0].text).length,2)
 assert.match(captionReadback(rows.slice(1),rows),/他只好辍学/)
 rows[1].post_captions[0].to=3
 assert.equal(captionReadback(rows,rows),'')
 for(const change of [{markdown:track.concat(track).join('\n')},{contextTrack:track.concat(track)}])
   assert.equal(reviewedCaptions(cards,{...candidate,...change}).size,0)
})
