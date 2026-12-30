import test from 'node:test'
import assert from 'node:assert/strict'
import {stagePerformance,planGroups,physicalBeats,stagingDefects,actionLimit} from '../src/storyboard/staging.mjs'
import {countActions} from '../src/storyboard/shot-contract.mjs'
import {validateShotForDelivery} from '../src/storyboard/validate-shot.mjs'
import {planClips} from '../src/production/planner.mjs'
import {planProduction} from '../src/production/plan.mjs'
import {draftProject} from '../src/production/automatic.mjs'
import {auditDelivery,parsePack} from '../src/production/audit.mjs'
import {opticsErrors} from '../src/production/optics.mjs'
import {ROLES,buildCrewContext} from '../src/crew/roles.mjs'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {validShotIR} from './fixtures/shot-ir.mjs'

const stage=(action,windowSec,more={})=>stagePerformance({action,windowSec,...more})
const groups=(action,sourceSec,more={})=>planGroups(action,{maxSec:12,maxActions:3,sourceSec,...more})
const options={vendor:'minimax-h3@api',approvalMode:'automatic'}
const action='摄影师掏出相机，半蹲在墙旁，擦去眼泪、双手举起相机对准女孩'
function timed(action,seconds,{camera='固定机位',extra={},version=3}={}){
  const shot={id:'S001',startSec:0,endSec:seconds,action,camera,refs:[],oii:{movement:camera}}
  const master=[{id:'M1',sourceShotId:shot.id,refs:[],action,camera,dialogueIds:[],eventIds:['e'],parts:[{action}]}]
  return planClips({oii:true,shots:[shot],events:[{id:'e',action}],dialogues:[]},master,{...options,...extra},true,version)
}

test('schedule related goals, never split a reach, a handover or a travelling reaction into tiny cuts',()=>{
  assert.deepEqual([2,3,3.999,4,5,5.999,6,10].map(actionLimit),[1,1,1,2,2,2,3,3])
  assert.deepEqual(groups(action,9),['摄影师掏出相机，半蹲在墙旁','擦去眼泪、双手举起相机对准女孩'])
  assert.equal(physicalBeats('他一边走一边回头微笑，眼里含泪').length,1)
  assert.equal(physicalBeats('他伸手，拿起杯子，眼中含泪').length,1)
  assert.equal(physicalBeats('他准备起身，没有拿起杯子，说“站起身，走开，关门”').length,0)
  assert.equal(physicalBeats('他站在窗前，背景中放着打开的纸箱，桌上是他拿起过的书').length,0)
  assert.equal(physicalBeats('他左手扶住包口，右手掏出相机，在柜台边半蹲').length,2)
  assert.equal(physicalBeats('他保持半蹲，擦去眼泪，双手举机').length,2)
  assert.equal(physicalBeats('第一拍听到倒数，第二拍展开笑容，最后一拍保持微笑，不再转头').length,0)
  assert.equal(physicalBeats('右手接住物件重量，左手擦去眼泪，双手举机').length,2)
  assert.equal(physicalBeats('他转身拿起钥匙走向门口关门').length,4)
  assert.deepEqual(groups('他走到柜台，伸手将照片递给店主，店主接过照片',9),
    ['他走到柜台','伸手将照片递给店主，店主接过照片'])
  assert.deepEqual(groups('她举起右手将照片递过柜台，店主接过照片',3),['她举起右手将照片递过柜台，店主接过照片'])
  assert.ok(stage('她一枚枚捡起硬币',5).minimumSec>stage('她捡起硬币',5).minimumSec)
})

test('camera choice and motion timing follow visibility, travel, voice and reaction cues',()=>{
  const travel=stage('客人走向柜台',5)
  assert.equal(travel.camera.primary,'follow')
  assert.equal(travel.timeline[0].startSec,travel.camera.startSec)
  assert.equal(stage('客人走向柜台',3).camera.primary,'static')
  assert.equal(stage('客人走向柜台',5,{speaking:true}).camera.primary,'static')
  assert.equal(stage('女孩捡起硬币',5,{framing:'手部特写'}).camera.primary,'static')
  const push=stage('女孩笑容消失，眼里含泪',5)
  assert.equal(push.camera.primary,'push')
  assert.ok(push.camera.startSec>0 && push.camera.endSec<push.windowSec)
  assert.equal(stage('女孩眼里含泪',3).camera.primary,'static')
  assert.equal(stage('女孩眼里含泪',5,{sourceMove:'固定镜头'}).camera.primary,'static')
  const one=stage('客人走向柜台，递给店主钥匙',8,{sourceMove:'一镜到底，跟拍'})
  assert.equal(one.camera.primary,'follow')
  assert.ok(one.camera.endSec<=one.timeline[1].startSec)
  assert.ok(one.timeline[1].endSec<one.windowSec)
  assert.ok(stage('走过7米',10).minimumSec>stage('走过3米',10).minimumSec)
  assert.ok(stage('慢慢走过7米',10).minimumSec>stage('跑过7米',10).minimumSec)
})

