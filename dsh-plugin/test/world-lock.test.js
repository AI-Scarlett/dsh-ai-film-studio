import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveWorldLock,worldIssues } from '../src/world-lock.mjs'
import { formatWorldDefaultsBrief,normalizeWorldDefaults } from '../src/character-profile.mjs'
import { createLocalBackend } from '../src/local-backend.mjs'
import { detectDeterministicFindings } from '../src/production-constraints.mjs'
import { writeScreenplay,decomposeScreenplay } from '../src/ai.mjs'

const era={exact_era:'1998年冬',region_and_climate:'成都，阴冷',visual_tone:'自然光',era_tech_rules:{allowed_tech:['座机','寻呼机'],anachronism_blacklist:['触屏售票机','智能音箱']}}
const bible={era_env_lock:era}
test('world defaults respect explicit precedence, bible fallback and legacy shape',()=>{
  const w=resolveWorldLock({world_defaults:{region:'成都老城',country:'中国'}},{story_development:{bible},props:[{name:'茶杯'}],meta:{style:'fantasy'}})
  assert.equal(w.region,'成都老城'); assert.equal(w.exact_era,'1998年冬');assert.equal(w.technology,'座机、寻呼机')
  assert.equal(w.tone_style,'自然光');assert.equal(w.forbidden_items,'触屏售票机、智能音箱')
  assert.equal(w.ethnicity,'');assert.equal(w.props,undefined)
  assert.deepEqual(normalizeWorldDefaults({meta:{style:'fantasy'},props:{name:'柜子'}}),{ethnicity:'',cultural_style:''})
  assert.match(formatWorldDefaultsBrief(w),/1998年冬.*成都老城.*触屏售票机/)
})

test('world conflict checks honor negative scope, allowed exceptions and structured exclusions',()=>{
  const bad='他拿出全面屏智能手机，点击微信。'
  const findings=detectDeterministicFindings({stage:'screenplay',text:bad,context:{bible}}).filter(x=>x.category==='world_lock')
  assert.equal(findings.length,2);assert.ok(findings.every(x=>x.severity==='blocker'&&bad.includes(x.evidence)))
  for (const text of ['无智能手机，禁止出现微信、智能音箱。','不要出现二维码，没有智能手机。','No iPhone, smartphone or WeChat.','Negative prompt: iPhone, WeChat.',{world_defaults:resolveWorldLock(bible),negative_prompt:'微信',action:'她使用座机'}]) assert.deepEqual(worldIssues(text,bible),[])
  assert.deepEqual(worldIssues(bad,{}),[])
  assert.deepEqual(worldIssues(bad,{exact_era:'架空1998年'}),[])
  assert.deepEqual(worldIssues('她使用微信',{exact_era:'1998年',technology:'微信'}),[])
  assert.equal(worldIssues('屋里有触屏售票机。',{forbidden_items:'触屏售票机'}).length,1)
  assert.equal(worldIssues('无智能手机，但他使用微信。',bible).length,1)
  assert.equal(worldIssues('故事年代：2024年冬季。',bible).length,1)
  assert.deepEqual(worldIssues('墙上挂着1972年的旧照片，无微信、抖音。',bible),[])
})

test('backend stores partial setting updates and passes world fields to saved screenplay',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'film-world-test-'))
  const backend=createLocalBackend({localDataDir:dir})
  try {
    const project=await backend.callGateway({method:'POST',path:'/api/projects',body:{name:'旧城',world_defaults:{exact_era:'1998年',region:'成都',props:'搪瓷'}}})
    const args={project_id:project.project_id}
    await backend.callGateway({method:'PUT',path:'/api/projects/{project_id}',args,body:{world_defaults:{region:'重庆',costume:'棉布外套'}}})
    const saved=await backend.callGateway({method:'PUT',path:'/api/projects/{project_id}/screenplay',args,body:{body:'外套上有釉质扣子'}})
    assert.equal(saved.world_defaults.region,'重庆'); assert.equal(saved.world_defaults.exact_era,'1998年');assert.equal(saved.world_defaults.props,'搪瓷')
  } finally {
    backend.close()
    await rm(dir,{recursive:true,force:true})
  }
})

test('writer and breakdown retain registered time, flag visible forbidden props',async()=>{
  const prompts=[]
  const bridge={current:()=>({provider:'unit',model:'test'}),complete:async req=>{prompts.push(req.prompt);return '第一场\n她打开微信。'},completeJson:async req=>{
    prompts.push(req.prompt)
    if(req.label?.startsWith('生产约束检查'))return {findings:[]}
    return {shots:[{scene_id:'SCENE_001',duration_sec:5,camera:'固定',action:'她拿出智能音箱',script_anchor:'她进屋。'}],scenes:[{name:'客厅'}]}
  }}
  const result=await writeScreenplay(bridge,{synopsis:'回家',era_env_lock:era})
  assert.match(prompts[0],/1998年冬/);assert.match(result.world_errors.join(),/微信/);assert.ok(result.delivery_blocked)
  const board=await decomposeScreenplay(bridge,{body:'第一场\n她进屋。',external_draft:true,era_env_lock:era})
  assert.equal(board.shots[0].world_defaults.exact_era,'1998年冬')
  assert.match(board.world_errors.join(),/智能音箱/);assert.ok(board.delivery_blocked)
})
