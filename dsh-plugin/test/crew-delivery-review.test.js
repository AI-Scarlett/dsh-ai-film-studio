import assert from 'node:assert/strict'
import test from 'node:test'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {ROLES} from '../src/crew/roles.mjs'
import {repairTargets} from '../src/crew/first-pass.mjs'
import {coverageIssues} from '../src/crew/workflow.mjs'

const shot_id='CLIP_001',batch=[{shot_id}]
const pass={decision:'pass',issues:[],patches:[]}
const video={shots:[{shot_id,camera_intent:'固定双人中景',performance_intent:'手指仍轻颤',
  action_sequence:{起势:'手指扶住杯子',物理过程:'将杯子推向客人',落点:'保持手指微颤'}}]}
const prompt='店主推给客人一只白瓷杯，松手后手指仍微颤。'
const issue={severity:'B',location:shot_id,problem:'交接提前到本镜',responsible_agent:'06',
  evidence:prompt,suggestion:'本镜只推杯，下一镜才松手'}
const review={reviews:[{shot_id,verdict:'REVISION_REQUIRED',issues:[issue],rework_tasks:[],
  context_compared:[shot_id],prompt_quote:prompt,visual_check:'店主完成了松手动作',
  audio_check:'没有对白或额外声源',combined_check:'交接提前影响下一镜动作'}]}
async function check(id,draft,answer=pass,opts={}){
  const requests=[]
  const out=await reviewCrewBatch({role:ROLES.find(r=>r.id===id),batch,draft,
    selection:{provider:'fixture',model:'offline'},autoDraft:true,checkShot:()=>[],
    finalTexts:new Map([[shot_id,prompt]]),bridge:{stageReview:true,completeJson:async req=>{
      requests.push(req.system)
      return answer
    }},...opts})
  return {...out,system:requests[0]}
}

test('11 编译前复核不要求短意图复抄摄影参数和声轨，越权或真实冲突仍须拦截',async()=>{
  const {draft,system}=await check('11',video)
  assert.deepEqual(draft,video)
  assert.match(system,/编译前.*camera_intent.*performance_intent.*短意图.*编译器.*05摄影参数.*音频路由/)
  assert.match(system,/持续状态和收势.*实际与摄影、表演或声源冲突/)
  assert.doesNotMatch((await check('11',video,pass,{autoDraft:false})).system,/编译前的动作草稿/)
  const message='摄影表遗漏了主光方向'
  const ticket={owner:'05',code:'camera',message,shot_ids:[shot_id]}
  await assert.rejects(check('11',video,{decision:'route',issues:[message],patches:[],tickets:[ticket]},
    {ticketScope:{ids:[shot_id],owners:['05']}}),e=>e.code==='STAGE_REVIEW_BLOCKED' &&
      e.report.tickets[0]?.owner==='05' && e.report.tickets[0]?.severity==='error')
})

test('12 已列明的退回问题即使没有重复工单也会派单，保留原有退回与证据检查',async()=>{
  const {draft,system}=await check('12',review)
  assert.match(system,/issues 和 rework_tasks.*A\/B 项无需重复.*保留退回结论/)
  assert.match(system,/staging.timeline.*acting_evidence.*真实|staging.timeline.*acting_evidence.*矛盾仍须退回/)
  assert.deepEqual(draft,review)
  assert.deepEqual(coverageIssues('12',draft,batch),[shot_id+' 终审未通过'])
  const preview={clips:[{id:shot_id,prompt,reviewState:'rework'}]}
  const fixes=repairTargets(draft,preview)
  assert.deepEqual([...fixes.tasks.get('06')],[[shot_id,issue.suggestion]])
  preview.clips[0].prompt='已变化的投喂正文'
  const stale=repairTargets(draft,preview)
  assert.equal(stale.tasks.has('06'),false)
  assert.equal(stale.rejected.length,1)
  const unassigned=structuredClone(draft)
  delete unassigned.reviews[0].issues[0].responsible_agent
  assert.match(coverageIssues('12',unassigned,batch).join(),/唯一责任岗/)
  const approved={reviews:[{...draft.reviews[0],verdict:'APPROVED',issues:[]}]}
  assert.doesNotMatch((await check('12',approved)).system,/issues 和 rework_tasks/)
})

