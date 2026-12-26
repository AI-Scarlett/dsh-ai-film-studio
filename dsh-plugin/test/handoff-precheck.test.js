import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {precheckDelivery as check} from '../src/production/delivery-precheck.mjs'
import {precheckStoryBible as story} from '../src/production/story-precheck.mjs'
import {precheckScript as script,dialogueLines} from '../src/production/script-precheck.mjs'
import {GATE0_RULES} from '../src/production/story-acts.mjs'
import {computeDialogueMinDuration as estimate} from '../src/storyboard/prompt-linter.mjs'

const bible={
  era_env_lock:{exact_era:'2000年',era_tech_rules:{anachronism_blacklist:['折叠屏']}},
  world_and_assets:{core_scenes:[{}],core_props:[{}]},
  five_act_narrative:{acts:[...'一二三四五'].map((n,i)=>({act:i+1,body:'第'+n+'朵花开了。'}))},
}
const fence='\x60\x60\x60'
const unit=(text,meta='')=>['### 单元 U1（6 秒）',meta,fence+'text',text,fence].join('\n')
const issues=r=>[...r.failures,...r.warnings].join('\n')
const prompt=unit('[0–6s] 甲：「走吧。」')
const intro='## 四、场次剧本\n甲：[对白] 走吧。\n## 五、剧本质检\n'
const gate=['## 二、Gate 0 审查','| 规则 ID | 状态 | 证据 |','| --- | --- | --- |',
  ...GATE0_RULES.map(id=>'| '+id+' | PASS | '+(id==='DRAMA_FLAT_ENDING'?'第五朵':'第一朵')+' |')].join('\n')
const full=['## 一、故事圣经',...bible.five_act_narrative.acts.map((act,i)=>'### 第'+'一二三四五'[i]+'幕\n'+act.body),
  gate,'## 三、节拍表',intro,'## 六、资产清单','## 七、双语提示词','## 八、分镜',prompt,
  '## 附录',fence+'json',JSON.stringify(bible),fence].join('\n')

