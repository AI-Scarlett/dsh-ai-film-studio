import test from 'node:test'
import assert from 'node:assert/strict'
import {plainCast} from '../src/production/plain-cast.mjs'
import {parseSource} from '../src/production/source.mjs'
import {planProduction} from '../src/production/plan.mjs'
import {continuityBindings} from '../src/production/continuity-bindings.mjs'
import {jointRead} from '../src/production/joint-reader.mjs'
import {draftProject,spokenDraft,createRunStore,runAutomatic} from '../src/production/automatic.mjs'
import {writerFacts,writerIssues} from '../src/crew/writer-contract.mjs'
import {parsePack,auditDelivery} from '../src/production/audit.mjs'
import {screenplayText} from '../src/production/draft-delivery.mjs'
import {normalizeAssets,splitScenes,loadRules} from '../src/storyboard/engine.mjs'
import {generateStoryboard} from '../src/storyboard-routes.mjs'

const text=[
  '### 剧本名：《站台》',
  '- **预计总时长**：约 1 分 10 秒 – 1 分 30 秒（3 场）',
  '### 一、 核心角色设定',
  '1. **小玉（女孩，9岁）**',
  '- **外表**：穿着蓝衣，手拿**木柄纸伞**。',
  '### 二、 场景与核心道具锚点',
  '- **核心道具**：',
  '- **2 张旧车票**。',
  '#### 第一场：出发',
  '场景：内景｜候车室',
  '时长：约 20 秒',
  '1. **[中景]** 小玉手握两张旧车票，撑起纸伞。',
  '- **小玉**：“到了吗？”',
  '#### 第二场：相见',
  '场景：外景｜北站台湿滑石材地',
  '时长：约 25 秒',
  '1. [近景] 阿琴拉过小玉，擦干女儿的眼泪。',
  '阿琴：“小玉别哭，妈妈在这里。”',
  '#### 第三场：离开',
  '场景：外景｜北站台',
  '时长：约 35 秒',
  '1. [中景] 舅舅牵住小玉的手。',
  '舅舅：“小子/丫头，慢慢走。”',
  '2. [远景] 小玉回头，母女俩在雨中紧紧相拥。舅舅微笑。',
  '片尾居中字卡：',
  '> **等一场雨停。**',
].join('\n')
const options={vendor:'minimax-h3@api',modality:'ref_video'}
const selection={provider:'fixture',model:'test'}
const prepare=()=>planProduction({text,options})
function fixture(plan){
  const clip=plan.clips.at(-1)
  const frame=plan.source.events.find(e=>e.line===clip.actionLine)
  const reading={ok:true,shots:[{line:frame.line,visible:['小玉','阿琴','舅舅'],depicted:[],voiceOnly:[]}]}
  const block={scene_block_id:'B',event_ids:[frame.id],visible_ids:['C001','C002','C003'],
    action_and_dialogue:[{type:'action',content:'阿琴伸出手，把女儿搂进怀里。'}]}
  const script={scene_blocks:[block]}
  return {reading,script,clip,block,frame,run:edits=>continuityBindings(plan,reading,script,edits)}
}

test('numbered screenplay keeps separate scene clocks, locations, assets and event provenance',async()=>{
  const plan=await prepare(),s=plan.source
  assert.equal(s.title,'站台')
  assert.deepEqual(s.durationRangeSec,[70,90])
  assert.equal(s.targetSec,80)
  assert.deepEqual(s.scenes.map(r=>r.name),['候车室','北站台'])
  assert.deepEqual(s.scriptScenes.map(r=>r.locationId),['L001','L002','L002'])
  assert.equal(s.characters[0].profileLine,4)
  assert.deepEqual(s.props.map(p=>p.name),['木柄纸伞','旧车票'])
  assert.equal(s.props[1].quantity,2)
  assert.match(plan.assets.find(a=>a.id==='P002').prompt,/每格均为同一组2张旧车票/u)
  assert.equal(plan.master.length,4)
  assert.deepEqual(plan.clips[0].eventIds,['E001','E002','E003'])
  assert.equal(plan.clips[0].camera,'中景')
  assert.ok(plan.clips[0].bindings.some(b=>b.id==='P001'))
  assert.ok(plan.clips.every(c=>c.bindings.some(b=>b.kind==='scene')))
  const project=draftProject(plan,{text,options})
  assert.equal(writerFacts(project).beats[2].scene,'L001')
  assert.ok(project.analysis_reports[0].beats.every(b=>b.shot_ids.length))
  assert.deepEqual(splitScenes(text).map(s=>s.title),['第一场：出发','第二场：相见','第三场：离开'])
  assert.equal(splitScenes(text).map(r=>r.text).join('\n'),text)
  assert.equal(parseSource(text.replace('外景｜北站台\n','内景｜北站台\n')).scenes.length,3)
  const locked=await planProduction({text,options:{...options,locks:{shotCount:true}}})
  assert.ok(locked.master.length>plan.master.length)
})

