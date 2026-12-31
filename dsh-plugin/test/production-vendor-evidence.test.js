import test from 'node:test'
import assert from 'node:assert/strict'
import {resolveProductionOptions,sourceVendorIssues} from '../src/production/defaults.mjs'
import {planProduction} from '../src/production/plan.mjs'
import {checkPromptLimit,promptLimitIssues} from '../src/storyboard/prompt-dialect.mjs'
import {capabilityFor} from '../src/storyboard/vendor-capabilities.mjs'
import {lintPromptPackSegment} from '../src/exporters/final-prompt.mjs'

test('source mentions are evidence, never model selection or generic brand guesses',()=>{
  const selected='seedance25@vercel-gateway'
  const text='适合 Seedance 2.5。\r\n建议 MiniMax H3。\r\nminimax-h3@api'
  const [issue]=sourceVendorIssues(text,selected)
  assert.deepEqual(issue.hints,[{name:'MiniMax H3',vendor:'minimax-h3@api',line:2}])
  assert.equal(issue.selected,selected)
  assert.deepEqual(sourceVendorIssues('seedance、wan、MiniMax-H30、minimax-h3@other、minimax-h3.1',selected),[])
  assert.deepEqual(sourceVendorIssues('minimax-h3','minimax-h3@api'),[])
})

test('a model hint does not override explicit selection and unknown limits are grouped per modality',async()=>{
  const text='《钟铺》\n第一场 内 钟表店 日\n小夏抬起头。\n小夏：“慢慢来。”\n后续建议：minimax-h3 参考图生视频'
  const options={vendor:'seedance-2.5',modality:'ref_video'}
  const p=await planProduction({text,options})
  assert.equal(p.options.vendor,'seedance25@vercel-gateway')
  assert.ok(p.issues.some(i=>i.code==='source_vendor_hint'))
  const warnings=p.issues.filter(i=>i.code==='prompt_limit_unverified')
  assert.equal(warnings.length,1);assert.equal(warnings[0].count,p.clips.length)
  assert.equal(warnings[0].maxValue,Math.max(...p.clips.map(c=>[...c.prompt].length)))
  assert.ok(p.clips.every(c=>c.promptMeasure.status==='unverified' && c.promptMeasure.ok===null))
  const h3=await planProduction({text,options:{vendor:'minimax-h3'}})
  assert.ok(h3.clips.every(c=>c.promptMeasure.limit===7000 && c.promptMeasure.status==='within_limit'))
  assert.ok(!h3.issues.some(i=>['source_vendor_hint','prompt_limit_unverified'].includes(i.code)))
})

test('verified limit counts Unicode code points, preserves over-limit errors and never substitutes unofficial token estimates',()=>{
  const h3=capabilityFor('minimax-h3@api'),body='🌱'.repeat(7000)
  assert.equal(checkPromptLimit(body,h3,'ref_video').ok,true)
  const oversize=checkPromptLimit(body+'字',h3,'ref_video')
  assert.equal(oversize.status,'over_limit');assert.equal(oversize.ok,false)
  assert.ok(lintPromptPackSegment({compiled_prompt:body+'字',prompt_measure:oversize}).errors.some(m=>m.includes('7001/7000')))
  const clips=[{id:'a',modality:'t2v',prompt:'图'},{id:'b',modality:'ref_video',prompt:'图2'}]
  const notes=promptLimitIssues(clips,{id:'fixture',prompt_counting:'tokens',prompt_limits:{t2v:10,ref_video:null},limits:{ref_video:20}})
  assert.equal(notes.length,2);assert.equal(notes[0].maxValue,null);assert.equal(notes[1].limit,null)
  assert.equal(clips[0].promptMeasure.value,null);assert.equal(clips[0].promptMeasure.ok,null)
})

test('targetSec accepts millisecond precision but generation maxSec remains a positive integer',()=>{
  for(const value of [124.791,'124.791',0.001,1.001,86400])assert.equal(resolveProductionOptions({target_sec:value}).targetSec,Number(value))
  for(const options of [{targetSec:0},{targetSec:86400.001},{targetSec:1.0001},{maxSec:5.5},{targetSec:true}])assert.throws(()=>resolveProductionOptions(options),{code:'PRODUCTION_INPUT'})
})

test('手动复制稿与原生正文分别计量，扩展挂图标签超长须阻断',()=>{
 const clips=[{id:'A',modality:'ref_video',prompt:'原文'}],profile={prompt_limits:{ref_video:5}}
 const copy=()=> '@CHAR_1 原文'
 assert.equal(promptLimitIssues(clips,profile,copy)[0].code,'copy_prompt_over_limit')
 assert.equal(clips[0].promptMeasure.value,2)
 assert.equal(clips[0].copyMeasure.value,10)
 assert.equal(promptLimitIssues(clips,{},copy)[0].maxValue,10)
})