test('both skill CLIs read stdin and file, reject empty or invalid input, and have no import side effects',t=>{
  const dir=mkdtempSync(join(tmpdir(),'film-gate-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  for(const [skill,valid,invalid] of [['story-developer',JSON.stringify(bible),'{}'],['script-qc','甲：[对白] 来。','无法识别']]){
    const url=new URL('../../.dsh/skills/'+skill+'/pre-check.mjs',import.meta.url)
    const file=join(dir,'文 稿.md')
    const exec=(args,input='')=>spawnSync(process.execPath,args,{input,encoding:'utf8',cwd:dir,timeout:10000})
    const imported=exec(['--input-type=module','-e','import '+JSON.stringify(url.href)])
    assert.deepEqual([imported.status,imported.stdout,imported.stderr],[0,'',''])
    for(const [text,status] of [[valid,0],[invalid,1],['',1],['{bad',1],[full,0]]){
      writeFileSync(file,text)
      for(const args of [[],[file],['-']]){
        const r=exec([fileURLToPath(url),...args],text)
        assert.equal(r.stderr,'')
        assert.equal(r.status,status,r.stdout)
        assert.equal(JSON.parse(r.stdout).ok,status===0)
      }
    }
    if(skill==='script-qc'){
      const r=exec([fileURLToPath(url),'--strict'],'甲：[对白] 竟然下雨了。 LOCKED')
      assert.equal(r.status,2)
      assert.equal(JSON.parse(r.stdout).status,'review_required')
    }
  }
})

test('ordered acts, numbering, nonempty body and external budget caps',()=>{
  assert.ok(story(bible).ok)
  for(const update of [a=>a.pop(),a=>a.push({act:6,body:'落花。'}),a=>a[0].act=2,a=>a[3].body='  ']){
    const b=structuredClone(bible)
    update(b.five_act_narrative.acts)
    assert.ok(story(b).failures.some(e=>e.rule==='NARRATIVE_INCOMPLETE'))
  }
  const b={...bible,project_setup:{budget_lock:{a_tier_characters:4}}}
  assert.equal(story(b).ok,false)
  assert.equal(story(b,{approvedBudget:{characters:4}}).ok,true)
})

test('inline labels keep separate locks and source lines, lexicon uses screenplay only',()=>{
  const doc='## 一、故事圣经\n禁词 折叠屏\n## 四、场次剧本\n甲：[对白] 走。 LOCKED 乙：[对白] 留。\n△ 门开了。\n## 五、质检\n折叠屏'
  const locks={anachronismBlacklist:['折叠屏']}
  assert.ok(script(doc,locks).ok)
  assert.deepEqual(dialogueLines(doc).map(x=>[x.line,x.speaker,x.text,x.locked]),[[4,'甲','走。',true],[4,'乙','留。',false]])
  assert.equal(script(doc.replace('门开了','拿起折叠屏'),locks).failures[0].line,5)
})

test('automatic full handoff verifies actual sections and scoped Gate 0 source excerpts',()=>{
  const run=text=>check(text,{full:true})
  assert.deepEqual(run(full).handoff.gate0,{rules:9,verified:9})
  assert.ok(run(full).ok)
  for(const changed of [full.replace(gate,''),full.replace('PASS','FAIL'),full.replace(intro,''),full.replace('第一朵花开了。','花落。').replace('第五幕','第六幕')])
    assert.equal(run(changed).ok,false)
  assert.match(issues(run(full.replace('第五朵 |','第一朵 |'))),/DRAMA_FLAT_ENDING/u)
  assert.match(issues(run(full.replace('第一朵花开了。','花落。'))),/正文与故事 JSON 不一致/u)
  assert.ok(!run(prompt).handoff)
  assert.equal(check(prompt,{all:true}).ok,false)
})

test('base assets and distinct scene variants have independent counts in JSON and Markdown',()=>{
  const aliases=['CHAR_01','CHAR_02','CHAR_03','PROP_01','PROP_02','SC_01_DAY','SC_01_DAWN','SC_01_NIGHT','SCENE_02_NIGHT']
  const assets=[...aliases.slice(0,5),'SCENE_01','SC_02']
  const text=aliases.map(id=>'@'+id).join(' ')+' @SCENE_01_DAY'
  for(const doc of [
    ['## 资产清单','| ID | 类型 |','|---|---|',...assets.map(id=>'| '+id+' | 素材 |'),unit('[0-6s] '+text)].join('\n'),
    {assets,shots:[{compiled_prompt:text}]},
    {assets:aliases,shots:[{compiled_prompt:text}]},
  ]){
    const stats=check(doc,{full:true}).specChecks
    assert.deepEqual([stats.baseAssets,stats.sceneVariants,stats.referenced],[7,4,9])
    assert.equal(stats.assets,doc.assets?.length??7)
    assert.deepEqual(stats.unregistered,[])
  }
})

test('coverage needs an affirmative record and empty missing list, independent from summary',()=>{
  const run=line=>issues(check(line+'\n'+prompt,{full:true}))
  for(const s of ['覆盖率 100%','coverage_qc.passed = true','coverage_qc 结论 passed: false，missing_entities: []，覆盖率100%','coverage_qc.passed=true，missing_entities=[道具]'])
    assert.match(run(s),/覆盖率回溯/u)
  assert.doesNotMatch(run('coverage_qc 结论 passed: true，missing_entities: []'),/覆盖率回溯/u)
})

test('unlocked line loss, wrong attribution and duplicate use are visible',()=>{
  assert.match(issues(check(intro+unit('[0-6s] 风停。'))),/普通对白/u)
  assert.match(issues(check(intro+prompt.replace('甲','乙'))),/普通对白/u)
  assert.match(issues(check(intro.replace('走吧。','走吧。\n甲：[对白] 走吧。')+prompt)),/普通对白/u)
  assert.doesNotMatch(issues(check(intro+prompt)),/普通对白/u)
  const locked=intro.replace('走吧。','走吧。 LOCKED')
  assert.equal(check(locked+unit('[0-6s] 甲说「留步。」\n声音设计：[对白 1-4s] 甲：「走吧。」')).ok,false)
})

test('numeric readings, mixed-language timing, overlaps and pending recording identity',()=>{
  const seconds=text=>estimate({dialogue:'甲：'+text}).min_duration_sec
  assert.equal(seconds('号码是1234567890'),seconds('号码是一二三四五六七八九零'))
  assert.ok(seconds('走啊 one two three four')>seconds('走啊'))
  assert.match(issues(check(unit('[0-6s] 1-4s 旁白：「起风了。」 3-6s 旁白：「走吧。」'))),/重叠/u)
  const text='甲：[OS] 明天再见。 LOCKED\n'+unit('[0-6s] 低头（后配原声）。')+'\n00:01–00:01.1 对齐甲原声'
  assert.match(issues(check(text)),/时窗过短/u)
  assert.equal(check(text.replace('对齐甲','对齐乙')).ok,false)
})

test('board clocks, IDs, camera and projection are checked against separate evidence',()=>{
  const src=['### 单元 U1（00:00–00:06）','- S01｜0–3s｜焦距 50mm','- S02｜3–6s｜焦距 35mm',unit('[0-3s] 50mm。 [3-6s] 35mm。')].join('\n')
  assert.ok(check(src).ready)
  assert.ok(!check(src.replace('S02','S01')).ok)
  assert.match(issues(check(src.replace('50mm','200mm'))),/焦距与投喂/u)
  assert.match(issues(check(src.replace('0–3','0–4').replace('3–6','4–6'))),/切点/u)
  const doc='| 镜号 | 构图 | 屏幕投影 | \n|---|---|---|\n| S01 | 甲居画左 | 甲居画右 |\n'+prompt
  assert.match(issues(check(intro+doc,{full:true})),/左右位置相反/u)
  assert.doesNotMatch(issues(check(unit('[0–6s] 硬切双人床。'))),/多人或肩后/u)
  assert.match(issues(check(unit('[0–6s] 硬切双人对坐。'))),/多人或肩后/u)
})

test('post mask requires valid region, membership, action and source shot',()=>{
  const src=['### 单元 U1（00:00–00:06）','- S01｜0–6s｜中景',prompt,'### post_masks',
    '| 任务编号 | 目标画面 | 绑定资产 | 归一化区域 | 叠加动作 | 叠加文案 | 镜内 | 成片入出点 |',
    '| PM_01 | S01（U1） | HUD | [0,0,1,1] | 淡入 | 通知 | 1s–3s | 00:01–00:03 |'].join('\n')
  assert.ok(check(src).ok)
  for(const [before,after] of [['S01（','S99（'],['HUD','PROP_99'],['淡入',''],['0,0,1,1','1,0,0,1'],['0,0,1,1','x:80%,y:20%,w:25%,h:25%']])
    assert.ok(!check(src.replace(before,after)).ok,after)
})

test('scene lighting and bilingual prompts must cover each explicit time variant',()=>{
  const text=[
    '## 资产登记','| ID | 类型 |','|---|---|','| SC_01 | 场景 |',
    '## 场景灯光登记表','| 场景 ID | 主光 | 色温 | 反差 | 光质 | 阴影 |','|---|---|---|---|---|---|',
    '| SC_01 变体 A（夜 20:00） | 月光 | 冷 | 高 | 柔 | 柔 |',
    '## 双语提示词','### SC_01','中文：深夜庭院','English: courtyard at night',
    '### SC_01_DAWN','中文：清晨庭院','English: SC_01_DAWN',
    unit('绑定图 @SC_01_DAWN\n[0-6s] @SC_01_DAWN 风停。')
  ].join('\n')
  const r=check(text,{full:true})
  assert.deepEqual([r.specChecks.baseAssets,r.specChecks.sceneVariants],[1,2])
  assert.match(issues(r),/灯光未登记 SCENE_01_DAWN/u)
  assert.match(issues(r),/双语生图提示词 SCENE_01_DAWN/u)
  assert.doesNotMatch(issues(check(text.replace('English: SC_01_DAWN','English: courtyard at dawn'))),/双语生图提示词/u)
})

test('formal register covers declared props, visible interactions and body sides separately',()=>{
  const text=[
    '## 场次剧本','【道具】绿绸扇、红毛巾','△ 阿卓举起雨伞。','阿卓：[对白] 别淋湿了。',
    '## 资产清单','| 资产 ID | 类型 | 视觉锚点 |','|---|---|---|','| CHAR_01 | 角色 | 仅自身左肩有标记 |',
    '## 视频提示词',unit('绑定图 @CHAR_01_阿卓\n[0-6s] @CHAR_01_阿卓 仅右肩有标记。')
  ].join('\n')
  const w=issues(check(text))
  for(const word of ['绿绸扇','红毛巾','雨伞','单侧锁'])assert.ok(w.includes(word),w)
  const fixed=text.replace('## 视频提示词','| TMP_01 | 辅助物品 | 绿绸扇、红毛巾、雨伞 |\n## 视频提示词').replace('仅右肩','仅左肩')
  assert.doesNotMatch(issues(check(fixed)),/交互物件|单侧锁/u)
})
