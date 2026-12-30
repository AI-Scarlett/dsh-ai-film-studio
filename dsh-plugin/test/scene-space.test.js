import test from 'node:test'
import assert from 'node:assert/strict'
import {validShotIR} from './fixtures/shot-ir.mjs'
import {mapShot,spaceText,screenMap,spatialSequence,spaceErrors,spatialBodyErrors,sceneSpaceErrors,layoutErrors,projectPoint} from '../src/production/scene-space.mjs'
import {sceneLight} from '../src/craft.mjs'
import {spatialFindings,spatialContract} from '../src/crew/spatial.mjs'
import {compileShotPrompt,compileProjectPrompts} from '../src/storyboard/video-prompt-compiler.mjs'
import {compileBoundaryFrame} from '../src/storyboard/image-prompt-compiler.mjs'
import {resolveFrameContinuity} from '../src/storyboard/prompt-linter.mjs'
import {edgeForPrompt} from '../src/crew/roles.mjs'
import {readSceneLayout} from '../src/storyboard/scene-reference.mjs'
import {buildShotMaster,masterCameraText} from '../src/production/shot-master.mjs'

const layout={
  points:{主座:[0,-2],西席:[-1,1],东席:[1,1],西格:[-1,0],中格:[0,0],东格:[1,0],柱子:[-2,2],书柜:[1,2],南门:[1,-6]},
  furniture:[{name:'椅子',count:3,places:['主座','西席','东席'],facing:'主座朝北，两客座并排朝南'}],
  slots:[{place:'西格',item:'平板'},{place:'中格',item:'考核表'},{place:'东格',item:'香炉'}],
  landmarks:['柱子','书柜','南门']
}
const front={eye:[0,-4],target:[0,0],hfov:75}
const back={eye:[0,4],target:[0,0],hfov:75}
const profile={eye:[5,1],target:[0,1],hfov:75}
const positions=[{character_id:'C1',world_mark:'西席',facing:'南',gaze_target:'主座',screen_side:'auto'},{character_id:'C2',world_mark:'东席',facing:'南',gaze_target:'主座',screen_side:'auto'}]
const asymmetry=[{owner:'C1',part:'侧镜框',side:'right',feature:'一颗红灯',absent:'灯'}]
const lock=view=>({layout,view,axis_id:'aisle',camera_side:'A',cut_type:'reframe',transition_reason:'从另一侧交代观察者视角',
  camera_anchor:view===front?'主座南侧':'客座北侧',camera_facing:view===front?'北墙':'南墙',match_in:'指尖停在桌沿',match_out:'指尖停在桌沿',positions,asymmetry,reference_ids:[]})
