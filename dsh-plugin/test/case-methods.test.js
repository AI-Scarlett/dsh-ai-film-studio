import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {findMethods,methodReceipt,consultMethods,edition} from '../src/knowledge/methods.mjs'
import {turnSpans} from '../src/production/joint-reader.mjs'
import {readSourceTime,timeBrief} from '../src/production/source-time.mjs'
import {reviewStage} from '../src/stage-review.mjs'
import {motionEvidence,reviewMotion} from '../src/production/motion-review.mjs'
import {stagePerformance,planGroups,physicalBeats,actionDemand,stagingDefects} from '../src/storyboard/staging.mjs'
import {parsePack,auditDelivery} from '../src/production/audit.mjs'
import {voiceWindows} from '../src/production/audio.mjs'
import {planProduction} from '../src/production/plan.mjs'

const selection={provider:'fixture',model:'reader'}
const pass={decision:'pass',issues:[],patches:[]}
const codes=(clips,source={})=>auditDelivery(source,clips,{strictDuration:true,vendor:'minimax-h3@api'}).issues.map(r=>r.code)

test('the local library has distinct methods and immutable provenance for every source',()=>{
  const book=JSON.parse(readFileSync(new URL('../src/knowledge/casebook.json',import.meta.url)))
  assert.equal(book.sources.length,31)
  assert.equal(new Set(book.sources.map(x=>x.repo)).size,book.sources.length)
  assert.equal(new Set(book.methods.map(c=>c.repo)).size,book.sources.length)
  assert.equal(new Set(book.methods.map(c=>c.id)).size,book.methods.length)
  assert.equal(new Set(book.methods.map(c=>c.mechanism)).size,book.methods.length)
  assert.equal(book.methods.length,75)
  assert.equal(book.methods.filter(c=>c.kind==='engineering').length,10)
  for(const card of book.methods){
    const source=book.sources[card.repo]
    assert.match(source.repo,/^[\w.-]+\/[\w.-]+$/u)
    assert.match(source.revision,/^[a-f0-9]{40}$/u)
    assert.ok(source.license && card.loc && card.path && !card.path.startsWith('/') && !card.path.includes('..'))
    assert.ok(card.tags.length && card.stages.length && card.symptom && card.mechanism && card.check)
    assert.ok(card.stages.every(s=>['chronology','read','story','script','shot','prompt'].includes(s)))
    assert.doesNotMatch(JSON.stringify(card),/\/Users\/|\.research\/|https?:|<script|<\/?d>/iu)
  }
})
test('problem outranks context, no unrelated repair, case text cannot flow into a verdict or an instruction',()=>{
  const problem='误把推拒当成又一次交接，PRIVATE-CONTENT'
  const req={label:'原片 · 作者复核时序争议方案 1',prompt:'回忆 闪回 开头 轴线 PRIVATE-CONTENT',methodProblem:problem,role_id:'00'}
  const hit=consultMethods({},req,'chronology')
  assert.equal(hit.record.ids[0],'script-handoff-state')
  assert.equal(hit.record.ids.length,2)
  assert.doesNotMatch(hit.advice,/PRIVATE|github|\/blob\//u)
  for(const label of ['00 独立读稿 1/3','智能复核 · story_preview · 1','故事 · 事件分歧复核 4','原片 · 争议方案独立复核 1',
    '原片 · 剪辑时序判读 1','拉片 · 核对故事核心与节奏','限定改编 · 独立复核','故事责编 · Gate0 第1轮','未知新审核']){
    assert.equal(consultMethods({},{...req,label},'story'),undefined)
  }
  for(const id of ['02','12'])assert.equal(consultMethods({},{...req,label:'虚拟剧组 '+id+' 编辑',role_id:id},id),undefined)
  assert.deepEqual(findMethods('prompt','首帧','网络错误'),[])
  assert.equal(findMethods('read','连续发言')[0].id,'prompt-dialogue-turn-taking')
  const writer={label:'虚拟剧组 04 分镜',role_id:'04',prompt:'跨轴 交接'}
  const plan=consultMethods({},writer,'04')
  assert.equal(plan.record.ids.length,1)
  const fix=consultMethods({pendingRepair:{'04':['折纸 PRIVATE-CONTENT']}},writer,'04')
  assert.deepEqual(fix.record.ids,['shot-precision-action'])
  const {entries}=methodReceipt([plan,fix,fix].map(h=>({methods:h.record})),[{code:'speech_window',message:'PRIVATE-CONTENT'}])
  assert.equal(entries.find(e=>e.id==='shot-precision-action').diagnosis,2)
  assert.equal(entries.find(e=>e.id==='shot-voice-window').diagnosis,0)
  assert.ok(entries.every(e=>e.edition===edition && e.card.source.url.includes(e.card.source.revision)))
  assert.doesNotMatch(JSON.stringify(entries),/PRIVATE/u)
  const older=methodReceipt([{methods:{...plan.record,edition:'old'}}])
  assert.equal(older.entries[0].card,undefined)
})
test('one line has separate Unicode ranges for repeated turns, with no reuse, guessing or reordering',()=>{
  const raw='🎬字幕“啊。”甲：“啊。”“啊。”乙：「等等。好！」'
  const turns=[2,3,4].map(quoteIndex=>({line:1,text:quoteIndex===4?'等等。好！':'啊。',quoteIndex}))
  const spans=turnSpans([raw],turns)
  assert.deepEqual(spans.map(s=>s.ordinal),[1,2,3])
  assert.deepEqual(spans.map(r=>Array.from(raw).slice(r.start,r.end).join('')),turns.map(t=>t.text))
  assert.ok(spans[0].start>6 && spans[1].start>spans[0].end)
  assert.equal(turnSpans([raw],[turns[0],turns[0]]),undefined)
  assert.equal(turnSpans([raw],turns.toReversed()),undefined)
})
test('intent and refusal are source-bound through the final cut review and screenplay brief',async()=>{
  const text='甲把票递向乙。\n乙摆手推拒。\n回忆中甲买票。'
  const outcomes=[{line:1,cue:'递向乙',state:'attempt'},{line:2,cue:'摆手推拒',state:'refused'}]
  for(const variant of ['ok','fake','duplicate','state','outside','drop','veto']){
    const facts=structuredClone(outcomes)
    if(variant==='fake')facts[1].cue='确已收下'
    if(variant==='duplicate')facts.push({...facts[1],state:'completed'})
    if(variant==='state')facts[1].state='maybe'
    if(variant==='outside')facts[1]={line:3,cue:'买票',state:'completed'}
    const task=readSourceTime({text,limit:1,required:true,bridge:{async completeJson({label,prompt}){
      if(label.includes('剪辑时序判读'))return {rows:[{kind:'ambiguity',relation:'递票结果未明',refs:[1,2],outcomes:facts}]}
      const check={id:'R1',ref:2,status:'PASS',reason:'推拒可见'}
      if(label.includes('独立时序复核'))return {complete:true,checks:[check]}
      if(label.includes('时序争议方案'))return {plans:[{id:'R1',kind:'preserve',relation:'保留尝试与拒绝',...(variant==='drop'?{outcomes:[]}:{})}]}
      assert.deepEqual(JSON.parse(prompt).decisions[0].outcomes,outcomes)
      return {complete:true,checks:[{...check,unchanged:variant!=='veto',ambiguityOnly:true}]}
    }}})
    if(variant!=='ok')await assert.rejects(task,{code:'UPSTREAM_BLOCKED'})
    else assert.deepEqual(timeBrief((await task).rows),[{id:'R1',kind:'preserve',relation:'保留尝试与拒绝',refs:[1,2],outcomes}])
  }
})
test('arbitration can retain one event in a batch without discarding adjacent changes or granting approval',async()=>{
  for(const all of [true,false]){
    let reviews=0,settled=0
    const patch=(path,value)=>({path,value,basis:'source'})
    const result=await reviewStage({selection,stage:'story_preview',storyEvents:true,verifyLastRepair:true,draft:{events:['甲','乙']},
      bridge:{stageReview:true,async completeJson(){
        if(++reviews===3)return pass
        const patches=reviews===1?[patch(['events',0],'甲已改')]:all?[patch(['events'],['甲又改','乙已改'])]:
          [patch(['events',0],'甲又改'),patch(['events',1],'乙已改')]
        return {decision:'repair',issues:['原文有拒绝'],patches}
      }},resolveEvent:async({index})=>{
        settled++
        assert.equal(index,0)
        return {choice:'current',refs:[1,2],reason:'推拒成立'}
      }})
    assert.equal(settled,1)
    assert.equal(reviews,3)
    assert.deepEqual(result.draft.events,['甲已改','乙已改'])
    assert.equal(result.report.status,'passed')
  }
})
async function readMotion(action,rows){
  const state={tasks:new Map(),records:{},comprehensive:true},shot={id:'T01',action}
  motionEvidence(state,shot)
  let calls=0
  const run=()=>reviewMotion({state,selection,save:()=>{},bridge:{stageReview:true,async completeJson({label}){
    calls++
    return label.startsWith('00 ')?{rows}:pass
  }}})
  assert.equal(await run(),rows.length)
  const evidence=motionEvidence(state,shot)
  assert.equal(await run(),0)
  assert.equal(calls,2)
  return evidence
}
test('short composites re-budget known and unrecognized actions, including two landings in one clause',async()=>{
  const action='撕封递过去，再把封纸折成风车放进掌心'
  const evidence=await readMotion(action,[{index:0,kind:'precision',cue:'撕封'},{index:1,kind:'precision',cue:'折成风车'}])
  const stage=stagePerformance({action,evidence,windowSec:5})
  assert.ok(stage.minimumSec>5)
  assert.deepEqual(actionDemand(stage,action).beats.map(b=>b.verb),['撕封','递过','折成风车','放进'])
  assert.ok(stagingDefects(stage,{action}).length)
  const parts=planGroups(action,{maxSec:5,maxActions:3,sourceSec:5,evidence})
  assert.ok(parts.length>1)
  assert.ok(parts.every(part=>stagePerformance({action:part,evidence,windowSec:5}).minimumSec<=5))
  const other='扯住袖子压向桌面，茶盏滚落'
  const rows=[{index:0,cue:'扯住袖子',kind:'gesture',extras:[{cue:'压向桌面',kind:'gesture'}]},{index:1,cue:'茶盏滚落',kind:'prop'}]
  const extra=await readMotion(other,rows)
  assert.equal(physicalBeats(other,'',extra).length,3)
  for(const cue of ['扯住袖子','袖子压向桌面','虚构动作'])await assert.rejects(readMotion(other,[{...rows[0],extras:[{cue,kind:'gesture'}]},rows[1]]),{code:'STAGE_REVIEW_BLOCKED'})
})
test('a declared voice slot is intersected with edit time and measured across every imported turn',async()=>{
  const header=['### 镜头 S01','- 时长：7 秒','- 镜内发声窗口：3–7 秒']
  const fence=String.fromCharCode(96).repeat(3)
  const body=[fence+'text','甲：“一二三四五六七八九。”乙：“九九八八七七六六五五。”',fence]
  const pack=lines=>parsePack([...lines,...body].join('\n'))
  assert.ok(codes(pack(header)).includes('speech_window'))
  assert.ok(!codes(pack(header.slice(0,2))).includes('speech_window'))
  for(const value of ['7–3','0–8','x–y','-1–3','1–1'])assert.ok(codes(pack([...header.slice(0,2),'- 镜内发声窗口：'+value+' 秒'])).includes('speech_window'))
  assert.ok(codes(pack([...header,header[2]])).includes('speech_window'))
  const tracks=[{dialogue:'发声',sourceMode:'on_screen'}]
  voiceWindows([{editSec:7,durationSec:8,clocks:{spokenSec:5},staging:{speech:{startSec:3,endSec:8}}}],tracks)
  assert.equal(tracks[0].speechReview.availableSec,4)
  const plan=await planProduction({text:'《钟铺》\n第一场 内 钟表店 日\n小夏抬起头。\n小夏：“慢慢来。”',options:{targetSec:4}},{adaptive:true})
  const back=parsePack(plan.markdown).find(c=>c.speechWindow)
  assert.ok(back)
  assert.doesNotMatch(back.prompt,/镜内发声窗口/u)
})
test('imported tagged lines keep inner quotations and obey timed shot starts without bypassing single-shot rules',()=>{
  const fence=String.fromCharCode(96).repeat(3)
  const line='甲乙丙丁戊己庚辛壬癸「甲乙」丙丁戊己庚辛壬癸。'
  const text=['# 块 01','- 时间轴：0–7s','- 请求时长：约 7 秒',fence+'text','subject_definitions: A','summary: x','retention_analysis: x',
    'detailed_description:','[Shot 1] React.','[Shot 2] At 00:03.000, says <d>[Chinese] '+line+'</d>','overall_soundscape: room','non_diegetic_music: none',fence].join('\n')
  const clips=parsePack(text)
  assert.equal(clips[0].dialogue,line)
  assert.deepEqual(clips[0].speechWindow,{startSec:3,endSec:7})
  const flags=codes(clips,{dialogues:[{id:'D1',text:line}]})
  assert.ok(!flags.includes('dialogue_missing'))
  assert.ok(flags.includes('speech_window') && flags.includes('in_shot_cut'))
  assert.ok(codes(parsePack(text.replace('00:03','00:09'))).includes('speech_window'))
})

test('tagged speech in either H3 reference mode cannot borrow time from another cut',()=>{
  const fence=String.fromCharCode(96).repeat(3)
  const script={dialogues:[{id:'D1',text:'先把伞收起来。'},{id:'D2',text:'雨停了。'},{id:'D3',text:'走吧。'}]}
  for(const field of ['detailed_description','integrated_multimodal_description']){
    const pack=(at,limit='')=>parsePack(['# 块 01','- 请求时长：约 8 秒',limit,fence+'text',field+':',
      '[Shot 1] <d>[Chinese] 先把伞收起来。</d> <d>雨停了。</d>',
      '[Shot 2] At '+at+', listen.',
      '[Shot 3] At 00:05.000, <d>走吧。</d>',
      'overall_soundscape: rain','non_diegetic_music: none',fence].join('\n'))
    const ok=pack('00:03.000')
    assert.equal(ok[0].dialogue,script.dialogues.map(d=>d.text).join(''))
    assert.ok(!codes(ok,script).some(c=>['dialogue_missing','speech_window'].includes(c)))
    const issues=auditDelivery(script,pack('00:02.000'),{strictDuration:true,vendor:'minimax-h3@api'}).issues
    assert.ok(issues.some(i=>i.code==='speech_window' && i.message.includes('子镜 1') && i.severity==='error'))
    assert.ok(issues.some(i=>i.code==='in_shot_cut'))
    assert.ok(codes(pack('00:03.000','- 镜内发声窗口：1–8 秒'),script).includes('speech_window'))
    assert.ok(codes(pack('00:03.000','- 镜内发声窗口：0–5 秒'),script).includes('speech_window'))
    assert.ok(codes(pack('00:06.000'),script).includes('speech_window'))
  }
})
test('each cut uses the matched speaker rate and identical lines stay distinct',()=>{
  const fence=String.fromCharCode(96).repeat(3)
  const text='你在这里等我。'
  const pair=parsePack(['# 块 02','- 时长：7 秒',fence+'text','detailed_description:',
    '[Shot 1] <d>'+text+'</d>','[Shot 2] At 00:01.800, <d>'+text+'</d>','overall_soundscape: room',fence].join('\n'))
  const script={dialogues:[{id:'D1',speaker:'儿童',text},{id:'D2',speaker:'甲',text}]}
  assert.ok(!codes(pair).includes('speech_window'))
  assert.ok(codes(pair,script).includes('speech_window'))
  assert.ok(!codes(pair,script).includes('dialogue_missing'))
})