const listener={shot_id,character_id:'C1',start_pose:'望着对方',end_pose:'安静听着',
  micro_timeline:[{time:'1–3',action:'等对方说完，保持原姿态。'}],listening_response:'安静听着'}
const acting={shot_performances:[listener]}
const cut={shot_id,action:'阿青在听',reaction:'目光停在对方身上',edit_cue:'留出收势，再切至阿青摇头回应。'}
const scope={batch:[cut],cast:[{id:'C1',name:'阿青'},{id:'C2',name:'李伯'}]}
test('06 复核不把人物小传中的切后动作补入当镜，错误补丁整批拒收',async()=>{
  const inputs=[]
  const out=await check('06',acting,pass,{...scope,bridge:{stageReview:true,completeJson:async req=>{
    inputs.push(JSON.parse(req.prompt))
    if(inputs.length>1)return pass
    return {decision:'repair',issues:['角色 arc 提到摇头'],patches:[
      {path:['shot_performances',0,'micro_timeline',0,'action'],value:'听完后轻轻摇了摇头并微笑',basis:'source'},
      {path:['shot_performances',0,'listening_response'],value:'听完后微笑',basis:'source'}]}
  }}})
  assert.equal(inputs.length,2)
  assert.match(inputs[1].feedback.join(),/CLIP_001 C1 的摇头.*安排在切后/)
  assert.deepEqual(out.draft,acting)
  assert.deepEqual(out.report.changes,[])
  assert.match((await check('06',acting,pass,scope)).system,/edit_cue.*切后.*psychology.arc.*不能决定具体镜次/)
})

test('06 已提前演出的动作不得直接放行，人物、镜号、否定句及下镜提示不混用',async()=>{
  const early={...listener,end_pose:'点点头后看向对方'}
  const scene={...scope,batch:[{...cut,edit_cue:'保持原位。下一镜才阿青点头。'}]}
  await assert.rejects(check('06',{shot_performances:[early]},pass,scene),
    e=>e.code==='STAGE_REVIEW_BLOCKED' && e.message.includes('点头'))
  for(const note of ['不提前点头','点头留给下一镜','切后点头','点头前保持静止','听李伯点头示意']){
    const valid={shot_performances:[{...listener,listening_response:note},{...early,character_id:'C2'}]}
    assert.deepEqual((await check('06',valid,pass,scene)).draft,valid)
  }
  const next={...early,shot_id:'CLIP_002'}
  const both={shot_performances:[listener,next]}
  assert.deepEqual((await check('06',both,pass,{...scene,batch:[...scene.batch,next]})).draft,both)
})

test('06 未明确指定切后动作、同名歧义、前镜切入、当镜已有相同动作时不改变请求',async()=>{
  for(const change of [
    {batch:[{...cut,edit_cue:'从上镜切至阿青摇头回应'}]},
    {batch:[{...cut,edit_cue:'不要再切至阿青摇头'}]},
    {batch:[{...cut,edit_cue:'再切至李伯摇头'}]},
    {batch:[{...cut,action:'阿青摇摇头'}]},
    {batch:[{...cut,staging:{timeline:[{cue:'摇头'}],windowSec:8,limit:2}}]},
    {cast:[...scope.cast,{id:'C3',name:'阿青'}]},
    {autoDraft:false}
  ])assert.doesNotMatch((await check('06',acting,pass,{...scope,...change})).system,/psychology.arc/)
})

test('已按道具登记的穿戴物仍逐镜核对，无证据不推定已穿戴',async()=>{
 const draft={props:[{prop_id:'P',state_timeline:[{shot_id,holder:'C',position:'佩戴于脸部'}]}],costumes:[]}
 const text=(await check('09',draft)).system
 assert.match(text,/逐镜核实实际佩戴人.*不为同一物件重复创建服装.*归属错误/)
 draft.props[0].state_timeline[0].position='手中'
 assert.doesNotMatch((await check('09',draft)).system,/不为同一物件重复创建服装/)
})

