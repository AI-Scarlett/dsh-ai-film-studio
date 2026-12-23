import test from 'node:test'
import assert from 'node:assert/strict'
import {complexCuts,matchReaction} from '../src/production/complex-cuts.mjs'
import {planClips} from '../src/production/planner.mjs'
import {planProduction} from '../src/production/plan.mjs'
import {draftProject,createRunStore,runAutomatic} from '../src/production/automatic.mjs'
import {auditDelivery,directsCut,parsePack} from '../src/production/audit.mjs'
import {checkTickets} from '../src/review-policy.mjs'
import {doctorProjection,localFinding} from '../src/crew/doctor-citations.mjs'
import {parseAutoDelivery} from '../src/crew/runner.mjs'
import {ROLES,buildCrewContext} from '../src/crew/roles.mjs'

const source={characters:[{id:'a',name:'店长'},{id:'b',name:'记者'}],scenes:[],props:[]}
const lines=[{id:'one',speaker:'记者',characterId:'b',text:'关门了吗？',mode:'on_screen'},
  {id:'two',speaker:'店长',characterId:'a',text:'还没呢。',mode:'on_screen'}]
function parts(action,size,spoken=[],extra={}){
  const raw={action,refs:['a','b'],oii:{size,movement:'固定镜头',...extra}}
  return complexCuts(source,{refs:raw.refs},raw,spoken)
}
const options={vendor:'minimax-h3@api',approvalMode:'automatic'}
const text=[
 '模块三：前期素材准备清单','角色 A：店长','角色 B：记者','场景1A：旧书店（内部视角）：室内暖光。',
 '模块四：完整脚本，共拆解为1个镜头。','镜头 01','时间：时长 10s｜开始 00:00.000｜结束 00:10.000',
 '画面描述：情绪正反打高潮。店长抬头望向记者；记者抬眼问“关门了吗”；店长摇头回答。','场景：旧书店','角色：店长、记者（交替主位）',
 '台词对白：记者：“关门了吗？” / 店长：“还没呢。”','人物表情与微动作：店长眼中有泪，记者满脸笑容。',
 '镜头语言：','景别：大特写与过肩近景交替正反打','构图：记者微笑 vs 店长摇头（前景记者肩部虚化）','镜头类型：仰视 / 俯视正反打',
 '运镜方法：固定机位','焦距与景深：50mm 浅景深','光影与色调：暖光','剪辑：正反打','音乐与音效：静默','镜头叙事功能：问答'
].join('\n')
const plan=(extra={},ctx={})=>planProduction({text,options:{...options,...extra}},{adaptive:true,...ctx})

test('automatic reverse coverage assigns a silent lead-in and two turns without changing the original ledger',async()=>{
 const old=await plan({}, {cutVersion:0}),p=await plan()
 assert.deepEqual(p.source.shots,old.source.shots)
 assert.equal(old.clips.length,2)
 assert.deepEqual(p.clips.map(c=>c.dialogue),['','关门了吗？','还没呢。'])
 assert.deepEqual(p.clips.map(c=>c.mode),['none','on_screen','on_screen'])
 assert.deepEqual(p.clips.map(c=>c.cutPlan.part),[1,2,3])
 assert.deepEqual(p.clips.map(c=>c.cutPlan.fields.size),['过肩近景','大特写','过肩近景'])
 assert.deepEqual(p.clips.map(c=>c.cutPlan.fields.angle),['俯视','仰视','俯视'])
 assert.deepEqual(p.clips.map(c=>c.action),['店长抬头望向记者','记者抬眼问','店长摇头回答'])
 assert.ok(p.clips.every(c=>c.cutPlan.total===3 && c.editSec>=c.minSec && c.durationSec>=c.editSec))
 assert.deepEqual([...new Set(p.clips.flatMap(c=>c.eventIds))],p.source.events.map(e=>e.id))
 assert.equal(p.clips.at(-1).endSec,10)
 assert.match(p.markdown,/第2\/3片/)
 const back=parsePack(p.markdown)
 assert.deepEqual(back.map(c=>[c.startSec,c.endSec]),p.clips.map(c=>[c.startSec,c.endSec]))
 assert.ok(!auditDelivery(p.source,back).issues.some(i=>['timeline_gap','edit_duration','speech_window'].includes(i.code)))
})

