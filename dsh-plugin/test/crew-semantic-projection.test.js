import test from 'node:test'
import assert from 'node:assert/strict'
import {buildCrewPrompt,buildCrewContext,edgeForPrompt,ROLES} from '../src/crew/roles.mjs'
import {buildSystemPrompt} from '../src/crew/system-prompt.mjs'
import {assertContextReady} from '../src/context-manager.mjs'

const role=id=>ROLES.find(r=>r.id===id)
const long='不应进入下游的双语资产长文'.repeat(12000)
function fixture(){
  const shot_id='takeA',ids=['takeB','takeC',shot_id,'takeD']
  const shot={shot_id,scene_id:'L',beat_id:'B2',character_ids:['C1'],dialogue:'这盏灯灭了。',dialogue_character_id:'C2',dialogue_mode:'voice_over',duration_sec:5,
    script_anchor:'她停在灯前',refs:['C1','P:off'],visual_specs:[{id:'P:off',parentId:'P'}],reading_evidence:{visible:['林姐'],depicted:['画像'],voiceOnly:['阿山']}}
  const lock={axis_id:'axis-desk',camera_anchor:'钟楼东侧',camera_side:'A',match_in:'接触灯座',match_out:'松手等候',
    positions:[{character_id:'C1',screen_side:'center',facing:'前方',gaze_target:'P'}]}
  const camera={shot_id,focus_target:'指尖',depth_of_field:'前景清晰',camera_motion:{primary:'track',path:'沿长廊前移'},frame_notes:long}
  const master={id:shot_id,scene_id:'L',duration_sec:5,style:long,reference_ids:['C1','P:off'],camera,actors:lock.positions,
    cut:{type:'match',in:lock.match_in,out:lock.match_out},sound:{speaker:'阿山',tone:long,mode:'voice_over'},action:long}
  const project={auto_draft:true,project_id:'proj',shot_order:ids,shots:[shot],characters:[{character_id:'C1',name:'林姐'},{character_id:'C2',name:'阿山'}],
    previous_shot:{shot_id:'takeC',scene_id:'L',spatial_lock:{...lock,match_in:long,match_out:'放下灯罩'}},next_shot:{shot_id:'takeD',scene_id:'L',spatial_lock:{...lock,match_in:'望向窗外',match_out:long}},
    assets:{characters:[],props:[],scenes:[]},reading_brief:{constraints:['仅声音，不露脸'],risks:['桌面落点']},
    audio_tracks:[{shot_id,startSec:60,endSec:65,dialogue:shot.dialogue,tone:'气息很轻'}],
    final_segments:[{shot_id,compiled_prompt:'她把灯罩放到桌面上，小心地松开手。',prompt_fingerprint:'hash',shot_master:master,reference_list:[{id:'P:off',name:'台灯',slot:'@1',prompt:long}],risks:[{message:'手臂遮挡',prompt:long}]}]}
  const outputs={
    '03':{data:{characters:[{character_id:'C1',name:'林姐',psychology:long},{character_id:'C2',name:'阿山',voice_profile:{timbre:'低沉'}}]}},
    '04':{data:{shots:[{shot_id,action:'手捏台灯开关',spatial_lock:lock,dialogue:'被错改的台词',dialogue_speaker:'旁白',dialogue_mode:'on_screen'}]}},
    '05':{data:{shot_camera_specs:[camera]}},'06':{data:{shot_performances:[{shot_id,character_id:'C1',start_pose:'双手落桌',end_pose:'慢慢松手',micro_timeline:[{time:'0-5s',action:'低头看手',notes:long}],memo:long}]}},
    '07':{data:{character_visual_assets:[{character_id:'C1',base_reference_sheet_spec:{prompt_zh:long,prompt_en:long,consistency_anchor_prompt:'棕衣'}}]}},
    '08':{data:{scenes:[{scene_id:'L',scene_name:'钟楼',image_prompts:{prompt:long},spatial_topology_locked:{landmark:'铜钟',notes:long}}]}},
    '09':{data:{props:[{prop_id:'P',name:'灯',state_timeline:ids.map((id,i)=>({shot_id:id,holder:'C1',condition:['早期废弃状态','上次点亮','本镜熄灭','未来重新亮起'][i]})),reference_sheet_spec:{prompt_en:long}},{prop_id:'PX',name:'无关道具'}]}},
    '10':{data:{image_tasks:[{shot_id,task_type:'VARIANT',prompt:long,reference_slots:[{asset_id:'P:off'}]}]}},'11':{data:{shots:[{shot_id,action_sequence:{起势:long},camera_intent:long,performance_intent:long}]}}
  }
  return {project,outputs}
}