test('来光与投影相反时只要求重新取证一次，复核坚持退回时仍保留工单',async()=>{
 const {shadowCountercheck}=await import('../src/crew/facing-light.mjs')
 const {reviewStage}=await import('../src/stage-review.mjs')
 const ds=[{shot_id,scene_id:'L',spatial_lock:{view:{eye:[0,-3],target:[0,0]}}}]
 const camera={shot_id,lighting:{key_light:'画外西南侧暖色主光，位于画面左侧'},shadow_detail:'阴影投向画面右侧'}
 const checkObjection=ts=>shadowCountercheck(ts,ds,new Map([[shot_id,camera]]))
 const message='主光在画面左侧，但阴影投向画面右侧，冲突'
 const t={owner:'05',code:'camera',message,shot_ids:[shot_id]}
 const route={decision:'route',issues:[message],patches:[],tickets:[t]}
 assert.match(checkObjection([t]),/可以相反/)
 assert.equal(checkObjection([t,t]),undefined)
 const study=async verdict=>{
   const prompts=[]
   const result=await reviewStage({stage:'crew_image_prompt',role_id:'10',selection:{provider:'test',model:'test'},checkObjection,
     source:'摄影表',draft:{image_tasks:[{shot_id}]},verifyLastRepair:true,ticketScope:{ids:[shot_id],owners:['05']},
     bridge:{stageReview:true,completeJson:async r=>{prompts.push(r.prompt);return prompts.length===1?route:verdict}}})
   assert.equal(prompts.length,2)
   assert.match(prompts[1],/请复算原异议/)
   return result.report
 }
 assert.equal((await study(pass)).status,'passed')
 await assert.rejects(study(route),e=>e.report?.tickets?.[0]?.owner==='05' && !!e.report.countercheck)
 camera.shadow_detail='阴影投向画面左侧'
 assert.equal(checkObjection([t]),undefined)
})

test('监制只听声音不引用书面标注，保留听觉局限和真实对白',async()=>{
 const {craftErrors}=await import('../src/craft.mjs')
 const check=audio_check=>craftErrors('12',{audio_check,visual_check:'两人站在舞台中央',combined_check:'现场掌声和两人的动作一致'})
 assert.match(check('传来掌声，正文标明台下观众起立')[0],/audio_check/)
 assert.match(check('字幕中写明8000人鼓掌')[0],/audio_check/)
 for(const t of ['只听到掌声，无法确认人数或是否起立','无法听出字幕标明的人数','对白说“剧本写明要离开”'])
   assert.deepEqual(check(t),[])
})

test('多人同镜按角色行下标修订末态，不要求重写时间轴',async()=>{
 const values={shot_performances:[listener,{...listener,character_id:'C2'}]}
 const inputs=[]
 const out=await check('06',values,pass,{...scope,bridge:{stageReview:true,completeJson:async req=>{
   inputs.push(req.system)
   return inputs.length>1?pass:{decision:'repair',issues:['第二人末态与起姿冲突'],patches:[
     {path:['shot_performances',1,'end_pose'],value:'站在原位，保持视线',basis:'creative'}]}
 }}})
 assert.match(inputs[0],/start_pose.*end_pose.*micro_timeline/)
 assert.equal(out.draft.shot_performances[1].end_pose,'站在原位，保持视线')
 assert.deepEqual(out.draft.shot_performances[0],listener)
 assert.deepEqual(out.draft.shot_performances[1].micro_timeline,listener.micro_timeline)
})

import {handContactBrief} from '../src/production/blocking-evidence.mjs'
test('双人接触按动作分岗复核，不将台词、否定、普通持物当成人际接触',async()=>{
  const cue=action=>[{shot_id,action}]
  for(const s of ['她说：“我来搀扶他。”','她没有回握','她握住自己的手机','他手持车票'])
    assert.equal(handContactBrief('06',cue(s)),'')
  assert.match(handContactBrief('04',cue('她搀扶着他走上台')),/match_in.*match_out/)
  assert.match(handContactBrief('06',cue('他用空手覆上她的手背')),/start_pose.*micro_timeline.*end_pose/)
  const opts={batch:cue('她用空着的手回握')}
  const {system}=await check('11',video,pass,opts)
  assert.match(system,/双人接触衔接.*仅本岗漏述.*调度冲突归04/)
  assert.doesNotMatch((await check('11',video,pass,{...opts,autoDraft:false})).system,/双人接触衔接/)
})