test('the director gets local evidence and handles, later roles get only this camera and its action',async()=>{
 const p=await plan()
 const evidence={line:p.source.shots[0].line,visible:['店长','记者'],voiceOnly:[],intent:'整组动作'}
 const project=draftProject(p,{runId:'x',text,options,reading:{result:{shots:[evidence]}}})
 assert.deepEqual(evidence.visible,['店长','记者'])
 assert.deepEqual(project.shots.map(s=>s.reading_evidence.visible),[['店长'],['记者'],['店长']])
 assert.deepEqual(project.shots.map(s=>s.character_ids),[['C001'],['C002'],['C001']])
 assert.equal(project.shots[1].script_anchor,'记者抬眼问')
 assert.equal(project.shots[1].source_camera_note.previous,'店长抬头望向记者')
 assert.equal(project.shots[1].source_camera_note.next,'店长摇头回答')
 for(const id of ['04','05','06','11','12']){
   const {context:ctx}=buildCrewContext(ROLES.find(r=>r.id===id),{...project,crew_batch:{role_id:id,shot_ids:['CLIP_002']}})
   assert.equal(ctx.shots.length,1)
   assert.equal(!!ctx.shots[0].source_camera_note,id==='04')
   assert.doesNotMatch(JSON.stringify(ctx.shots[0].oii||{}),/交替正反打|店长眼中有泪/)
 }
})

test('subjective inserts isolate camera visibility, countdown VO, and shutter after focus',()=>{
 const raw={action:'店长举起相机；画面切入取景框，记者转头看向镜头，在“3、2、1”的倒数声中露出笑容。',
   refs:['a','b','p'],sfx:'举机声；对焦声；最后一声快门声',
   oii:{size:'中近景（MCU → CU） → 取景框中景 → 取景框大特写',angle:'平视 / 取景框主观视角',movement:'固定镜头'}}
 const out=complexCuts({...source,props:[{id:'p',name:'单反相机'}]},{refs:raw.refs},raw,[{...lines[1],mode:'voice_over',text:'来，3，2，1！'}])
 assert.deepEqual(out.map(s=>s.dialogueIds),[[],[],['two']])
 assert.deepEqual(out.map(s=>s.sfx),['举机声','对焦声','最后一声快门声'])
 assert.deepEqual(out.map(s=>s.refs),[['a','p'],['b'],['b']])
 assert.doesNotMatch(out[2].action,/3|2|1/)
 assert.doesNotMatch(out[0].camera,/主观/)
})

test('an insert is separate from a reverse turn, and a second on-screen line never lands on a hands-only insert',()=>{
 const out=parts('记者低头问店长；随后切两人走向门口的背影与牵手特写。','中景 → 背面跟拍中景 → 手部极特写',lines,{angle:'侧面 → 背面 → 水平'})
 assert.deepEqual(out.map(s=>s.dialogueIds),[['one'],['two'],[]])
 assert.deepEqual(out.map(s=>s.action),['记者低头问店长','两人走向门口的背影','牵手特写'])
 const reaction=parts('连续两个“画中画”正反打特写：先是记者开口喊话；再反切店长低头。','过肩近景',[lines[0]])
 assert.deepEqual(reaction.map(s=>s.action),['记者开口喊话','店长低头'])
 assert.deepEqual(reaction.map(s=>s.dialogueIds),[['one'],[]])
 const late=parts('记者捡起相机；随后切记者质问店长“关门了吗”。','贴地特写 → 紧近景',[lines[0]])
 assert.deepEqual(late.map(s=>s.dialogueIds),[[],['one']])
 assert.equal(late[1].action,'记者质问店长')
})

test('expression-only reaction needs a cross-reference, and one voice-over is not copied to two listeners',()=>{
 const action='记者正面特写与店长反应镜头快速交替，记者轻声询问。'
 assert.equal(parts(action,'近景正反打',[lines[0]],{expression:'记者微笑；切顾客时他低头。'}),undefined)
 const out=parts(action,'近景正反打',[lines[0]],{expression:'记者微笑；切店长时他低头。'})
 assert.deepEqual(out.map(s=>s.action),['记者轻声询问','店长低头'])
 const vo=parts('快速切记者与店长反应镜头：记者低头；店长流泪。','紧近景',[{...lines[0],mode:'voice_over'}],{composition:'双人物单人反应特写'})
 assert.deepEqual(vo.map(s=>s.dialogueIds),[['one'],[]])
 assert.deepEqual(vo.map(s=>s.refs),[['b'],['a']])
})

