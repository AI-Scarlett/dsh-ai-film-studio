import test from 'node:test'
import assert from 'node:assert/strict'
import * as utterances from '../src/story-utterances.mjs'
import {reviewStage} from '../src/stage-review.mjs'

test('定义句中的术语不当发言，保留角色确实说出的同词',()=>{
 const text='在山中巡游者，谓之巡山人。言其巡山。'
 const check=t=>utterances.definitionErrors(text,t)
 assert.match(utterances.sourceChecks(text),/谓之.*称谓/u)
 assert.equal(check('在山中巡游的人被称作「巡山人」。').length,1)
 for(const t of ['被称作巡山人。','他问：「巡山人？」','他答：「巡山人」。','她说：「他被称作『巡山人』。」','被称作「其他人」。'])
   assert.deepEqual(check(t),[])
 for(const seed of ['他说：「在山中巡游者，谓之巡山人。言其巡山。」','行者谓之：「巡山人」。','行者，谓之曰：「巡山人」。'])
   assert.deepEqual(utterances.definitionErrors(seed,'被称作「巡山人」。'),[])
})

test('摘录和小传同时修正后提示现稿已匹配，保留尚未解决的事实意见',async()=>{
 const value='他递上茶盏。'
 const draft={body:'张伯进屋。他递上茶盏。',events:['张伯递上茶盏。'],character_bios:[{name:'张伯',evidence:'张伯递上茶盏。'}]}
 let n=0
 const result=await reviewStage({stage:'story_preview',selection:{provider:'test',model:'fixture'},draft,
   storyEvents:true,proseRecheck:true,repairLimit:4,verifyLastRepair:true,allowPatch:()=>true,validate:()=>[],
   bridge:{stageReview:true,completeJson:({prompt})=>{
     const input=JSON.parse(prompt)
     if(!n++)return {decision:'repair',issues:['events[0] 未逐字摘录，需核对是否漏掉进屋。','小传也有偏差。'],
       patches:[['events',0],['character_bios',0,'evidence']].map(path=>({path,value,basis:'source'}))}
     assert.equal(input.draft.events[0],value)
     assert.match(input.feedback.join(),/漏掉进屋/u)
     assert.match(input.feedback.join(),/events.*已逐字匹配.*下标 0.*不代表.*完整/u)
     return {decision:'pass',issues:[],patches:[]}
   }}})
 assert.equal(result.report.changes.length,1)
 assert.equal(n,2)
})

test('剧本价值末轮只补交超长的逐字引文，拒绝改动结论、错引和跨行',async()=>{
 const quote='车队沿着刚刚恢复通行的半幅道路缓慢前行，路边还堆着刚刚清理出的碎石。'
 const reason='删去会失去道路刚恢复通行的证据，无法衔接后文。'
 const run=async replacement=>{
  let n=0
  const out=await reviewStage({stage:'script_value',draft:{events:[]},selection:{model:'test'},source:{},
    verifyLastRepair:true,reviewTargets:()=>[{id:'S1',label:'第1场',source:quote}],
    bridge:{stageReview:true,completeJson:req=>{
      if(++n<3)return {decision:'pass',issues:[],patches:[],checks:[]}
      if(n===3)return {decision:'pass',issues:[],patches:[],checks:[['S1',quote,reason]]}
      assert.deepEqual(JSON.parse(req.prompt),{targets:[{id:'S1',quote,reason}]})
      return replacement
    }}})
  assert.equal(n,4)
  assert.equal(out.report.checks[0].result,reason)
 }
 await run({quotes:[['S1','恢复通行的半幅道路']]})
 for(const row of [{quotes:[['S1','恢复通行的半幅道路']],reason:'换结论'},{quotes:[['S1','已完全通车']]},{quotes:[['S1','道路\n缓慢']]}])
   await assert.rejects(run(row),{code:'STAGE_REVIEW_BLOCKED'})
})

