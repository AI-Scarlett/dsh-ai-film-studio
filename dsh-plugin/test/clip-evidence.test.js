import test from 'node:test'
import assert from 'node:assert/strict'
import {precheckDelivery as check} from '../src/production/delivery-precheck.mjs'
import {speechBudget} from '../src/production/dialogue-lines.mjs'
import {actionWindows,lostActions} from '../src/production/clip-evidence.mjs'
import {buildBoardPack} from '../src/exporters/prompt-pack-markdown.mjs'
import {buildPreproductionAssets} from '../src/storyboard/preproduction-assets.mjs'
import {assetSheet} from '../src/storyboard/asset-sheet.mjs'
import {lockShots} from '../src/prop-counts.mjs'
import {validShotIR} from './fixtures/shot-ir.mjs'

const fence='\x60\x60\x60'
const native=(prompt,extra='',id='X1',time='00:00–00:04')=>[
  '### 镜头 1｜练习','- 生成时长：4 秒',extra,
  '- 厂商：happywan@replicate ｜ 模态：t2v ｜ 镜号：'+id,'- 时间范围：'+time,fence+'text',prompt,fence
].join('\n')
const doc=unit=>({schema:'film-delivery/v1',units:[{id:'U1',durationSec:4,program:[0,4],takes:[[0,4]],
  modality:'t2v',vendor:'happywan@replicate',...unit}]})
const say=(line,span)=>[native('甲说：“'+line+'”','- 镜内发声窗口：0–'+span+' 秒'),
  doc({prompt:'[0-4s] 推门。\n声音设计：\n0s–'+span+'s 甲：“'+line+'”'})]