import {contextTrack} from '../src/production/report.mjs'
import {storyRoute} from '../src/production/story-first.mjs'
test('原文字幕只接受有序原文，按绝对时间跨镜连续显示，超时拒绝',()=>{
 const clips=[{id:'A',startSec:0,endSec:1},{id:'B',startSec:1,endSec:6}]
 const cards=[{at:'opening',text:'旧街上。'},{at:'closing',text:'她回来了。'}]
 const read=rows=>storyRoute({text:'旧街上。她回来了。'},{storyMode:'faithful',contextCards:rows})
 assert.doesNotThrow(()=>read(cards))
 assert.throws(()=>read([...cards].reverse()))
 assert.throws(()=>read([{at:'opening',text:'新街上。'}]))
 assert.throws(()=>read([cards[0],cards[0]]))
 const rows=contextTrack(cards,clips)
 assert.ok(rows[0].includes('A/B ｜ 0–2 秒') && rows[1].includes('B ｜ 4–6 秒'))
 assert.equal(contextTrack(cards,clips.slice(0,1)),null)
})

import {contextStoryIssues} from '../src/ai.mjs'
test('指定原文词在文学正文核实，后期字卡不能替代地点和年代',()=>{
 const terms=['南江大学','2025年']
 assert.deepEqual(contextStoryIssues({body:'2025年春天，她走进南江大学。',events:['她走进南江大学。']},terms),[])
 const bad={body:'她走近学校。无声叠字写着〈2025年，南江大学〉',events:['她走近学校。']}
 assert.equal(contextStoryIssues(bad,terms).length,2)
 assert.deepEqual(contextStoryIssues(bad),[])
 assert.throws(()=>storyRoute({text:'她走近学校。'},{storyMode:'faithful',contextCards:[{text:'她走近学校。',at:'opening'}],sourceTerms:terms}))
})

import {separateBackground} from '../src/ai.mjs'
test('明确的履历不可生成跨年代持物任务，混合动作、重复、无现场或未指定时保留待核',()=>{
 const first='十六岁那年，她离开学堂。',second='她去镇上做工。',live='她合上手中的账本。'
 const body=live+first+second
 const read=(events,b=body)=>separateBackground(events,b,[first,second])
 assert.deepEqual(read([live,first,second]),[live])
 assert.deepEqual(read([live,first+second]),[live])
 assert.deepEqual(read([live+first,second]),[live+first])
 assert.deepEqual(read([first,second]),[first,second])
 assert.deepEqual(read([live,first],body+first),[live,first])
 assert.deepEqual(separateBackground([first,live],body,[]),[first,live])
})

import {lockedStoryIssues} from '../src/ai.mjs'
import {productionLockErrors} from '../src/story-development.mjs'
test('指定片名、首事件、实景顺序、独立道具逐层验收，不能按预算上限放过合场',()=>{
 const lock={scenes:['后台通道','领奖台'],characters:['小明'],props:['礼帽'],openingTerms:['礼帽']}
 const events=['后台通道里小明戴着礼帽。','他走上领奖台。','小明抬头。']
 const body=events.join(''),title='这一天'
 const options={title,storyMode:'faithful',productionLock:lock,contextCards:[{at:'opening',text:events[0]}]}
 assert.doesNotThrow(()=>storyRoute({text:body},options))
 for(const scenes of [['领奖台','后台通道'],['后台通道','台下'],['领奖台','领奖台'],[]])
   assert.throws(()=>storyRoute({text:body},{...options,productionLock:{...lock,scenes}}))
 const read=v=>lockedStoryIssues({title,body,events,...v},lock,title)
 assert.deepEqual(read({}),[])
 for(const v of [{title:'新标题'},{events:events.slice(1)},{events:[events.join('')]},{events:[events[0]]},{events:[...events,events[0]]}])assert.ok(read(v).length)
 const assets={characters:[{name:'小明'}],core_props:[{name:'礼帽'}],core_scenes:lock.scenes.map((name,i)=>({name,scene_id:'L'+i}))}
 const rows=events.map((source_quote,i)=>({source_quote,scene_id:i?'L1':'L0'}))
 assert.deepEqual(productionLockErrors(assets,rows,lock),[])
 assert.equal(productionLockErrors({...assets,core_scenes:assets.core_scenes.slice(1)},rows,lock)[0].field,'world_and_assets.core_scenes')
 assert.ok(productionLockErrors({...assets,core_props:[]},rows,lock).length)
 assert.ok(productionLockErrors({...assets,characters:[]},rows,lock).length)
 assert.equal(productionLockErrors(assets,rows.map(r=>({...r,scene_id:'L1'})),lock)[0].field,'visual_events[0].scene_id')
})

