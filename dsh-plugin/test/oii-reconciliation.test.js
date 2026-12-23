import test from 'node:test'
import assert from 'node:assert/strict'
import {parseSource} from '../src/production/source.mjs'
import {jointRead} from '../src/production/joint-reader.mjs'
import {planProduction} from '../src/production/plan.mjs'
import {createRunStore,runAutomatic} from '../src/production/automatic.mjs'
import {writerFacts} from '../src/crew/writer-contract.mjs'

const head=['角色 A：红衣修表师','角色 B：白发钟楼爷爷','角色 C：阿宁']
const shot=(cast,speech,action='阿宁向老人招手。')=>['镜头 1','时间：00:00.000 至 00:06.000','画面描述：'+action,'角色：'+cast,'台词对白：'+speech]
const sample=(cast,dialogue,actors=head)=>[...actors,...shot(cast,dialogue)].join('\n')
const selection={provider:'fixture',model:'reader'}
function receipt(names,turns=[]){
 return {summary:'修表',cast:names,evidence:[4],shots:[{line:4,visible:names}],turns:turns.map(([speaker,text,mode='on_screen'])=>({speaker,text,mode,line:8}))}
}
function read(text,answer,checkpoint={}){
 const calls=[]
 return {calls,result:jointRead({text,source:parseSource(text),selection,checkpoint,bridge:{completeJson:async req=>{
   calls.push(JSON.parse(req.prompt))
   return typeof answer==='function'?answer(calls.length):answer
 }}})}
}
test('role punctuation, descriptor alias, sleeve and extras retain evidence without inventing featured actors',async()=>{
 const text=sample('白发爷爷（左）、修表师衣袖（前景）、一排围观群众（后方）、阿宁。','无。')
 const d=parseSource(text)
 assert.deepEqual(d.shots[0].oii.castIds,['C002','C001','C003'])
 assert.equal(d.characters.length,3)
 assert.deepEqual(d.shots[0].oii.background,['一排围观群众'])
 for(const visible of [['白发爷爷','修表师衣袖','一排围观群众','阿宁'],['白发钟楼爷爷','红衣修表师','阿宁']]){
  const run=read(text,receipt(visible))
  assert.equal((await run.result).ok,true);assert.equal(run.calls.length,1)
 }
 const bad=read(sample('阿宁。','无。'),receipt(['阿宁','围观群众']))
 assert.equal((await bad.result).ok,false)
})
test('adjacent quoted turns, vocal directions and two caption styles stay separate',async()=>{
 const text=sample('阿宁、白发爷爷。','阿宁：“下雨了。”爷爷：“唔……”（轻轻叹气）。')
 const d=parseSource(text)
 assert.deepEqual(d.dialogues.map(x=>[x.speaker,x.text]),[['阿宁','下雨了。'],['爷爷','唔……']])
 assert.match(d.dialogues[1].direction,/轻轻叹气/)
 const t=sample('白发爷爷。','画面浮现字幕翻译手语 「别怕」 + 爷爷温柔呜咽气音：“啊……”（结尾字幕卡：天亮了）。')
 const p=await planProduction({text:t})
 assert.equal(p.source.dialogues.length,1)
 const [line]=p.source.dialogues
 assert.deepEqual([line.text,line.characterId],['啊……','C002'])
 assert.match(line.direction,/气音/)
 assert.match(p.source.shots[0].oii.subtitles,/别怕.*天亮了/)
 assert.equal(p.coverage.dialogues.percent,100)
 assert.ok(p.clips.every(c=>!(/天亮了|别怕/.test(c.dialogue))))
 assert.match(JSON.stringify(writerFacts({writer_source:p.source}).beats),/别怕/)
 assert.equal(parseSource(sample('阿宁。','阿宁：“开门。”来历不明的尾巴')).issues.some(i=>i.severity==='error'),true)
})
test('numbered props are scoped to the asset section and denominations are distinct',async()=>{
 const text=[...head,'2. 场景空景参考图','空景 1：旧钟楼（院内）','3. 核心道具白底多视图卡','1. 5 元人民币纸币：有折角。','2. 100 元人民币纸币：崭新。','原片避坑提示（穿帮排雷）：','1. 注意顺序','2. 保持折角','4. 音频与后期素材','音色/配音要求：','阿宁：声音清亮。','模块四：全片逐镜头脚本',...shot('阿宁。','无。','阿宁拿着100元纸币。'),'结尾延展动作','镜头 2'].join('\n')
 const d=parseSource(text)
 assert.deepEqual([d.props.length,d.scenes.length,d.shots.length],[2,1,1])
 for(const [phrase,expected] of [['100元纸币',['P002']],['5 元纸币',['P001']],['百元大钞',['P002']],['15元纸币',[]],['纸币',[]],['5元纸币和100元纸币',['P001','P002']]]){
  const plan=await planProduction({text:text.replace('100元纸币',phrase)})
  assert.deepEqual(plan.source.shots[0].oii.propIds,expected)
  assert.deepEqual(plan.clips[0].bindings.filter(b=>b.kind==='prop').map(b=>b.id).sort(),expected)
 }
 assert.equal(d.continuityNotes.length,2)
 assert.match(d.voiceBrief,/清亮/)
 assert.equal(d.sections.at(-1).type,'notes')
})
test('a source-backed dispute can repair a nonstandard turn and a partially identified cast entry',async()=>{
 const text=sample('撑伞的阿宁。','阿宁｜“看这里。”')
 const ok=receipt(['阿宁'],[['阿宁','看这里。']])
 const checkpoint={}
 const run=read(text,n=>n===1?receipt([],[]):ok,checkpoint)
 const result=await run.result
 assert.equal(result.ok,true)
 assert.equal(result.corrections.length,2)
 assert.equal(result.program.turns,1)
 assert.equal(run.calls.length,2)
 assert.ok(run.calls[1].targets.includes(8))
 assert.equal((await read(text,ok,checkpoint).result).ok,true)
 const store=createRunStore(':memory:')
 try{
  const runId='test-auto-grounded-source'
  const r=await runAutomatic({runId,text,selection,options:{maxRequests:2}},{store,bridge:{completeJson:async()=>ok,complete:async()=>{throw Error('stop at writer')}}})
  const s=store.read(runId)
  assert.equal(s.text,text)
  assert.equal(s.preflight.source.dialogues[0].text,'看这里。')
  assert.deepEqual(s.preflight.writerFacts.beats[0].visible,['C003'])
  assert.deepEqual(s.preflight.shots.flatMap(c=>c.dialogueIds),['D001'])
  assert.ok(!s.preflight.source.issues.some(i=>i.severity==='error'))
  assert.equal(r.coverage.dialogues.percent,100)
  assert.equal(s.progress[0].status,'draft')
 }finally{store.close()}
})
test('reconciliation cannot forge names, change quoted words, change mode or resolve ambiguous roles by guessing',async()=>{
 const text=sample('阿宁。','阿宁｜“看这里。”')
 for(const row of [['阿宁','看那里。'],['爷爷','看这里。'],['阿宁','看这里。','voice_over']]){
  const {result}=read(text,receipt(['阿宁'],[row]))
  assert.equal((await result).ok,false)
 }
 const amb=sample('爷爷。','无。',['角色 A：白发爷爷','角色 B：黑发爷爷','角色 C：阿宁'])
 assert.ok(parseSource(amb).issues.some(x=>x.severity==='error'))
 assert.equal((await read(amb,receipt(['白发爷爷'])).result).ok,false)
})
test('explicit framing cut makes two cuts sharing one original time span without repeating dialogue',async()=>{
 const text=[...head,...shot('阿宁。','阿宁：“到了。”','中全景切蹲下特写，阿宁蹲到钟楼前，低声开口。'),'景别：中全景 → 低机位近景。'].join('\n')
 const p=await planProduction({text})
 assert.equal(p.clips.length,2)
 assert.equal(p.totalSec,6)
 assert.deepEqual(p.clips.flatMap(c=>c.dialogueIds),['D001'])
 assert.ok(!p.issues.some(i=>i.code==='in_shot_cut'))
})
test('old failed review is revalidated from first reads without charging for another request',async()=>{
 const text=sample('修表师衣袖、阿宁。','阿宁：“走。”'), checkpoint={}
 const ok=receipt(['修表师','阿宁'],[['阿宁','走。']])
 assert.equal((await read(text,ok,checkpoint).result).ok,true)
 const part=checkpoint.parts[0]
 Object.assign(part,{conflicts:[{kind:'cast',line:4}],remaining:[{kind:'cast',line:4}],second:{},resolved:receipt(['阿宁'])})
 checkpoint.result={ok:false}
 const run=read(text,()=>assert.fail('unexpected model request'),checkpoint)
 assert.equal((await run.result).ok,true)
 assert.deepEqual(part.conflicts,[])
 assert.deepEqual(part.remaining,[])
 assert.ok(!part.second && !part.resolved)
 assert.equal(run.calls.length,0)
})
test('only the disputed field can be replaced and a malformed review is not evidence',async()=>{
 const text=sample('阿宁。','阿宁：“走。”')
 const wrong=receipt(['阿宁'],[['阿宁','留。']])
 const reply=receipt(['白发爷爷'],[['阿宁','走。']])
 reply.turns.push({...reply.turns[0],line:9})
 reply.shots.push({line:10,visible:['来客']})
 const result=await read(text,n=>n===1?wrong:reply).result
 assert.equal(result.ok,true)
 assert.equal(result.turns.length,1)
 assert.deepEqual(result.shots.map(r=>r.visible),[['阿宁']])
 const checkpoint={}
 const bad=read(sample('阿宁。','无。'),n=>n===1?wrong:{},checkpoint)
 assert.equal((await bad.result).ok,false)
 assert.equal((await read(sample('阿宁。','无。'),()=>assert.fail('duplicate'),structuredClone(checkpoint)).result).ok,false)
})
test('nonstandard multi-turn repairs require every original speaker, mode, quote and ordered evidence',async()=>{
 const text=sample('阿宁、红衣修表师。','阿宁｜“几点？”红衣修表师—“六点。”')
 const turns=[['阿宁','几点？'],['红衣修表师','六点。']]
 const names=['阿宁','红衣修表师']
 const checkpoint={}
 const ok=await read(text,receipt(names,turns),checkpoint).result
 assert.equal(ok.ok,true)
 assert.equal(ok.program.turns,2)
 assert.equal(ok.corrections[0].turns.length,2)
 const resumed=read(text,()=>assert.fail('do not rerun'),JSON.parse(JSON.stringify(checkpoint)))
 assert.deepEqual((await resumed.result).corrections,ok.corrections)
 for(const bad of [turns.slice(0,1),turns.slice().reverse(),[turns[0],['阿宁','六点。']],[turns[0],['红衣修表师','七点。']]]){
  assert.equal((await read(text,receipt(names,bad)).result).ok,false)
 }
})
test('pre-quote directions, partial views and a voice over do not add visible actors',async()=>{
 const doc=parseSource(sample('阿宁、红衣修表师（照片）、白发爷爷（画外）。','白发爷爷（画外音）：“到了？”阿宁：（低声）“到了。”'))
 assert.deepEqual(doc.shots[0].oii.castIds,['C003'])
 assert.deepEqual(doc.dialogues.map(d=>[d.text,d.mode,d.direction]),[['到了？','voice_over','画外音'],['到了。','on_screen','低声']])
 const p=await planProduction({text:sample('阿宁。','阿宁：“到了。”').replace('阿宁向老人招手。','中景切至特写，阿宁开口说话，随后转身。')})
 assert.deepEqual(p.clips.map(c=>c.dialogueIds),[['D001'],[]])
})
test('dense rosters and prop states lower per-batch shot counts but preserve source boundaries',async()=>{
 const {writerSpans}=await import('../src/crew/writer-contract.mjs')
 const rows=Array.from({length:36},()=>({oii:{castIds:['C001','C002'],background:['群众'],propIds:['P001','P002']},dialogueIds:['D001']}))
 const spans=writerSpans(rows,false,8192)
 assert.ok(spans.every(([a,b])=>b>a && b-a<17))
 assert.deepEqual(spans.flatMap(([a,b])=>rows.slice(a,b)),rows)
})
test('rehearsal timing and exact dialogue pairs on one shot pass without a ticket rewrite',async()=>{
 const {checkTickets}=await import('../src/review-policy.mjs')
 const {reviewStage}=await import('../src/stage-review.mjs')
 const clips=[1,2,3].map(n=>({shot_id:'CLIP_00'+n,source_shot_id:n===1?'S001':'S002',dialogue_ids:n===1?[]:['D00'+(n-1)]}))
 const scope={ids:clips.map(c=>c.shot_id),clips,owners:[]}
 const issues=['S001 动作只有两秒，待试演确认。','S002／D001、D002 预计合计发声超过四秒，待试读。']
 const answer={decision:'warn',patches:[],issues,tickets:issues.map((message,i)=>({message,code:i?'speech_window':'timing_estimate',owner:'04',shot_ids:['S00'+(i+1)]}))}
 const {report}=await reviewStage({bridge:{stageReview:true,completeJson:async()=>answer},selection,role_id:'01',stage:'crew_screenwriter',draft:{},ticketScope:scope})
 assert.equal(report.attempts,1)
 assert.deepEqual(report.tickets.map(t=>t.shot_ids),[['CLIP_001'],['CLIP_002','CLIP_003']])
 for(const msg of ['S002 试读。','S002／D001、D099 待试读。','S002／D001、D002 对白被截断，待试读。']){
  const bad=structuredClone(answer)
  bad.issues[1]=bad.tickets[1].message=msg
  assert.ok(checkTickets(bad,{role_id:'01',scope}).error)
 }
})