test('道具岗单项异议与同镜两列实值相反，原异议只复核一次，二次否决保留',async()=>{
 const {bindingCountercheck}=await import('../src/crew/reference-coverage.mjs')
 const {reviewStage}=await import('../src/stage-review.mjs')
 const row={shot_id,prop_ids:['P003'],refs:['P003'],visual_specs:[{id:'P003'}]}
 const message=shot_id+' 的 prop_ids 和 refs 均绑定了 P002，但该物已收纳'
 const t={owner:'04',code:'asset',message,shot_ids:[shot_id]}
 const route={decision:'route',issues:[message],patches:[],tickets:[t]}
 const checkObjection=ts=>bindingCountercheck(ts,[row])
 assert.match(checkObjection([t]),/P003.*两列都找不到 P002/)
 assert.equal(bindingCountercheck([t],[{...row,refs:['P002']}]),undefined)
 assert.equal(bindingCountercheck([t],[row,row]),undefined)
 let n=0
 await assert.rejects(reviewStage({stage:'crew_props_costume',role_id:'09',selection:{provider:'test',model:'test'},checkObjection,
   source:'道具表',draft:{props:[]},verifyLastRepair:true,ticketScope:{ids:[shot_id],owners:['04']},
   bridge:{stageReview:true,completeJson:async()=>{n++;return route}}}),e=>e.report?.tickets?.[0]?.owner==='04' && !!e.report.countercheck)
 assert.equal(n,2)
})

import {supportBrief} from '../src/production/blocking-evidence.mjs'
test('同一对人物跨镜清点托扶手、覆手与回握空手，换场或换人不推断',()=>{
 const shots=['甲搀扶乙走上台','两人停步','乙覆上甲的手背','甲用空着的手回握'].map((action,i)=>({shot_id:'S'+i,scene_id:'L',action,character_ids:['甲','乙']}))
 const read=()=>supportBrief(shots.slice(2),shots)
 assert.match(read(),/S0.*S2.*S3.*同一手托扶/)
 for(const change of [{action:'她松开手'},{scene_id:'M'},{character_ids:['甲','丙']}]){
   const b=shots[1];shots[1]={...b,...change}
   assert.equal(read(),'')
   shots[1]=b
 }
})

import {prematureStops} from '../src/crew/acting-evidence.mjs'
test('表演旧收势提前停步时重审接点两端，不改导演或跨场继承',()=>{
 const shots=['两人走上台','两人停住'].map((action,i)=>({shot_id:'S'+i,scene_id:'A',action}))
 const ds=shots.map(s=>({...s,spatial_lock:{match_in:'两人同行',match_out:'抵达台前'}}))
 const old=[{shot_id:'S0',end_pose:'抵达后停稳'}]
 const read=()=>[...prematureStops(shots,ds,old).keys()]
 assert.deepEqual(read(),['S0','S1'])
 old[0].end_pose='维持行进，尚未停稳'
 assert.deepEqual(read(),[])
 old[0].end_pose='抵达后停稳'
 ds[0].spatial_lock.match_out='两人停稳'
 assert.deepEqual(read(),[])
 shots[1].scene_id='B'
 assert.deepEqual(read(),[])
})

import {revealRetake,revealConflicts,inheritEdges} from '../src/crew/cut-contract.mjs'
test('前镜未入画不能自动覆盖本镜首次持物，匹配切冲突应交导演核实',()=>{
 const plan=['两人抵达','甲手中已有信封'].map((action,i)=>({action,shot_id:'S'+i,scene_id:'A',prop_ids:i?['P']:[],visual_specs:[{kind:'prop',name:'信封',id:'P'}]}))
 const shots=plan.map(s=>({...s,spatial_lock:{camera_side:'A',axis_id:'x',cut_type:'match',match_in:'甲已持信封',match_out:'甲抵达；信封未入画。'}}))
 assert.deepEqual(inheritEdges({shots},plan,plan),[])
 assert.deepEqual(revealConflicts(plan,shots),[])
 shots[1].spatial_lock.match_in=shots[0].spatial_lock.match_out
 assert.match(revealConflicts(plan,shots)[0],/S1.*信封/)
 shots[1].spatial_lock.match_in='信封未在本镜呈现。'
 assert.match(revealConflicts(plan,shots)[0],/信封/)
 shots[1].spatial_lock.cut_type='reframe'
 assert.deepEqual(revealConflicts(plan,shots),[])
 shots[1].edit_cue='时间省略，起幅已可见信封。'
 assert.match(revealConflicts(plan,shots)[0],/信封/)
 shots[1].spatial_lock.match_in='前镜信封未入画；本镜甲已持信封'
 assert.deepEqual(revealConflicts(plan,shots),[])
})
test('首次持物与上一镜未入画冲突，联动下一镜匹配接点，不改前镜、跨场或锁定镜',()=>{
 const plan=['两人进场','甲手中已有信封','掌声传来'].map((action,i)=>({action,shot_id:'S'+i,scene_id:'A',prop_ids:i?['P']:[],visual_specs:[{kind:'prop',name:'信封',id:'P'}]}))
 const shots=plan.map(({shot_id},i)=>({shot_id,spatial_lock:{cut_type:'match',match_in:i===1?'信封未入画':'持信封',match_out:'持信封'}}))
 const read=()=>[...revealRetake(plan,shots,new Map([['S1','画面矛盾']])).keys()]
 assert.deepEqual(read(),['S1','S2'])
 shots[2].locked=true
 assert.deepEqual(read(),['S1'])
 delete shots[2].locked
 plan[2].scene_id='B'
 assert.deepEqual(read(),['S1'])
 plan[2].scene_id='A'
 shots[2].spatial_lock.cut_type='reframe'
 assert.deepEqual(read(),['S1'])
})

