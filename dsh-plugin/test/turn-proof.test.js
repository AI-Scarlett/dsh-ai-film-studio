import test from 'node:test'
import assert from 'node:assert/strict'
import {precheckDelivery} from '../src/production/delivery-precheck.mjs'
import {compareSpeech} from '../src/production/turn-proof.mjs'
import {auditPromptExecutability} from '../src/storyboard/prompt-executability.mjs'
import {compileShotPrompt} from '../src/storyboard/video-prompt-compiler.mjs'
import {validShotIR} from './fixtures/shot-ir.mjs'

const accept=(input,options)=>precheckDelivery(input,{accept:true,...options})
const fence='\x60\x60\x60'
const native=(body,role='甲')=>['| 镜号 | 原景别 | 原时长 | 生成时长 | 台词 |','|---|---|---|---|---|',
  '| S01 | 近景 | 0.5s | 4s | 甲：快走。；'+role+'：好。 |','### 镜头 1｜练习','- 生成时长：4 秒',
  '- 厂商：happywan@replicate ｜ 模态：t2v ｜ 镜号：S01','- 时间范围：00:00–00:04',fence+'text',body,fence].join('\n')
const line='甲以正面入镜，嘴唇清晰张合，自然眨眼，开口说道：“快走。 好。”'
const unit=(prompt,extra={})=>({schema:'film-delivery/v1',units:[{id:'U01',durationSec:4,program:[0,4],takes:[[0,4]],
  modality:'t2v',vendor:'happywan@replicate',prompt,...extra}]})