test('continuous pushes, blocking, quoted cuts, negation, and an existing framing heading do not create phantom shots',()=>{
 for(const [body,size,extra] of [
  ['记者转头，随后露出笑容','中景→特写',{movement:'极缓慢前推（Slow Push-in）'}],
  ['记者抬头；店长拥抱她','近景→中景',{editing:'长镜头定格'}],
  ['记者转身；店长关门','近景→中景',{movement:'一镜到底'}],
  ['记者说“镜头切至门口；再反切回我”。店长沉默','近景'],
  ['店长拿起刀，切菜，切开面包','中景'],['店长挥手，不要切至窗边','中景'],
  ['切回店长脚下，附近是水洼','特写'],['中全景切蹲下特写，记者蹲下，开口问','中全景→近景'],
  ['记者伸手；切至店长面部','中景→近景→特写'],['店长抬头，记者沉默','过肩反打近景']
 ])assert.equal(parts(body,size,[],extra),undefined,body)
})

test('stored adaptive runs, locks, manual mode and old package imports do not silently re-index shots',async()=>{
 const legacy=await plan({}, {cutVersion:0})
 for(const extra of [{locks:{camera:true}},{locks:{shotCount:true}},{locks:{shotDuration:true}},{preserveSourceTiming:true},{durationBudget:'5s'},{strictDuration:true}]){
  const p=await plan(extra)
  assert.deepEqual(p.clips.map(c=>c.action),legacy.clips.map(c=>c.action))
 }
 assert.equal((await plan({}, {adaptive:false})).clips.length,legacy.clips.length)
 const imported=await planProduction({text,options,pack:legacy.markdown},{adaptive:true})
 assert.deepEqual(imported.clips.map(c=>c.sourceHash),legacy.clips.map(c=>c.sourceHash))
 const store=createRunStore(':memory:')
 try{
   for(const approvalMode of ['automatic','checkpoints']){
     const result=await runAutomatic({text,options:{...options,approvalMode},selection:{provider:'fixture',model:'offline'},runId:'fixture-'+approvalMode+'-12345678'},{store})
     assert.equal(result.status,'blocked')
     assert.equal(store.read('fixture-'+approvalMode+'-12345678').preflight.shots.length,approvalMode==='automatic'?3:2)
   }
 }finally{store.close()}
})

test('plain screenplay cuts use unstripped action, match an inline size, preserve utterances and do not split scenery',()=>{
 const make=(action,dialogue=true)=>{
   const events=[{id:'e',action,camera:'全景'}]
   const master=[{id:'m',action,camera:'全景',sceneLine:1,refs:[],eventIds:['e'],dialogueIds:dialogue?['one']:[]}]
   return planClips({...source,events,shots:[],dialogues:dialogue?[lines[0]]:[]},master,options,true).clips
 }
 const clips=make('记者走到柜台，画面切入手部特写，记者握紧话筒，随后切至近景，记者开口问。')
 assert.deepEqual(clips.map(c=>c.camera),['全景','手部特写','近景'])
 assert.deepEqual(clips.map(c=>c.dialogue),['','','关门了吗？'])
 assert.equal(make('顶灯下摆着一个纸袋；旁边是掀开的纸箱',false).length,1)
 const actions=make('记者推开门，捡起本子，站起身，走向店长，开口问道')
 assert.equal(actions.length,2)
 assert.deepEqual(actions.map(c=>c.dialogueIds),[[],['one']])
})

test('the single-shot audit catches implicit reverse cuts but respects negative instructions',()=>{
 for(const yes of ['随后切入客厅','画面切换到门内','再反切店长','镜头切回桌边'])assert.equal(directsCut(yes),true,yes)
 for(const no of ['不要反切','禁止切到近景','切菜后停顿','缓推至近景'])assert.equal(directsCut(no),false,no)
})

test('a later close-up is linked only when a unique relevant actor actually performs it after the insert',()=>{
 const refs=new Map([['s',{camera:'全景切手握信封特写，再切店长面部泪崩特写。'}]])
 const row=action=>({sourceShotId:'s',action})
 const rows=[row('店长低头抹泪'),{...row('手握信封'),insertPart:2},row('店长慢慢抬头'),row('店长眼中涌出泪水')]
 matchReaction(rows,refs,source.characters)
 assert.deepEqual(rows.map(c=>c.camera),[undefined,undefined,undefined,'店长面部泪崩特写'])
 const ambiguous=[rows[1],row('店长放声大哭'),row('店长满脸泪水')]
 matchReaction(ambiguous,refs,source.characters)
 assert.ok(!ambiguous.some(c=>c.camera))
})