test('explicit speech triggers reserve serial time, ordinary speech and action may overlap',()=>{
  const speak=action=>stage(action,6,{speaking:true,speechSec:2})
  const first=speak('他说完后转身'),last=speak('他转身后才开口'),both=speak('他转身说话')
  assert.ok(first.timeline[0].startSec>=first.speech.endSec)
  assert.ok(last.speech.startSec>=last.timeline[0].endSec)
  assert.ok(both.minimumSec<Math.min(first.minimumSec,last.minimumSec))
  assert.ok(both.speech.startSec<both.timeline[0].endSec)
})

test('editable takes pay for each landing, fixed time and continuous shots keep the source and expose infeasibility',()=>{
  const p=timed(action,3)
  assert.equal(p.clips.length,4)
  assert.equal(p.clips.map(c=>c.action).join(''),action.replace(/[，、]/gu,''))
  assert.ok(p.clips.every(c=>c.editSec>=c.minSec && c.editSec<=c.durationSec && c.staging.timeline.length<=c.staging.limit))
  assert.ok(p.totalSec>3 && p.issues.some(i=>i.code==='auto_retime'))
  for(const extra of [{preserveSourceTiming:true},{locks:{shotDuration:true}},{locks:{shotCount:true}},{locks:{camera:true}}]){
    const locked=timed(action,3,{extra})
    assert.equal(locked.clips.length,1)
    assert.ok(locked.issues.some(i=>i.code==='staging_window' && i.severity==='error'))
  }
  const one=timed(action,3,{camera:'一镜到底，固定镜头'})
  assert.equal(one.clips.length,1)
  assert.equal(one.clips[0].action,action)
  assert.ok(one.issues.some(i=>i.code==='staging_window'))
  const legacy=timed(action,3,{version:2})
  assert.ok(legacy.clips.every(c=>!c.staging))
})

test('a split assigns the travel to the correct part and never repeats a camera path or spoken cue',()=>{
  const p=timed('他走到柜台，递给店主钥匙，店主接过钥匙',8,{camera:'侧面跟拍'})
  assert.deepEqual(p.clips.map(c=>c.staging.camera.primary),['follow','static'])
  assert.doesNotMatch(p.clips[1].camera,/跟拍/u)
  const events=[{id:'e',line:10,action:'他走到柜台，递给店主钥匙，店主接过钥匙'}]
  const dialogues=[{id:'d',speaker:'客人',mode:'on_screen',line:11,text:'给你。'}]
  const master=[{id:'m',sceneLine:1,line:10,refs:[],action:events[0].action,eventIds:['e'],dialogueIds:['d']}]
  const auto=planClips({events,dialogues,shots:[]},master,options,true)
  assert.deepEqual(auto.clips.map(c=>c.dialogue),['','给你。'])
})

test('delivery uses the edit window, structured verbs and the real camera cost',()=>{
  assert.equal(countActions({actions:[{verb:'伸手拿起纸条'}],action:'拿起纸条，表情凝重'}),1)
  const body='他拿起纸条，转身走向门口'
  for(const edit of [{action:body},{actions:[{...validShotIR().actions[0],verb:body}]}]){
    const result=validateShotForDelivery(validShotIR({...edit,duration_sec:8,edit_sec:3}))
    assert.match(result.errors.join(' '),/动作预算/u)
  }
  const orbit=validateShotForDelivery(validShotIR({duration_sec:3,camera:'环绕',camera_motion:{primary:'orbit',relation:'simultaneous'}}))
  assert.match(orbit.errors.join(' '),/动作与运镜/u)
})