import {alignExcerptStops} from '../src/ai.mjs'
test('仅单一完整分句末尾句分号互换时重取原句，歧义、反序、对话和改词一律不动',()=>{
 const q='小明把礼帽收到自己的包里。',exact=q.slice(0,-1)+'；',next='他走上舞台。'
 const read=(body,events=[q])=>alignExcerptStops({body,events,character_bios:[{evidence:q}]})
 const draft=read(exact+next)
 assert.equal(draft.body,exact+next)
 assert.equal(draft.events[0],exact)
 assert.equal(draft.character_bios[0].evidence,exact)
 for(const body of [exact+exact,'「'+exact+'」',exact.replace('礼帽','书包'),'他说。'+q,exact.slice(0,-1)+'？']){
   assert.equal(read(body).events[0],q)
   assert.equal(read(body).character_bios[0].evidence,q)
 }
 assert.deepEqual(read(exact+next,[next,q]).events,[next,q])
})

test('审查人物表主宾与首事件持物，不能退回未知，预算表正确也不能放行',()=>{
 const lock={scenes:['站台'],characters:['外婆','小新'],props:['车票'],openingTerms:['外婆','手里拿着','车票'],
   upbringing:{guardian:'外婆',child:'小新'},openingHold:{holder:'外婆',prop:'车票'}}
 const source_quote='站台上外婆手里拿着车票。'
 const check=(motivation,state)=>productionLockErrors({characters:[{name:'外婆'},{name:'小新',motivation}],
  core_props:[{prop_id:'P1',name:'车票'}],core_scenes:[{scene_id:'S1',name:'站台'}]},
  [{source_quote,scene_id:'S1',preconditions:{P1:state}}],lock)
 assert.deepEqual(check('外婆一手带大小新，他来送行。','外婆手里拿着车票'),[])
 assert.equal(check('一手带大外婆','外婆是否持有未知').length,2)
 const opts={storyMode:'faithful',title:'车票',productionLock:lock,contextCards:[{at:'opening',text:source_quote}]}
 assert.throws(()=>storyRoute({text:source_quote+'小新来送行。'},opts))
 assert.doesNotThrow(()=>storyRoute({text:source_quote+'外婆养大的小新来送行。'},opts))
})

import {fixedTitlePatches} from '../src/stage-review.mjs'
test('书名号由排版负责，复核补丁仅消解精确同名的一对外括号，保留原始答复与其他改动',()=>{
 const title='这一天',values=['《这一天》','《另一天》','《《这一天》》','这一天。']
 const patches=values.map(value=>({path:['title'],value,basis:'format'}))
 patches.push({path:['body'],value:values[0],basis:'source'})
 const result=fixedTitlePatches(patches,title)
 assert.equal(result[0].value,title)
 assert.equal(patches[0].value,values[0])
 assert.deepEqual(result.slice(1),patches.slice(1))
})

import {bindReviewedCarry} from '../src/production/continuity-bindings.mjs'
test('结尾声桥须逐镜同场、台上名单及画外原句相互印证，不能让声音清空台上人物',()=>{
 const run=(change=()=>{})=>{
  const actions=['台上只有小安和小青','台下观众起立鼓掌','画外观众的掌声传来']
  const assets=['小安','小青'].map((name,i)=>({id:'C'+i,name,kind:'character'}))
  const clips=actions.map((action,i)=>({action,id:'S'+i,modality:'ref_video',eventIds:[i],spatial:{sceneId:'L'},bindings:i?[{kind:'scene',id:'L'}]:assets}))
  const block={scene_block_id:'SB',scene_id:'L',visible_ids:['C0','C1'],event_ids:[0,1,2],action_and_dialogue:[
   {type:'action',content:actions[1]+'；观众保持画外。'},{type:'action',content:actions[2]}]}
  const events=[actions[0],actions[1],'观众始终在画外，掌声传来。'].map((source_quote,i)=>({event_id:'V'+i,source_quote,scene_id:'L'}))
  const handoff={events,story:events.map(e=>e.source_quote).join('。'),links:events.map((e,i)=>({event_id:e.event_id,source_ids:[i]}))}
  change(clips,block,handoff)
  const result=new Map()
  bindReviewedCarry({clips,assets},{scene_blocks:[block]}, {},handoff,result)
  return [...result].map(([key,v])=>[key,v.map(r=>r.id)])
 }
 assert.deepEqual(run(),[['S1',['C0','C1']],['S2',['C0','C1']]])
 const separate=(clips,b)=>{
   b.action_and_dialogue=[{type:'action',content:clips[0].action+'。'+clips[1].action+'，但观众始终在画外。'}]
   b.sfx_cue=clips[2].action+'。'
 }
 assert.deepEqual(run(separate),run())
 for(const change of [b=>b.sfx_cue='掌声响起',b=>b.sfx_cue+='转向观众席',b=>b.action_and_dialogue[0].content+='两人离场。',
   b=>b.action_and_dialogue[0].content=b.action_and_dialogue[0].content.replace('台上只有小安和小青','台上有其他人')])
   assert.deepEqual(run((c,b)=>{separate(c,b);change(b)}),[])
 for(const change of [c=>c[1].locked=true,c=>c[2].spatial.sceneId='K',c=>c[2].spatial.offscreenIds=['C0'],
   c=>c[1].action+='，两人离场',(_,b)=>b.action_and_dialogue[0].content='观众入画',(_,b)=>b.visible_ids=['C1'],
   (_,b,h)=>h.story='',(_,b,h)=>h.links.pop(),c=>c[2].camera='空镜'])assert.deepEqual(run(change),[])
})
test('穿戴道具须同时有已审来源、前镜和本场台账；遇摘下、遮挡、否定和锁镜停止',()=>{
 const a='小明戴着礼帽',b='小明点头'
 const clips=[a,b].map((action,i)=>({action,id:'S'+i,eventIds:[i],spatial:{sceneId:'L'},modality:'ref_video',
   bindings:i?[{id:'C'}]:[{id:'C'},{id:'P'}],visualState:i?[]:[{id:'P',visible:true}]}))
 const plan={clips,assets:[{id:'C',kind:'character',name:'小明'},{id:'P',kind:'prop',name:'礼帽'}]}
 const h={story:a+b,world:{core_props:[{name:'礼帽',prop_id:'H'}]},events:[a,b].map((source_quote,i)=>({source_quote,event_id:'E'+i,required_props:i?[]:['H']})),
  links:[0,1].map(i=>({source_ids:[i],event_id:'E'+i}))}
 const read=(state='礼帽戴在小明头上',edits={})=>{
  const result=new Map()
  bindReviewedCarry(plan,{scene_blocks:[{scene_id:'L',visible_ids:['C'],event_ids:[0,1],prop_ids:['P'],prop_states:[state]}]},edits,h,result)
  return result.get('S1')?.[0].id
 }
 assert.equal(read(),'P')
 assert.equal(read('礼帽戴在小明头上，随后摘下'),undefined)
 assert.equal(read('礼帽收进衣袋'),undefined)
 assert.equal(read(undefined,{S1:{}}),undefined)
 clips[1].spatial.offscreenIds=['P']
 assert.equal(read(),undefined)
})