test('adjacent evidence carries one matching end including stable orientation but no stale camera plan',()=>{
  const prev={id:'A',scene_id:'R',action:long,spatial_lock:{axis_id:'east',camera_side:'B',positions:[{character_id:'A',screen_side:'left',facing:'front'}],match_in:'入口',match_out:'出口',door:{id:'D',from:'ajar',to:'open',view_side:'outside'}}}
  assert.deepEqual(edgeForPrompt(prev),{shot_id:'A',scene_id:'R',spatial_lock:{axis_id:'east',camera_side:'B',positions:[{character_id:'A',screen_side:'left'}],match_out:'出口',door:{id:'D',to:'open'}}})
  assert.deepEqual(edgeForPrompt(prev,false).spatial_lock.door,{id:'D',from:'ajar'})
  assert.deepEqual(edgeForPrompt({shot_id:'B',action:'迈上台阶',end_state:'站稳'}),{shot_id:'B',action:'迈上台阶',end_state:'站稳'})
})

test('late draft stages preserve the shot, dialogue, bounded state before the shot, and omit entire asset plans',()=>{
  for(const id of ['10','11','12']){
    const {project,outputs}=fixture()
    const context=assertContextReady(buildCrewContext(role(id),project,{outputs,maxBytes:8000}))
    const prompt=buildCrewPrompt(role(id),{project,outputs,context})
    assert.equal(context.context.shots[0].dialogue_mode,'voice_over')
    assert.equal(prompt.split('这盏灯灭了。').length,2)
    for(const term of ['上次点亮','本镜熄灭','放下灯罩','望向窗外','桌面落点','画像','阿山','钟楼'])assert.ok(prompt.includes(term),`${id}: ${term}`)
    assert.doesNotMatch(prompt,/不应进入下游|早期废弃|未来重新亮起|无关道具|被错改的台词|shot_order/)
    if(id==='11')assert.match(prompt,/沿长廊前移/)
    if(id==='12'){
      assert.match(prompt,/手臂遮挡/);assert.match(prompt,/小心地松开手/);assert.match(prompt,/前景清晰/)
      assert.doesNotMatch(prompt,/camera_plan|performance_plan|audio_tracks|image_tasks|action_sequence|微时间轴|startSec|endSec/)
      assert.equal(prompt.split('接触灯座').length,2)
      assert.equal(context.context.final_segments[0].prompt_fingerprint,'hash')
    }
  }
})

test('the automatic writer owns prose and semantic QC never replaces machine checks or the manual contract',()=>{
  const sys=(id,auto=true)=>buildSystemPrompt({role:role(id),project:{auto_draft:auto}})
  assert.match(sys('11'),/自然动作正文唯一主笔/);assert.match(sys('11'),/摄影参数、正式对白与音效由编译器独立绑定/)
  assert.match(sys('12'),/只做语义审核/);assert.match(sys('12'),/禁止重做机械校验/)
  assert.match(sys('12'),/不可填12或多岗/);assert.match(sys('12'),/prompt_quote.*8字/)
  assert.ok(sys('12',false).includes(role('12').system))
})