import {wardrobeScopeBrief} from '../src/production/costume-scope.mjs'
test('复核按每人单套解释全程适用，不能把两人各一套判为一人换装',()=>{
 const a={character_id:'C1',costume_id:'A',applicable_blocks:[]},b={...a,character_id:'C2',costume_id:'B'}
 assert.match(wardrobeScopeBrief([a,b]),/C1.*A.*C2.*B/)
 assert.equal(wardrobeScopeBrief([a,{...a,costume_id:'B'}]),'')
 assert.equal(wardrobeScopeBrief([a,{...b,costume_id:'A'}]),'')
 assert.equal(wardrobeScopeBrief([{...a,applicable_blocks:['S1']}]),'')
})

test('监制使用本批下标修订分析，原始证据和退回结论只读',async()=>{
 const id='CLIP_004'
 const row={...review.reviews[0],shot_id:id,context_compared:[id]}
 const {system}=await check('12',{reviews:[row]},pass,{batch:[{shot_id:id}],finalTexts:new Map([[id,prompt]])})
 assert.match(system,/本批下标.*\["CLIP_004",0\].*\["reviews",0,"visual_check"\]/)
 assert.match(system,/轴线编号.*袋内归属/)
 let count=0
 const revised='店主松手后手指仍微颤'
 const {draft}=await check('12',{reviews:[row]},pass,{batch:[{shot_id:id}],finalTexts:new Map([[id,prompt]]),
   bridge:{stageReview:true,completeJson:async()=>++count===1?{decision:'repair',issues:['画面说明未写手指状态'],patches:[{path:['reviews',0,'visual_check'],value:revised,basis:'source'}]}:pass}})
 assert.deepEqual(draft.reviews,[{...row,visual_check:revised}])
 assert.equal(count,2)
})

import {lateSupport} from '../src/production/blocking-evidence.mjs'
test('具名搀扶同行已迈步却尚未支撑，表演、图像、视频起幅都须退回',()=>{
 const s={action:'小秋搀扶着老周走上舞台',shot_id:'A',character_ids:['1','2'],visual_specs:[{kind:'character',id:'1',name:'小秋'},{kind:'character',id:'2',name:'老周'}]}
 const start_pose='同步迈步，手掌尚未接触他的上臂'
 const row={shot_id:'A',character_id:'1',start_pose,prompt:start_pose,action_sequence:{起势:start_pose}}
 for(const id of ['06','10','11'])assert.equal(lateSupport(s,row,id),true)
 for(const a of ['小秋搀扶着老周走上舞台','尚未接触手臂，准备搀扶','迈步时另一只手尚未接触上臂'])
   assert.equal(lateSupport(s,{...row,start_pose:a},'06'),false)
 assert.equal(lateSupport({...s,action:'小秋走到老周身边，随后搀扶他'},row,'06'),false)
})