import {assistedWalks} from '../src/production/blocking-evidence.mjs'
test('双人搀扶只从明示人物与肯定动作判方向，逐人引用，台词与否定句不算',()=>{
 const action='小秋搀扶着老周走上台阶'
 const read=a=>assistedWalks([{action:a,shot_id:'S',character_ids:['A','B'],visual_specs:[{kind:'character',id:'B',name:'老周'},{kind:'character',id:'A',name:'小秋'}]}])
 assert.deepEqual(read(action),[{shot:'S',helper:['A','小秋'],walker:['B','老周'],action}])
 for(const line of ['“'+action+'”','小秋没有搀扶着老周走上台阶','小秋搀扶着别人走上台阶'])assert.deepEqual(read(line),[])
})

import {lookEdgeIssues} from '../src/production/blocking-evidence.mjs'
test('低头看物与前镜持物分离，先核相邻接点，不能锁住错误的后一镜',()=>{
 const batch=[{shot_id:'A',scene_id:'L',character_ids:['C'],prop_ids:['P'],action:'小明手里拿着照片'},
  {shot_id:'B',scene_id:'L',action:'小明低头看着照片',visual_specs:[{name:'小明',id:'C',kind:'character'},{name:'照片',id:'P',kind:'prop'}]}]
 const check=edit_cue=>lookEdgeIssues(batch,[{shot_id:'B',edit_cue}])
 assert.equal(check('承接前镜持单低头的状态').length,1)
 assert.deepEqual(check('承接手持，随后低头看'),[])
 const gaze=(gaze_target,character_id='C')=>lookEdgeIssues(batch,[{shot_id:'B',spatial_lock:{positions:[{character_id,gaze_target}]}}])
 assert.match(gaze('起幅已看着手中照片')[0],/gaze_target/)
 assert.deepEqual(gaze('起幅后才看向照片'),[])
 assert.deepEqual(gaze('起幅已看照片','D'),[])
 assert.deepEqual(gaze('起幅已看窗外'),[])
 assert.deepEqual(gaze('不能起幅已看照片'),[])
 batch[0].action='小明低头看着手里拿着的照片'
 assert.deepEqual(check('承接前镜已经低头的状态'),[])
})

import {stagePerformance,stagingDefects} from '../src/storyboard/staging.mjs'
test('搀扶同行预留一次较长的起落窗口，逐人引文不变成先后两段路',()=>{
 const estimate=action=>stagePerformance({action,windowSec:6})
 const assisted=estimate('小秋搀扶着老周走上台阶')
 assert.equal(assisted.timeline.length,1)
 assert.ok(assisted.minimumSec>=5.4)
 assert.ok(estimate('小秋走上台阶').minimumSec<assisted.minimumSec)
 assert.deepEqual(stagingDefects(assisted,{action:'小秋搀扶走向台阶上方，老周同时在搀扶下走向台阶上方'}),[])
})