const names=k=>({C1:'小林',C2:'老白'}[k]||k)
const shot=(id,v,extra={})=>validShotIR({shot_id:id,action_phases:['0-2s','2-4s'].map((t,i)=>({...validShotIR().action_phases[0],t,motion:i?'指尖停稳':'抬起手指'})),character_ids:['C1','C2'],spatial_lock:lock(v),subjects:[...validShotIR().subjects.map(p=>({...p,name:'小林'})),{...validShotIR().subjects[0],asset_id:'C2',id:'C2',name:'老白'}],...extra})
const a=shot('s1',front),b=shot('s2',back)
const options={vendor:'happywan@replicate',modality:'t2v',deliveryKind:'prompt_text',toneStyle:'写实冷调'}
const ok=r=>assert.equal(r.status,'success',JSON.stringify([r.errors,r.format_check?.errors,r.compiled_prompt]).slice(0,1200))
test('fixed marks reproject actors, table slots and room landmarks together',()=>{
  const text=v=>spaceText(lock(v),names)
  assert.match(text(front),/小林（西席）在画左/)
  assert.match(text(back),/小林（西席）在画右/)
  assert.match(text(back),/老白（东席）在画左/)
  assert.match(text(back),/平板（西格）在画右/)
  assert.match(text(back),/背景书柜在画左/)
  assert.doesNotMatch(text(front),/南门/)
  assert.match(text(profile),/小林（西席）在画中远处/)
  assert.match(text(profile),/老白（东席）在画中近处/)
  for(const view of [front,back,profile])assert.match(text(view),/自身仅右侧镜框有一颗红灯，左侧镜框无灯/)
  assert.equal(projectPoint([2,2],back).side,'offscreen')
  assert.equal(projectPoint([0,-5],front).side,'offscreen')
  assert.equal(projectPoint([-3,1],{...front,hfov:20}).side,'offscreen')
  assert.equal(projectPoint([0,0],{...front,target:front.eye}),null)
  const slight={eye:[.5,-4],target:[0,1],hfov:65}
  assert.deepEqual(screenMap(lock(slight)).filter(x=>x.kind==='person').map(p=>p.side),['left','right'])
  assert.deepEqual(spatialFindings('04',{shots:[a,b]},[a,b]),[])
  assert.deepEqual(edgeForPrompt(b).spatial_lock.layout,layout)
  assert.deepEqual(positions.map(p=>p.screen_side),['auto','auto'])
})
test('station swaps, omissions after an insert, copied screen sides and geometry edits are rejected',()=>{
  const flip=structuredClone(b)
  flip.spatial_lock.positions.reverse().forEach((p,i)=>p.world_mark=positions[i].world_mark)
  const insert={shot_id:'other',scene_id:'outside',action:'风吹过树梢'}
  assert.match(spatialSequence([a,insert,flip]).map(f=>f.message).join(),/物理站位/)
  flip.action='两位客人起身换座'
  flip.spatial_lock.positions.forEach(p=>p.move_evidence='起身换座')
  assert.deepEqual(spatialSequence([a,flip]),[])
  const stale=structuredClone(b)
  stale.spatial_lock.positions=mapShot(a).spatial_lock.positions
  assert.match(spaceErrors(stale).join(),/投影/)
  stale.spatial_lock.layout.furniture[0].count=5
  assert.match(layoutErrors(stale.spatial_lock.layout).join(),/总数/)
  assert.match(spatialSequence([a,stale]).map(f=>f.message).join(),/更换/)
  assert.match(spatialSequence([a,insert,{...b,spatial_lock:{...lock(back),asymmetry:[]}}]).map(f=>f.message).join(),/单侧/)
  assert.match(spaceErrors({...a,spatial_lock:{positions}}).join(),/平面图|地标/)
  assert.match(sceneSpaceErrors({spatial_topology_locked:{layout},prompt:'房中有五把椅子'},layout).join(),/总数/)
  assert.deepEqual(sceneSpaceErrors({spatial_topology_locked:{layout},prompt:spaceText(lock(front),names)},layout),[])
  assert.equal(resolveFrameContinuity({...b,prev_shot_id:'s1'},{prevShot:a,modality:'i2v'}).mode,'independent_start_frame')
})
test('compiled text, crew master and keyframe use the same projected arrangement',()=>{
  const out=compileShotPrompt(b,{...options,prevShot:a})
  ok(out)
  const frame=compileBoundaryFrame(b,'start')
  const clip={id:'s2',durationSec:4,spatial:{lock:{...lock(back),optics:b}},bindings:[{id:'C1',name:'小林'},{id:'C2',name:'老白'}]}
  const master=buildShotMaster({},clip,options,'zh')
  for(const body of [out.compiled_prompt,frame.prompt_zh,masterCameraText(master,clip,'zh')]){
    assert.match(body,/小林（西席）在画右/)
    assert.match(body,/平板（西格）在画右/)
    assert.match(body,/左侧镜框无灯/)
  }
  assert.ok(spatialBodyErrors(out.compiled_prompt.replace('左侧镜框无灯','左侧镜框亮灯'),b.spatial_lock,names).length)
  const bad=compileShotPrompt({...b,composition:'小林在画左'},options)
  assert.equal(bad.status,'failed')
  const swapped=structuredClone(b)
  swapped.spatial_lock.positions[0].world_mark='主座'
  const results=compileProjectPrompts({shots:[a,{...a,shot_id:'i',scene_id:'other'},swapped]},options.vendor,options)
  assert.equal(results.at(-1).status,'failed')
})
test('a timed text cut gets its own first and last views and cannot borrow an earlier map',()=>{
  const cuts=[{...back,at:2,anchor:'客座北侧',facing:'南墙'}]
  const s={...a,spatial_lock:{...lock(front),cuts},action_phases:['0-2s','2-4s'].map((t,i)=>({...a.action_phases[0],t,motion:i?'指尖停稳':'抬起手指'}))}
  const out=compileShotPrompt(s,options)
  ok(out)
  assert.match(out.compiled_prompt,/0-2s.*小林（西席）在画左.*2-4s.*小林（西席）在画右/)
  assert.match(compileBoundaryFrame(s,'end').prompt_zh,/小林（西席）在画右/)
  assert.match(spatialBodyErrors(out.compiled_prompt.replace('小林（西席）在画右','小林（西席）在画左'),s.spatial_lock,names).join(),/2s/)
  assert.match(spaceErrors({...s,spatial_lock:{...s.spatial_lock,cuts:[{...cuts[0],at:1}]}}).join(),/时间戳/)
})
test('vision reads only the new admitted scene and rechecks evidence before acceptance',async()=>{
 const calls=[]
 const attachments={admitPromptContent:async ([r])=>[{type:'image',attachment:{mediaType:r.mediaType,attachmentId:'abc'}}]}
 const answer={layout,observation:'桌边有主座和两个客座',prompt:spaceText(lock(front)),prompt_en:'Three chairs around the desk'}
 const bridge={completeJson:async r=>{calls.push(r);return calls.length===1?answer:{matches:true,evidence:'北面有两把客椅',issues:[]}}}
 const out=await readSceneLayout({bridge,attachments,png:'raw'})
 assert.deepEqual(out.layout,layout)
 assert.equal(calls.length,2)
 assert.ok(calls.every(r=>r.sceneImage.attachmentId==='abc' && !r.prompt.includes('raw')))
 await assert.rejects(readSceneLayout({bridge,attachments:null,png:'raw'}),/看图/)
})

