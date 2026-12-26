import test from 'node:test'
import assert from 'node:assert/strict'
import {precheckDelivery as check} from '../src/production/delivery-precheck.mjs'
import {readSections} from '../src/production/unit-audit.mjs'
import {dialogueLines} from '../src/production/dialogue-lines.mjs'
import {classifyStoryTimeCompatible,validateStoryBible} from '../src/story-development.mjs'
import {precheckStoryBible} from '../../.dsh/skills/story-developer/pre-check.mjs'
const fence='\x60\x60\x60'
const block=s=>[fence+'text',s,fence].join('\n')
const unit=(s,meta='',range='6 秒')=>['### 单元 U1（'+range+'）',meta,block(s)].join('\n')
const warnings=s=>check(s).warnings.join('\n')
const windows=s=>readSections(s).units[0].speechWindows
const timing=s=>windows(s).map(w=>[w.start,w.end,!!w.voiceOver])
const story=(body,era='2026年现代苏州')=>({world_and_assets:{core_scenes:[{}],core_props:[{}]},era_env_lock:{exact_era:era},five_act_narrative:{acts:Array.from({length:5},()=>({body}))}})
test('stage time is a fallback per utterance, explicit audio wins, SFX is silent',()=>{
  const doc=unit('[0-2秒] 甲：“这是一段明显说不完的话。”\n[2秒–6秒] 旁白：「回去。」\n声音设计：[音效 1-2s] 门响：“咚”。')
  const r=check(doc)
  assert.ok(r.ok,JSON.stringify(r))
  assert.deepEqual(timing(doc),[[0,2,false],[2,6,true]])
  assert.equal(r.readback.phaseSpeech,2)
  assert.match(warnings(doc),/字每秒/u)
  assert.deepEqual(timing(unit('[0-3s] 1秒–5秒 甲：“快走。”[3-6s] 车停。')),[[1,5,false]])
  assert.deepEqual(timing(unit('[0–6s] 甲：“再见。” 3-5s 乙：“再见。”')),[[0,6,false],[3,5,false]])
})
test('audio clocks use valid fractions, preserve cross-cut checks and reject bad times',()=>{
  const doc=unit('[0-3s] 风起。[3-6s] 风停。\n声音设计：[旁白 00:01.0–00:04.5] 乙：「到站了。」')
  assert.deepEqual(timing(doc),[[1,4.5,true]])
  assert.match(warnings(doc),/跨切点/u)
  assert.ok(!check(doc.replace('00:04.5','00:61.0')).ok)
  assert.ok(!check(doc.replace('00:04.5','00:07.0')).ok)
  const absolute=unit('[0-6s] 车停。\n声音设计：[画外音 成片 01:35.0–01:41.0] 乙：「再见。」','','01:35–01:41')
  assert.deepEqual(timing(absolute),[[0,6,true]])
  assert.deepEqual(timing(unit('[0-101秒] 01:35.0–01:41.0 甲：「再见。」','','101 秒')),[[95,101,false]])
})
test('missing timing is visible even in one phase and mixed audio',()=>{
  for(const voice of ['[对白] 甲：「开门。」','[画外音] 乙低语「开门。」','旁白：开门。']){
    const src=unit('[0-6s] 车停。\n声音设计：[对白 0-3s] 甲：「停。」；'+voice)
    assert.match(warnings(src),/未.*时窗/u,voice)
    assert.equal(windows(src).length,1)
  }
  assert.deepEqual(windows(unit('[0-6s] 无声。\n音效设计：[SFX] 风声。')),[])
})
test('Chinese double quotes and mixed pairs count once in both story paths',()=>{
  for(const f of [s=>precheckStoryBible(story(s)).estimatedSeconds,s=>classifyStoryTimeCompatible(s).dialogue]){
    assert.equal(f('她说“慢点”再走。'),f('她说「慢点」再走。'))
  }
  assert.equal(precheckStoryBible(story('“你好”')).estimatedSeconds,10/4.2)
  const r=classifyStoryTimeCompatible('甲：“你好”\n她问「还好」。“回家”『是的』')
  assert.deepEqual([r.dialogue,r.monologue],[6,2])
})
test('story boundaries distinguish camera terms, ordinary objects and exact dates',()=>{
  const faults=(s,era)=>precheckStoryBible(story(s,era)).failures.map(f=>f.rule)
  for(const word of ['中景','近景','远景','俯拍','仰拍','拉镜头','摇镜','跟拍'])assert.ok(faults(word+'，风起。').includes('SHOT_VOCAB'),word)
  for(const era of ['2026年现代苏州','古代 1280 年冬季','当代（2026年）']){
    const text='他从全景窗旁走过，抬头看全景天窗。'
    assert.deepEqual(faults(text,era),[])
    assert.ok(!validateStoryBible(story(text,era)).errors.some(e=>['VAGUE_ERA','BOUNDARY'].includes(e.code)))
  }
  for(const era of ['现代苏州','古代','当代北方','某年','现代12026年'])assert.ok(faults('风停。',era).includes('VAGUE_ERA'))
})
test('script headings keep source line numbers, excluding other sections and code samples',()=>{
  const before='## 一、故事圣经\n甲：“故事”\n'+block('丙：“摘录”')
  const after='## 五、分镜\n乙：“分镜”\n## 附录\n'+block('第1场\n乙：“重复”')
  for(const script of ['## 四、场次剧本\n### 场景一\n甲：“正片”','## 四、\n'+block('### 场景一\n甲：“正片”'),'### 场次剧本\n'+block('雨夜\n甲：“正片”')]){
    const s=[before,script,after].join('\n')
    assert.deepEqual(dialogueLines(s).map(t=>[t.text,t.line]),[['正片',s.split('\n').findIndex(line=>line.includes('正片'))+1]])
  }
  assert.equal(dialogueLines('甲：“普通文本”')[0].text,'普通文本')
})