import {actorPositions} from '../src/crew/layout-draft.mjs'
test('同点重复的道具不登记为演员，保留挂图和回执，未知、动作、异地和人工锁定不改',()=>{
 const batch=[{shot_id:'S',character_ids:['C'],prop_ids:['P'],visual_specs:[{id:'P',kind:'prop'}]}]
 const lock={layout:{points:{A:[0,1]}},reference_ids:['C','P'],positions:[{character_id:'C',world_mark:'A'},{character_id:'P',world_mark:'A'}]}
 const row={shot_id:'S',spatial_lock:lock},receipts=[]
 const result=actorPositions(row,batch,receipts)
 assert.equal(result.spatial_lock.positions.length,1)
 assert.equal(lock.positions.length,2)
 assert.deepEqual(result.spatial_lock.reference_ids,['C','P'])
 assert.equal(receipts[0].reference,'P')
 for(const patch of [{character_id:'Q'},{move_evidence:'取下'},{world_mark:'B'},{approved:true}]){
  const copy=structuredClone(row)
  Object.assign(copy.spatial_lock.positions[1],patch)
  assert.equal(actorPositions(copy,batch,[]),copy)
 }
})

import {standingMarks} from '../src/crew/layout-draft.mjs'
test('同人静止且邻镜登记一致时才统一未登记的站位后缀',()=>{
 const shots=['小张站位点','小张站位','小张站位点'].map((world_mark,i)=>({
   shot_id:'S'+i,scene_id:'L',action:'小张低头看信',spatial_lock:{layout:{points:{小张站位点:[1,2]}},positions:[{character_id:'C',world_mark}]}}))
 const receipts=[]
 assert.equal(standingMarks(shots,receipts)[1].spatial_lock.positions[0].world_mark,'小张站位点')
 assert.equal(receipts.length,1)
 for(const action of ['小张走到桌边','小张离开房间']){
  shots[1].action=action
  assert.equal(standingMarks(shots,[])[1],shots[1])
 }
 shots[1].action='低头看信'
 shots[1].spatial_lock.layout.points.小张站位=[1,3]
 assert.equal(standingMarks(shots,[])[1],shots[1])
})

import {movementSupported} from '../src/production/blocking-evidence.mjs'
test('具名搀扶同行可以引用同一完整原句，其他走动、否定、错名和片段不可共享',()=>{
 const cast=[{id:'C1',name:'小秋'},{id:'C2',name:'老周'}],action='小秋搀扶着老周走上台阶'
 const read=(line,cue=line)=>cast.map(c=>movementSupported({action:line,spatial_lock:{positions:cast}},{character_id:c.id,move_evidence:cue},cast))
 assert.deepEqual(read(action),[true,true])
 for(const text of ['小秋没有搀扶着老周走上台阶','小秋看着老周走上台阶','小秋搀扶着别人走上台阶'])assert.ok(!read(text).every(Boolean))
 assert.ok(!read(action,'走上台阶').every(Boolean))
})

test('原文身旁关系不只登记在小传，逐事件核实首场两人在场，换景不强制',async()=>{
 const {companyErrors,companyGuide}=await import('../src/production/story-first.mjs')
 const {productionLockErrors}=await import('../src/story-development.mjs')
 const names=['外婆','小新'],lock={openingTerms:names,characters:names,props:[],scenes:['车站','学校'],openingCompany:{lead:'外婆',companion:'小新',quote:'站在外婆身旁的小新'}}
 const assets={characters:names.map((name,i)=>({name,character_id:'C'+i})),core_scenes:lock.scenes.map((name,i)=>({name,scene_id:'S'+i}))}
 const events=['车站','她低头','学校'].map((source_quote,i)=>({source_quote,scene_id:i===2?'S1':'S0',event_id:'V'+i,required_characters:i===2?['C1']:['C0','C1']}))
 assert.deepEqual(productionLockErrors(assets,events,lock),[])
 events[1].required_characters=['C0']
 assert.match(productionLockErrors(assets,events,lock)[0].message,/小新/)
 const lines=['小新站在外婆身旁。','小新仍在外婆身旁，外婆低头。','小新进门。'].map((x,i)=>({event_id:'V'+i,lines:[x]}))
 assert.deepEqual(companyErrors(lines,events,lock),[])
 assert.match(companyGuide(events,lock),/V0、V1。.*小新在外婆身旁/u)
 assert.match(companyGuide(events,lock,[events[1]]),/事件 V1。/u)
 assert.equal(companyGuide(events,lock,[events[2]]),'')
 assert.equal(companyGuide(events,{}),'')
 lines[1].lines=['外婆低头。']
 assert.match(companyErrors(lines,events,lock)[0],/V1/)
 assert.deepEqual(companyErrors(lines,events,{}),[])
})