import {renderClip} from '../src/production/render.mjs'
import {planClips} from '../src/storyboard/clip-planner.mjs'
test('production crew timeline and single-take vendor planning preserve the requested views',()=>{
  const cuts=[{...back,at:2,anchor:'客座北侧',facing:'南墙'}]
  const s={...a,spatial_lock:{...lock(front),cuts}}
  const clip={id:'s1',action:'小林抬起手指，指尖停稳',durationSec:4,spatial:{sceneId:s.scene_id,lock:{...s.spatial_lock,optics:s}},
    shotIR:{director:s,camera:s},bindings:[{id:'C1',name:'小林',kind:'character'},{id:'C2',name:'老白',kind:'character'}],audio:{mode:'mute'}}
  const out=renderClip({toneStyle:'写实冷调'},clip,options)
  assert.deepEqual(out.issues.filter(r=>r.severity==='error'),[])
  assert.match(out.prompt,/0-2s.*小林（西席）在画左.*2-4s.*小林（西席）在画右/)
  const result=planClips([s],{vendor:'minimax-h3@api',modality:'t2v'})
  assert.deepEqual(result.shots.map(row=>row.spatial_lock.positions[0].screen_side),['left','right'])
  assert.ok(result.shots.every(row=>!row.spatial_lock.cuts && row.needs_ir_regeneration))
  assert.deepEqual(result.shots.map(row=>row.action),['抬起手指','指尖停稳'])
  assert.deepEqual(s.spatial_lock.cuts,cuts)
})
test('rejects camera motion as a move, contradictory prose, duplicates and missing locks, excluding voice only',()=>{
  const plain={...a,spatial_lock:null}
  assert.match(spaceErrors(plain).join(),/平面图/)
  assert.deepEqual(spaceErrors({...plain,dialogue_character_id:'C2',dialogue_mode:'voice_over'}),[])
  const move=structuredClone(b)
  move.spatial_lock.positions[0].world_mark='主座'
  move.action='摄影机向前移动'
  move.spatial_lock.positions[0].move_evidence='向前移动'
  assert.match(spatialSequence([a,move]).map(f=>f.message).join(),/物理站位/)
  const dup=structuredClone(layout)
  dup.points.东席=dup.points.西席
  assert.match(layoutErrors(dup).join(),/重复/)
  const base=spaceText(b.spatial_lock,names)
  for(const addition of ['画面左侧是小林','老白在画右','小林左侧镜框亮一颗红灯','画右的香炉'])assert.ok(spatialBodyErrors(base+'。'+addition,b.spatial_lock,names).length,addition)
  const swapped=base.replace('西格固定放平板','西格固定放香炉').replace('东格固定放香炉','东格固定放平板')
  assert.ok(sceneSpaceErrors({spatial_topology_locked:{layout},prompt:swapped},layout).length)
})

