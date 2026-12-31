import {test} from 'node:test'
import assert from 'node:assert/strict'
import {runCrewRole} from '../src/crew/runner.mjs'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {ROLES} from '../src/crew/roles.mjs'
import {crewSnapshot} from '../src/production/run-store.mjs'
import {gripConflicts} from '../src/crew/grip-continuity.mjs'

const selection={provider:'test',model:'pinned'}
const pass={decision:'pass',patches:[],issues:[]}
test('a recurring grip across a cutaway is corrected and rechecked in the director batch',async()=>{
 const cast=[{id:'C1',name:'邻居大娘'}]
 const row=(shot_id,prop_handoff)=>({audience_focus:'人物目光',info_change:'交代视线落点',edit_cue:'视线停住后切',sound_design:'静默等待回应',shot_id,scene_id:'L1',prop_handoff,spatial_lock:{
   positions:[{character_id:'C1',screen_side:'left'}]}})
 const a=row('A','菜篮仍由大娘右手拎在近景下缘之外，左手保持空闲')
 const insert={shot_id:'B',scene_id:'L2',action:'其他人重心移到双脚，站稳。'}
 const b=row('C','大娘左手持续拎着原有菜篮，右手空闲，不发生交接。')
 assert.equal(gripConflicts([a,insert,b],cast)[0].previousId,'A')
 for(const changed of [{...insert,action:'大娘把菜篮换到左手'},undefined,{...insert,action:'次日天亮'}])
   assert.deepEqual(gripConflicts([a,changed,b],cast),[])
 assert.deepEqual(gripConflicts([a,b],[...cast,{id:'C2',name:'楼下大娘'}]),[])
 assert.deepEqual(gripConflicts([a,{...b,scene_id:'L2'}],cast),[])
 const bridge={stageReview:true,completeJson:async req=>{
   const p=JSON.parse(req.prompt)
   if(!p.errors.length)return pass
   assert.match(p.errors.join(''),/菜篮.*左手.*A的右手/)
   return {decision:'repair',issues:p.errors,patches:[{path:['shots',0,'prop_handoff'],basis:'source',value:'大娘右手持续拎着菜篮，左手空闲。'}]}
 }}
 const r=await reviewCrewBatch({role:ROLES.find(r=>r.id==='04'),selection,bridge,autoDraft:true,cast,
   vendor:'seedance25@vercel-gateway',batch:[{shot_id:'C'}],draft:{shots:[b]},gripHistory:[a,insert],checkShot:()=>[]})
 assert.equal(r.report.attempts,2)
 assert.equal(r.report.status,'passed')
 assert.match(r.draft.shots[0].prop_handoff,/大娘右手/)
})
const notice=(decision,owner,code,message)=>({decision,issues:[message],patches:[],tickets:[{message,owner,code,shot_ids:['CLIP_001']}]})
function fixture(){
 const source={oii:true,characters:[],scenes:[{id:'L1',name:'路边'}],props:[{id:'P1',name:'旧照片'}],dialogues:[],shots:[]}
 const blocks=[]
 for(let i=1;i<=19;i++){
   const id='S'+String(i).padStart(3,'0')
   source.shots.push({id,eventIds:['E'+i],dialogueIds:[],action:'原文动作'+id,oii:{sceneId:'L1',scene:'路边',castIds:[],propIds:[]}})
   const content=({15:'将单反装进相机包，收妥旧照片。',18:'右手仍持旧照片，左手拿单反。',19:'双手持物不变。'})[i] || '背着相机包走。'
   blocks.push({scene_block_id:id,scene_id:'L1',scene_name:'路边',characters:[],visible_ids:[],voice_only_ids:[],prop_ids:[],beat_result:'继续走',prop_states:[],action_and_dialogue:[{type:'action',content}]})
 }
 const project={project_id:'carry',auto_draft:true,storyboard_settings:{},shots:[],screenplays:[{version:1,body:source.shots.map(r=>r.action).join('\n')}],writer_source:source,writer_clips:[]}
 const state={history:[],outputs:{},trace:[],checkpoints:{},partial:{}}
 return {project,state,blocks,store:crewSnapshot(state,()=>{})}
}