import {planGroups,physicalBeats} from '../src/storyboard/staging.mjs'
test('模型把搀扶标成接触时不切断同行主宾，不合并先扶后走',()=>{
 const action='小秋搀扶着老周走上台阶，老周手里拿着证书'
 const evidence=[{kind:'exchange',cue:'搀扶着'}]
 assert.deepEqual(physicalBeats(action,'',evidence).map(b=>b.verb),['搀扶着','走上'])
 assert.deepEqual(planGroups(action,{evidence,maxSec:8,maxActions:2}),[action])
 const t=stagePerformance({action,evidence,windowSec:6})
 assert.equal(t.timeline.length,1)
 assert.ok(t.minimumSec>=5.4)
 for(const other of ['小秋搀扶着老周，随后走上台阶','小秋搀扶着老周松开后独自走上台阶']){
   assert.ok(physicalBeats(other,'',evidence).some(b=>b.kind==='exchange'))
 }
})

import {assistedWalkBrief,freeHandBrief} from '../src/production/blocking-evidence.mjs'
test('同行移动引文不含后半句，动作保留持物，空手接触不新增左右锁',()=>{
 const cue='小秋搀扶着老周走上台阶',action=cue+'，老周拿着包'
 const s={action,shot_id:'S',character_ids:['A','B'],visual_specs:[{kind:'character',id:'B',name:'老周'},{kind:'character',id:'A',name:'小秋'}]}
 const note=assistedWalkBrief([s])
 assert.ok(note.includes(JSON.stringify({move_evidence:cue,full_action:action}).slice(1,-1)))
 assert.equal(freeHandBrief([s]),'')
 assert.match(freeHandBrief([{...s,action:'老周用空着的手回握小秋'}]),/S.*不把手背.*禁止数组/)
})

test('相邻事件与台账同证的持物跨静默切点，不能凭前镜引用补号',()=>{
 const a='老周手里拿着信封',b='老周停住',held='老周用一只手握着信封。'
 const clips=[a,b].map((action,i)=>({action,id:'S'+i,eventIds:[i],spatial:{sceneId:'L'},modality:'ref_video',
   bindings:i?[{id:'C'}]:[{id:'C'},{id:'P'}],visualState:i?[]:[{id:'P',visible:true}]}))
 const plan={clips,assets:[{id:'C',kind:'character',name:'老周'},{id:'P',kind:'prop',name:'信封'}]}
 const h={story:a+b,world:{core_props:[{name:'信封',prop_id:'H'}]},events:[a,b].map((source_quote,i)=>({source_quote,event_id:'E'+i,
    required_props:['H'],preconditions:{H:held},end_state:{H:held}})),links:[0,1].map(i=>({source_ids:[i],event_id:'E'+i}))}
 const read=(state='老周手持信封。')=>{
  const result=new Map()
  bindReviewedCarry(plan,{scene_blocks:[{scene_id:'L',visible_ids:['C'],event_ids:[0,1],prop_ids:['P'],prop_states:[state]}]}, {},h,result)
  return result.get('S1')?.[0]
 }
 assert.equal(read().holder,'C')
 clips[0].action='老周一只手握着信封，另一只手抬起'
 assert.equal(read().id,'P')
 assert.equal(read('小叶手持信封'),undefined)
 h.events[1].end_state.H='小叶手持信封'
 assert.equal(read(),undefined)
 h.events[1].end_state.H=held
 clips[1].action='老周停住，松开手'
 assert.equal(read(),undefined)
})

import {unwrittenBeats} from '../src/ai.mjs'
test('忠实制作清单不能把陪同扩成停步、覆手和回应，原稿有依据则仍交独审',()=>{
 const source='小李搀扶着外婆走进会场。掌声响起。'
 const added='外婆停住。另一只手覆上小李的手背。小李轻轻回握。'
 assert.equal(unwrittenBeats(source,source+added).length,3)
 assert.deepEqual(unwrittenBeats(source+added,added),[])
 assert.deepEqual(unwrittenBeats(source,'他们没有停步。她说「停住」。'),[])
})

import {fitCaptionTakes} from '../src/production/planner.mjs'
test('跨镜后期字幕按读速预留无声镜头，预算不够时不截字、不动原时钟',()=>{
 const cards=[{text:'甲'.repeat(24)},{text:'乙'.repeat(27)}]
 const clips=[{durationSec:4},{durationSec:4}]
 assert.deepEqual(fitCaptionTakes(cards,clips,[4,6,8],12),[6,6])
 assert.equal(fitCaptionTakes(cards,clips,[4,6,8],11),undefined)
 assert.equal(fitCaptionTakes(cards,clips,[4],20),undefined)
 assert.equal(clips[0].durationSec,4)
})

test('定稿的事件不可删去首次可见持物结果',()=>{
 const lock={scenes:['门口','厅内'],openingTerms:['甲'],props:['雨伞','车票']}
 const events=['门口甲举着雨伞。','乙扶着甲走到厅内。','甲手里已有车票。','众人鼓掌。']
 const draft={title:'到站',body:events.join(''),events}
 assert.deepEqual(lockedStoryIssues(draft,lock,'到站'),[])
 assert.match(lockedStoryIssues({...draft,events:events.filter((_,i)=>i!==2)},lock,'到站')[0],/车票/)
})