test('a single schedule reaches each production role, remains outside the payload and is enforced on final prose',async()=>{
  const text=['角色 A：店主','场景1A：书店（内部视角）：暖光。','镜头 01','时间：时长 3s｜开始 00:00.000｜结束 00:03.000',
    '画面描述：店主捡起一本书。','场景：书店','角色：店主','台词对白：无','景别：近景','运镜方法：固定镜头'].join('\n')
  const p=await planProduction({text,options},{adaptive:true}),c=p.clips[0]
  assert.equal(c.durationSec,4)
  assert.equal(c.staging.windowSec,3)
  assert.match(p.markdown,/调度预排/u)
  assert.doesNotMatch(c.prompt,/调度预排|staging|windowSec/u)
  assert.equal(parsePack(p.markdown)[0].prompt,c.prompt)
  const project=draftProject(p,{text,runId:'t',options})
  for(const id of ['04','05','06','11','12']){
    const director={shot_id:c.id,staging:{limit:99},edit_sec:99,duration_sec:99}
    const {context}=buildCrewContext(ROLES.find(r=>r.id===id),project,{outputs:{'04':{data:{shots:[director]}}}})
    assert.deepEqual(context.shots[0].staging,c.staging)
    assert.equal(context.shots[0].edit_sec,3)
    assert.equal(context.shots[0].duration_sec,4)
  }
  const bad={...c,prompt:c.prompt.replace(/^detailed_description:.*$/mu,'detailed_description: 店主起身，拿起书，走向门口。')}
  assert.ok(auditDelivery(p.source,[bad],options).issues.some(i=>i.code==='staging_conflict' && i.responsible_agent==='11'))
})

test('director rejection can support a new timing check but cannot authorize the cut',async()=>{
 const row={shot_id:'K1',action:'孩子扶床起身'}
 const message='K1 起身至少需2.1秒，请重新核算。'
 const bridge={stageReview:true,completeJson:async()=>({decision:'route',issues:[message],patches:[],
   tickets:[{owner:'02',code:'timing',message,shot_ids:['K1']}]})}
 for(const rows of [[row],[row,row],[{...row,shot_id:'K2'}]]){
   await assert.rejects(reviewCrewBatch({role:ROLES.find(r=>r.id==='04'),selection:{provider:'test',model:'fixture'},
     bridge,autoDraft:true,batch:[{shot_id:'K1',staging:stage('孩子下床',1.25)}],
     draft:{status:'REVISION_REQUIRED',shots:rows},vendor:options.vendor,checkShot:()=>[]}),
   e=>e.code==='STAGE_REVIEW_BLOCKED' && e.report.tickets[0].code==='timing' &&
     (rows.length===1 && rows[0]===row?e.directorActions.get('K1')===row.action:!e.directorActions))
 }
})

test('a camera conflict is returned to photography for scoped repair and another review',async()=>{
  const staging=stage('他将书递给店主',4)
  const shot={shot_id:'K1',staging}
  const row={shot_id:'K1',focal_length:'50mm',shot_size:'中景',composition:'居中构图',focus_target:'店主',depth_of_field:'深景深',lighting:'侧窗光',lighting_contrast:'中反差',light_quality:'柔光',shadow_detail:'右侧留浅影',color_temperature:'5200K',aperture:'f/4',camera_height:'齐胸',camera_angle:'平视',
    framing_must_include:['手','书'],camera_motion:{primary:'环绕'}}
  const bridge={stageReview:true,completeJson:async req=>{
    const p=JSON.parse(req.prompt)
    if(!p.errors.length)return {decision:'pass',patches:[],issues:[]}
    assert.match(p.errors.join(''),/K1 取用 4 秒.*固定机位/u)
    return {decision:'repair',issues:p.errors,patches:[{basis:'source',path:['shot_camera_specs',0,'camera_motion','primary'],value:'固定机位'}]}
  }}
  const {draft,report}=await reviewCrewBatch({role:ROLES.find(r=>r.id==='05'),selection:{provider:'test',model:'fixture'},
    bridge,autoDraft:true,batch:[shot],draft:{shot_camera_specs:[row]},vendor:options.vendor,checkShot:()=>[]})
  assert.equal(report.status,'passed')
  assert.equal(report.attempts,2)
  assert.equal(draft.shot_camera_specs[0].camera_motion.primary,'固定机位')
  assert.deepEqual(stagingDefects(staging,{primary:'固定机位'}),[])
})