test('a three-person composition needs a verified family on both sides and a writer placement',()=>{
  const actors=['小玉','阿琴','舅舅'].map((name,id)=>({id:'A'+id,name}))
  const action={type:'action',content:'[三角构图] 舅舅在母女身旁蹲下，拉住小玉。'}
  const opts={actors,cast:new Map(actors.map(r=>[r.id,[r.name]])),read:{visible:actors.map(r=>r.name)},
    event:{id:'E2',line:2,text:'舅舅拉住小玉。'},clip:{action:'舅舅拉住小玉',sceneLine:1,camera:'三角构图'},
    previous:{sceneLine:1,actionLine:1,bindings:actors.slice(0,2),eventIds:['E1']},
    next:{sceneLine:1,eventIds:['E3'],family:{id:'A1',line:1,child:'小玉'}},
    script:{scene_blocks:[{event_ids:['E1','E2','E3'],visible_ids:['A0','A1','A2'],action_and_dialogue:[action]}]},
    bound:new Set(['A0','A2']),hidden:new Set()}
  assert.deepEqual(plainCast(opts).map(r=>r.id),['A1'])
  for(const diff of [{next:undefined},{previous:undefined},{hidden:new Set(['A1'])},{read:{visible:['小玉','舅舅']}}]){
    assert.deepEqual(plainCast({...opts,...diff}),[])
  }
  action.content='[三角构图] 舅舅蹲下，拉住小玉。'
  assert.deepEqual(plainCast(opts),[])
})

test('a confirmed mother can be named with a posture in the matching protective action',async()=>{
  const original=text.replace('小玉回头，母女俩在雨中紧紧相拥。','小玉跑来，拦在妈妈面前。')
  const f=fixture(await planProduction({text:original,options}))
  const resolve=content=>{
    f.block.action_and_dialogue[0].content=content
    return f.run().get(f.clip.id)?.map(x=>x.id)??[]
  }
  assert.deepEqual(resolve('小玉跑来，张开双臂拦在半跪的阿琴面前。'),['C002'])
  for(const content of ['小玉跑来，拦在舅舅面前。','小玉并未拦在阿琴面前。','舅舅拦在阿琴面前。','小玉说“拦在阿琴面前”。']){
    assert.deepEqual(resolve(content),[])
  }
  f.reading.shots[0].visible=['小玉','舅舅']
  assert.deepEqual(resolve('小玉挡在阿琴身前。'),[])
})

test('plain-script rebinding requires one original line, one clip and a verified writer action',async()=>{
  const plan=await prepare(),{reading,clip,run}=fixture(plan)
  assert.ok(plan.issues.some(i=>i.code==='cast_binding'))
  const continuity=run()
  assert.deepEqual(continuity.get(clip.id).map(x=>x.id),['C002'])
  const fixed=await planProduction({text,options},{continuity})
  assert.deepEqual(fixed.issues.filter(i=>i.severity==='error'),[])
  const last=fixed.clips.at(-1)
  assert.deepEqual(new Set(last.bindings.find(b=>b.kind==='layout').componentIds),new Set(['C001','C002','C003']))
  const project=draftProject(fixed,{text,options,reading:{result:reading}})
  assert.equal(project.shots.at(-1).reading_evidence.line,24)
  assert.ok(project.shots.at(-1).character_ids.includes('C002'))
  assert.equal(last.family.line,17)
  assert.equal(plan.clips.at(-1).bindings.some(b=>b.id==='C002'),false)
  for(const change of [
    f=>f.reading.ok=false,
    f=>f.reading.shots.push(f.reading.shots[0]),
    f=>f.reading.shots[0].visible.push('阿琴'),
    f=>f.reading.shots[0].voiceOnly.push('阿琴'),
    f=>f.reading.shots[0].depicted.push('阿琴'),
    f=>f.clip.spatial.offscreenIds.push('C002'),
    f=>f.clip.spatial.lock={},
    f=>f.clip.camera='单人特写',
    f=>f.script.scene_blocks.push(f.block),
    f=>f.block.visible_ids=[],
    f=>f.block.action_and_dialogue[0].content='阿琴没有抱住女儿。',
    f=>f.block.action_and_dialogue[0].content='阿琴望向窗外。',
    f=>f.block.scene_id='L001',
  ]){
    const f=fixture(structuredClone(plan));change(f)
    assert.equal(f.run().size,0,String(change))
  }
  assert.equal(run({[clip.id]:{}}).size,0)
  plan.clips.push({...clip,id:'second-take'})
  assert.equal(run().size,0)
})