test('收纳过程可见与收幅隐藏分别复核，同一异议二次退回时保持否决',async()=>{
 const {storageWindow,storageObjection}=await import('../src/crew/art-evidence.mjs')
 const {reviewStage}=await import('../src/stage-review.mjs')
 const row={shot_id,action:'小林把车票收进自己的口袋',prop_ids:['P1'],visual_state:[{id:'P1',name:'车票',visible:true}]}
 const message=shot_id+' 车票收进口袋，match_out 未露出，visual_state 标为 visible:true。'
 const t={owner:'04',code:'source_conflict',message,shot_ids:[shot_id]}
 const route={decision:'route',issues:[message],patches:[],tickets:[t]}
 const checkObjection=ts=>storageObjection(ts,[row])
 assert.match(checkObjection([t]),/镜内有可见时段.*小林/)
 assert.equal(storageWindow([{...row,action:'她尚未收进口袋'}]),'')
 for(const test of [[t,t],[{...t,owner:'05'}],[{...t,message:message.replace('车票','钥匙')}],[{...t,shot_ids:['B']}]])assert.equal(checkObjection(test),undefined)
 let n=0
 await assert.rejects(reviewStage({stage:'crew_acting_coach',role_id:'06',selection:{provider:'test',model:'test'},checkObjection,
   source:'表演表',draft:{shot_performances:[]},verifyLastRepair:true,ticketScope:{ids:[shot_id],owners:['04']},
   bridge:{stageReview:true,completeJson:async()=>{n++;return route}}}),e=>e.report?.tickets?.[0]?.owner==='04' && !!e.report.countercheck)
 assert.equal(n,2)
})

test('跨批画外声延续核对前镜支撑，换手、换景或换人不外推',()=>{
 const shots=['小林搀扶着老杨','听众鼓掌','画外掌声持续'].map((action,i)=>({action,scene_id:'L',shot_id:'S'+i,character_ids:['A','B']}))
 const read=()=>supportBrief(shots.slice(2),shots)
 assert.match(read(),/S0.*S2.*上臂与前臂/u)
 shots[1].action='小林换手，掌声响起'
 assert.equal(read(),'')
 shots[1].action='掌声响起'
 shots[2].scene_id='Z'
 assert.equal(read(),'')
 shots[2].scene_id='L'
 shots[1].character_ids=['B','C']
 assert.equal(read(),'')
})
test('图像复核补丁后的自相矛盾答复只澄清一次，不能直接放行',async()=>{
 const {reviewStage}=await import('../src/stage-review.mjs')
 for(const accept of [true,false]){
  let n=0
  const run=reviewStage({stage:'crew_image_prompt',role_id:'10',selection:{provider:'test',model:'test'},
   source:'起幅',draft:{image_tasks:[{prompt:'原稿'}]},verifyLastRepair:true,allowPatch:()=>true,
   bridge:{stageReview:true,completeJson:async({prompt})=>{
    n++
    if(n<3)return {decision:'repair',issues:['修订起幅'],patches:[{path:['image_tasks',0,'prompt'],value:'修订'+n,basis:'source'}]}
    if(n===4){
      assert.match(JSON.parse(prompt).feedback.join(),/格式与裁决/)
      if(accept)return pass
    }
    return {decision:'repair',issues:['动作吻合。无须修复。'],patches:[]}
   }}})
  if(accept)assert.equal((await run).report.verdictRetry.round,3)
  else await assert.rejects(run,{code:'STAGE_REVIEW_BLOCKED'})
  assert.equal(n,4)
 }
})

test('明确画外群体动作缺失时派回视频岗，声响与字幕不能替代动作',async()=>{
 const {audienceChecks}=await import('../src/production/blocking-evidence.mjs')
 const plan=['台下约百名听众起立鼓掌','画外听众的掌声传来'].map((action,i)=>({shot_id:'S'+i,scene_id:'L',action,
   staging:{windowSec:6,timeline:i?[]:[{cue:'起立',startSec:0.25,endSec:1.75}]}}))
 const d=plan.map((s,i)=>({...s,sfx:i?'画外掌声延续':'画外听众鼓掌声'}))
 const v=plan.map(s=>({...s,action_sequence:{物理过程:'画外掌声传来，两人不动。'}}))
 const read=()=>[...audienceChecks(plan,d,v).keys()]
 assert.deepEqual(read(),['S0','S1'])
 v[0].action_sequence.物理过程='台下约百名听众在画外起立鼓掌。'
 assert.deepEqual(read(),['S1'])
 v[1].action_sequence.物理过程='画外听众保持站姿继续鼓掌。'
 assert.deepEqual(read(),[])
 v[0].action_sequence.物理过程='掌声响起。'
 v[0].locked=true
 assert.deepEqual(read(),[])
 delete v[0].locked
 d[1].sfx='掌声响起'
 assert.deepEqual(read(),[])
})