test('多物台账分开看收纳，穿戴仅随同人连续步行跨一场，不越过未明交接',()=>{
 const clips=['甲戴着礼帽','甲把票收进衣袋','乙扶着甲走上平台','甲手中已有花束','画外掌声'].map((action,i)=>({
   action,id:'S'+i,eventIds:[i],spatial:{sceneId:i<2?'A':'B'},modality:'ref_video',
   bindings:[{id:'C'},...(!i?[{id:'P'}]:i===3?[{id:'F'}]:[])],visualState:!i?[{id:'P',visible:true}]:i===3?[{id:'F',visible:true}]:[]}))
 const assets=['礼帽','票','花束','甲'].map((name,i)=>({name,id:['P','T','F','C'][i],kind:i===3?'character':'prop'}))
 const events=clips.map((c,i)=>({source_quote:c.action,event_id:i,required_props:i===0?['P']:i===3?['F']:[]}))
 const h={world:{core_props:assets.slice(0,3).map(a=>({name:a.name,prop_id:a.id}))},links:events.map(({event_id:i})=>({source_ids:[i],event_id:i})),events,story:clips.map(c=>c.action).join('。')}
 const read=(line='礼帽戴在甲头上；票收进衣袋',entry=clips[2].action)=>{
   const result=new Map()
   bindReviewedCarry({assets,clips},{scene_blocks:[
     {scene_id:'A',scene_block_id:'a',visible_ids:['C'],event_ids:[0,1],prop_ids:['P','T'],prop_states:[line]},
     {scene_id:'B',scene_block_id:'b',visible_ids:['C'],event_ids:[2,3,4],prop_ids:['F'],prop_states:['甲手中已有花束；票在衣袋里'],action_and_dialogue:[{type:'action',content:entry}]}
   ]},{},h,result)
   return clips.map(c=>result.get(c.id)?.map(r=>r.id).join('')||'')
 }
 assert.deepEqual(read(),['','P','P','P','PF'])
 assert.equal(read('礼帽戴在甲头上；随后摘下')[1],'')
 assert.equal(read('礼帽戴在甲头上；票和它一起收进衣袋')[1],'')
 assert.equal(read(undefined,'次日乙扶着甲走上平台')[2],'')
 assert.equal(read(undefined,'乙扶着丙走上平台')[2],'')
})

import {lookBrief} from '../src/production/blocking-evidence.mjs'
test('同行关系后分句才看物，视线和观众焦点分开，不补低头动作',()=>{
 const before={shot_id:'1',scene_id:'L',character_ids:['甲'],prop_ids:['P'],action:'乙在甲身旁；甲拿着照片'}
 const read=action=>lookBrief([before,{action,shot_id:'2',scene_id:'L',visual_specs:[{kind:'character',id:'甲',name:'甲'},{kind:'prop',id:'P',name:'照片'}]}])
 assert.match(read('乙在甲身旁；甲看着手里的照片'),/"gazeOnly":true.*gaze_target/)
 assert.equal(read('乙在甲身旁；甲没有看着照片'),'')
})

import {planarRepairOptions} from '../src/stage-review.mjs'
test('三维机位只提示保留原平面坐标的格式修订，不能自动改动、越过锁定或接受异常值',()=>{
 const shot={spatial_lock:{view:{eye:[-2,3,1.5],target:[0,0,1.3]}}}
 const list=planarRepairOptions([{},shot])
 assert.deepEqual(list.map(p=>p.value),[[-2,3],[0,0]])
 assert.deepEqual(list.map(p=>p.path.at(-1)),['eye','target'])
 assert.ok(list.every(p=>p.basis==='format' && p.path[1]===1))
 assert.equal(shot.spatial_lock.view.eye.length,3)
 assert.deepEqual(planarRepairOptions([{...shot,locked:true}]),[])
 assert.deepEqual(planarRepairOptions([{spatial_lock:{view:{eye:[0,0,Infinity]}}}]),[])
})

import {fitSilentTakes} from '../src/production/auto-edit.mjs'
test('目标时长优先均衡无声字幕片，不能拆短动作或在不可达时局部改表',()=>{
 const clips=[4,4,4,6,4,4].map(durationSec=>({durationSec,minSec:durationSec-0.25}))
 const fit=(target,menu=[4,5,6,7,8],rows=clips,ms=22000)=>fitSilentTakes(rows,menu,target,ms)
 assert.deepEqual(fit(36),[6,6,6,6,6,6])
 assert.deepEqual(fit(36,[4,6]),[6,6,6,6,6,6])
 for(const target of [36.1,26,25,39,120])assert.equal(fit(target),undefined)
 assert.equal(fit(35,[4,6,8]),undefined)
 assert.equal(fit(36,undefined,clips,36001),undefined)
 for(const v of [{minSec:4.5},{sourceShotId:'S1'},{editSec:4},{dialogue:'停'},{dialogueIds:['D1']}]){
   assert.equal(fit(36,undefined,[{...clips[0],...v},...clips.slice(1)]),undefined)
 }
 assert.deepEqual(clips.map(c=>c.durationSec),[4,4,4,6,4,4])
})
test('字幕片在排演前落实目标，旧断点、镜头锁、手动计划和单镜上限不变',async()=>{
 const text='第1场 内 教室\n小林看着书。\n小林合上书。'
 const options={storyMode:'faithful',targetSec:12,contextCards:[{at:'opening',text:'小林看着书。'}]}
 const run=(extra={},ctx={adaptive:true})=>planProduction({text,options:{...options,...extra}},ctx)
 const p=await run()
 assert.deepEqual(p.clips.map(c=>[c.startSec,c.endSec,c.staging.windowSec]),[[0,6,6],[6,12,6]])
 assert.equal(p.totalSec,p.generationSec)
 assert.ok(!p.issues.some(i=>i.code==='target_duration'))
 for(const p of [await run({maxSec:4}),await run({locks:{shotDuration:true}}),await run({},{adaptive:true,cutVersion:5}),await run({},{adaptive:false})]){
   assert.equal(p.totalSec,8)
   assert.ok(p.issues.some(i=>i.code==='target_duration'))
 }
})

