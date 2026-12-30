import test from 'node:test'
import assert from 'node:assert/strict'
import {cameraRisks} from '../src/production/camera-risks.mjs'

function risk({actor={},eye=[-4,-4],camera='固定',id='A',cuts=[]}={}){
  return cameraRisks({shot_id:'C1',camera,spatial_lock:{layout:{points:{甲:[-1,0],乙:[1,0],丙:[-2,-1]}},
    view:{eye},cuts,positions:[{character_id:'A',world_mark:'甲',facing:'朝北并可侧向乙',gaze_target:'乙',...actor}]}},id)
}
test('use actor as origin and only resolve exact target points',()=>{
  assert.match(risk()[0],/视线“乙”与机位方向约成127°/)
  assert.match(risk({actor:{facing:'朝向乙',gaze_target:'桌角'}})[0],/朝向“乙”与机位方向约成127°/)
  assert.deepEqual(risk({actor:{gaze_target:'乙附近'}}),[])
  assert.deepEqual(risk({actor:{facing:'面向丙'}}),[])
})
test('skip intentional profile, backs, moving cameras and uncertain near-side views',()=>{
  for(const camera of ['拍侧面口型','背影','背对镜头','过肩','剪影','绕拍',{camera_facing:'侧面口型'}])assert.deepEqual(risk({camera}),[])
  for(const eye of [[-1,1],[-2,4],[1,0]])assert.deepEqual(risk({eye}),[])
  assert.deepEqual(risk({cuts:[{}]}),[])
})
test('skip unavailable speaker, offscreen speaker, absent or degenerate geometry',()=>{
  for(const id of ['', 'B'])assert.deepEqual(risk({id}),[])
  for(const actor of [{screen_side:'offscreen'},{world_mark:'无'},{gaze_target:'甲'}])assert.deepEqual(risk({actor}),[])
  for(const eye of [[NaN,1],[-1,0],null])assert.deepEqual(risk({eye}),[])
  assert.deepEqual(cameraRisks(null,'A'),[])
})

import {firstCameras} from '../src/production/lighting.mjs'
import {spatialFindings} from '../src/crew/spatial.mjs'
import {draftArtifacts} from '../src/production/draft-delivery.mjs'
test('同场连续镜的光向延续不新建变体，实际换色温或新光源仍须登记',()=>{
  const base={shot_id:'A',light_source:'门外的午后漫射光',color_temperature:'暖色 4500K',lighting_contrast:'中反差',light_quality:'柔光',shadow_detail:'保留地面柔和阴影'}
  const next={...base,shot_id:'B',lighting_change:'无；同场连续镜保持前镜光向、冷暖与质感，不随反打或人物蹲下改变光源方向。'}
  const run=(c)=>firstCameras(['A','B'].map(shot_id=>({shot_id,scene_id:'L'})),[base,c]).get('L')
  assert.deepEqual(run(next).continuations,['B'])
  for(const c of [{...next,color_temperature:'冷色 5600K'},{...next,light_quality:'硬光'},{...next,lighting_change:next.lighting_change+'随后点亮壁灯。'}])assert.deepEqual(run(c).variants,[c])
})

test('接触有明确后置起点时澄清开场落在动作的歧义，保留原有接触和预备动作',()=>{
  const check=(edit_cue,action='0.25秒起手指落在杯沿')=>{
    const shots=[{shot_id:'A',edit_cue,action,spatial_lock:{}}]
    return spatialFindings('04',{shots},shots).some(f=>f.code==='contact_onset')
  }
  assert.ok(check('开场直接落在老人触摸杯沿的动作'))
  assert.ok(!check('开场直接落在老人刚要触摸杯沿的动作'))
  assert.ok(!check('开场直接落在老人触摸杯沿的动作','0秒起手指落在杯沿'))
  assert.ok(!check('开镜切入老人触摸杯沿','手指一直保持接触'))
})

