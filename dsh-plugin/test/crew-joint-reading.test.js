import test from 'node:test'
import assert from 'node:assert/strict'
import {ROLES,buildCrewPrompt,buildCrewContext} from '../src/crew/roles.mjs'
import {buildSystemPrompt} from '../src/crew/system-prompt.mjs'
import {assertContextReady} from '../src/context-manager.mjs'

const role=id=>ROLES.find(r=>r.id===id)
function fixture(){
  const shots=[1,2].map(i=>({shot_id:`X${i}`,beat_id:`B${i}`,scene_id:'L1',character_ids:['C1'],refs:['C1','P1'],prop_ids:['P1'],duration_sec:5,
    dialogue:i===2?'先别拆开。':'',dialogue_speaker:i===2?'阿秋':'',dialogue_mode:i===2?'voice_over':'none',dialogue_character_id:i===2?'C2':'',action:`举起画册${i}`,
    oii:{scene:`书房${i}`,cast:'小江右手入画、画中女将',composition:`只见书脊${i}`,angle:'俯拍',movement:'固定',lens:`${i}5mm`,lighting:'窗外微光',editing:'等手指放稳',sound:'翻页声',purpose:'延迟揭示',expression:'指尖一顿',raw:'禁止复制完整提示'},
    reading_evidence:{line:11*i,visible:['小江'],voiceOnly:i===2?['阿秋']:[],depicted:['女将'],intent:`人物意图${i}`,scene:'书房',raw:'不应传给岗位',token:'敏感信息'}}))
  const project={project_id:'p',auto_draft:true,shots,reading_brief:{summary:'等待客人',cast:['阿秋','小江'],evidence:[10,22],constraints:['旧衣不换'],risks:['画中角色误作真人'],raw:'未筛选原件',url:'https://invalid.test'},
    characters:[{character_id:'C1',name:'小江'},{character_id:'C2',name:'阿秋'}],screenplays:[{body:'阿秋（画外音）：“先别拆开。”',version:1}],crew_batch:{shot_ids:['X2']},
    assets:{props:[{id:'P1',name:'画册'}]},beats:shots.map(s=>({beat_id:s.beat_id,action:s.action})),camera_plan:{shots},performance_plan:{shots},final_segments:shots.map(x=>({shot_id:x.shot_id,compiled_prompt:'书房内只见右手',reference_list:[{id:'P1'}]}))}
  // No unfiltered source copies in the camera / actor plans.
  for(const key of ['camera_plan','performance_plan'])project[key].shots=shots.map(x=>({shot_id:x.shot_id,field:key}))
  return project
}

test('editorial roles have the joint reading and exact source voice, but no raw model payload',()=>{
  const project=fixture()
  for(const key of ['01','02','03']){
    const r=role(key),context=assertContextReady(buildCrewContext(r,project))
    assert.deepEqual(context.context.reading_brief,{summary:'等待客人',cast:['阿秋','小江'],evidence:[10,22],constraints:['旧衣不换'],risks:['画中角色误作真人']})
    const prompt=buildCrewPrompt(r,{project,context})
    assert.match(prompt,/联合读稿/);assert.match(prompt,/阿秋（画外音）/)
    assert.doesNotMatch(prompt,/禁止复制完整提示|不应传给岗位|未筛选原件|https:|敏感信息|镜头位置/)
    assert.match(buildSystemPrompt({role:r,project}),/联合读稿|影像中的人物/)
  }
})

test('shot roles keep only relevant reading evidence; a depiction is not an actor and offscreen speech stays offscreen',()=>{
  const project=fixture(),before=structuredClone(project)
  for(const key of ['04','05','06','08','09','10','11','12']){
    const r=role(key),context=assertContextReady(buildCrewContext(r,project)),prompt=buildCrewPrompt(r,{project,context})
    const [shot]=context.context.shots
    assert.equal(context.context.shots.length,1);assert.equal(shot.shot_id,'X2')
    assert.deepEqual(shot.reading_evidence.visible,['小江']);assert.deepEqual(shot.reading_evidence.depicted,['女将'])
    if(!['08','09'].includes(key)){
      assert.equal(shot.dialogue,'先别拆开。');assert.equal(shot.dialogue_mode,'voice_over');assert.equal(shot.dialogue_character_id,'C2')
      assert.deepEqual(shot.character_ids,['C1']);assert.deepEqual(shot.reading_evidence.voiceOnly,['阿秋'])
    }
    assert.equal(shot.oii.lens,['04','05','12'].includes(key)?'25mm':undefined)
    assert.equal(shot.oii.expression,['04','06','11','12'].includes(key)?'指尖一顿':undefined)
    assert.equal(shot.oii.editing,key==='04'?'等手指放稳':undefined)
    assert.match(prompt,/旧衣不换/);assert.match(prompt,/照片/);assert.doesNotMatch(prompt,/人物意图1|只见书脊1|禁止复制完整提示|不应传给岗位|未筛选原件|敏感信息|等待客人/)
  }
  assert.deepEqual(project,before)
})

test('asset design receives a scoped identity index, not a script; oversized constraints block instead of disappearing',()=>{
  const project=fixture(),r=role('07')
  const result=buildCrewContext(r,project)
  assert.deepEqual(result.context.reading_brief.cast,['阿秋','小江']);assert.ok(!result.context.shots)
  project.reading_brief.constraints=['锁定信息'.repeat(10000)]
  assert.throws(()=>assertContextReady(buildCrewContext(r,project),{allowPartial:true}),/reading_brief/)
})