test('photography repairs a premature camera path without moving the actor or the end of the shot',async()=>{
  const staging=stage('他起身，走向门口',6,{sourceMove:'同向跟拍'})
  const shot={shot_id:'K1',staging}
  const row={shot_id:'K1',focal_length:'50mm',shot_size:'中景',composition:'居中构图',focus_target:'店主',depth_of_field:'深景深',lighting:'侧窗光',lighting_contrast:'中反差',light_quality:'柔光',shadow_detail:'右侧留浅影',color_temperature:'5200K',aperture:'f/4',camera_height:'齐胸',camera_angle:'平视',
    framing_must_include:['门口'],camera_motion:{primary:'跟拍',speed:'匀速',start_framing:'桌旁中景',end_framing:'门边中景',path:'0至4秒跟拍，到门口停稳'}}
  const path='1.75–4.55秒同向跟拍，4.55至6秒停稳，不再跟随，也不环绕'
  const bridge={stageReview:true,completeJson:async req=>{
    const p=JSON.parse(req.prompt)
    if(!p.errors.length)return {decision:'pass',patches:[],issues:[]}
    assert.match(p.errors.join(''),/K1 运镜路径.*1.75–4.55/u)
    return {decision:'repair',issues:p.errors,patches:[{basis:'source',path:['shot_camera_specs',0,'camera_motion','path'],value:path}]}
  }}
  const {draft,report}=await reviewCrewBatch({role:ROLES.find(r=>r.id==='05'),selection:{provider:'test',model:'fixture'},
    bridge,autoDraft:true,batch:[shot],draft:{shot_camera_specs:[row]},vendor:options.vendor,checkShot:()=>[]})
  assert.equal(report.status,'passed')
  assert.equal(report.attempts,2)
  assert.equal(draft.shot_camera_specs[0].camera_motion.path,path)
  assert.equal(staging.camera.startSec,staging.timeline[1].startSec)
  assert.ok(stagingDefects(staging,{primary:'跟拍',path:'1.75至5.5秒同向跟拍'}).length)
  assert.ok(stagingDefects(staging,{primary:'跟拍',path:'同向跟拍，随后环绕'}).length)
  assert.deepEqual(stagingDefects(stage('他点头',3),{primary:'固定机位',path:'机位距门1.2–1.5米，不跟随手腕移动'}),[])
})

test('camera negation ends at the next positive instruction, and padding cannot contain a new action',()=>{
  const fixed=path=>opticsErrors({camera_motion:{primary:'固定机位',path}}).filter(e=>e.includes('固定机位'))
  assert.deepEqual(fixed('沿用落幅，不随双手举机上摇或横移，取景器贴眼后维持原画框。'),[])
  assert.ok(fixed('不随双手上摇或横移，随后向前推进').length)
  const plan=stage('他拿起书',3)
  const check=action=>stagingDefects(plan,{microTimeline:[{time:'3.0–4.0秒',action}]})
  assert.deepEqual(check('保持举书的收势'),[])
  assert.ok(check('转身走开').length)
})

test('a spoken cue precedes the visual response and a counted reaction has a visible tail',()=>{
  const turn=stage('她转头望向镜头',1.6,{speechSec:1.053,voiceCue:true})
  assert.ok(turn.speech.startSec<turn.timeline[0].startSec)
  const end=stage('她在倒数声中露出笑容',3,{speechSec:0.79,voiceCue:true,countdown:true})
  assert.equal(end.speech.endSec,2.5)
  assert.equal(end.timeline[0].endSec,end.speech.endSec)
  assert.equal(end.settleSec,0.5)
})

test('a support pose and the direction of a lens are not extra steps, a new prop operation is',()=>{
  const plan=stage('摄影师擦去眼泪，举起相机',4)
  const action='摄影师在墙旁半蹲，左手轻擦眼角，双手举机至眼前，镜筒随举机落定，镜头指向右下方。'
  assert.deepEqual(stagingDefects(plan,{action}),[])
  assert.equal(physicalBeats('右手提起相机，屈膝半蹲。摄影师在墙旁半蹲落稳').length,2)
  assert.ok(stagingDefects(plan,{action:action+'再放下相机。'}).length)
})

