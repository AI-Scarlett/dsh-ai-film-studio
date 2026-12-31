import test from 'node:test'
import assert from 'node:assert/strict'
import {renderClip} from '../src/production/render.mjs'
import {translateBatch} from '../src/production/prompt-translation.mjs'
import {planProduction} from '../src/production/plan.mjs'

function fixture(){
  const shot_id='F7',character_id='B8'
  const lock={axis_id:'机房',camera_anchor:'门口',camera_facing:'北',cut_type:'match',reference_ids:[character_id],
    match_in:'检修员侧身朝向仪表盘',match_out:'注视窗外',
    positions:[{character_id,screen_side:'left',facing:'略朝仪表盘',gaze_target:'窗外背景'}]}
  const start='承接前镜，检修员侧身朝向仪表盘'
  return {id:shot_id,durationSec:8,mode:'mute',vendor:'veo31@gateway',
    bindings:[{kind:'character',name:'检修员',id:character_id}],spatial:{lock},
    shotIR:{director:{shot_id,edit_cue:'匹配进入，不复演侧身和迈步',spatial_lock:lock},
      video:{shot_id,action_sequence:{起势:start}}},
    action:start+'，放下手套，随后将视线转向窗外微笑',
    performances:[{shot_id,character_id,start_pose:'贴墙站立，身体略朝左侧仪表盘，视线仍在指针附近。',
      micro_timeline:[{action:'承接前镜侧向仪表盘的落定姿态，视线停在指针附近。'}]}]}
}

test('匹配剪辑保留同一角色已完成的朝向，开场与后续视线各归其时',()=>{
  for(const opening of ['承接前镜侧向仪表盘的落定姿态','仍保持侧身朝向仪表盘的站姿','延续前镜侧身面向仪表盘的稳定姿势']){
    const clip=fixture()
    clip.performances[0].micro_timeline[0].action=opening+'，视线停在指针附近。'
    const copy=structuredClone(clip)
    const {shotMaster,prompt}=renderClip({},clip)
    assert.deepEqual(clip,copy)
    assert.equal(shotMaster.action,'起幅时，检修员已呈侧身朝向仪表盘的姿态，放下手套，随后将视线转向窗外微笑')
    assert.match(prompt,/起幅视线停在指针附近，视线转向后的目标为窗外背景/u)
    assert.ok(prompt.includes(shotMaster.action))
    assert.doesNotMatch(prompt,/视线落向窗外背景/u)
  }
})

test('陌生人、非匹配剪辑、证据不一致和真实转向保持原有动作',()=>{
  for(const edit of [
    c=>c.bindings[0].name='售票员',c=>c.bindings.push({...c.bindings[0],id:'B2'}),
    c=>c.spatial.lock.positions[0].screen_side='offscreen',c=>c.spatial.lock.cut_type='reestablish',
    c=>c.shotIR.director.edit_cue='复演侧身',c=>c.shotIR.director.shot_id='F1',
    c=>c.shotIR.video.action_sequence.起势='检修员走向仪表盘',
    c=>c.performances[0].character_id='X',c=>c.performances[0].shot_id='G1',
    c=>c.performances[0].start_pose='身体朝向走廊',
    c=>c.performances[0].micro_timeline[0].action='保持侧向走廊的姿势',
    c=>c.performances[0].micro_timeline[0].action='承接前镜，缓缓转向仪表盘',
    c=>c.action=c.action.replace('侧身','缓缓侧身')
  ]){
    const clip=fixture()
    edit(clip)
    assert.equal(renderClip({},clip).shotMaster.action,clip.action.replace('承接前镜，',''))
  }
  const clip=fixture()
  clip.performances[0].start_pose='上身朝向仪表盘，视线仍在手套上'
  assert.doesNotMatch(renderClip({},clip).prompt,/起幅视线停在指针附近/u)
})

test('译稿与独立复核只在明确标记起幅姿态时提示不要复演',async()=>{
  const pack=await planProduction({text:'《机房》\n第一场 内 机房 日\n检修员抬头。',options:{vendor:'veo31@gateway',modality:'multi_ref'}},{adaptive:true})
  for(const held of [true,false]){
    const clip=structuredClone(pack.clips.at(-1))
    const beat=held?'起幅时，检修员已呈侧身朝向仪表盘的姿态':'检修员侧身朝向仪表盘'
    clip.prompt=clip.prompt.replace('检修员抬头',beat)
    const systems=[]
    const bridge={stageReview:true,async completeJson({system,prompt}){
      systems.push(system)
      const input=JSON.parse(prompt)
      if(input.stage)return {decision:'pass',issues:[],patches:[]}
      const {shot_id,compiled_prompt}=input.shots[0]
      const text=compiled_prompt.replace(beat,held?'The technician is already angled toward the panel':'The technician turns toward the panel')
      return {shots:[{shot_id,prompt:text}]}
    }}
    const failures=await translateBatch({batch:[clip],source:pack.source,options:pack.options,bridge,
      selection:{provider:'fixture',model:'offline'},onAccepted(){}})
    assert.deepEqual(failures,[])
    assert.equal(systems.length,2)
    for(const system of systems)assert.equal(system.includes('is already angled toward'),held)
  }
})

test('仅删除独立的接镜前缀，不吞掉主语后的谓语和分隔符',()=>{
 const c=fixture()
 c.action='画外脚步声承接前镜，门口的女孩继续走。'
 assert.match(renderClip({},c).shotMaster.action,/脚步声承接前镜，门口/)
})