test('分镜标注发言视角与视线交接，画外音不核查发言口型',()=>{
  const rows=['A','B'].map((shot_id,i)=>({shot_id,scene_id:'L',dialogue:'早',duration_sec:8,action:'看向桌角',
    spatial_lock:{layout:{points:{甲:[-1,0],乙:[1,0],丙:[2,0]}},cut_type:'match',view:{eye:[-4,-4],hfov:40,target:[0,0]},
      positions:[{character_id:'X',world_mark:'甲',gaze_target:i?'丙':'乙',screen_side:'right'}]}}))
  const shots=rows.map((r,i)=>({id:r.shot_id,speaker:'小甲',dialogue:'早',durationSec:8,mode:i?'voice_over':'on_screen'}))
  const s={preflight:{shots,source:{characters:[{name:'小甲',id:'X'}]}},outputs:{'04':{generation_status:'completed',stage_reviewed:true,data:{shots:rows}}},progress:[{id:'04',status:'draft'}]}
  const md=draftArtifacts(s).find(x=>x.id==='storyboard-md').data
  assert.equal(md.match(/口型可见性提示/g)?.length,1)
  assert.match(md,/视线接点待核对/)
})

import {masterBlocking} from '../src/production/shot-master.mjs'
test('独角镜从一处转向另一处时，落点不再作为开镜视线',()=>{
  const a={character_id:'A',name:'小文',facing:'朝北',gaze_target:'湖面背景',screen_side:'right'}
  const clip={spatial:{lock:{axis_id:'轴',camera_anchor:'南',camera_facing:'北',match_in:'坐着',match_out:'坐着',positions:[a],reference_ids:['A']}}}
  const line='视线朝向空位，手放在书上，视线转向湖面时笑了'
  const run=(action,actors=[a])=>masterBlocking({action,actors,cut:{type:'match',in:'坐着'}},clip)
  assert.match(run(line),/视线转向后的目标为湖面背景/)
  assert.match(run('视线停在书上，随后把视线转向湖面、嘴角浮起笑意'),/视线转向后的目标为湖面背景/)
  assert.match(run('视线落在椅子附近，视线转向湖面并浮起微笑'),/起幅视线落在椅子附近，视线转向后的目标为湖面背景/)
  assert.match(run('视线落在椅子附近，视线转向湖面并非她的选择'),/视线落向湖面背景/)
  assert.equal(a.gaze_target,'湖面背景')
  for(const v of ['望向湖面','视线朝向空位，视线转向湖面上的船','视线朝向空位，视线转向书页','视线朝向空位，不让视线转向湖面',line+'，视线移向书页'])
    assert.match(run(v),/视线落向湖面背景/)
  assert.match(run(line,[a,{...a,character_id:'B'}]),/视线落向湖面背景/)
})

import {reviewStage} from '../src/stage-review.mjs'
test('仅允许清除最终取景确已排除的单个人物镜外备注，不删实体遮挡或部分可见的记录',async()=>{
  for(const [note,fov,accepted] of [['乙在镜外',25,true],['乙在镜外',50,false],['乙在镜外，衣角部分可见',25,false],['乙在镜外，墙体遮挡',25,false]]){
    const view={eye:[3,-3],target:[0.4,0],hfov:50,hidden:{乙:note}}
    const draft={shots:[{shot_id:'A',spatial_lock:{layout:{points:{乙:[-0.8,0]}},view,
       positions:[{world_mark:'乙',character_id:'C2',screen_side:'offscreen'}]}}]}
    const fields=[['hidden',{}],['hfov',25],['target',[0.8,0]],['hfov',fov]]
    const patches=fields.map(([key,value])=>({path:['shots',0,'spatial_lock','view',key],basis:'creative',value}))
    let count=0
    const a=await reviewStage({stage:'crew_director',role_id:'04',draft,allowPatch:()=>true,redesignScope:{key:'shots',ids:['A']},
      verifyLastRepair:true,selection:{model:'local'},bridge:{stageReview:true,completeJson:async()=>{
        if(++count===1)return {decision:'repair',issues:['按机位缩小取景，清除多余备注'],patches}
        return {decision:'pass',issues:[],patches:[]}
      }}})
    assert.equal(count,2)
    assert.equal(a.report.changes.length,Number(accepted))
    assert.deepEqual(a.draft.shots[0].spatial_lock.view.hidden,accepted?{}:{乙:note})
    if(!accepted)assert.deepEqual(a.draft,draft)
    assert.deepEqual(view.hidden,{乙:note})
  }
})