test('joint reader requests the missing interaction line before dispatching the director',async()=>{
  const source=parseSource(text)
  const turns=source.dialogues.map(({line,speaker,text,mode})=>({line,speaker,text,mode}))
  const calls=[]
  const result=await jointRead({text,source,selection,bridge:{completeJson:async r=>{
    calls.push(JSON.parse(r.prompt))
    return calls.length===1?{turns,shots:[],cast:['小玉','阿琴','舅舅'],evidence:[12]}:
      {shots:[{line:24,visible:['小玉','阿琴','舅舅']}]}
  }}})
  assert.equal(result.ok,true)
  assert.equal(calls.length,2)
  assert.deepEqual(calls[1].targets,[24])
  assert.ok(calls[1].lines.some(([n])=>n===17))
  const issues=writerIssues({writer_source:source},{scene_blocks:[{event_ids:source.events.map(e=>e.id)}]})
  assert.ok(issues.some(s=>s.includes('visible_ids')))
})

test('spoken alternatives require an explicit listener and leave ordinary slash text intact',async()=>{
  const r=spokenDraft(text,options)
  assert.equal(r.choices.length,1)
  assert.equal(r.choices[0].spoken,'丫头，慢慢走。')
  assert.equal(r.choices[0].original,'小子/丫头，慢慢走。')
  assert.equal(parseSource(text).dialogues.at(-1).text,r.choices[0].original)
  const ambiguous=text.replace('舅舅牵住小玉','舅舅看着阿琴，牵住小玉')
  assert.equal(spokenDraft(ambiguous,options).choices.length,0)
  assert.ok((await planProduction({text:ambiguous,options})).issues.some(i=>i.code==='address_unresolved' && i.severity==='error'))
  const slash='小玉：“走 A/B 通道，每米/秒。”'
  assert.equal(spokenDraft(slash,options).text,slash)
})

test('text-only prompts keep both performers, with a single editorial card and no spoken or rendered card',async()=>{
  const plan=await planProduction({text,options:{...options,modality:'t2v'}})
  assert.match(plan.clips.at(-1).prompt,/^subject_definitions: .*阿琴/mu)
  assert.ok(plan.clips.every(c=>!/等一场雨停|小子\/丫头|片尾居中字卡/u.test(c.prompt)))
  assert.equal(plan.markdown.match(/等一场雨停。/gu).length,1)
  assert.equal(plan.coverage.events.covered,plan.source.events.length)
  assert.equal(auditDelivery(plan.source,parsePack(plan.markdown),options).coverage.dialogues.percent,100)
  const clip=plan.clips.at(-1)
  clip.prompt=clip.prompt.replace(/^detailed_description: .*$/mu,'detailed_description: 阿琴。')+'\n等一场雨停。'
  const issues=auditDelivery(plan.source,plan.clips,plan.options).issues.map(i=>i.code)
  assert.ok(issues.includes('post_text_leak') && issues.includes('action_missing'))
})

test('strict duration fails before any paid call and reports scene and speaking floors',async()=>{
  const store=createRunStore(':memory:')
  let calls=0
  try{
    const r=await runAutomatic({text,selection,options:{...options,targetSec:2,lockedDuration:true}},
      {store,bridge:{completeJson:async()=>{calls++}}})
    assert.equal(calls,0)
    assert.equal(r.status,'blocked')
    assert.ok(r.timing.speechBudget>2)
    assert.equal(r.timing.sceneBudgets.length,3)
    assert.ok(r.issues.some(i=>i.code==='speech_budget'))
  }finally{store.close()}
})

test('automatic flow reconciles the ledger before 04, or names 00 when there is no writable proof',async()=>{
  const script='第一场：重聚\n场景：外景｜楼梯\n1. [中景] 阿青拉过小禾，拍了拍儿子的肩膀。\n阿青：“小禾，妈妈来了。”\n2. [远景] 小禾转身，母子相拥。\n小禾：“好。”'
  const acts=parseSource(script)
  const turns=acts.dialogues.map(({line,speaker,text,mode})=>({line,speaker,text,mode}))
  for(const agrees of [true,false]){
    const calls=[],store=createRunStore(':memory:')
    const bridge={completeJson:async ({role_id:id})=>{
      calls.push(id)
      if(id==='00')return {summary:'重聚',cast:['阿青','小禾'],evidence:[5],turns,shots:[{line:5,visible:['阿青','小禾']}]}
      if(id==='01')return {scene_blocks:[{scene_block_id:'E001',scene_name:'楼梯',scene_id:'L001',visible_ids:['C001','C002'],
        event_ids:acts.events.map(e=>e.id),action_and_dialogue:[{type:'action',content:'阿青拍了拍小禾的肩膀。'},
          {type:'dialogue',speaker:'阿青',line:'小禾，妈妈来了。'},
          {type:'action',content:agrees?'阿青一把抱住儿子。':'小禾转身。'},
          {type:'dialogue',speaker:'小禾',line:'好。'}]}]}
      if(id==='02')return {overall_score:96,issues:[]}
      throw new Error('unexpected role '+id)
    }}
    try{
      const r=await runAutomatic({text:script,selection,options:{...options,approvalMode:'checkpoints'}},{store,bridge})
      const state=store.read(r.runId)
      assert.deepEqual(calls,['00','01','02'])
      if(agrees){
        assert.equal(r.status,'paused',r.error)
        assert.equal(state.preflight.continuityBindings[0].evidence[0].id,'C001')
        assert.ok(state.preflight.shots.at(-1).bindings.some(b=>b.id==='C001'))
        assert.ok(!state.issues.some(i=>i.code==='cast_binding'))
      }else{
        assert.equal(r.status,'blocked')
        assert.ok(state.issues.some(i=>i.code==='cast_binding' && i.responsible_agent==='00'))
      }
    }finally{store.close()}
  }
})

