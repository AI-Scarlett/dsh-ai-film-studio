import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {precheckDelivery} from '../src/production/delivery-precheck.mjs'
import {chapters,readingMark,projectFields,boardColumns,machineData} from '../src/production/reading-pack.mjs'
import {renderReadingPack} from '../src/exporters/reading-pack.mjs'
import {readEditRecord} from '../src/production/edit-map.mjs'
import {editNotes,readDub,renderDub} from '../src/production/reading-edit.mjs'
import {GATE0_RULES} from '../src/production/story-acts.mjs'
import {meta} from './fixtures/delivery-pack.mjs'
const read=text=>precheckDelivery(text,{reading:true})
const t=(cols,rows)=>[cols,cols.map(()=> '---'),...rows].map(row=>'| '+row.join(' | ')+' |').join('\n')
const fields=['原创练习','保留结尾','happywan@replicate','16:9','ref_video','单片',1,6,'6秒','2000年春','1/1/1','CHAR_01','SC_01','PROP_01','平板电脑','无']
const film=['# 杯子',readingMark,...[
  fields.map((v,i)=>'- '+projectFields[i]+'：'+v).join('\n'),
  ['### 人物小传','- CHAR_01｜甲｜怕烫的学徒。',...[...'一二三四五'].map(i=>'### 第'+i+'幕\n第'+i+'次端起杯子又放回桌上。')].join('\n'),
  t(['规则 ID','状态','证据','说明'],GATE0_RULES.map((id,i)=>[id,'PASS',i===3?'第五次':'第一次','核对动作'])),
  t(['节拍','单元','事件与变化','场景和道具'],[['01','U01','第一次举杯。','杯子']]),'### 第1场 画室 内 日\n甲：[对白] 走吧。','对白一条。',
  t(boardColumns,[['U01','S01','00:00–00:06','6秒','举杯','说完切']]),
  [t(['资产 ID','名称'],[['CHAR_01','甲'],['SC_01','画室'],['PROP_01','杯子']]),
    '### CHAR_01','中文：白底学徒','英文：white portrait','### SC_01','中文：空景','英文：empty studio',
    '### PROP_01','中文：陶杯','英文：ceramic cup','- 资产回查：通过，缺失实体：无',
    t(['场景','灯态','主光','色温','反差','光质','阴影'],[['SC_01','白天','窗外','5000K','中','柔','墙补光']])].join('\n'),
  ['### U01 [6s] [vendor=happywan@replicate] [modality=ref_video] 原镜 S01','- 成片取用 00:00–00:06','- 剪辑版本：初剪','- 素材内取用：0–6秒',
    '- 挂图清单：@SCENE_01_画室、@CHAR_01_甲、@PROP_01_杯子','- 灯态编号：白天','- 跨镜状态：PROP_01 ｜ 数量 1 → 1',
    '- 逐句声音：1 ｜ 同步 ｜ 素材 1–5秒 ｜ 成片 1–5秒',meta,'\x60\x60\x60text','绑定图 @SCENE_01_画室 ｜ @CHAR_01_甲 ｜ @PROP_01_杯子',
    '[0-6s] @CHAR_01_甲 在 @SCENE_01_画室 放下 @PROP_01_杯子。','声音设计：','1s–5s 甲：“走吧。”','\x60\x60\x60'].join('\n'),
  '### 逐句声音表\n| 单元 | 发声人 | 声音路线 | 素材窗 | 成片窗 |\n|---|---|---|---|---|\n| U01 | 甲 | 画内同步 | 1–5 秒 | 1–5 秒 |\n### 剪辑执行\n取用六秒，无贴字。','不生成文字。按挂图顺序上传。','渠道仅作文字核验。'
].map((s,i)=>'## '+chapters[i]+'\n'+s)].join('\n\n')