test('a hands-only insert precedes the visible mouth, preserving the exact utterance and voice-over intent',()=>{
  const events=[{id:'e',line:10,action:'他捧起一叠纸'}]
  const master=[{id:'m',sceneLine:1,line:10,camera:'手部特写',refs:[],action:events[0].action,eventIds:['e'],dialogueIds:['d']}]
  const run=mode=>planClips({events,shots:[],dialogues:[{id:'d',speaker:'店主',mode,line:11,text:'这是收据。'}]},master,options,true)
  const visible=run('on_screen').clips
  assert.deepEqual(visible.map(c=>c.dialogue),['','这是收据。'])
  assert.deepEqual(visible.map(c=>c.camera),['手部特写','平视近景'])
  assert.equal(visible[1].staging.camera.primary,'static')
  assert.equal(run('voice_over').clips.length,1)
  assert.equal(run('voice_over').clips[0].mode,'voice_over')
})

test('a move shares only the phase that motivates it, with a stable interval before a transfer',()=>{
  const action='他起身，走向门口'
  const follow=stage(action,6,{sourceMove:'同向跟拍'})
  assert.equal(follow.camera.startSec,follow.timeline[1].startSec)
  assert.equal(follow.camera.endSec,follow.timeline[1].endSec)
  assert.equal(follow.minimumSec,4.9)
  assert.deepEqual(groups(action,4.5,{sourceMove:'跟拍'}),['他起身','走向门口'])
  assert.deepEqual(groups(action,4.5,{sourceMove:'固定机位'}),[action])
  const handover=stage('他走进画面，递给店主铜杯',7,{sourceMove:'跟拍'})
  assert.equal(handover.timeline[1].startSec-handover.camera.endSec,0.25)
  const crouch=stage('他蹲下，放下包',5,{sourceMove:'下摇'})
  assert.equal(crouch.camera.endSec,crouch.timeline[0].endSec)
  assert.equal(stage('后退半步，鞠躬',5).camera.primary,'static')
  assert.equal(physicalBeats('她向门口走去，边走边说话').length,1)
  assert.ok(stage('走向收银台',6,{sourceMove:'跟拍',sequential:true}).minimumSec>5)
  assert.ok(stagingDefects(follow,{primary:'环绕'}).length)
  assert.ok(stagingDefects(stage('走向街口',3),{action:'他走过十字路口，走过8米'}).length)
  assert.ok(stagingDefects(stage('走向街口',3),{action:'他走过8米'}).length)
})

test('two speakers sharing an original path do not start the same camera move twice',()=>{
  const camera='中近景；缓慢推近'
  const parts=[{action:'他掏出信封',camera,dialogueIds:['a']},{action:'她眼里含泪',camera,dialogueIds:['b']}]
  const master=[{id:'M1',sourceShotId:'S1',action:'掏出信封，她眼里含泪',camera,parts,refs:[],eventIds:[],dialogueIds:['a','b']}]
  const source={oii:true,shots:[{id:'S1',startSec:0,endSec:10,oii:{movement:'缓慢推近'}}],
    dialogues:[{id:'a',speaker:'旅客',mode:'on_screen',text:'信。'},{id:'b',speaker:'店主',mode:'on_screen',text:'谢谢。'}]}
  const p=planClips(source,master,options,true)
  assert.deepEqual(p.clips.map(c=>c.staging.camera.primary),['static','push'])
  assert.equal(p.clips[0].camera,'中近景；固定机位')
  assert.equal(parts[0].camera,camera)
  const shout=stage('她冲出门口，张开双臂，面向众人哭喊',9,{sourceMove:'跟拍',speaking:true,speechSec:3})
  assert.ok(shout.speech.startSec>=shout.timeline.at(-1).endSec)
  assert.ok(shout.camera.endSec<=shout.timeline.at(-1).startSec)
})

test('visible speech waits for the same actor to finish chewing, with no delay for another speaker or VO',()=>{
  const talk={speaking:true,speechSec:2,speaker:'店主',cast:['店主','伙计']}
  const cue='店主嘴里正咀嚼烤肉，瞪眼看向伙计'
  const same=stage(cue,6,talk)
  assert.equal(same.timeline[0].kind,'mouth')
  assert.ok(same.speech.startSec>same.timeline[0].endSec)
  assert.equal(stage(cue,6,{...talk,speaker:'伙计'}).speech.startSec,0.25)
  assert.equal(stage(cue,6,{...talk,speaking:false}).speech.startSec,0.25)
  const after=stage('店主说完后喝了一口茶',6,talk)
  assert.ok(after.timeline[0].startSec>=after.speech.endSec)
  assert.equal(physicalBeats('客人咬了咬下唇，咽下委屈').length,0)
})

