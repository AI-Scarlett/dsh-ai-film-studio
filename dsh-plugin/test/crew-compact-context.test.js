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