test('a timed speech note preserves a contiguous silent reaction without dispatching speech to it',async()=>{
 const {checkTickets}=await import('../src/review-policy.mjs')
 const clips=['D001',null,null].map((line,i)=>({shot_id:'V'+i,source_shot_id:'S00'+(i+1),dialogue_ids:line?[line]:[]}))
 const inspect=(ids,message='S001／D001 预计发声过长，保留下一镜的反应。')=>checkTickets({decision:'warn',patches:[],issues:[message],tickets:[{owner:'04',code:'speech_window',message,shot_ids:ids}]},{role_id:'01',scope:{clips,ids:clips.map(c=>c.shot_id),owners:[]}})
 for(const ids of [['S001','S002'],['V0','V1']])assert.deepEqual(inspect(ids).tickets[0].shot_ids,['V0'])
 for(const ids of [['V1'],['V0','V2'],['S001','S003'],['S001','S004']])assert.equal(inspect(ids).error.code,'unknown_shot')
 assert.ok(inspect(['V0','V1'],'S001／D001 对白被截断，需保留反应。').error)
 assert.ok(inspect(['V0','V1'],'S001／D099 发声待试读，保留反应。').error)
})
test('a repeated tail explicitly marked as a voice-over stays verbatim with a joint read-through note',async()=>{
 const {voiceCarryovers}=await import('../src/production/oii-evidence.mjs')
 const {screenplayText}=await import('../src/production/draft-delivery.mjs')
 const text=[...head,...shot('阿宁。','阿宁：“抬头看看，钟楼亮灯了！”'),'镜头 2','时间：00:06.000 至 00:10.000','画面描述：老人抬头。','角色：白发爷爷。','台词对白：阿宁（画外音/承接）：“钟楼亮灯了。”'].join('\n')
 const source=parseSource(text)
 assert.deepEqual(voiceCarryovers(source),[{fromShot:'S001',from:'D001',shot:'S002',id:'D002'}])
 const blocks=source.dialogues.map(d=>({scene_block_id:d.shotId,action_and_dialogue:[{type:'dialogue',speaker:d.speaker,line:d.text}]}))
 const draft={preflight:{source},outputs:{'01':{version:1,data:{scene_blocks:blocks}}}}
 const md=screenplayText(draft)
 assert.match(md,/确认是否只读一次，暂不合并/)
 assert.ok(source.dialogues.every(d=>md.includes(d.text)))
 for(const other of [text.replace('阿宁（画外音','白发爷爷（画外音'),text.replace('承接','重复'),text.replace('承接','承接并重说'),text.replace('钟楼亮灯了。','该回家了。'),text.replace('00:06.000 至','00:07.000 至')]){
  assert.deepEqual(voiceCarryovers(parseSource(other)),[])
 }
})