import {closingEventIssues} from '../src/ai.mjs'
test('现场限制和已述履历不拼作新结尾，保留真实的最后动作和人物变化',()=>{
 const people={characters:['宁宁','阿青']}
 const history='小时候两人住在同一条街'
 const action='宁宁手里已有一束花'
 const sound='画外响起欢呼声。'
 const cast='台上只有宁宁和阿青。'
 const seed=[history,action,sound,cast].join('。')
 const check=(last,raw=seed,first='宁宁和阿青同台。')=>closingEventIssues({
   body:[first+history+'。','两人上台。',action+'。',sound,last].join('\n'),
   events:[action+'。',sound,last]},people,[history+'。'],raw)
 assert.match(check(cast)[0],/人数限制/)
 assert.match(check(action+'；'+history+'。')[0],/首段背景/)
 assert.deepEqual(check('台上只有宁宁和阿青，两人一起鞠躬。'),[])
 assert.deepEqual(check(cast,seed,'宁宁独自上台。'),[])
 assert.deepEqual(check(action+'；'+history+'。',seed+history),[])
 assert.deepEqual(check('人群在画外鼓掌。'),[])
})
test('已锁定人物的年龄代称与履历逐字对齐，排除其他主体、年龄、混合指代与复现',()=>{
 const lock={characters:['宁宁','阿青'],openingHold:{holder:'宁宁'}}
 const intro='当年，28岁的宁宁完成了学业。'
 const check=(name='宁宁',age='28',seed=intro,who=lock)=>{
   const action=name+'拿到了奖杯'
   const last=action+'；'+age+'岁的她完成了学业。'
   return closingEventIssues({body:[intro,'两人上台。',action+'。','掌声响起。',last].join('\n'),
     events:[action+'。','掌声响起。',last]},who,[intro],seed)
 }
 assert.match(check()[0],/首段背景/)
 assert.deepEqual(check('阿青'),[])
 assert.deepEqual(check('宁宁和阿青'),[])
 assert.deepEqual(check('宁宁','8'),[])
 assert.deepEqual(check('宁宁','28',intro+'28岁的她完成了学业。'),[])
 assert.deepEqual(check('宁宁','28',intro,{characters:lock.characters}),[])
})

import {plannedCaptions,reviewedCaptions} from '../src/production/report.mjs'
test('预排仅作导演依据，不能冒充导出字幕，也不把事件提前当成字幕时窗',()=>{
 const cards=[{at:'closing',text:'全场起立。'}]
 const clips=[{id:'A',startSec:0,endSec:6},{id:'B',startSec:6,endSec:12}]
 const plan=plannedCaptions(cards,clips)
 assert.match(plan,/尚未导出.*\["B"\],10,12.*全场起立/u)
 assert.doesNotMatch(plan,/"A"/)
 assert.equal(plannedCaptions(cards,[{id:'A',startSec:0,endSec:1}]),'')
 assert.equal(reviewedCaptions(cards,{clips,markdown:plan,contextTrack:[plan]}).size,0)
})

test('先排完整字幕再向画面岗分发，历史背景不作为镜内指令且不挤占后续时窗',()=>{
 const cards=[{at:'opening',background:true,text:'多年前他离了家。'},{at:'opening',text:'今天他回来了。'}]
 const clips=[{id:'A',startSec:0,endSec:6}]
 const all=plannedCaptions(cards,clips,'04')
 assert.match(all,/多年前他离了家/)
 for(const role of ['10','11']){
   const note=plannedCaptions(cards,clips,role)
   assert.doesNotMatch(note,/多年前他离了家/)
   assert.match(note,/不从字幕有无/)
   assert.ok(all.includes(note.match(/\[\["A"\],\d+(?:\.\d+)?,\d+(?:\.\d+)?,"今天他回来了。"\]/u)[0]))
 }
 assert.equal(plannedCaptions(cards,clips,'01'),all)
})