test('unregistered prop state crosses batch boundary; assembly corrects both affected actions and keeps raw receipts',async()=>{
 const {project,state,blocks,store}=fixture(),calls=[]
 const bridge={stageReview:true,complete:async({prompt})=>{
   calls.push(prompt)
   const ids=prompt.match(/本批只交 ([^，]+)/u)[1].split('、')
   return JSON.stringify({scene_blocks:blocks.filter(b=>ids.includes(b.scene_block_id))})
 },completeJson:async req=>{
   assert.deepEqual(req.selection,selection)
   const {stage,draft}=JSON.parse(req.prompt)
   if(stage!=='crew_screenwriter_assembly')return notice('warn','01','speech_window','对白需试读')
   assert.equal(draft.rows.length,19)
   if(draft.rows[17].actions[0].startsWith('右手'))return {decision:'repair',issues:['持物复位'],patches:[17,18].map(i=>({path:['rows',i,'actions',0],value:'继续背着相机包。',basis:'source'}))}
   return pass
 }}
 const {output}=await runCrewRole({bridge,project,store,roleId:'01',model:selection,autoDraft:true,skip_upstream_reason:'test'})
 assert.equal(calls.length,2);assert.match(calls[1],/收妥旧照片/);assert.doesNotMatch(calls[1],/原文动作S001/);assert.match(calls[1],/原文动作S018/)
 assert.equal(output.assembly_review.attempts,2);assert.equal(output.stage_reviewed,true)
 assert.equal(output.stage_warnings.length,1);assert.equal(output.stage_warnings[0].severity,'warning')
 assert.match(output.raw_batches.at(-1).raw,/右手仍持旧照片/)
 assert.ok(output.data.scene_blocks.slice(17).every(b=>b.action_and_dialogue[0].content==='继续背着相机包。'))
 assert.equal(state.history.length,1);assert.equal(output.status,'DRAFT')
})

test('director batch receives scoped shooting guidance instead of a global statement requirement',async()=>{
 const bridge={stageReview:true,completeJson:async req=>{
   assert.doesNotMatch(req.system,/导演阐述 \+/);assert.match(req.system,/抬头.*开口同步/)
   return notice('warn','04','speech_window','对白窗口待试读')
 }}
 const {report}=await reviewCrewBatch({role:ROLES.find(r=>r.id==='04'),selection,bridge,autoDraft:true,batch:[],draft:{shots:[]}})
 assert.equal(report.status,'warning')
})

test('upstream tickets leave the role intact; no draft written',async()=>{
 const {project,state,store}=fixture()
 const bridge={stageReview:true,complete:async()=>JSON.stringify({shots:[{shot_id:'CLIP_001'}]}),completeJson:async()=>notice('route','01','continuity','前镜收妥道具，后镜又在手里')}
 project.auto_draft=false;project.shots=[{shot_id:'CLIP_001',action:'取出'}];project.beats=[{beat_id:'B1'}]
 await assert.rejects(runCrewRole({project,store,bridge,roleId:'04',model:selection,skip_upstream_reason:'test'}),e=>e.code==='STAGE_REVIEW_BLOCKED'&&e.report.tickets[0].owner==='01')
 assert.equal(state.history.length,0)
})

test('during generation a real match cut or location change must be fixed by the director before other roles run',async()=>{
 const previousDirector={shot_id:'K1',scene_id:'L1',spatial_lock:{axis_id:'A',camera_side:'A',match_out:'抬头'}}
 for(const moving of [true,false]){
   const row={audience_focus:'人物目光',info_change:'交代视线落点',edit_cue:'视线停住后切',sound_design:'静默等待回应',shot_id:'K2',scene_id:moving?'L2':'L1',spatial_lock:{axis_id:'A',camera_side:'A',cut_type:'match',match_in:'低头',transition_reason:'转入过道，重新交代走位'}}
   const bridge={stageReview:true,completeJson:async req=>{
     const p=JSON.parse(req.prompt)
     if(!p.errors.length)return pass
     assert.match(p.errors.join(''),moving?/切换场景/:/接点不一致/)
     return {decision:'repair',issues:p.errors,patches:[{basis:'source',path:['shots',0,'spatial_lock',moving?'cut_type':'match_in'],value:moving?'reestablish':'抬头'}]}
   }}
   const {report}=await reviewCrewBatch({role:ROLES.find(r=>r.id==='04'),selection,bridge,autoDraft:true,batch:[row],draft:{shots:[row]},previousDirector,vendor:'seedance25@vercel-gateway',checkShot:()=>[]})
   assert.equal(report.status,'passed')
   assert.equal(report.attempts,2)
 }
})

test('a vague side is repaired on the director anchor before photography starts',async()=>{
 const row={audience_focus:'人物目光',info_change:'交代视线落点',edit_cue:'视线停住后切',sound_design:'静默等待回应',shot_id:'K2',scene_id:'L1',spatial_lock:{axis_id:'desk',camera_side:'A',camera_anchor:'桌边，店主侧前方与肩膀平齐',camera_facing:'店主'}}
 const anchor='桌边A侧，店主右侧前方与肩膀平齐'
 const bridge={stageReview:true,completeJson:async req=>{
   const p=JSON.parse(req.prompt)
   if(!p.errors.length)return pass
   assert.match(p.errors.join(''),/K2 spatial_lock\.camera_anchor.*侧拍/)
   return {decision:'repair',issues:p.errors,patches:[{basis:'source',path:['shots',0,'spatial_lock','camera_anchor'],value:anchor}]}
 }}
 const {draft,report}=await reviewCrewBatch({role:ROLES.find(r=>r.id==='04'),selection,bridge,autoDraft:true,batch:[row],draft:{shots:[row]},vendor:'minimax-h3@api',checkShot:()=>[]})
 assert.equal(report.status,'passed')
 assert.equal(report.attempts,2)
 assert.equal(draft.shots[0].spatial_lock.camera_anchor,anchor)
})

