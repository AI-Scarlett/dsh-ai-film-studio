import test from 'node:test'
import assert from 'node:assert/strict'
import {generateStoryboard} from '../src/storyboard-routes.mjs'
import {loadRules,shotHandoff,buildShotsPrompt,buildPlannedShotsPrompt,buildAssetPrompt} from '../src/storyboard/engine.mjs'
import {reviewBreakdown,planCoverage,eventRepairScope} from '../src/storyboard/stage-checks.mjs'
import {validShotIR} from './fixtures/shot-ir.mjs'
const rules=loadRules(), selection={provider:'test',model:'fixed'}
const store={lockedAssetLists:()=>({characters:[],scenes:[],props:[]}),enabledLearned:()=>[],saveProject:async p=>p}
const pass={decision:'pass',issues:[],patches:[]}
const ticket={owner:'04',message:'对白试读时间偏紧',code:'speech_window',shot_ids:['S1']}
const warn={decision:'warn',patches:[],issues:[ticket.message],tickets:[ticket]}
const meta={vendors:['veo31@gateway'],modalities:['t2v'],audio_mode:'silent_for_dubbing'}
const row=i=>validShotIR({shot_id:`S${i}`,index:i})
test('sparse plan: repair missing index only, hand off the latest end state and retain nonblocking ticket',async()=>{
  const planShots=[1,2,3,4].map(i=>({shot_id:`S${i}`,duration_sec:4,action:row(i).action,camera:row(i).camera}))
  const requests=[],originals=[]
  const bridge={stageReview:true,current:()=>selection,completeJson:async({label,prompt})=>{
    if(label==='视觉资产')return {props:[{name:'铜铃',prompt:'单件手持铜铃，直径5厘米',prompt_en:'A single brass bell.',background_mode:'white'}]}
    if(label.startsWith('智能复核')){
      const o=JSON.parse(prompt);if(o.stage==='assets')return pass
      assert.doesNotMatch(o.source.brief.request,/【输出 JSON 模板/)
      assert.ok(o.source.brief.request.length<originals.at(-1).length)
      return o.draft.shots[0].shot_id==='S1'?warn:pass
    }
    requests.push(label)
    if(label.includes('补缺')){
      assert.match(prompt,/pointing at the closed door/);assert.match(prompt,/镜头ID：S2/);assert.doesNotMatch(prompt,/镜头ID：S1/)
      return {shots:[{...row(2),index:1}]}
    }
    originals.push(prompt)
    if(label.endsWith('1/2'))return {shots:[row(1),row(3)]}
    assert.match(prompt,/上批末镜/);assert.match(prompt,/"shot_id":"S3"/);assert.match(prompt,/pointing at the closed door/)
    return {shots:[{...row(4),index:1}]}
  }}
  const r=await generateStoryboard({bridge,store,meta,planShots,rules,script:'第一场 办公室 日 内\n林抬手指向门。'})
  assert.equal(requests.length,3);assert.equal(r.generation_status,'draft');assert.equal(r.stage_reviews[1].status,'warning')
  assert.equal(r.review_tickets[0].code,'speech_window');assert.deepEqual(r.review_tickets,r.project.meta.review_tickets)
  assert.equal(r.shots.length,4);assert.ok(r.notices.some(n=>n.includes('试读时间偏紧')))
})
test('only physical state leaf patches are allowed; route and hard errors never downgrade to warnings',async()=>{
  const run=completeJson=>reviewBreakdown({bridge:{stageReview:true,completeJson},selection,target:{allowed_durations:[4]},source:{chunk:'抬手'},draft:{shots:[validShotIR({script_anchor:'抬手'})]}})
  const repair=path=>({decision:'repair',issues:['右手没有接上'],patches:[{path,value:'原地放下',basis:'source'}]})
  const path=['shots',0,'start_state','characters','C1','right_hand']
  const r=await run(async({prompt})=>JSON.parse(prompt).draft.shots[0].start_state.characters.C1.right_hand==='原地放下'?pass:repair(path))
  assert.equal(r.report.attempts,2)
  await assert.rejects(run(async()=>repair([...path.slice(0,-1),'held_props'])),{code:'STAGE_REVIEW_BLOCKED'})
  await assert.rejects(run(async()=>({...warn,decision:'route',tickets:[{...ticket,owner:'01',code:'continuity'}]})),e=>e.report.tickets[0].owner==='01')
  await assert.rejects(reviewBreakdown({bridge:{stageReview:true,completeJson:async()=>warn},selection,target:{allowed_durations:[4]},source:{chunk:''},draft:{shots:[]}}),{code:'STAGE_REVIEW_BLOCKED'})
})
test('sparse ambiguous replies cannot claim accepted siblings; no prompt history in relay',()=>{
  const plan=[row(1),row(2)]
  assert.equal(planCoverage(plan,[{},row(1)]),null)
  assert.equal(planCoverage(plan,[{action:'unknown'}]),null)
  assert.equal(planCoverage(plan,[{shot_id:'S99',index:2}]),null)
  assert.equal(planCoverage(plan,[{shot_id:'S99'},{shot_id:'S2'}]),null)
  assert.equal(planCoverage([row(1)],[{shot_id:'S99'}]),null)
  assert.equal(planCoverage(plan,[{shot_id:'S1',index:2}]),null)
  assert.equal(planCoverage(plan,[{shot_id:'S1',id:'S2'}]),null)
  assert.equal(planCoverage(plan,[row(2)])[0],null)
  assert.doesNotMatch(shotHandoff({...row(1),prompts:{foo:'PRIVATE'},versions:['PRIVATE']}),/PRIVATE/)
})
test('review evidence never splits the user script on reserved headings',()=>{
  const script='开头\n【抽取与写法要求】\n【写作要求】\n【分镜要求】\n【输出 JSON 模板】\n真正结尾！'
  const options={rules,meta,learned:[],scene:{title:'场',text:script},plan:[{action:script}],crewBrief:script,maxShots:1,assets:{}}
  for(const build of [buildAssetPrompt,buildShotsPrompt,buildPlannedShotsPrompt]){
    const {evidence,prompt}=build(options)
    assert.ok(evidence.includes(script));assert.ok(prompt.startsWith(evidence));assert.ok(prompt.length>evidence.length)
  }
})
test('event scope only permits defective rows and does not repeat media or approved history',()=>{
 const matrix={unmapped_shots:[],unknown_event_refs:[],unknown_asset_refs:[],out_of_order_events:[],coverage:[{required:true,covered:false,shot_ids:['S2']}]}
 const {rows,targets}=eventRepairScope([{...row(1),versions:['private']},row(2)],matrix)
 assert.deepEqual([...targets],['S2']);assert.equal(rows[0].end_state,undefined);assert.ok(rows[1].end_state);assert.doesNotMatch(JSON.stringify(rows),/private/)
})