test('the plugin can reimport its screenplay without turning cues or appendix into actors',()=>{
  const body=screenplayText({runId:'fixture',options:{title:'归途'},outputs:{'01':{version:1,data:{
    logline:'室内：一盏灯。',scene_blocks:[{scene_block_id:'E010',scene_name:'第一场：厅内',sfx_cue:'脚步声',
      action_and_dialogue:[{type:'action',content:'衔接提案：她向窗外望去。'},{type:'dialogue',speaker:'阿华',emotion_cue:'小声',line:'来了。'},
        {type:'action',content:'画内文字：归途。'}]}],offscreen_moves:[{evidence:'他离开。'}]}}}})
  const s=parseSource(body)
  assert.equal(s.title,'归途')
  assert.deepEqual(s.characters.map(a=>a.name),['阿华'])
  assert.deepEqual(s.dialogues.map(d=>d.text),['来了。'])
  assert.equal(s.postTasks[0].text,'归途。')
})

test('only documented background groups may omit age, with all other checks intact',()=>{
  const character={name:'围观路人群',prompt:'多人背景群像，白底，发型和衣服跨视图一致，年龄未指定。',
    prompt_en:'Group of onlookers, dark hair and wool coats, neutral pose, same outfit across views.',
    anchors:['黑发','灰衣','棉布']}
  const norm=(overrides={},known=[])=>normalizeAssets({characters:[{...character,...overrides}]},{},{known:{characters:known}}).characters[0]
  assert.equal(norm().age_status,'unspecified_group')
  assert.deepEqual(norm().prompt_quality.issues,[])
  for(const name of ['路人','路人甲','张先生','阿梅'])assert.ok(norm({name}).prompt_quality.issues.includes('人物缺年龄感'))
  assert.ok(norm({prompt:'单人，白底，短发，灰衣。'}).prompt_quality.issues.includes('人物缺年龄感'))
  assert.ok(norm({},[{name:character.name,description:'一群中年人'}]).prompt_quality.issues.includes('人物缺年龄感'))
  assert.ok(!norm({anchors:['黑发']}).prompt_quality.valid)
  assert.ok(!norm({prompt_en:'Group of onlookers.'}).prompt_quality.valid)
})

test('multi-scene standalone generation indexes names then restricts every generation and review batch',async()=>{
  const roster={characters:[],scenes:[],props:Array.from({length:7},(_,i)=>({name:'木牌'+i}))}
  const batches=[],reviews=[]
  const bridge={stageReview:true,current:()=>selection,completeJson:async req=>{
    if(req.label.endsWith('清单'))return roster
    if(req.label.startsWith('智能复核')){
      const {draft,errors}=JSON.parse(req.prompt)
      assert.deepEqual(errors,[])
      reviews.push(draft.props.map(a=>a.name))
      return {decision:'pass',issues:[],patches:[]}
    }
    const names=roster.props.filter(p=>req.prompt.includes('prop｜'+p.name+'｜'))
    batches.push(names.map(p=>p.name))
    return {props:[...names,{name:'越界条目'}].map(p=>({...p,background_mode:'white',prompt:'单件木质牌，手掌大小。',prompt_en:'A single small wooden plaque.'}))}
  }}
  const store={lockedAssetLists:()=>({characters:[],scenes:[],props:[]}),enabledLearned:()=>[]}
  const result=await generateStoryboard({bridge,store,rules:loadRules(),script:text+'\n'+'雨落。'.repeat(420),meta:{assets_only:true}})
  assert.deepEqual(batches.map(a=>a.length),[6,1])
  assert.deepEqual(reviews,batches)
  assert.deepEqual(result.assets.props.map(p=>p.name),roster.props.map(p=>p.name))
})