test('05 sees measured crop conflicts before delivery, including across a batch edge',async()=>{
 const prev={shot_id:'CLIP_007',camera_motion:{primary:'固定'},camera_angle:'向下约18°',camera_height:'距地面1.25米'}
 const row={shot_id:'CLIP_008',focal_length:'50mm',shot_size:'近景',composition:'手在画面左侧',focus_target:'手',depth_of_field:'浅景深',lighting:'侧窗光',lighting_contrast:'中反差',light_quality:'柔光',shadow_detail:'右侧留浅影',color_temperature:'5200K',aperture:'f/4',framing_must_include:['手'],camera_motion:{primary:'固定'},camera_angle:'约17°俯角',camera_height:'距地面1.22米，保持前镜高度'}
 const shot={shot_id:row.shot_id,spatial_lock:{camera_anchor:'门口，沿CLIP_007光轴'}}
 const bridge={stageReview:true,completeJson:async req=>{
   const p=JSON.parse(req.prompt)
   if(!p.errors.length){
    const [comparison]=p.source.camera_alternatives
    assert.equal(comparison.shot_id,row.shot_id)
    assert.deepEqual(comparison.fields.camera_angle,[row.camera_angle,prev.camera_angle])
    assert.deepEqual(Object.keys(comparison.fields).sort(),['camera_angle','camera_height'])
    return pass
   }
   assert.equal(p.errors.length,2)
   return {decision:'repair',issues:p.errors,patches:['camera_height','camera_angle'].map(k=>({basis:'source',path:['shot_camera_specs',0,k],value:prev[k]}))}
 }}
 const {draft,report}=await reviewCrewBatch({role:ROLES.find(r=>r.id==='05'),selection,bridge,autoDraft:true,batch:[shot],draft:{shot_camera_specs:[row]},vendor:'minimax-h3@api',checkShot:()=>[],previousCamera:prev})
 assert.equal(report.status,'passed')
 assert.equal(report.attempts,2)
 assert.equal(draft.shot_camera_specs[0].camera_height,prev.camera_height)
 assert.equal(draft.shot_camera_specs[0].camera_angle,prev.camera_angle)
})

test('the director must reconcile a visible speaker against the assigned source, not its own position list',async()=>{
 const original={shot_id:'K2',scene_id:'L1',character_ids:['C1'],dialogue_mode:'on_screen',dialogue_character_id:'C1',dialogue:'好。',spatial_task:{owners:['04','05']}}
 const lock={axis_id:'desk',camera_side:'A',camera_anchor:'柜台左前角',camera_facing:'柜台',cut_type:'reestablish',match_in:'静立',match_out:'点头',reference_ids:[],
   positions:[{character_id:'C1',screen_side:'offscreen',facing:'柜台',gaze_target:'桌面'}]}
 const bridge={stageReview:true,completeJson:async req=>{
   const p=JSON.parse(req.prompt)
   if(!p.errors.length)return pass
   assert.match(p.errors.join(''),/on_screen.*offscreen/)
   return {decision:'repair',issues:p.errors,patches:[{basis:'source',path:['shots',0,'spatial_lock','positions',0,'screen_side'],value:'left'}]}
 }}
 const {draft,report}=await reviewCrewBatch({role:ROLES.find(r=>r.id==='04'),selection,bridge,autoDraft:true,batch:[original],
   draft:{shots:[{audience_focus:'人物目光',info_change:'交代视线落点',edit_cue:'视线停住后切',sound_design:'静默等待回应',shot_id:'K2',dialogue:'好。',spatial_lock:lock}]},vendor:'minimax-h3@api',checkShot:()=>[]})
 assert.equal(report.attempts,2)
 assert.equal(draft.shots[0].spatial_lock.positions[0].screen_side,'left')
 assert.equal(lock.positions[0].screen_side,'offscreen')
})