const audio='[0-4s] 雨停了。\n声音设计：\n0.2s–1.5s 甲：“快走。”\n2s–3s 乙：“好。”'
const source='## 四、分镜剧本\n**镜头 01**｜近景\n**甲**（急）："快走。"\n**乙**："好。"'
test('原生声源合并不可通过，按分镜表逐句定位，文字相连仍查人',()=>{
  const r=accept(native(line,'乙'),{source})
  assert.equal(r.evidence.board.speakerConflicts,1)
  assert.equal(r.evidence.source.textEqual,true)
  assert.equal(r.evidence.source.aligned,false)
  assert.ok(r.failures.some(m=>m.includes('第2句分镜表声源 乙')))
  assert.ok(r.warnings.some(m=>m.includes('剪回可能截词')))
  assert.equal(accept(native(line)).evidence.board.speakerConflicts,0)
})
test('单声源编译与评分同时拦截分句表多人合一，保留分轨后配',()=>{
  const shot=validShotIR({dialogue:'快走。好。',dialogue_speaker:'甲',dialogues:[{speaker:'甲',text:'快走。'},{speaker:'乙',text:'好。'}]})
  const options={vendor:'happywan@replicate',modality:'t2v',deliveryKind:'prompt_text',audioMode:'native_sync'}
  const compiled=compileShotPrompt(shot,options)
  assert.ok(compiled.errors.some(s=>s.includes('按轮次拆镜')))
  const a=auditPromptExecutability({},shot)
  assert.ok(a.blockers.some(b=>b.type==='DIALOGUE_TURNS_CONFLICT'))
  assert.ok(!a.executable && a.score<75)
  assert.ok(!compileShotPrompt(shot,{...options,audioMode:'silent_for_dubbing'}).errors.some(s=>s.includes('按轮次拆镜')))
})
test('外部锁词与双渠道逐序对照保留说话人、重句和画内外',()=>{
  const original=unit(audio)
  const r=accept(original,{source,peer:original})
  assert.ok(r.evidence.source.aligned && r.evidence.peer.aligned)
  for(const prompt of [audio.replace('乙：','甲：'),audio.replace('乙：','乙（画外）：'),audio.replace('快走','慢走'),audio+'\n3s–4s 乙：“好。”']){
    const q=accept(unit(prompt),{source,peer:original})
    assert.ok(!q.evidence.source.aligned && !q.evidence.peer.aligned)
  }
  assert.ok(!accept(original,{source:'## 仅有梗概'}).evidence.source.aligned)
})
test('仅明确标明承接且邻接声源一致才允许前句移出尾词',()=>{
  const raw='## 分镜剧本\n**镜头 01**｜近景\n**甲**："明天回家。"\n**镜头 02**｜全景\n**甲**（画外，承接上一镜）："……回家。"'
  const out=[{speaker:'甲',text:'明天'},{speaker:'甲',text:'回家',voiceOver:true}]
  const compare=(s,rows)=>compareSpeech(s,rows,'剧本',[],[])
  assert.equal(compare(raw,out).continuations,1)
  assert.equal(compare(raw,out).aligned,true)
  assert.equal(compare(raw.replace('承接上一镜','低声'),out).aligned,false)
  assert.equal(compare(raw,out.slice(0,1)).aligned,false)
})
test('回溯场使用后置发声窗，槽位有序，识别变装卡，剪辑与遮罩附录同时核对',()=>{
  const take={unit_id:'U01',orig_shot:'S01',source_sec:4,source_in:1,source_out:3,edit_sec:2,program_in:0,program_out:2,requiredMasks:['PM1']}
  const mask={mask_id:'PM1',unit_id:'U01',region:[0,0,1,1],program_start_sec:0,program_end_sec:2,local_start_sec:0,local_end_sec:2,label:'门牌'}
  const text=['## 场次剧本','### 第1场 外景 稍早回溯','甲：[OS] 走。','## 双语资产提示词','#### CHAR_02B 室外',
    '- 中文提示词：灰外套','- English Prompt: grey coat','## 视频','### U01（S01）｜00:00–00:04｜4s｜成片取用 00:00–00:02',
    '- 绑定：@CHAR_02B｜Image 1 = CHAR_02B',fence+'text','【整体设定】参考图绑定：Image 1 = CHAR_02B',
    '[0-4s] 路边。','声音设计：[1] 甲（画外·常速）：「走。」｜1.1s–2.5s',fence,
    '## 附录 C 剪辑附录',fence+'json',JSON.stringify({source_takes:[take]}),fence,
    '## 附录 D 后期遮罩',fence+'json',JSON.stringify({required_masks:[mask]}),fence].join('\n')
  const a=accept(text)
  assert.equal(a.readback.speech,1)
  assert.equal(a.readback.promptOffscreen,1)
  assert.equal(a.readback.timedSpeech,1)
  assert.equal(a.readback.bindings,1)
  assert.equal(a.specChecks.assets,1)
  assert.equal(a.specChecks.referenced,1)
  assert.equal(a.coverage.overlays,1)
  assert.deepEqual(a.timeline.units[0].takes[0].source,[1,3])
  assert.ok(!a.failures.some(s=>/遮罩|附录|原镜|取用|槽位/u.test(s)))
  for(const edit of [text.replace('source_out":3','source_out":4'),text.replace('0,0,1,1','1,1,0,0'),text.replaceAll('Image 1','Image 2')])
    assert.ok(accept(edit).failures.some(s=>/遮罩|附录|槽位/u.test(s)))
})
test('原生副本只可替换绑定名，单改原生发言或槽序会阻断',()=>{
  const p='绑定图 @CHAR_01_甲\n@CHAR_01_甲 '+audio
  const ref={references:[{alias:'CHAR_01_甲',slot:'Image 1'}],prompt:'Image 1 '+audio}
  const doc=unit(p,{modality:'ref_video',nativeRef:ref})
  const errors=()=>accept(doc).failures.filter(s=>s.includes('nativeRef'))
  assert.deepEqual(errors(),[])
  ref.prompt=ref.prompt.replace('乙：','甲：')
  assert.equal(errors().length,1)
  ref.references[0].slot='Image 2'
  assert.match(errors()[0],/槽位/u)
})
test('同一画面的分离纸张不能共框或违反同文，顺序复用坐标允许',()=>{
  const d=unit('[0-4s] 两张纸条并排，字形完全一致。')
  const task=i=>({id:'P'+i,kind:'跟踪',unit:'U01',local:[0,2],program:[0,2],region:[0,0,.3,.3],text:'收件处',action:'纸条'+i+'四角跟踪'})
  const b=task(2)
  d.post_masks=[task(1),b]
  const errors=()=>accept(d).failures.filter(s=>/同文|相同遮罩框/u.test(s))
  assert.equal(errors().length,1)
  b.local=b.program=[2,4]
  assert.deepEqual(errors(),[])
  b.text='大厅'
  assert.match(errors()[0],/同文/u)
})
test('后期标题卡与生成时长分列，禁止伪装成后期跳过渠道',()=>{
  const text=['### U01 [3s] [vendor=post-edit] [modality=title_card]','- 成片取用 00:00–00:03',fence+'text','[0-3s] 片名卡居中。',fence,
    '## post_masks','|任务ID|类型|单元|镜内|成片入出|区域|叠加内容|动作|','|---|---|---|---|---|---|---|---|',
    '| P1 | 叠加 | U01 | 0–3s | 00:00–00:03 | 全幅 | 秋 | 片名排版 |'].join('\n')
  const a=accept(text)
  assert.equal(a.timeline.generatedSec,0)
  assert.equal(a.timeline.insertSec,3)
  assert.equal(a.coverage.inserts,1)
  assert.ok(!a.failures.some(s=>s.includes('后期标题卡')))
  assert.ok(accept(text.replace('片名卡居中。',audio)).failures.some(s=>s.includes('后期标题卡')))
})
test('旧单元 JSON 回读原词与绑定，但不能代替全案章节',()=>{
  const unit={uid:'U01',start:0,end:4,dur:4,aliases:[],origin_shots:['S01'],segments:[{shot:'S01',t0:0,t1:4}],
    dialogue:[{shot:'S01',mode:'on',speaker:'甲',text:'快走。',t0:.2,t1:1.5},{shot:'S01',mode:'on',speaker:'乙',text:'好。',t0:2,t1:3}],prompt:audio}
  const data={schema:'dsh-full-case/1.0',vendor:{profile:'happywan@replicate'},project:{mode:'t2v'},units:[unit],total_sec:4}
  const a=accept(data,{source})
  assert.equal(a.readback.timedSpeech,2)
  assert.equal(a.evidence.source.aligned,true)
  assert.equal(a.checks.handoff.status,'blocked')
  assert.ok(!a.failures.some(m=>m.includes('JSON 第')))
  unit.dialogue[1].speaker='甲'
  assert.ok(accept(data).failures.some(s=>s.includes('JSON 第2句')))
})
test('同词换人、改成画内与两个问题并存时分别计数',()=>{
  const turns=[{speaker:'甲',text:'回去',voiceOver:true},{speaker:'乙',text:'回去'}]
  const r=compareSpeech(turns,[{speaker:'丙',text:'回去回去'}],'原稿',[],[])
  assert.equal(r.speakerConflicts,2)
  assert.equal(r.routeConflicts,1)
  assert.equal(r.matchedTurns,0)
})
test('灯态键和摄影行的同义标题不改变回读，不放过真正的灯态错配',()=>{
  const text=['| 场景 ID | 灯态 | 主光来源 | 色温 | 反差 | 光质 | 阴影 |','|---|---|---|---|---|---|---|',
    '| SCENE_01_走廊 | DIM | 左窗 | 3400K | 低反差 | 柔光 | 浅 |','### U01 [4s] [vendor=happywan@replicate] [modality=ref_video]',
    '- 剪辑依据：{"light":"DIM"}',fence+'text','绑定图 @SCENE_01_走廊',
    '摄影参数：景别：全景｜焦距：35mm｜光圈：f/4｜机高：1m｜角度：平视｜构图：居中｜必入画：墙｜对焦：门｜景深：深景深｜主光：左窗｜色温：3400K｜运镜：固定｜反差：低反差｜光质：柔光｜阴影：浅',
    '[0-4s] @SCENE_01_走廊 门合上。',fence].join('\n')
  const alt=text.replace('| 灯态 |','| 灯态键 (light) |').replace('摄影参数：','【12+3 摄影参数】')
  assert.deepEqual(accept(text).warnings,accept(alt).warnings)
  assert.ok(!accept(alt).warnings.some(s=>s.includes('灯态编号没有登记')))
  assert.ok(accept(alt.replace('"DIM"','"DAY"')).warnings.some(s=>s.includes('灯态编号没有登记')))
})

test('三级分镜、短镜号、空剧本和逐句表按有效发言去重，冲突不拼接',()=>{
  const actual=[{speaker:'甲',text:'快走。'},{speaker:'乙',text:'好。'}]
  const table='## 五、逐句台词\n甲：[对白] 快走。\n乙：[对白] 好。'
  const board=source.replace('镜头 01','S01')
  const empty='## 一、完整剧本\n见后附台词。\n'
  const compare=s=>compareSpeech(s,actual,'原稿',[],[])
  for(const s of [source,'#'+source,board,'#'+board,table,empty+table,empty+board+'\n'+table,board+'\n'+table,source+'\n'+table]){
    const result=compare(s)
    assert.equal(result.aligned,true,s)
    assert.equal(result.matchedTurns,2)
  }
  assert.equal(compare(board+'\n'+table.replace('乙','甲')).aligned,false)
  assert.equal(compare(table.replace('乙','甲')).aligned,false)
  assert.equal(compare(table.split('乙')[0]).aligned,false)
  assert.equal(compareSpeech('全片无对白',[],'原稿',[],[]).silent,true)
  assert.equal(compareSpeech('全片无对白\n甲：“走。”',[],'原稿',[],[]).aligned,false)
})