import {sceneProjectPatch} from '../src/storyboard/scene-reference.mjs'
test('a plate update preserves other scenes and cast without exporting local paths',()=>{
  const plate={id:'R',sha256:'new',file:'/local/path',name:'议事厅',spatial_topology_locked:{layout}}
  const original={revision:7,assets:{characters:[{id:'C1'}],scenes:[{id:'R',name:'议事厅',description:'旧布置'},{id:'R2',name:'门外'}]}}
  const patch=sceneProjectPatch(original,plate)
  assert.equal(patch.expected_revision,7)
  assert.deepEqual(patch.assets.characters,original.assets.characters)
  assert.deepEqual(patch.assets.scenes[1],original.assets.scenes[1])
  assert.equal(patch.assets.scenes[0].sha256,'new')
  assert.doesNotMatch(JSON.stringify(patch),/local|旧布置/)
  assert.equal(original.assets.scenes[0].description,'旧布置')
})
test('fixed points are invariant under a common rotation, translation and scale',()=>{
  const move=([x,y])=>[12-2*y,2*x-8]
  for(let n=0;n<24;n++){
    const angle=n*Math.PI/12
    const v={eye:[5*Math.cos(angle),5*Math.sin(angle)],target:[0,0],hfov:70}
    for(const p of Object.values(layout.points)){
      const left=projectPoint(p,v),right=projectPoint(move(p),{...v,eye:move(v.eye),target:move(v.target)})
      assert.equal(left.side,right.side)
      assert.ok(Math.abs(left.u-right.u)<1e-10)
    }
  }
  const contradiction={...a,spatial_lock:{...a.spatial_lock,camera_facing:'正南'}}
  assert.match(spaceErrors(contradiction).join(),/光轴不符/)
  assert.match(spaceErrors({...a,framing_must_include:['南门']}).join(),/取景范围外/)
  const hidden={...front,hidden:{西席:'被门框完全遮住'}}
  assert.equal(screenMap(lock(hidden)).find(r=>r.name==='C1').side,'offscreen')
  assert.match(spaceText(lock(hidden),names),/小林被遮挡不入画/)
})
test('an English rewrite must retain actor directions in every view',()=>{
  const cast=k=>({C1:'Lin',C2:'Bai'}[k]||k)
  const view={...lock(front),layout:{points:layout.points,furniture:[],slots:[],landmarks:[]},asymmetry:[]}
  assert.deepEqual(spatialBodyErrors('Lin at screen left, Bai at screen right.',view,cast,'en'),[])
  assert.ok(spatialBodyErrors('Lin at screen right, Bai at screen left.',view,cast,'en').length)
})
test('a still-visible seated person cannot disappear on a cut, while occlusion and real exits are respected',()=>{
  const single=shot('s2',back,{character_ids:['C1'],subjects:[a.subjects[0]],spatial_lock:{...lock(back),positions:[positions[0]]}})
  assert.match(spatialSequence([a,single]).map(r=>r.message).join(),/C2 仍在取景内的东席/)
  const occluded=structuredClone(single)
  occluded.spatial_lock.view.hidden={东席:'被前景立柱完全遮挡'}
  assert.deepEqual(spatialSequence([a,occluded]),[])
  assert.match(spatialSequence([a,occluded,single]).map(r=>r.message).join(),/C2 仍在取景内/)
  const leave=structuredClone(a)
  leave.action='老白走出房间'
  leave.spatial_lock.positions[1].exit_evidence=leave.action
  assert.deepEqual(spatialSequence([leave,single]),[])
  leave.action='老白并未走出房间'
  assert.match(spatialSequence([leave,single]).map(r=>r.message).join(),/exit_evidence/)
})
test('physical structure, door use, visible sides and unilateral lights are separate locks',()=>{
  const detailed=structuredClone(layout)
  detailed.points.东沿=[1.25,0]
  detailed.points.东墙格栅=[3,0]
  detailed.landmarks.push('东墙格栅')
  detailed.openings=[{place:'东墙格栅',kind:'门窗',operation:'向外推开',passable:true}]
  detailed.slots.push({place:'东沿',item:'紫金钵盂',structure:'敞口',forbidden:'盖',adjacent:'东格'})
  const one={...lock(front),layout:detailed}
  const body=spaceText(one,names)
  assert.deepEqual(layoutErrors(detailed),[])
  assert.deepEqual(spatialBodyErrors(body,one,names),[])
  assert.match(body,/全场仅3把椅子.*东沿固定放紫金钵盂，敞口，无盖，紧邻香炉.*东墙格栅为门窗（向外推开，可通行）/u)
  assert.match(spaceText({...one,view:back},names),/紫金钵盂（东沿）在画左/u)
  for(const bad of ['小林双侧亮红灯','小林左侧镜框亮起红灯','紫金钵盂带有金盖','拿走紫金钵盂','东墙格栅固定封死','紫金钵盂在西格']){
    assert.ok(spatialBodyErrors(body+'。'+bad,one,names).length,bad)
  }
  const other=structuredClone(one)
  other.layout.openings[0]={place:'东墙格栅',kind:'窗',operation:'固定',passable:false}
  const late={...b,spatial_lock:other,action:'小林从东墙格栅走出'}
  assert.match(spatialSequence([{...a,spatial_lock:one},late]).map(x=>x.message).join(),/固定平面图/u)
  assert.match(spaceErrors(late).join(),/不可作为通道/u)
  assert.match(layoutErrors({...detailed,openings:[]}).join(),/格栅/u)
  assert.match(spatialBodyErrors(body+'。0-2s 小林起身。2-4s 切至近景',one,names).join(),/未登记/u)
})
test('masks crossing an internal cut are trimmed and rebased when splitting by view',()=>{
  const s={...a,post_masks:[{target:'纸面',start_sec:1,end_sec:3}],spatial_lock:{...lock(front),cuts:[{...back,at:2,anchor:'客座北侧',facing:'南墙'}]}}
  const {shots}=planClips([s],{vendor:'minimax-h3@api',modality:'t2v'})
  assert.deepEqual(shots.map(x=>x.post_masks.map(m=>[m.start_sec,m.end_sec])),[[[1,2]],[[0,1]]])
})

test('art treats an empty openings list as a scoped register and the eye as a per-shot coordinate',()=>{
  for(const brief of [sceneLight,spatialContract('08').geometry]){
    assert.match(brief,/openings=\[\] 表示本场未登记/u)
    assert.match(brief,/逐镜机位 view\.eye 可变/u)
    assert.match(brief,/开合或依赖具体窗户采光，仍须核对/u)
    assert.doesNotMatch(brief,/只有确实不存在/u)
  }
  const room={points:{教室后墙:[0,4],机位点:[0,-3]},landmarks:['教室后墙'],openings:[],furniture:[],slots:[]}
  assert.deepEqual(layoutErrors(room),[])
  const missing={...room,points:{...room.points,落地窗:[1,4]},landmarks:['教室后墙','落地窗']}
  assert.match(layoutErrors(missing).join(),/缺门窗/u)
  assert.match(layoutErrors({...missing,openings:[{place:'落地窗',kind:'窗',operation:'固定',passable:true}]}).join(),/通行能力无效/u)
})