test('automatic delivery repairs only missing newline row separators, keeps quoted text and rejects partial or nested fragments',()=>{
 const role=ROLES.find(r=>r.id==='04')
 const shots=['first','middle','last'].map(shot_id=>({shot_id,action:'说“}\\n{”和 \"shot_id\"',nested:[{detail:'[{}]'}]}))
 const valid=JSON.stringify({shots,unresolved_issues:[]})
 const raw=valid.replaceAll('},{"shot_id"', '}\r\n  {"shot_id"')
 const trace={}
 assert.deepEqual(parseAutoDelivery(raw,role,trace),{shots,unresolved_issues:[]})
 assert.equal(trace.restored_row_commas,2)
 for(const bad of [raw.slice(0,-1),raw+raw,raw.replace('middle',''),raw.replace('first','').replace('shot_id','not_id'),
   '{"shots":[],"other":[{"shot_id":"1"}\n{"shot_id":"2"}]}',
   '{"shots":[{"shot_id":"X","nested":[{"shot_id":"1"}\n{"shot_id":"2"}]}]}']){
   assert.throws(()=>parseAutoDelivery(bad,role),{code:'LLM_BAD_JSON'})
 }
})

test('source numbers in excerpts target the precise speaking child without widening to the other speaker',()=>{
 const clips=['','D001','D002'].map((line,i)=>({shot_id:'CLIP_00'+(i+1),source_shot_id:'S001',dialogue_ids:line?[line]:[],event_ids:['E001']}))
 const scope={ids:clips.map(c=>c.shot_id),clips,sourceNumbers:[['36','S001']],owners:['04']}
 const check=(message,shot_ids=['CLIP_002'])=>checkTickets({decision:'warn',issues:[message],patches:[],
   tickets:[{message,owner:'04',code:'speech_window',shot_ids}]},{scope,role_id:'06'})
 const msg='CLIP_002女孩问句按原镜36约130–150字/分试读，气口偏紧，尚无实测截词证据。'
 assert.deepEqual(check(msg).tickets[0].shot_ids,['CLIP_002'])
 assert.deepEqual(check('原镜36对白需试读',['36']).tickets[0].shot_ids,['CLIP_002','CLIP_003'])
 assert.equal(check(msg+'D002').error.code,'unknown_shot')
 assert.equal(check(msg.replace('36','37')).error.code,'unknown_shot')
 assert.equal(check(msg,['CLIP_003']).error.code,'unknown_shot')
 assert.equal(check(msg.replace('002','001'),['CLIP_001']).error.code,'unknown_shot')
 assert.equal(check(msg+'复测确认丢字').error.code,'hard')
 scope.sourceNumbers.push(['036','S002'])
 assert.equal(check(msg).error.code,'unknown_shot')
})

test('timing citations allow a targeted editorial recheck only for exact script data with verified text counts',()=>{
 const block={scene_block_id:'S002',start_sec:0,end_sec:4,dialogue_ids:['D001'],timing_review:[],
   action_and_dialogue:[{type:'dialogue',speaker:'记者',line:'门还开吗？'}]}
 const script={scene_blocks:[block]}
 const quote='"start_sec":0,"end_sec":4,"dialogue_ids":["D001"],"timing_review":[]'
 const issue={issue_id:'S002-C01',location:'S002',original_content:quote,evidence:'台词五字',severity:'C'}
 const draft={overall_score:93,issues:[issue]}
 const msg='S002-C01：字数统计错误'
 const route={decision:'route',issues:[msg],patches:[],tickets:[{owner:'02',code:'source_conflict',message:msg,shot_ids:['S002']}]}
 const task=localFinding(doctorProjection(draft,script).draft,route,script)
 assert.equal(task.input.scene_context[0].turns[0].han_count,4)
 assert.equal(task.apply({issue_id:issue.issue_id,severity:'A'}),undefined)
 for(const bad of [quote.replace(':4',':5'),quote.replace('D001','D002'),quote+',"end_sec":4',quote+',"role":"owner"']){
   const projected=doctorProjection({issues:[{...issue,original_content:bad}]},script)
   assert.equal(localFinding(projected.draft,route,script),undefined)
 }
})