function repeatedProp(){
 const props=[{id:'P002',name:'账簿（蓝册）'}]
 const rows=['她写完账簿。','门卫拾到蓝册']
 const events=rows.map((text,i)=>({id:'E'+i,text,line:5+i}))
 const data={scene_blocks:events.map(({id,text},i)=>({scene_block_id:'S'+i,scene_name:'库房',beat_result:text,event_ids:[id],prop_ids:['P002'],
   action_and_dialogue:[{type:'action',content:text}],prop_states:[{prop_id:'P002',from:'待核',to:'待核'}]}))}
 const handoff={story:'她写完账簿。\n门卫拾到蓝册，就是那本账簿。旁人并未看见。',world:{core_props:[{prop_id:'P1',name:props[0].name}]},
   events:rows.map((source_quote,i)=>({event_id:'V'+i,required_props:['P1'],source_quote})),
   links:events.map(({id,line},i)=>({event_id:'V'+i,source_ids:[id],from:line,to:line}))}
 const project={auto_draft:true,writer_source:{events,props,characters:[],dialogues:[]},story_handoff:handoff}
 return {data,project,handoff,props,events}
}
async function assemblyInput(a,proposals=[]){
 const {reviewWriterAssembly}=await import('../src/crew/semantic-review.mjs')
 const calls=[]
 const bridge={stageReview:true,completeJson:async r=>{calls.push({input:JSON.parse(r.prompt),system:r.system});return pass}}
 const result=await reviewWriterAssembly({...a,selection,bridge,proposals})
 assert.deepEqual(result.data,a.data)
 assert.equal(calls.length,1)
 return calls[0]
}
test('跨场复审给出重复道具对应的已审原句，补足摘录后半句，不提前揭示或虚构交接',async()=>{
 const a=repeatedProp()
 const prior=structuredClone(a)
 const proposals=[{scene_block_id:'S0',action_index:0}]
 const {input,system}=await assemblyInput(a,proposals)
 assert.deepEqual(a,prior)
 assert.deepEqual(input.source.proposals,proposals)
 assert.deepEqual(input.source.prop_context,[{id:'P002',name:'账簿（蓝册）',citations:[
  ['S0','V0','她写完账簿。'],['S1','V1','门卫拾到蓝册，就是那本账簿。']]}])
 assert.doesNotMatch(JSON.stringify(input),/旁人并未看见/u)
 assert.match(system,/同一编号.*同一实物.*交接/u)
})
test('未审、单场、同名、歧义摘录、错行、跨场映射冲突不补道具引文',async()=>{
 for(const change of [
   a=>delete a.project.story_handoff,a=>a.data.scene_blocks[1].prop_states=[],
   a=>a.props.push({...a.props[0],id:'P003'}),a=>a.handoff.world.core_props.push({...a.handoff.world.core_props[0],prop_id:'P2'}),
   a=>a.handoff.story+='门卫拾到蓝册。',a=>a.handoff.events[1].source_quote='找不到文本',
   a=>a.handoff.events[1].required_props=[],a=>a.handoff.links[1].from=7,
   a=>a.handoff.links.push(a.handoff.links[1]),a=>a.handoff.links[1].source_ids.push('E0'),
   a=>a.handoff.events[1].source_quote='门',a=>a.handoff.story='她写完账簿。门卫拾到蓝册'+'字'.repeat(250)
 ]){
  const a=repeatedProp()
  change(a)
  const {input,system}=await assemblyInput(a)
  assert.ok(Array.isArray(input.source),String(change))
  assert.doesNotMatch(system,/prop_context/u)
 }
})
test('正文事件重复时跨场复审继续阻断',async()=>{
 const a=repeatedProp()
 a.data.scene_blocks[1].event_ids=['E0']
 await assert.rejects(assemblyInput(a),e=>e.code==='STAGE_REVIEW_BLOCKED' && /event_ids/u.test(e.message))
})
test('跨场复核保留可唯一回溯的使令原句，不能从动作简写推断没有指令',async()=>{
 const sample=()=>{
  const a=repeatedProp()
  a.props.length=0
  a.handoff.events[1].source_quote='会者离席，主人使他们举杯。'
  a.handoff.story='她写完账簿。会者离席，主人使他们举杯。无关的后文。'
  a.events[1].text='会者离席举杯。'
  a.data.scene_blocks[1].beat_result='主人使会者举杯。'
  return a
 }
 const {input,system}=await assemblyInput(sample())
 assert.deepEqual(input.source.direction_context,[['S1','V1','会者离席，主人使他们举杯。']])
 assert.doesNotMatch(JSON.stringify(input.source),/无关的后文/u)
 assert.match(system,/简写.*使令/u)
 for(const change of [a=>a.handoff.story+=a.handoff.events[1].source_quote,
  a=>a.handoff.links[1].from=7,a=>a.handoff.links.push(a.handoff.links[1]),
  a=>a.handoff.links[1].source_ids.push('E0'),a=>a.project.auto_draft=false]){
  const a=sample()
  change(a)
  assert.ok(Array.isArray((await assemblyInput(a)).input.source))
 }
})