test('同场连说不能把同一次举杯重演，保留重复依据、连续持杯和换场',async()=>{
 const {repeatedGesture}=await import('../src/production/story-first.mjs')
 const make=(text,quote)=>({scene:'L1',speaker:'阿青',action:text,quote})
 const a=make('阿青举起酒杯，朝父亲敬酒。','阿青举起酒杯说：「第一句。」')
 const b=make('阿青举酒杯，朝父亲敬酒。','「第二句。」')
 assert.ok(repeatedGesture(a,b))
 for(const delta of [{scene:'L2'},{speaker:'乙'},{quote:'阿青再举杯说：「第二句。」'},{action:'阿青仍举着酒杯。'},{action:'阿青放下酒杯。'}])
   assert.ok(!repeatedGesture(a,{...b,...delta}))
})

test('审稿只读核对原编剧表，区分空名单与无字段，不派多条本岗工单',async()=>{
 const {reviewCrewBatch}=await import('../src/crew/semantic-review.mjs')
 const {ROLES}=await import('../src/crew/roles.mjs')
 const {reviewPass}=await import('./fixtures/review.mjs')
 const script={scene_blocks:[{scene_block_id:'SB1',visible_ids:[],voice_only_ids:[],characters:['C001'],action_and_dialogue:[{content:'阿青推门进屋。'}]},{scene_block_id:'SB2',characters:['C001'],action_and_dialogue:[{content:'阿青穿过院子。'}]}]}
 let count=0
 await reviewCrewBatch({role:ROLES.find(r=>r.id==='02'),selection:{model:'test'},autoDraft:true,script,
   draft:{issues:[{problem:'visible_ids 尚未登记。',location:'SB1',original_content:'阿青推门进屋。'}]},
   bridge:{stageReview:true,completeJson:req=>{
     count++
     assert.match(req.system,/本岗.*多条.*repair/u)
     assert.deepEqual(JSON.parse(req.prompt).source.reviewed_rosters,[['SB1',['C001'],[],[]],['SB2',['C001'],null,null]])
     return reviewPass(req)
   }}})
 assert.equal(count,1)
})

test('同一道具的整体与部分须分开核对，保留复核否决与原状态',async()=>{
 const {resolveTransitions}=await import('../src/story-transitions.mjs')
 const pair=['老张吃着西瓜。','小王留下白色部分。']
 const bible={world_and_assets:{core_props:[{prop_id:'P1',name:'西瓜及白色部分'}]},visual_events:pair.map((quote,i)=>({
   event_id:'V'+(i+1),source_quote:quote,description:quote,preconditions:{P1:i?'老张吃着西瓜，白色部分由谁控制原文未交代。':'原文未载'},end_state:{P1:i?'白色部分留下了。':'老张吃着西瓜，原文未交代白色部分是否已分离。'}}))}
 const saved=structuredClone(bible),errors=[{message:'核对',transition:{key:'P1',from:0,to:1}}]
 let n=0
 const result=await resolveTransitions({request:{},prose:{body:pair.join('')},bible,errors,report(){},round:1,repairLimit:1,
   bridge:{async completeJson(r){
     assert.match(r.system,/整体.*部分.*不能推定.*交接/u)
     assert.deepEqual(JSON.parse(r.prompt).partIds,['T1'])
     return {rows:[{id:'T1',quote:pair[1],reason:'有必要交接冲突仍须拒绝',...(++n===1?{kind:'equivalent'}:{status:'FAIL'})}]}
   }}})
 assert.equal(n,2)
 assert.deepEqual(result,[])
 assert.equal(errors.length,1)
 assert.deepEqual(bible,saved)
})

test('静态关系保留在正文，不单列镜头，真实发言与相邻动作不误报',()=>{
 const names=[{name:'刘伯'},{name:'小田'}]
 const check=text=>utterances.staticRelationshipEvents({body:text,events:[text],character_bios:names})
 for(const text of ['刘伯素来赏识器重他。','刘伯一向信任小田。'])
   assert.match(check(text)[0],/events\[0\].*关系背景.*保留.*正文/u)
 for(const text of ['刘伯见到小田，素来赏识他。','刘伯素来信任他，递给他钥匙。','他一向信任小田。','刘伯此时信任小田。','刘伯说：「刘伯素来信任小田。」'])
   assert.deepEqual(check(text),[])
 assert.deepEqual(utterances.staticRelationshipEvents({body:'小田说：「刘伯一向信任小田。」',events:['刘伯一向信任小田。'],character_bios:names}),[])
})