test('纯 Markdown 全案可以回读五幕、预算、九条引证和声音，不声称有独立故事副本',()=>{
  const a=read(film)
  assert.equal(a.ready,true,[...a.failures,...a.warnings].join('\n'))
  assert.equal(a.handoff.readActs,5)
  assert.equal(a.handoff.verifiedActs,0)
  assert.equal(a.handoff.gate0.verified,9)
  assert.equal(a.readback.timedSpeech,1)
  assert.equal(a.continuity.unitsWithStates,1)
})
test('模板顺序与程序相同，拒绝占位、重排、双份正文、机器数据与缺项',()=>{
  const template=readFileSync(new URL('../docs/full-pack-template.md',import.meta.url),'utf8')
  assert.deepEqual([...template.matchAll(/^## (.+)$/gmu)].map(m=>m[1]),chapters)
  assert.deepEqual(chapters.slice(6,9),['七、导演分镜表','八、资产清单与双语生图提示词','九、逐单元视频提示词'])
  assert.ok(template.indexOf('### 场景灯光登记表')<template.indexOf('### CHAR_01'))
  assert.equal(machineData(template),false)
  assert.ok(!read(template).ready)
  for(const text of [film.replace(readingMark,''),film.replace(chapters[6],chapters[3]),
    film.replace('对白一条。',''),film.replace('1/1/1','0/0/0'),film.replace('甲｜怕烫的学徒。',''),
    film.replace('同步','跨切'),film.replace('| 甲 | 画内同步','| 乙 | 画内同步'),film.replace('| S01 |','| S02 |'),film.replace('0–6秒','0–5秒'),film.replace('数量 1 → 1','数量 1 → 2'),
    film.replace('PASS','待核'),film.replace('举杯','〔待填〕'),film.replace('- 灯态编号：白天',''),
    film.replace('- 逐句声音：','- 未知：'),film.replace('声音设计：','{"states":[]}'),
    ...['\n## 附录','\n<!-- film-bind x -->','\n&lt;details&gt;','\n- 回执：{"ok":true}','\n\x60\x60\x60json\n{}\n\x60\x60\x60','\n[1,2,3]'].map(s=>film+s)]){
    assert.equal(read(text).ready,false,text.slice(-180))
  }
})
test('中文剪辑字段保留多段、来源、状态、声源和转义，并可复验旧稿',()=>{
  const record={sourceVersion:'cut3',takes:[[0,3],[4,6]],requiredMasks:['日期','标题'],light:'傍晚',
    speech:[{line:1,route:'post',program:[0,2],speaker:'母亲',reason:'背影',text:'我｜你 → 她'}],
    states:[{id:'门',track:'昨天',before:{condition:'关闭',count:1},after:{condition:'开启',count:1},delta:0,reason:'开门'}]}
  const text=editNotes(record).join('\n')
  assert.ok(!machineData(text))
  assert.deepEqual(readEditRecord(text,assert.fail),record)
  assert.deepEqual(readEditRecord('- 剪辑依据：'+JSON.stringify(record),assert.fail),record)
  const pair=['女儿','爸爸｜我在这里。']
  assert.deepEqual(readDub(renderDub(pair).slice('- 后期对白任务：'.length)),pair)
})
test('桌面阅读草稿保留投喂正文，隔离技术附录和隐藏记录',()=>{
  const markdown=['## 一、素材资产提示词','### 角色','- 中文：白底短发','## 二、视频生成提示词',
    '### 镜头 1｜走廊','- 生成时长：4 秒','- 厂商：happywan@replicate ｜ 模态：t2v ｜ 镜号：S01','- 挂图清单：无挂图',
    '\x60\x60\x60text','[0-4s] 她走到窗前。','\x60\x60\x60','## 三、通用负面提示词','不生成文字','## 四、使用说明',
    '## 独立场记回溯（文字草稿）','\x60\x60\x60json','{"private":true}','\x60\x60\x60'].join('\n')
  const result=renderReadingPack({title:'回家',markdown,script:'第1场\n她走到窗前。'})
  assert.equal(machineData(result),false)
  assert.match(result,/草稿/u)
  assert.match(result,/\[0-4s\] 她走到窗前。/u)
  assert.doesNotMatch(result,/private|\[object Object\]/u)
  assert.deepEqual([...result.matchAll(/^## (.+)$/gmu)].map(m=>m[1]),chapters)
  const assetChapter=result.split('## 八、资产清单与双语生图提示词')[1].split('## 九、逐单元视频提示词')[0]
  assert.match(assetChapter,/中文：白底短发\s*$/u)
  assert.match(result,/## 七、导演分镜表\s+\| 单元 \| 源镜号/u)
  assert.equal(read(result).ready,false)
})

test('任务独立于文件，外部稿的实图、编译和实投证据分开处理',()=>{
  const a=precheckDelivery(film,{accept:true,task:{vendor:'happywan@replicate',durationSec:6,lockedLines:['走吧。']}})
  assert.equal(a.evidence.scope,'reading')
  assert.equal(a.evidence.layers.text,'passed')
  assert.equal(a.evidence.layers.compilation,'unverified')
  assert.equal(a.evidence.layers.materials,'unverified')
  assert.equal(a.evidence.layers.provider,'not_run')
  for(const task of [{vendor:'different'},{durationSec:9},{aspect_ratio:'9:16'},{lockedFacts:['五美元']},{lockedLines:['别走。']}]){
    assert.ok(precheckDelivery(film,{accept:true,task}).failures.some(v=>v.includes('任务')))
  }
  assert.equal(precheckDelivery('# 我的全量包\n说明',{accept:true}).evidence.scope,'reading')
  assert.equal(precheckDelivery('# 分镜提示词包\n说明',{accept:true}).evidence.scope,'production')
})

test('阅读合同拒绝画内外反写、标题错配、无效画幅、挂图对调和空洞核验',()=>{
  const reverse='@CHAR_01_甲、@SCENE_01_画室、@PROP_01_杯子'
  for(const [from,to,re] of [
    ['画内同步','画外同步',/画内同步/u],['# 杯子','# 杯子 · Seedance 2.5',/标题渠道/u],
    ['16:9','99:1',/不支持画幅/u],['@SCENE_01_画室、@CHAR_01_甲、@PROP_01_杯子',reverse,/挂图槽/u],
    ['对白一条。','通过',/第六章/u],['渠道仅作文字核验。','自评通过',/第十二章/u],
    ['## 九、','### 额外报告\n\n## 九、',/无关内容/u],['01 | U01','01 | U02',/节拍未覆盖/u],
    ['灯态编号：白天','灯态编号：不存在',/没有登记/u],['放下','直接生成可读文字，放下',/禁字/u]]){
    const result=read(film.replace(from,to))
    assert.match(result.failures.join('\n'),re)
  }
})

test('逐镜声源和跨镜概述分别回查，修正后相应阻断消失',()=>{
  const vo=film.replace('甲：“走吧。”','甲（画外音）：“走吧。”').replace('甲：[对白]','甲：[OS]')
  const mismatch=vo.replace('取用六秒','全部发声均为画内同步，取用六秒')
  assert.match(read(mismatch).failures.join('\n'),/剪辑概述/u)
  assert.match(read(vo).failures.join('\n'),/应为画外同步/u)
  assert.doesNotMatch(read(vo.replace('画内同步','画外同步')).failures.join('\n'),/应为画外同步|剪辑概述/u)
})