test('serial voice overflow uses an adjacent take on the correct side of the action',()=>{
  const line={id:'d',speaker:'店主',mode:'on_screen',line:3,text:'这本书留给孩子。'}
  const plan=(action,locks={})=>planClips({shots:[],dialogues:[line],events:[{id:'e',action}]},
    [{id:'m',action,camera:'中近景',eventIds:['e'],dialogueIds:['d'],refs:[]}],{...options,maxSec:4,locks},true)
  for(const [action,index] of [['店主咀嚼着面包',1],['店主说完后喝下一口茶',0]]){
    const p=plan(action)
    assert.equal(p.clips.length,2)
    assert.equal(p.clips[index].dialogue,line.text)
    assert.equal(p.clips[1-index].action,action)
    assert.equal(p.clips[1-index].dialogue,'')
    assert.ok(p.clips.every(c=>c.staging.minimumSec<=c.durationSec))
    const locked=plan(action,{shotCount:true})
    assert.equal(locked.clips.length,1)
    assert.ok(locked.issues.some(i=>i.code==='staging_window'))
  }
})

test('preparing a wipe and the wipe itself share a hand and purpose',()=>{
  const planned=stage('摄影师擦去眼泪，双手举机',4)
  const cue='摄影师抬起左手用指腹轻擦一次眼角，右手握稳手柄，左掌落到镜头下方托实后双手共同举机'
  assert.deepEqual(physicalBeats(cue).map(b=>b.verb),['轻擦','举机'])
  assert.deepEqual(physicalBeats('左手用指腹轻擦一次泪水，双手共同将相机举至眼前').map(b=>b.verb),['轻擦','举至'])
  assert.deepEqual(stagingDefects(planned,{action:cue}),[])
  for(const text of ['抬起左手，右手轻擦眼角','抬起左手，随后轻擦眼角']){
    assert.equal(physicalBeats(text).length,2)
  }
})

test('review sees the exact rendered timing cue once and still sees conflicting or duplicated instructions',()=>{
  const shot={shot_id:'K1',duration_sec:4,edit_sec:1.6,dialogue:'你好',staging:stage('他转头',1.6)}
  const cue='前1.6秒完成本镜动作和对白，余下时间保持收势'
  const role=ROLES.find(r=>r.id==='12')
  for(const prompt of [cue,cue.repeat(2),cue.replace('1.6','3')]){
    const project={auto_draft:true,shots:[shot],final_segments:[{shot_id:'K1',compiled_prompt:prompt}]}
    const {context}=buildCrewContext(role,project,{outputs:{}})
    const segment=context.final_segments[0]
    assert.equal(segment.compiled_prompt,prompt)
    assert.equal(segment.render_cue,prompt===cue?cue:undefined)
  }
})

test('arrival, handover, multiple strides and a running gesture retain physical time',()=>{
  assert.equal(stage('小乐把一盒饭递到爷爷手里',1.335).minimumSec,3.15)
  assert.equal(stage('多日不见，小乐找到快餐店门前',1.335).minimumSec,2.8)
  assert.equal(physicalBeats('她找到解决问题的答案，没有递到对方手里').length,0)
  assert.ok(stage('一步一步走出几步',2).minimumSec>stage('走出一步',2).minimumSec)
  assert.deepEqual(stage('小乐张开双臂朝爷爷飞奔，激动地高喊',1.67).timeline.map(x=>x.kind),['gesture','travel'])
  assert.equal(physicalBeats('小乐伸手把饭递到爷爷手里，爷爷接过饭').length,1)
  const evidence=[{cue:'赶至门外',kind:'travel'},{cue:'伸出双手',kind:'gesture'}]
  const beats=physicalBeats('他伸出双手赶至门外','',evidence)
  assert.deepEqual(beats.map(b=>b.kind),['gesture','travel'])
  assert.equal(beats[1].start,beats[0].end)
  assert.equal(physicalBeats('他没有赶至门外','',evidence).length,0)
})