test('unnumbered inventories and local cast resolve names, inserts, credits and rooms with original evidence',async()=>{
 const {storyRoute,prepareStory}=await import('../src/production/story-first.mjs')
 const rows=['模块一：视频故事类型反推','分析：开场反差','1. 角色多视图设定资产','规定标准视图：背面、正面',
   '⚬ 摊主爷爷：花白短发','⚬ 城里爷爷：戴眼镜','⚬ 小男孩（孙子）：卷发','⚬ 路人母子（过客）：红大衣',
   '2. 场景空景参考图','⚬ 内景-现代家庭玄关：门廊','⚬ 内景-家庭餐厅靠窗：桌子','⚬ 外景-商店橱窗：玻璃',
   '3. 核心道具白底多视图卡','⚬ 手提灯笼：纸','原片避坑提示：保持数量','4. 音频与后期素材','音色/配音要求：','男孩：轻声','全片共拆解为 10 个核心叙事镜头。']
 const frames=[
  ['摊主爷爷、路人母亲、路人小男孩','路人男孩：“好。”','摊主爷爷放下灯笼。','商店橱窗（外景）'],
  ['爷爷、小男孩（画外音）','爷爷（画外音）：“还剩一盏。”','橱窗里挂着灯笼。','商店橱窗（外景）','无人物出镜。'],
  ['摊主爷爷、小男孩','爷爷：“拿稳。”','摊主爷爷站起。','商店内（内景）'],
  ['城里爷爷、小男孩','爷爷：“回来啦。”','城里爷爷进门。','现代家庭玄关（内景）'],
  ['全家五口背影','无（全片收尾字幕：“团圆”）','灯亮了。','现代家庭餐厅窗前（内景）']]
 for(const [i,[cast,speech,action,place,note]] of frames.entries())
   rows.push('镜头 '+(i+1),'时间：00:0'+i+'.000 至 00:0'+(i+1)+'.000','画面描述：'+action,'场景：'+place,'角色：'+cast,'台词对白：'+speech,'人物表情与微动作：'+(note||''))
 const text=rows.join('\n'),d=parseSource(text)
 assert.deepEqual(d.characters.map(a=>a.name),['摊主爷爷','城里爷爷','小男孩（孙子）','路人母亲','路人小男孩'])
 assert.equal(d.castGroups.length,1)
 assert.equal(d.scenes.length,3);assert.equal(d.props.length,1)
 assert.deepEqual(d.shots.map(s=>s.oii.sceneId),['L003','L003',undefined,'L001','L002'])
 assert.deepEqual(d.dialogues.map(s=>s.characterId),['C005','C001','C001','C002'])
 assert.deepEqual(d.shots[1].oii.castIds,[])
 assert.deepEqual(d.shots[3].oii.castIds,['C002','C003'])
 assert.match(d.shots[4].oii.subtitles,/团圆/)
 assert.deepEqual(d.issues.map(i=>i.code),['summary_count'])
 assert.equal(d.issues[0].severity,'warning')
 const flow=storyRoute({text},{})
 assert.deepEqual(flow.locked,[])
 const bridge={completeJson:async req=>{
   if(!req.label.startsWith('00 '))throw Error('stop after source verification')
   return {summary:'灯笼',evidence:[d.shots[0].line],cast:[],shots:[],
     turns:d.dialogues.map(({line,speaker,text,mode})=>({line,speaker,text,mode}))}
 }}
 await assert.rejects(prepareStory({text,storyFlow:flow,options:{},selection},bridge,new AbortController().signal,()=>{},()=>{}),/stop after source verification/)
 assert.equal(flow.reading.result.ok,true)
 const locks=flow.locked
 assert.deepEqual(locks.map(x=>x.speaker),['路人小男孩','摊主爷爷','摊主爷爷','城里爷爷'])
 assert.equal(locks[3].alias,undefined)
 assert.equal(locks[1].mode,'voice_over')
 const bad=parseSource(text.replace('爷爷（画外音）：“还','爷爷：“还'))
 assert.ok(bad.issues.some(i=>i.severity==='error'))
})
test('independent reader must confirm the visible named subject, including evidence after the old excerpt cutoff',async()=>{
 const text=sample('爷爷。','无。',['角色 A：白发爷爷','角色 B：黑发爷爷','角色 C：阿宁']).replace('阿宁向老人招手。','白发爷爷向阿宁招手。')+'\n\n\n\n人物表情与微动作：老人微笑。'
 const run=read(text,receipt(['白发爷爷']))
 const r=await run.result
 assert.equal(r.ok,true)
 assert.equal(r.corrections[0].id,'C001')
 assert.ok(run.calls[1].lines.some(([,v])=>v.includes('老人微笑')))
 assert.equal((await read(text,receipt(['黑发爷爷'])).result).ok,false)
 assert.equal((await read(text.replace('白发爷爷向阿宁招手','白发爷爷的照片'),receipt(['白发爷爷'])).result).ok,false)
})