test('原位只改变少量取景角度，不能自动称为反打',async()=>{
 const {sameViewpoint}=await import('../src/crew/semantic-review.mjs')
 const pose=(eye,target,axis_id='A')=>({axis_id,view:{eye,target}})
 const a=pose([-2,-4],[0,0])
 assert.ok(sameViewpoint(a,pose([-2,-4],[0.3,0])))
 for(const b of [null,{},pose([2,-4],[0,0]),pose([-2,-4],[-2,-4]),pose([-2,-4],[-4,-8]),pose([-2,-4],[0,0],'B'),{...a,cuts:[{}]}])
   assert.equal(sameViewpoint(a,b),false)
})
test('坐姿朝向不复制另一人的转身，有实际转头时保持动作',()=>{
 const a={name:'甲甲',character_id:'A',facing:'坐姿朝北，转向乙乙',gaze_target:'乙位',screen_side:'right'}
 const b={name:'乙乙',character_id:'B',world_mark:'乙位',facing:'起幅朝北，随后转向甲甲',screen_side:'left'}
 const clip={speaker:'甲甲',mode:'on_screen',spatial:{lock:{axis_id:'轴',camera_anchor:'南',camera_facing:'北',match_in:'并坐',match_out:'并坐',positions:[a,b],reference_ids:['A','B']}}}
 const pose={character_id:'A',start_pose:'身体朝北，视线落在乙乙身上',end_pose:'保持看向乙乙'}
 const run=action=>masterBlocking({actors:[a,b],action:'甲甲看着乙乙，乙乙随后转向甲甲',cut:{type:'match',in:'并坐'}},{...clip,performances:[{...pose,micro_timeline:[{action}]}]})
 assert.doesNotMatch(run('目光停留'),/转向乙乙/)
 assert.match(run('目光停留'),/转向甲甲/)
 assert.match(run('转向乙乙'),/转向乙乙/)
})

test('听者仅在对白结束后前倾，起幅不预演该动作',()=>{
 const a={name:'小余',character_id:'A',facing:'坐姿朝北，凑近爷爷',gaze_target:'乙位',screen_side:'right'}
 const b={name:'爷爷',character_id:'B',world_mark:'乙位',facing:'朝北',screen_side:'left'}
 const clip={speaker:'爷爷',mode:'on_screen',spatial:{lock:{axis_id:'轴',camera_anchor:'南',camera_facing:'北',match_in:'并坐',match_out:'并坐',positions:[a,b],reference_ids:['A','B']}}}
 const pose={character_id:'A',start_pose:'身体朝北，视线落在爷爷身上',end_pose:'向爷爷前倾'}
 const run=action=>masterBlocking({actors:[a,b],action:'小余等爷爷说完，再前倾凑近',cut:{type:'match',in:'并坐'}},{...clip,performances:[{...pose,micro_timeline:[{action}]}]})
 assert.doesNotMatch(run('爷爷收声后前倾'),/凑近爷爷/)
 assert.match(run('已经凑近爷爷'),/凑近爷爷/)
})