test('old adaptive snapshots retain their numbering on resume without a new splitter version',async()=>{
 const store=createRunStore(':memory:'),runId='old-split-compatibility'
 try{
   await runAutomatic({text,options,selection:{provider:'fixture',model:'offline'},runId},{store})
   const s=store.read(runId)
   assert.equal(s.cutVersion,5)
   assert.equal(s.preflight.shots.length,3)
   const lease=store.claim(runId)
   try{delete s.cutVersion;lease.save(s)}finally{lease.release()}
   await runAutomatic({runId,action:'resume'},{store})
   assert.equal(store.read(runId).preflight.shots.length,2)
 }finally{store.close()}
})

test('explicit hand closeup scopes the cast and places the reaction only on the later shot',()=>{
 const out=parts('贴地极特写，记者双手捡起话筒；随后切记者质问店长。','极特写→近景',[lines[0]],
   {cast:'记者（双手特写）、店长（反应）',expression:'记者指尖发白；店长垂下眼睛。'})
 assert.deepEqual(out.map(r=>r.refs),[['b'],['a','b']])
 assert.deepEqual(out.map(r=>r.dialogueIds),[[],['one']])
 assert.equal(out[1].cutPlan.fields.expression,'店长垂下眼睛')
})

test('a documented VO cue precedes the listener reaction, with the remaining countdown spoken once',()=>{
 const dialogue={...lines[1],text:'来，看镜头。3，2，1！',mode:'voice_over'}
 const shot={id:'S001',startSec:0,endSec:10,action:'店长举起相机；画面切入取景框，记者转头看向镜头，在“3、2、1”的倒数声中露出笑容。',
   refs:['a','b'],oii:{size:'中近景 → 取景框中景 → 取景框大特写',expression:'记者听见口令立刻调整角度',angle:'平视 / 取景框主观视角',movement:'固定镜头'}}
 const doc={...source,oii:true,shots:[shot],dialogues:[dialogue]}
 const master=[{id:'m',sourceShotId:shot.id,refs:shot.refs,action:shot.action,dialogueIds:[dialogue.id],eventIds:['e'],parts:[{action:shot.action}]}]
 const run=version=>planClips(doc,master,options,true,version)
 const p=run(2)
 assert.deepEqual(p.clips.map(c=>c.dialogue),['','来，看镜头。','3，2，1！'])
 assert.deepEqual(p.clips.map(c=>c.mode),['none','voice_over','voice_over'])
 assert.ok(p.clips[2].editSec>=3)
 assert.equal(p.clips.map(c=>c.dialogue).join(''),dialogue.text)
 assert.deepEqual(p.clips.slice(1).map(c=>c.refs),[['b'],['b']])
 assert.ok(!p.issues.some(i=>i.severity==='error'))
 assert.deepEqual(run(1).clips.map(c=>c.dialogue),['','',dialogue.text])
 shot.oii.expression='记者看着镜头'
 assert.deepEqual(run(2).clips.map(c=>c.dialogue),['','',dialogue.text])
})

test('a repeated pickup of the same object requires motion time, never a guessed prop quantity',()=>{
 const raw={id:'S001',startSec:0,endSec:4,refs:['a','b'],action:'贴地极特写，记者双手捡起几枚硬币；随后切记者开口问店长。',
   oii:{size:'极特写→近景',movement:'固定镜头',cast:'记者（双手特写）、店长（反应）',expression:'记者手指颤抖，把硬币一枚枚拢在掌心；店长抬眼。'}}
 const doc={...source,shots:[raw],oii:true,dialogues:[lines[0]]}
 const master=[{id:'m',refs:raw.refs,sourceShotId:raw.id,action:raw.action,eventIds:['e'],dialogueIds:['one'],parts:[{action:raw.action}]}]
 const run=version=>planClips(doc,master,options,true,version)
 const p=run(2)
 assert.equal(p.clips[0].minSec,3.5)
 assert.ok(p.clips[0].editSec>=3.5)
 assert.equal(p.clips[1].dialogue,lines[0].text)
 assert.match(p.clips[0].action,/几枚硬币/)
 assert.equal(run(1).clips[0].minSec,2)
 raw.oii.expression=raw.oii.expression.replace('硬币','纸片')
 assert.equal(run(2).clips[0].minSec,2)
})
