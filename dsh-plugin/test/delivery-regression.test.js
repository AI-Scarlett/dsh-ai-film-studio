import test from 'node:test'
import assert from 'node:assert/strict'
import {precheckDelivery as check} from '../src/production/delivery-precheck.mjs'
import {readSections} from '../src/production/unit-audit.mjs'
import {dialogueLines} from '../src/production/dialogue-lines.mjs'
import {classifyStoryTimeCompatible,validateStoryBible} from '../src/story-development.mjs'
import {precheckStoryBible} from '../src/production/story-precheck.mjs'
import {block,unit,meta,pack} from './fixtures/delivery-pack.mjs'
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
  assert.doesNotMatch(warnings(doc),/跨切点/u)
  assert.match(warnings(doc.replace('风停。','硬切到窗外，风停。')),/跨切点/u)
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

test('Markdown 参考图按镜匹配英文灯态及正文槽位，拒绝漏用、重复、冲突声明',()=>{
  const slots='- `nativeRef`：[Image 1]=SC_01_DAY1_门口, [Image 2]=CHAR_01_甲'
  const intro=['## 场景灯光登记表','| scene | key | source | temperature | contrast | quality | shadow |',
    '|---|---|---|---|---|---|---|','| SC_01 | SC_01_DAY1 | 门前灯 | 3200K | 中 | 柔光 | 向右 |'].join('\n')
  const doc=intro+'\n'+unit('[0-6s] [Image 2]甲站在[Image 1]门口。',slots)
  const result=check(doc,{accept:true})
  assert.equal(result.specChecks.lightingRows,1)
  assert.equal(result.readback.bindings,2)
  assert.equal(result.specChecks.referenced,2)
  assert.equal(result.failures.filter(v=>v.includes('nativeRef')).length,0)
  for(const bad of [doc.replace('2]甲','3]甲'),doc.replace(slots,slots+'\n'+slots),doc.replace('2]=','1]=')])
    assert.ok(check(bad).failures.some(v=>/nativeRef|槽位/u.test(v)))
})
test('按场次剧本计重复原话，另报台词表差异',()=>{
  const line='小夏：“等等。”'
  const src=['### 逐句台词',line,line,'## 三、场次剧本','### 第1场',line,line,'## 分镜',unit('[0-6s] 人停下。')].join('\n')
  const r=check(src,{accept:true})
  assert.equal(r.handoff.speech,2)
  assert.ok(!r.warnings.some(s=>s.includes('台词清单')))
  assert.ok(check(src.replace('等等','走吧'),{accept:true}).warnings.some(s=>s.includes('台词清单')))
})
test('提示词区分持物、人物接触、固定门扇与台词内容',()=>{
  const src=unit('[0-6s] 仅小夏入镜。小夏，手持木门；手持小夏。')
  const r=check(src)
  assert.equal(r.failures.filter(s=>s.includes('held_props')).length,2)
  for(const body of ['小夏手持木门模型。','小夏推开木门。','小夏：“手持木门。”'])
    assert.ok(!check(unit('[0-6s] '+body)).failures.some(s=>s.includes('held_props')))
})