const meta=[
  'shot_size: 中景｜focal_length: 50mm｜aperture: f/2.8｜camera_height: 1.5m｜camera_angle: 平视｜composition: 人在画左',
  'framing_must_include: 手指｜focus_target: 杯子｜depth_of_field: 浅景深｜lighting: 左侧窗光｜color_temperature: 5000K｜camera_motion: 固定机位',
  'lighting_contrast: 低反差｜light_quality: 柔光｜shadow_detail: 墙面补光',
  'start_state：位置=窗边朝北；动作起点=抬手；道具=握杯；惯性=静止',
  'end_state：位置=窗边朝北；动作终点=放手；道具=杯在桌上；惯性=静止',
].join('\n')
const pack=[
  '## 资产清单','| 资产 ID | 类型 |','| --- | --- |','| SC_01 | 场景 |','| CHAR_01 | 角色 |',
  'coverage_qc.passed = true，missing_entities = []',
  '## 场景灯光登记表','| 场景 ID | 主光 | 色温 | 反差 | 光质 | 阴影 |','| --- | --- | --- | --- | --- | --- |',
  '| SC_01 | 窗外 | 5500K | 中 | 柔 | 墙补光 |',
  '## 双语生图提示词','### CHAR_01','中文：人物白底','English Prompt: portrait',
  '### SC_01','中文：无人空景','English Prompt: empty studio',
  unit('绑定图 @SCENE_01_画室 ｜ @CHAR_01_甲\n[0–6s] @CHAR_01_甲 在 @SCENE_01_画室 抬手。',meta)
].join('\n')
test('full delivery checks require values per shot, each state, registry and bilingual prompts',()=>{
  assert.ok(check(pack).ready,JSON.stringify(check(pack)))
  for(const [a,b,w] of [
    ['低反差','','lighting_contrast'],['柔光','TBD','light_quality'],['墙面补光','','shadow_detail'],
    ['动作起点=抬手','', 'start_state 缺少 action_endpoint'],['道具=杯在桌上','', 'end_state 缺少 prop_state'],
    ['惯性=静止','','camera_inertia'],['位置=窗边朝北','','position_and_orientation'],
    ['English Prompt: portrait','English Prompt: ','双语'],['| SC_01 | 窗外','| SC_02 | 窗外','未登记 SCENE_01'],
    ['| CHAR_01 | 角色','| CHAR_02 | 角色','未登记资产 @CHAR_01_甲'],['| CHAR_01 | 角色','| CHAR_02 | 角色','未在投喂正文引用'],
    ['passed = true','passed = false','覆盖率'],['missing_entities = []','missing_entities = [保安]','覆盖率']]){
    const r=check(pack.replace(a,b))
    assert.ok(r.ok && !r.ready && r.warnings.some(v=>v.includes(w)),a+JSON.stringify(r))
  }
  const partial=unit('[0-6s] 风停。')
  assert.ok(check(partial).ready)
  assert.equal(check(partial,{full:true}).status,'review_required')
})
test('JSON spec checks join camera data by shot id without combining different states',()=>{
  const good={position_and_orientation:'东',action_endpoint:'坐',prop_state:'在手',camera_inertia:'停'}
  const bad={...good,action_endpoint:''}
  const doc={shots:[{shot_id:'S01',start_state:good,end_state:bad,compiled_prompt:'@CHAR_02_乙 走来'}],
    shot_camera_specs:[{shot_id:'S01',light_quality:'柔光',lighting_contrast:'低'}],
    a_tier_assets:[{id:'CHAR_01'}],coverage_qc:{passed:true,missing_entities:[]}}
  const s=warnings(doc)
  for(const w of ['S01 摄影光影 缺少 shadow_detail','end_state 缺少 action_endpoint','未登记资产 @CHAR_02_乙','未在投喂正文引用','场景灯光登记表','双语'])assert.ok(s.includes(w),s)
  assert.ok(!s.includes('start_state 缺少'))
})
test('separate audio sheet takes precedence over visual repeats without discarding distinct turns',()=>{
  const t=unit('[0-3s] 甲：“慢点。”\n[3-6s] 甲：“慢点。”\n声音设计：[对白 0-2s] 甲：“慢点。”')
  assert.deepEqual(timing(t).sort((a,b)=>a[0]-b[0]),[[0,2,false],[3,6,false]])
})