test('两种标题在单项和全案检查中均阻断极短发声窗，按净时长估算',()=>{
  for(const accept of [false,true]){
    for(const input of say('别'.repeat(18),0.1)){
      const result=check(input,{accept})
      assert.ok(result.failures.some(s=>s.includes('180.00') && s.includes('严重超速')),JSON.stringify(result))
    }
    for(const input of say('等我',0.5))assert.ok(!check(input,{accept}).warnings.some(s=>s.includes('试读')))
    for(const input of say('等我一下啊',1))assert.ok(check(input,{accept}).warnings.some(s=>s.includes('净发声窗')))
  }
  assert.equal(speechBudget('等我一下',1,'童声').minimum,4/3)
  assert.equal(speechBudget('slow down',0.5).extreme,false)
})
test('动作按素材多段取用求交，余量不误报，附录按成片时钟比对',()=>{
  for(const prompt of ['0-1s 转身。 1-2s 抬手。 2-4s 离开。','[0-1s] 转身。\n[1-2s] 抬手。\n[2-4s] 离开。']){
    const phases=actionWindows(prompt)
    assert.equal(phases.length,3)
    assert.deepEqual(lostActions(phases,[[0,1],[3,4]]).map(p=>p.start),[1])
    assert.deepEqual(lostActions(phases,[[0.5,1.5],[2,3]]),[])
  }
  const input=native('0-2s 转身。 2-4s 离开。','- 剪辑取用：2 秒\n- 剪辑依据：{"takes":[[0,2]]}','X1','00:00–00:02')
  const appendix='\n## 七、剪辑说明\n- X1 ｜ 0–2 秒 ｜ 转场'
  assert.ok(check(input).warnings.some(s=>s.includes('无交集')))
  assert.ok(!check(input.replace('离开','剪辑余量')).warnings.some(s=>s.includes('无交集')))
  assert.ok(!check(input+appendix).failures.some(s=>s.includes('附录')))
  assert.ok(check(input+appendix.replace('0–2','0–4')).failures.some(s=>s.includes('剪辑附录')))
  assert.ok(!check(input+appendix.replace('0–2','0–4').replace('转场','调时提案，未批准')).failures.some(s=>s.includes('附录')))
})
test('剪辑说明、拟音和配乐同步到毫秒，生成余量不占成片',()=>{
  const shots=[{shot_id:'a',duration_sec:4,edit_sec:1.537},{shot_id:'b',duration_sec:7,edit_sec:6}]
    .map(s=>({...s,sfx:'脚步',music:'轻快'}))
  const {editing,audio}=buildPreproductionAssets({shots})
  for(const rows of [editing,audio.foley,audio.music])
    assert.deepEqual(rows.map(r=>[r.start_sec,r.end_sec]),[[0,1.537],[1.537,7.537]])
})
test('道具注册别名、数量上限和局部特写使用不同证据，台词不改变库存',()=>{
  const shot={action:'桌上有三只纸船'}
  assert.ok(lockShots([shot],[{name:'小船',aliases:['纸船'],quantity:1}])[0].quantity_errors.length)
  const count=s=>check(native('中国结总数严格为2，不得凭空增减。'+s)).failures.some(f=>f.includes('数量锁冲突'))
  assert.equal(count('桌上摆三只红结。'),true)
  assert.equal(count('镜头仅见一只红结。'),false)
  assert.equal(count('甲说：“明天买三只红结。”'),false)
})
test('逐单元指定任务不可由另一张贴图代替，归一化越界阻断',()=>{
  const a=doc({prompt:'[0-4s] 看信。',requiredMasks:['PM1','PM2']})
  a.post_masks=['PM1','PM2'].map(id=>({id,kind:'跟踪',unit:'U1',local:[1,2],program:[1,2],region:[0,0,1,1],text:'春',action:'贴字'}))
  assert.ok(!check(a).failures.some(f=>f.includes('指定后期目标')))
  a.post_masks.pop()
  assert.ok(check(a).failures.some(f=>f.includes('U1 缺少指定后期目标 PM2')))
  const job={target:'纸封',region:'[0,0,1,1]',start_sec:0,end_sec:1}
  const {structured,markdown}=buildBoardPack({title:'练习',meta:{aspect_ratio:'16:9'},vendor:'pixverse-v7@wavespeed',modality:'t2v',
    shots:[validShotIR({post_masks:[job,{...job,start_sec:2,end_sec:3}]})]})
  assert.match(markdown,/导出时回读.*制作.*全案.*渠道.*实投未核验/u)
  assert.ok(check(markdown).ok)
  assert.ok(check(markdown.replace('[0,0,1,1]','[0,0,2,1]')).failures.some(s=>s.includes('矩形越界')))
  assert.ok(check(markdown.replace(/^\| S1 .*纸封.*$/mu,'')).failures.some(s=>s.includes('缺少指定后期目标')))
  structured.mask_schedule.pop()
  assert.ok(check(structured).failures.some(s=>s.includes('缺少指定后期目标')))
})
test('原生镜头按轨道核对状态，灯态、齐声和片名冲突只提醒',()=>{
  const make=(id,count,time)=>native('0-4s 站定。','- 剪辑依据：'+JSON.stringify({states:[{id:'信封',before:{count},after:{count}}]}),id,time)
  const result=check(make('X1',2)+'\n'+make('X2',1,'00:04–00:08'),{accept:true})
  assert.equal(result.readback.phases,2)
  assert.equal(result.continuity.unitsWithStates,2)
  assert.ok(result.failures.some(s=>s.includes('落点冲突')))
  const notes=check(native('顶灯亮起。主光：顶灯未开。两人齐声。小张，嘴唇清晰张合。片名居中。无画面文字。')).warnings
  for(const key of ['灯态冲突','群声','禁字冲突'])assert.ok(notes.some(s=>s.includes(key)))
})
test('人物五视明确指定才切换，旧模板不残留，不改道具视图',()=>{
  const original=assetSheet('character',{prompt:'背包青年',prompt_en:'young man'}).prompts
  assert.equal(original.views.length,3)
  const revised=assetSheet('character',{...original,view_count:5}).prompts
  assert.equal(revised.views.length,5)
  assert.match(revised.prompt,/人物五视图/u)
  assert.match(revised.prompt_en,/five-view/u)
  assert.doesNotMatch(revised.prompt+revised.prompt_en,/三视图|three-view/u)
  assert.equal(assetSheet('prop',{view_count:5}).fields.views.length,3)
})
test('独立阅读版只采信明确的渠道和取材映射，缺绑定凭据仍阻断',()=>{
  const text=['## 阅读说明','拍摄 ｜ happywan@replicate ｜ ref_video ｜ 四秒',
    '## 一、素材资产提示词','#### 外景 \x60L1\x60','- 中文提示词：夜间路口','- English Image Prompt: empty street at night',
    '## 二、视频生成提示词','### 镜头 S01｜开场','- 时长：4 秒',
    '- 取材　00:01.000–00:02.500　→　成片 00:00.000–00:01.500',
    fence+'text','绑定图 @SCENE_01_路口','[0-4s] @SCENE_01_路口 下雨。',fence].join('\n')
  const result=check(text,{accept:true})
  assert.equal(result.specChecks.units,1)
  assert.equal(result.specChecks.bilingual,1)
  assert.equal(result.timeline.programEndSec,1.5)
  assert.deepEqual(result.timeline.units[0].takes[0].source,[1,2.5])
  assert.equal(result.promptLimits[0].vendor,'happywan@replicate')
  assert.equal(result.failures.filter(s=>s.includes('绑定') || s.includes('挂图')).length,1)
  assert.ok(check(text.replace('02.500','02.900')).failures.some(s=>s.includes('取用合计')))
  assert.ok(check(text.replace('@replicate',''),{accept:true}).warnings.some(s=>s.includes('缺少可核验的渠道')))
})
test('镜头重绘保留编辑时码、取用段、状态和后期依赖',async()=>{
  const {normalizeShots,normalizeSingleShot,loadRules,resolveAxes}=await import('../src/storyboard/engine.mjs')
  const axes=resolveAxes(loadRules(),{vendors:['hailuo'],modalities:['t2v'],duration_budget:'3-5s'})
  const context={axes,assets:{characters:[],scenes:[],props:[]},preserveDuration:true}
  const input=validShotIR({shot_id:'X2',edit_sec:2.125,source_takes:[[1,3.125]],required_masks:['封面'],
    states:[{id:'书',before:{count:1},after:{count:1}}]})
  const {shots,endAt}=normalizeShots([validShotIR({edit_sec:1.5,source_takes:[[1,2.5]]}),input],context)
  const shot=shots[1]
  assert.equal(endAt,3.625)
  assert.equal(shot.time_range,'00:01.500 - 00:03.625')
  const revised=normalizeSingleShot({edit_sec:4},{...context,shot})
  assert.equal(revised.edit_start_sec,1.5)
  assert.equal(revised.edit_end_sec,3.625)
  for(const key of ['source_takes','required_masks','states'])assert.deepEqual(revised[key],input[key])
})
test('配乐表检查范围两端，不误伤正文的原镜引用',()=>{
  const input=native('0-4s 远山。').replace('X1','U1')+'\n## 配乐曲线\n| U1–U4a | 淡入 |\n## 旧镜\n| U5 |'
  const result=check(input,{accept:true})
  assert.deepEqual(result.warnings.filter(s=>s.includes('配乐表')).map(s=>s.split(' ')[0]),['U4a'])
})
test('阅读版分句音轨不被整镜平均值掩盖，逐句投影素材位置',()=>{
  const input=native('[0-4s] 看向门口。\n声音设计：\n1s–1.1s 甲：[对白]“别走。”\n2s–3s 乙：[对白]“好。”',
    '- 剪辑取用：2 秒\n- 剪辑依据：{"takes":[[1,3]]}','X1','00:00–00:02')
  const result=check(input,{accept:true})
  assert.equal(result.readback.timedSpeech,2)
  assert.ok(result.failures.some(s=>s.includes('严重超速')))
  assert.deepEqual(result.timeline.units[0].voices[1].program,[[1,2]])
  assert.ok(check(input.replace('1s–1.1s','0s–0.7s')).failures.some(s=>s.includes('无交集')))
  assert.ok(!check(input.replace('1s–1.1s','1s–1.5s')).failures.some(s=>s.includes('超速')))
  assert.deepEqual(lostActions(actionWindows('0-2s 抬头。 2-4s 保持落幅。'),[[0,2]]),[])
})
