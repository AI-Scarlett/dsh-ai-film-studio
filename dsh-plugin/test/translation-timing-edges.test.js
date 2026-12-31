import assert from 'node:assert/strict'
import test from 'node:test'
import {speechGestures} from '../src/production/prompt-translation.mjs'
import {masterBlocking} from '../src/production/shot-master.mjs'
import {furnitureDepth} from '../src/production/scene-space.mjs'
import {reviewStage} from '../src/stage-review.mjs'

test('译审仅收到预排与说话有真实重叠的手势，不包括相接、倒序、空镜或动作段',()=>{
  const gesture=(cue,startSec,endSec,kind='gesture')=>({kind,cue,startSec,endSec})
  const c={dialogue:'请稍候。',staging:{speech:{startSec:1,endSec:3},timeline:[
    gesture('抬眼',0,1),gesture('挥手',.8,1.25),gesture('摇头',1,2),
    gesture('转身',3,4),gesture('走近',1,2,'action'),gesture('矛盾',2,1),gesture('未知',1,null)
  ]}}
  assert.deepEqual(speechGestures(c),{during_speech:['挥手','摇头']})
  assert.deepEqual(speechGestures({...c,dialogue:''}),{})
  assert.deepEqual(speechGestures({dialogue:c.dialogue}),{})
})

test('相接动作的接触状态标作起幅，不污染换机位或重复正文',()=>{
  const lock={positions:[],reference_ids:[],axis_id:'A',camera_anchor:'前',camera_facing:'正南',match_in:'手停在按钮旁',match_out:'手垂在身侧'}
  const master={cut:{type:'match',in:lock.match_in},actors:[],action:'她垂下手'}
  const render=()=>masterBlocking(master,{spatial:{lock}})
  assert.equal(render(),'起幅承接前镜：手停在按钮旁')
  master.action=lock.match_in
  assert.equal(render(),'')
  master.action='她垂下手'
  master.cut.type='reframe'
  assert.equal(render(),'')
})

test('同侧家具和人物可有不同深度，不把画外家具记入画面',()=>{
  const lock={layout:{points:{人:[1,0],桌:[1,1]},furniture:[{name:'桌',places:['桌']}]},
    positions:[{character_id:'P',world_mark:'人'}],view:{eye:[.5,-2],target:[.5,.5],hfov:50}}
  const read=()=>furnitureDepth([{shot_id:'V2',spatial_lock:lock}])
  assert.match(read(),/"桌","right",0[.]3574,3.*"P","right",0[.]5361,2/u)
  lock.view.hidden={桌:'遮挡'}
  assert.equal(read(),'')
  assert.equal(furnitureDepth([{},null]),'')
})

for(const [stage,id,root,field,hint] of [
  ['crew_props_costume','09','costumes','state_timeline',/condition.*独立道具/u],
  ['crew_scene_designer','08','scenes','lighting_variants',/不得整表替换.*05换光/u]
])test(id+' 非法数组改写保持拒绝，并指明如何按字段返修',async()=>{
  const draft={[root]:[{description:'原文'}]},requests=[]
  await assert.rejects(reviewStage({stage,role_id:id,selection:{model:'offline'},draft,allowPatch:()=>false,verifyLastRepair:true,
    bridge:{stageReview:true,completeJson:async req=>{
      requests.push(JSON.parse(req.prompt))
      return {decision:'repair',issues:['整表覆盖'],patches:[{path:[root,0,field],value:[],basis:'source'}]}
    }}}),e=>e.code==='STAGE_REVIEW_BLOCKED')
  assert.match(requests[1].feedback.join(),hint)
  assert.deepEqual(requests[1].draft,draft)
})