test('audio track brackets are not additional camera cuts',()=>{
  const s=unit('[0-6秒] 车停。\n声音设计：[旁白] [00:01–00:04] 乙：“到站了。”')
  assert.equal(check(s).readback.phases,1)
  assert.deepEqual(timing(s),[[1,4,true]])
  assert.deepEqual(timing(unit('[0–6秒] 发声:1秒–4秒 甲：“到站了。”')),[[1,4,false]])
})
test('script with just an ordinal heading or an unfenced scene keeps only its own section',()=>{
  for(const title of ['## 四、','### 场景一']){
    const doc='## 三、前文\n乙：“前文”\n'+title+'\n甲：“正文”\n## 五、后文\n丙：“后文”'
    assert.deepEqual(dialogueLines(doc).map(x=>x.text),['正文'])
  }
})
test('combined camera table requires all values and scene variants do not stand in for each other',()=>{
  const doc=pack.replace(meta,'').replace('### 单元 U1',[
    '### 单元 U1（00:00–00:06）',
    '| 镜号 | 秒数 | 景别 / 焦距 / 光圈 / 机高 / 角度 | 构图 / 必含 / 对焦 / 景深 | 运镜 | 主光 / 色温 / 反差 / 光质 / 阴影 | 四字段状态继承 |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    '| S01 | 0–6s | 中景 / 50mm / f/2.8 / 1.5m / 平视 | 人在画左；必含手指；对焦杯子；浅景深 | 固定机位 | 顶光 / 5000K / 低反差 / 柔光 / 墙面补光 | 起：朝北；接：放杯；道具：杯在桌上；惯性：静止 |',
    '### 单元 U1'].join('\n'))
  assert.ok(check(doc).ready,JSON.stringify(check(doc)))
  assert.match(warnings(doc.replace('柔光 / 墙面补光','柔光 / ')),/shadow_detail/u)
  assert.match(warnings(doc.replace('接：放杯；','')),/action_endpoint/u)
  assert.match(warnings(doc.replace('SC_01 | 场景','SC_01_NIGHT | 场景').replaceAll('SCENE_01_画室','SCENE_01_DAY')),/未登记资产/u)
})