test('splitting a handover carries the unique giver without fabricating an actor across events',async()=>{
 const run=action=>planProduction({text:'《白色袋子》\n角色1：小乐\n角色2：流浪爷爷\n道具1：白色塑料袋\n第1场\n场景：快餐店门口\n'+action,
   options:{vendor:'seedance25@vercel-gateway',modality:'ref_video',targetSec:6,maxSec:4}},{adaptive:true})
 const r=await run('小乐从屋里取出饭菜，跑出门，把白色塑料袋递给流浪爷爷。')
 assert.deepEqual(r.clips.map(c=>c.spatial.people.slice().sort()),[['C001'],['C001'],['C001','C002']])
 assert.equal(r.clips[2].action,'把白色塑料袋递给流浪爷爷')
 for(const action of ['小乐跑出门。\n流浪爷爷接过白色塑料袋。','小乐和流浪爷爷跑出门，把白色塑料袋递给路人。','小乐跑出门，流浪爷爷接过白色塑料袋。']){
   const q=await run(action)
   assert.ok(!q.clips.some(c=>c.continuingActor))
 }
})

test('05 review requests missing focus, depth and motion endpoints only for the affected shot and rechecks it',async()=>{
  const base={focal_length:'40mm',aperture:'f/5.6',camera_height:'齐肩',camera_angle:'平视',composition:'双人居中',
    lighting:{key_light:'门外侧光'},lighting_contrast:'中反差',light_quality:'柔光',shadow_detail:'右侧留浅影',color_temperature:'5000K',framing_must_include:['店主']}
  const locked={...base,shot_id:'A',camera_motion:{primary:'固定机位'},focus_target:'店主的脸',depth_of_field:'深景深'}
  const affected={...base,shot_id:'B',camera_motion:{primary:'推近',speed:'匀速',path:'抬眼时沿光轴前移'}}
  const draft={shot_camera_specs:[locked,affected]},original=structuredClone(draft)
  const bridge={stageReview:true,completeJson:async req=>{
    const {errors}=JSON.parse(req.prompt)
    if(!errors.length)return {decision:'pass',patches:[],issues:[]}
    assert.ok(errors.every(e=>e.startsWith('B ')),JSON.stringify(errors))
    const fields={focus_target:'店主眼睛',depth_of_field:'浅景深，门框虚化',start_framing:'双人中景',end_framing:'店主近景'}
    const patches=Object.entries(fields).map(([k,value])=>{
      assert.ok(errors.some(e=>e.includes(k)),k)
      return {basis:'creative',path:['shot_camera_specs',1,...(k.endsWith('_framing')?['camera_motion']:[]),k],value}
    })
    return {decision:'repair',issues:errors,patches}
  }}
  const result=await reviewCrewBatch({role:ROLES.find(r=>r.id==='05'),selection:{provider:'test',model:'fixture'},
    bridge,autoDraft:true,batch:['A','B'].map(shot_id=>({shot_id,shot_size_intent:'中景'})),draft,vendor:options.vendor,checkShot:()=>[]})
  assert.equal(result.report.status,'passed');assert.equal(result.report.attempts,2)
  assert.deepEqual(draft,original);assert.deepEqual(result.draft.shot_camera_specs[0],locked)
  assert.equal(result.draft.shot_camera_specs[1].camera_motion.end_framing,'店主近景')
})

test('目光交接与接话不产生实物交接的 3.15 秒，不能抹去稍后的真实交接',async()=>{
 const {stagingDefects}=await import('../src/storyboard/staging.mjs')
 const staging={windowSec:3.086,limit:1,timeline:[]}
 for(const action of ['二人目光交接。','与对方视线短暂交接','眼神交接后停住','两人目光在空中交接，随即移开','接过话头','接过对方的话，轻声回答','接住对方的赞许','接住来人的目光']){
   assert.deepEqual(physicalBeats(action),[],action)
   assert.deepEqual(stagingDefects(staging,{action}),[],action)
 }
 for(const [action,verb] of [
   ['目光交接后，接过酒杯','接过'],['视线交接，递给同伴一封信','递给'],
   ['两人避开目光交接钥匙','交接'],['两人交接','交接'],['接过话筒','接过'],
   ['接住对方的话筒','接住'],['接住钱袋后目光移向门外','接住'],
   ['接住茶杯时视线落在桌上','接住'],['接住递来的信后情绪平复','接住'],
   ['接过话头后接过账本','接过'],['接过对方的话剧票','接过']
 ]){
   assert.deepEqual(physicalBeats(action).map(b=>b.verb),[verb],action)
   assert.match(stagingDefects(staging,{action})[0],/3\.15/u,action)
 }
})