test('完整台词自带的句末停顿隔开说话人与听者，保留外部断句及从句',async()=>{
  const {visibleAction}=await import('../src/production/render.mjs')
  const line='明天见。'
  assert.equal(visibleAction('阿梅说：“明天见。”老师安静听完，眼眶微红。',line),'阿梅说；老师安静听完，眼眶微红')
  assert.equal(visibleAction('阿梅说「明天见。」老师点头。',line),'阿梅说；老师点头')
  assert.equal(visibleAction('阿梅说：“明天见。”，老师点头。',line),'阿梅说，老师点头')
  assert.equal(visibleAction('她说“明天见。”时抬起头。',line),'她说时抬起头')
  assert.equal(visibleAction('她指向“夏至”两个字。',line),'她指向夏至两个字')
})
test('开镜承接已举起的双手，不在译文中复演。不混用其他人物的表演依据',async()=>{
  const {translationReviewErrors}=await import('../src/production/prompt-translation.mjs')
  const c={originalPrompt:'起幅承接前镜：小云举起双手，张开十指并无声摇动',bindings:[{id:'C1',kind:'character',name:'小云'}],
    performances:[{character_id:'C1',start_pose:'坐在第一排；双手已举起，十指张开。'}]}
  const bad='At the start of the shot, Xiao Yun raises both hands, spreads the fingers, and waves.'
  assert.equal(translationReviewErrors(c,bad).length,1)
  assert.deepEqual(translationReviewErrors(c,'At the start of the shot, Xiao Yun has both hands already raised, fingers spread. Mei raises both hands to respond.'),[])
  assert.deepEqual(translationReviewErrors(c,'"'+bad+'"'),[])
  c.performances[0].character_id='C2'
  assert.deepEqual(translationReviewErrors(c,bad),[])
})

test('句末反应依唯一听者的逐字动作和发言结束秒数还原，不凭情绪猜先后',async()=>{
  const {visibleAction,timedListenerAction}=await import('../src/production/render.mjs')
  const beat={time:'2.619–4.10',action:'小满说完后，眼眶渐红；不加新的手势。'}
  const clip={speaker:'小满',audio:{voiceId:'C2'},staging:{speech:{endSec:2.619}},
    performances:[{character_id:'C1',micro_timeline:[beat]}]}
  const input=visibleAction('小满说出：“明天见。”老师听着，句末眼眶渐红。','明天见。')
  assert.equal(timedListenerAction(input,clip),'小满说出；老师听着，小满说完后，眼眶渐红')
  assert.equal(timedListenerAction('她在句末眼眶渐红',clip),'她在句末眼眶渐红')
  for(const change of [v=>v.staging.speech.endSec=2.7,v=>v.speaker='小李',
    v=>v.performances[0].character_id='C2',v=>v.performances.push({character_id:'C3'}),
    v=>v.performances[0].micro_timeline[0].action='小满说完后，眼眶微湿']){
    const copy=structuredClone(clip)
    change(copy)
    assert.equal(timedListenerAction(input,copy),input)
  }
})
test('首镜建立手部接点时保留原始状态，不编造上一镜',()=>{
  const lock={positions:[],reference_ids:[],axis_id:'A',camera_anchor:'前',camera_facing:'正南',match_in:'首镜建立：她的手停在开关旁',match_out:'她望向门口'}
  const master={cut:{type:'match',in:'首镜建立：她的手停在开关旁'},actors:[],action:'她望向门口'}
  assert.equal(masterBlocking(master,{startSec:0,spatial:{lock}}),'首镜建立：她的手停在开关旁')
})
test('入画要求不能给听者增加说话指令，区分实际发言人及引号内对白',async()=>{
  const {translationReviewErrors}=await import('../src/production/prompt-translation.mjs')
  const c={speaker:'老人',dialogue:'你好。',bindings:[{kind:'character',id:'C1',name:'老人'}],audio:{mode:'on_screen',speechRoute:'native'}}
  const render=who=>'Keep in frame: umbrella, '+who+'; On-screen dialogue with synchronized lips by Older Person: "你好。"'
  assert.equal(translationReviewErrors(c,render('Xiaoyan’s face and speaking mouth')).length,1)
  assert.deepEqual(translationReviewErrors(c,render("Older Person's face and speaking mouth")),[])
  assert.deepEqual(translationReviewErrors(c,render('Xiaoyan’s face and lips')),[])
})

test('前镜收幅标签不应再次出现在本镜起幅，保留导演原始接点',()=>{
 const lock={positions:[],reference_ids:[],axis_id:'A',camera_anchor:'前',camera_facing:'正南',match_in:'收幅：小陈手持车票',match_out:'车票收进衣袋'}
 const master={cut:{type:'match',in:lock.match_in},actors:[],action:'小陈将票收进衣袋'}
 assert.equal(masterBlocking(master,{spatial:{lock}}),'起幅承接前镜：小陈手持车票')
 assert.equal(master.cut.in,'收幅：小陈手持车票')
})