test('standalone precheck runs from one file with stdin, strict exit statuses and no warnings',async t=>{
  const {mkdtempSync,copyFileSync,rmSync}=await import('node:fs')
  const {tmpdir}=await import('node:os')
  const {join}=await import('node:path')
  const {spawnSync}=await import('node:child_process')
  const temp=mkdtempSync(join(tmpdir(),'film-reader-'))
  t.after(()=>rmSync(temp,{recursive:true,force:true}))
  const file=join(temp,'pre-check.bundle.mjs')
  copyFileSync(new URL('../../.dsh/skills/storyboard-and-prompt-engineer/pre-check.bundle.mjs',import.meta.url),file)
  for(const [input,status] of [[pack,0],[pack.replace('0–6s','1–6s'),1],[pack.replace('低反差',''),2]]){
    const r=spawnSync(process.execPath,[file,'--strict','--full'],{input,encoding:'utf8',cwd:temp})
    assert.equal(r.stderr,'')
    assert.equal(r.status,status)
    assert.deepEqual(JSON.parse(r.stdout),check(input,{full:true}))
  }
})

test('delivery wrappers explicitly forward CLI options exactly once, imports stay silent',async t=>{
  const {mkdtempSync,writeFileSync,rmSync}=await import('node:fs')
  const {tmpdir}=await import('node:os')
  const {join}=await import('node:path')
  const {fileURLToPath}=await import('node:url')
  const {spawnSync}=await import('node:child_process')
  const dir=new URL('../../.dsh/skills/storyboard-and-prompt-engineer/',import.meta.url)
  const temp=mkdtempSync(join(tmpdir(),'film wrapper-'))
  t.after(()=>rmSync(temp,{recursive:true,force:true}))
  const file=join(temp,'交付 包.md')
  writeFileSync(file,pack)
  const entries=['pre-check.mjs','pre-check.bundle.mjs','pre-check.js','pre-check.bundle.js'].map(name=>new URL(name,dir))
  const wrapper=join(temp,'reader.cjs')
  writeFileSync(wrapper,"import("+JSON.stringify(entries[1].href)+").then(m=>m.runDeliveryCli())")
  const exec=(args,input='')=>spawnSync(process.execPath,args,{input,encoding:'utf8',cwd:temp,timeout:15000})
  const imports=exec(['--input-type=module','-e',entries.map(u=>'import '+JSON.stringify(u.href)).join('\n')],pack)
  assert.deepEqual([imports.status,imports.stdout,imports.stderr],[0,'',''])
  const all=check(pack,{all:true})
  assert.equal(all.status,'blocked')
  const review=pack.replace('低反差','')
  for(const path of [...entries.map(u=>fileURLToPath(u)),wrapper]){
    for(const [args,input,status,expected] of [
      [['--all','--strict',file],'',1,all],
      [['--full','--strict','-'],review,2,check(review,{full:true})],
      [['--full','--strict','-'],pack,0,check(pack,{full:true})],
      [['--all','--strict','-'],'',1,null]
    ]){
      const r=exec([path,...args],input)
      assert.equal(r.stderr,'',path)
      assert.equal(r.status,status,path)
      const report=JSON.parse(r.stdout)
      if(expected)assert.deepEqual(report,expected,path)
      else assert.equal(report.failures[0].rule,'PRECHECK_INPUT',path)
    }
  }
})