import {fieldOfViewRisk} from '../src/production/camera-risks.mjs'
test('水平视角复算不改变原机位，列出因视角差异可能误入画内的演员',()=>{
  const shot={shot_id:'S1',spatial_lock:{layout:{points:{学生:[-0.8,0]}},positions:[{world_mark:'学生'}],view:{eye:[3,-3],target:[0.8,0],hfov:25}}}
  const row={camera_motion:{primary:'固定'},focal_length:'50mm（全画幅等效）'}
  const original=structuredClone(shot)
  assert.match(fieldOfViewRisk(shot,row,'16:9'),/25°.*50 mm 约为 39.6°.*学生可能由画外进入画内/)
  assert.deepEqual(shot,original)
  shot.spatial_lock.view.hidden={学生:'墙面遮挡'}
  assert.doesNotMatch(fieldOfViewRisk(shot,row,'16:9'),/学生/)
  shot.spatial_lock.view.hfov=42
  assert.equal(fieldOfViewRisk(shot,row,'16:9'),'')
  shot.spatial_lock.view.hfov=52
  assert.match(fieldOfViewRisk(shot,row,'16:9'),/52°.*39.6°/)
  for(const v of [{camera_motion:{primary:'推近'}},{sensor_format:'S35'},{focal_length:'35-50mm（全画幅等效）'},{focal_length:'50mm'},{composition:'明确裁切'},{focal_length:'0mm（全画幅等效）'}])
    assert.equal(fieldOfViewRisk(shot,{...row,...v},'16:9'),'')
  assert.equal(fieldOfViewRisk(shot,row,'9:16'),'')
  shot.spatial_lock.cuts=[{}]
  assert.equal(fieldOfViewRisk(shot,row,'16:9'),'')
})

test('明确直拍画内口型时，斜前方锚点与人身后机位矛盾须返回导演',()=>{
  const run=(change=()=>{})=>{
    const original={shot_id:'D',dialogue:'早呀。',dialogue_mode:'on_screen',dialogue_character_id:'A'}
    const row={shot_id:'D',dialogue:'早呀。',camera:'固定机位，拍清口型。',action:'看着窗上的倒影轻声说。',
      spatial_lock:{layout:{points:{椅旁:[0.4,0.1],窗边:[0,2]}},camera_anchor:'室内、椅旁斜前方',
        view:{eye:[-1.2,-2.1],target:[0.2,0.3],hfov:52},
        positions:[{character_id:'A',world_mark:'椅旁',facing:'朝向窗边，面部可见',gaze_target:'窗边',screen_side:'right'}]}}
    change(row.spatial_lock,row,original)
    return spatialFindings('04',{shots:[row]},[original]).filter(f=>f.code==='speaker_visibility')
  }
  assert.match(run()[0].message,/132°/)
  for(const change of [l=>l.camera_anchor='桌旁斜前方',l=>l.positions[0].facing='面向机位',
    l=>l.positions[0].gaze_target='未说明',l=>l.view={eye:[0,1],target:[0.4,0.1],hfov:40},
    (_,r)=>r.camera='固定机位，拍倒影中的口型。',(_,r)=>r.action='她转头说话。',
    (_,r)=>r.camera='环绕拍到口型',(_,r,o)=>o.dialogue_mode='voice_over',(_,r,o)=>o.dialogue_character_id='B']){
    assert.deepEqual(run(change),[])
  }
})

import {frontAnchorConflict} from '../src/production/camera-risks.mjs'
test('同一人物与目标的动作轴按叉积核实，跨轴会退回，重建轴或不同视线不强推同侧',()=>{
  function shot(eye){
    return {camera:'固定机位直拍口型',spatial_lock:{axis_id:'人物动作轴',camera_side:'A',
      cut_type:'reframe',camera_anchor:'座位斜前方',view:{eye,target:[0.4,0],hfov:52},
      layout:{points:{座位:[0.4,0],窗:[0,2]}},
      positions:[{character_id:'A',world_mark:'座位',facing:'朝向窗',gaze_target:'窗'}]}}
  }
  const prior=shot([-1.2,-2.1]),next=shot([1,1])
  const check=()=>frontAnchorConflict(next,'A',prior)
  assert.match(check(),/同侧但越过/)
  assert.match(frontAnchorConflict(prior,'A',prior),/可试 view.eye=\[-0.5,0.86\]/)
  assert.equal(frontAnchorConflict(shot([-.5,.86]),'A',prior),undefined)
  next.spatial_lock.cut_type='reestablish'
  assert.equal(check(),undefined)
  next.spatial_lock.cut_type='reframe'
  prior.spatial_lock.positions[0].gaze_target='桌角'
  assert.equal(check(),undefined)
})