test('静帧与起势不抢在两人明确起步前，已有支撑可保留',async()=>{
 const {earlyStride}=await import('../src/production/blocking-evidence.mjs')
 const s={shot_id:'A',action:'小林搀扶着爷爷走上台',character_ids:['C','D'],staging:{timeline:[{kind:'travel',startSec:0.25,endSec:4}]}}
 const actors=s.character_ids.map(character_id=>({character_id,shot_id:'A',micro_timeline:[{time:'0.25秒',action:'起步'}]}))
 const image={shot_id:'A',task_type:'I2V_KEYFRAME',prompt:'两人正沿小路前进。'}
 assert.match(earlyStride(s,actors,image,'10'),/0.25秒/)
 assert.match(earlyStride(s,actors,{shot_id:'A',action_sequence:{起势:'并开始同行。'}},'11'),/物理过程/)
 assert.equal(earlyStride(s,actors.slice(1),image,'10'),undefined)
 assert.equal(earlyStride(s,actors,{...image,prompt:'两人准备起步，已经搀扶。'},'10'),undefined)
})

test('新场切点与双方第一步和视频起势冲突才返导演，持续行进或锁定不动',async()=>{
 const {departureConflict}=await import('../src/production/blocking-evidence.mjs')
 const s={shot_id:'A',scene_id:'L',action:'小林搀扶着爷爷走上台',character_ids:['C','D'],staging:{timeline:[{kind:'travel',startSec:0.25,endSec:4}]}}
 const actors=s.character_ids.map(character_id=>({character_id,shot_id:'A',micro_timeline:[{time:'0.25秒',action:'起步'}]}))
 const video=[{...s,action_sequence:{起势:'尚未迈步。',物理过程:'0.25秒起，两人同行。'}}]
 const d={...s,spatial_lock:{cut_type:'reestablish',match_in:'两人走向台前'}}
 const read=(dir=d)=>departureConflict(s,dir,actors,video)
 assert.match(read(),/match_in.*0.25秒/)
 video[0].action_sequence={起势:'两人面向台前并开始同行。',物理过程:'搀扶着走上舞台。'}
 assert.match(read(),/match_in.*0.25秒/)
 for(const lock of [{cut_type:'match'},{match_in:'尚未迈步'},{locked:true}])assert.equal(read({...d,spatial_lock:{...d.spatial_lock,...lock}}),undefined)
 actors.pop()
 assert.equal(read(),undefined)
})

test('新场同行用同一入口作参照，复核读取本轮落点且不把落点当起姿',async()=>{
 const {assistedWalkBrief,walkMarkReview}=await import('../src/production/blocking-evidence.mjs')
 const s={shot_id:'S',scene_id:'L',action:'小秋搀扶着老周走上台阶',character_ids:['A','B'],
   visual_specs:[{kind:'character',id:'A',name:'小秋'},{kind:'character',id:'B',name:'老周'}],
   staging:{timeline:[{kind:'travel',startSec:0.4,endSec:3}]}}
 const lock={cut_type:'reestablish',layout:{points:{入口:[0,0],甲:[0,2],乙:[1,2]}},
   positions:[{character_id:'A',world_mark:'甲'},{character_id:'B',world_mark:'乙'}]}
 const d={shot_id:'S',scene_id:'L',spatial_lock:lock}
 assert.match(assistedWalkBrief([s]),/match_in.*world_mark.*不同落点.*04核实/)
 assert.match(walkMarkReview([s],[d]),/"travelStart":0.4.*"A","甲",\[0,2\].*"B","乙",\[1,2\]/)
 lock.positions[1].world_mark='甲'
 assert.match(walkMarkReview([s],[d]),/"B","甲",\[0,2\]/)
 for(const rows of [[d,d],[{...d,scene_id:'X'}],[{...d,spatial_lock:{...lock,cut_type:'match'}}]])
   assert.equal(walkMarkReview([s],rows),'')
 assert.equal(walkMarkReview([{...s,staging:null}],[d]),'')
})
