import assert from 'node:assert/strict'
import test from 'node:test'
import {consultMethods,methodReceipt,findMethods} from '../src/knowledge/methods.mjs'
import {crewMethodFacts} from '../src/knowledge/director-cues.mjs'
import {addRepair} from '../src/crew/first-pass.mjs'

const role=(id='04',prompt='',facts,problem,state={})=>consultMethods(state,
  {role_id:id,label:'虚拟剧组 '+id+' 测试',prompt,methodFacts:facts,methodProblem:problem},id)
const ids=hit=>hit?.record.ids??[]
const clip=(n,action,extra={})=>({shot_id:'CLIP_00'+n,scene_id:'L1',action,...extra})
const facts=(shots,extra={})=>crewMethodFacts({shots,...extra},shots)
const group='shot-group-orientation',close='shot-closeup-timing',sound='shot-audio-priority',scene='shot-scene-focus',mind='story-interpretation'
const cast=['C1','C2','C3']
test('empty inserts and template labels cannot claim the single planning slot',()=>{
  for(const prompt of ['空镜，只见窗上雨滴。','空镜，只见窗上雨滴。模板字段：人物左右站位、轴线、视线、反打。','空镜，无人物，无视线，无反打，无轴线变化。']){
    assert.deepEqual(ids(role('04',prompt)),[])
    assert.deepEqual(findMethods('shot',prompt),[])
  }
  const instructions='跨轴 反打 视线 人物左右站位 画外音 声源 多人插话 特写时机'
  assert.deepEqual(ids(role('04',instructions,facts([clip(1,'细雨落在玻璃上。',{character_ids:[]})]))),[])
  assert.deepEqual(ids(role('04','反打后两名角色的视线方向突然对换。')),['shot-axis-continuity'])
  assert.deepEqual(ids(role('04',instructions,facts([clip(1,'两人对话时反打后视线对换。',{character_ids:cast.slice(0,2)})]))),['shot-axis-continuity'])
  assert.deepEqual(ids(role('04','空镜，车辆行驶的运动方向跨轴')),['shot-axis-continuity'])
})
test('group orientation needs multiple people and a speaker change, respects concealment and scopes a mixed batch',()=>{
  const a=clip(1,'甲与乙说话，丙突然插话。',{character_ids:cast})
  const hidden=clip(2,'第三人插话，门后位置保密。',{character_ids:cast})
  const hit=role('04','',facts([a,hidden]))
  assert.deepEqual(ids(hit),[group])
  assert.deepEqual(hit.record.shotIds,{[group]:['CLIP_001']})
  assert.match(hit.advice,/仅用于 CLIP_001。/u)
  assert.doesNotMatch(hit.advice,/CLIP_002|甲与乙/u)
  assert.deepEqual(ids(role('06','',facts([a]))),[group])
  for(const c of [hidden,{...a,character_ids:['C1','C2','C2']},{...a,character_ids:undefined},{...a,action:'丙突然插话，甲假装没看见。'},{...a,action:'三人在场。'}])
    assert.ok(!ids(role('04','',facts([c]))).includes(group))
  assert.ok(!ids(role('05','',facts([a]))).includes(group))
  assert.ok(!ids(role('04','',facts([{...a,action:'三人听着，谁也没插话。'}]))).includes(group))
  assert.ok(!ids(role('04','',facts([{...a,shot_id:'任意文字'},hidden]))).includes(group))
})
test('closeup checks protect native speech, unfinished handoffs, fixed instructions and missing triggers',()=>{
  const a=clip(1,'听完报价笔尖停住。',{camera:'切近，反应特写'})
  assert.deepEqual(ids(role('05','',facts([a]))),[close])
  for(const c of [{...a,dialogue:'好',dialogue_mode:'on_screen'},{...a,dialogue:'好'},
    {...a,action:'手停住，钱还没接稳。'},{...a,camera:'一镜到底，不切特写'},{...a,action:'一张桌子。'}])
    assert.ok(!ids(role('04','',facts([c]))).includes(close))
  assert.deepEqual(ids(role('04','',facts([{...a,dialogue:'好',dialogue_mode:'voice_over'}]))),[close])
})
test('sound priority requires competing sources and speech; no native advice for mute, post or asset jobs',()=>{
  const a=clip(1,'雨声盖住关键一句，句后门锁响。',{dialogue:'等一下。'})
  assert.deepEqual(ids(role('04','',facts([a]))),[sound])
  const b={...a,action:'话音落下。'}
  const sfx={shot_id:b.shot_id,sfx:'门锁响',sfxRoute:'native'}
  assert.deepEqual(ids(role('04','',facts([b],{audio_tracks:[sfx]}))),[sound])
  for(const props of [{storyboard_meta:{audio_mode:'mute'}},{audio_tracks:[{...sfx,sfxRoute:'post'}]},
    {audio_tracks:[{...sfx,mode:'post'}]},{storyboard_meta:{audio_mode:'silent_for_dubbing'}}])
    assert.ok(!ids(role('04','',facts([a],props))).includes(sound))
  for(const c of [b,{...a,dialogue:''},{...a,action:'环境声。'},{...a,action:'雨声没有盖住对白。'}])
    assert.ok(!ids(role('04','',facts([c]))).includes(sound))
  for(const id of ['05','07','08','09','10'])
    assert.ok(!ids(role(id,'画外音、声源、声音层、对白、配乐，雨声盖住对白')).some(k=>/audio/u.test(k)))
})
test('cross-scene handoff needs a real edge; same-scene cuts and designated black frames stay unchanged',()=>{
  const a=clip(1,'母亲留下未拆的信离开。')
  const b=clip(2,'收信人的手停在封口。',{scene_id:'L2'})
  const run=c=>ids(role('04','',crewMethodFacts({shots:[a,c]},[c])))
  assert.deepEqual(run(b),[scene])
  for(const c of [{...b,scene_id:'L1'},{...b,scene_id:undefined},{...b,camera:'黑场再转场'},{...b,action:'次日。'},{...b,action:''}])
    assert.ok(!run(c).includes(scene))
  assert.ok(!ids(role('04','',facts([b]))).includes(scene))
})
test('motivational uncertainty is grounded in the narrative, never template, literal attribution or possession disputes',()=>{
  const story=(obj,label='故事首稿 · 正文与事件')=>ids(consultMethods({},{role_id:'00',label,prompt:JSON.stringify(obj)},'story'))
  const fragment='他退回钱，却收好那张纸条，用意未明。'
  for(const name of ['story','original','seed'])assert.deepEqual(story({[name]:fragment}),[mind])
  assert.deepEqual(story({story:fragment},'编剧 · 事件改编 1'),[mind])
  assert.deepEqual(story({seed:'究竟是自尊还是留恋，两种说法都有。'}),[mind])
  assert.ok(!story({seed:'究竟是门还是窗，众人没看清。'}).includes(mind))
  for(const seed of ['钱是否交接不明，人物动机留白。','发言人不明，心理有两种解释。','人物沉默。','原文明示动机，不留白。'])
    assert.ok(!story({seed,constraints:{requirement:'人物动机留白。'}}).includes(mind))
  assert.ok(!story({seed:fragment},'故事责编 · Gate0 第1轮').includes(mind))
})
test('advice remains isolated, traceable, disabled on demand and subordinate to a concrete repair',()=>{
  const a=clip(1,'丙插话。',{character_ids:cast})
  const f=facts([a])
  assert.deepEqual(ids(role('04','',f,'网络错误')),[])
  assert.deepEqual(ids(role('04','',f,'发声窗不足')).includes(group),false)
  assert.deepEqual(ids(role('04','',f,undefined,{options:{methodAdvice:false}})),[])
  for(const id of ['02','12'])assert.deepEqual(ids(role(id,'',f)),[])
  assert.equal(consultMethods({},{label:'自动成文 · 英译 CLIP_001',role_id:'11',prompt:'声源 画外音'},'11'),undefined)
  const hit=role('04','',f,'插话时说话者方位不明 PRIVATETEXT')
  assert.equal(ids(hit)[0],group)
  assert.ok(ids(hit).length<=2)
  const receipt=methodReceipt([{methods:hit.record}])
  assert.equal(receipt.sources,32)
  assert.match(receipt.entries[0].card.source.url,/geegl\/directorskills\/blob\/57d2ef5[a-f0-9]{33}\/output\/books\/master-shots-v2\/dialogue-gaze-mapping\/SKILL.md/u)
  assert.doesNotMatch(JSON.stringify([receipt,hit]),/PRIVATETEXT|丙插话/u)
})

test('返修逐镜派发，完整镜号和结构化目标独立于说明中引用的相邻镜',()=>{
  const a='CLIP_001',b='CLIP_002'
  const shots=facts([clip(1,'三人听着。',{character_ids:cast}),clip(2,'三人坐着。',{character_ids:cast})])
  const target=(issue,k=group,items=shots)=>role('04','',items,typeof issue==='string'?issue:JSON.stringify(issue))?.record.shotIds?.[k]??[]
  const message='没有交代新说话人的位置'
  assert.deepEqual(target(a+' 插话方位不清'),[a])
  assert.deepEqual(target(a+' '+message),[a])
  assert.deepEqual(target('CLIP_0011 插话方位不清'),[])
  assert.deepEqual(target('CLIP_009 插话方位不清'),[])
  assert.deepEqual(target('CLIP_001 与 CLIP_002 插话方位不清'),[])
  assert.deepEqual(target('CLIP_001 插话方位不清；CLIP_002 调整光线'),[a])
  assert.deepEqual(target({feedback:[{shot_id:a,problem:'插话者与 CLIP_002 站位不连贯'},{shot_id:b,problem:'光线不足'}]}),[a])
  assert.deepEqual(target({feedback:[{shot_id:b,problem:'时长不够'},{shot_id:a,problem:'插话方位未交代'}]}),[a])
  assert.deepEqual(target({remedy:{shot_ids:[b,a],problem:'插话方位不清'}}),[a,b])
  assert.deepEqual(target({feedback:[{shot_id:'无效编号',problem:'插话方位不清'}]}),[])
  assert.deepEqual(target('插话方位不清',group,shots.slice(0,1)),[a])
  const talk=facts([1,2].map(n=>clip(n,'说着话。',{dialogue:'等一下。'})))
  const closeups=facts([1,2].map(n=>clip(n,'听完停笔。')))
  assert.deepEqual(target('CLIP_002 雨声盖住台词。',sound,talk),[b])
  assert.deepEqual(target({feedback:['CLIP_002 特写时机不明']},close,closeups),[b])
  const mixed=facts([clip(1,'听完停笔。',{character_ids:cast}),clip(2,'听完停笔。',{character_ids:cast})])
  const hit=role('04','',mixed,JSON.stringify({feedback:[{shot_id:a,problem:message},{shot_id:b,problem:'切近时机不明'}]}))
  assert.deepEqual(hit.record.shotIds,{[group]:[a],[close]:[b]})
  assert.doesNotMatch(hit.advice,/没有交代新说话人的位置|切近时机不明/u)
})
test('待办工单保持镜号和意见的配对，本批反馈优先，多镜无编号意见不扩散',()=>{
  const a='CLIP_001',b='CLIP_002',c='CLIP_003',note='插话方位不清'
  const shots=[1,2].map(n=>clip(n,'三人听完停笔。',{character_ids:cast}))
  const run=(pairs,issue,items=shots)=>{
    const tasks=new Map()
    for(const pair of pairs)addRepair(tasks,'04',...pair)
    const state={pendingRepair:Object.fromEntries([...tasks].map(([id,m])=>[id,[...m]]))}
    const saved=structuredClone(state)
    const hit=role('04','',facts(items),issue,state)
    assert.deepEqual(state,saved)
    return hit?.record.shotIds??{}
  }
  assert.deepEqual(run([],note,shots.slice(0,1)),{[group]:[a]})
  assert.deepEqual(run([],note),{})
  assert.deepEqual(run([['*',note]]),{})
  assert.deepEqual(run([[a,note]]),{[group]:[a]})
  assert.deepEqual(run([[a,note+'，对照 '+b]]),{[group]:[a]})
  assert.deepEqual(run([[a,note],[b,'特写时机不明']]),{[group]:[a],[close]:[b]})
  assert.deepEqual(run([[c,note+'，参考 '+a]]),{})
  assert.deepEqual(run([['*',b+' '+note]]),{[group]:[b]})
  assert.deepEqual(run([[b,'雨声盖住关键一句']],undefined,shots.map(q=>({...q,dialogue:'稍等。'}))),{[sound]:[b]})
  assert.deepEqual(run([[b,'光线不明'],[b,note]]),{[group]:[b]})
  assert.deepEqual(run([[a,note]],JSON.stringify({feedback:[{shot_id:b,problem:note}]})),{[group]:[b]})
  assert.deepEqual(run([[a,'时长不足']],JSON.stringify({feedback:[],remedy:note})),{})
})
test('不因否定指令或只补人物登记而建议插话、推进和改写动机',()=>{
  for(const s of ['三人坐着，没人插话。','众人沉默，无人插嘴。','三人都在，没有人突然开口。'])
    assert.ok(!ids(role('04','',facts([clip(1,s,{character_ids:cast})]))).includes(group))
  for(const s of ['她听完停笔，禁止推近。','他停住，不能切近。','听完无需特写。','他愣住，不要再推近。'])
    assert.ok(!ids(role('04','',facts([clip(1,s)]))).includes(close))
  assert.ok(ids(role('04','',facts([clip(1,'她听完停笔，镜头缓缓推近。')]))).includes(close))
  assert.ok(!ids(role('04','',facts([clip(1,'雨声没有盖过关键一句。',{dialogue:'等一下。'})]))).includes(sound))
  const request={role_id:'00',prompt:JSON.stringify({seed:'他递回信封，用意未明。'}),label:'故事首稿 · 人物小传返修',methodProblem:'动机留白'}
  assert.equal(consultMethods({},request,'story'),undefined)
  assert.equal(consultMethods({},{...request,label:'故事首稿 · 事件摘录返修'},'story'),undefined)
  assert.ok(ids(consultMethods({},{...request,label:'故事首稿 · 正文与事件'},'story')).includes(mind))
})

test('摄影承接本镜导演景别，保留口型和接触点，整段机位仅供参照',()=>{
  const row=clip(1,'听完报价，笔尖停住。',{shot_size_intent:'特写'})
  const use=(s,track={})=>ids(role('05','',facts([s],{audio_tracks:[{shot_id:s.shot_id,...track}]}))).includes(close)
  assert.ok(use(row))
  assert.ok(!use({...row,shot_size_intent:'中景',source_camera_note:{sequence:'前一镜特写'}}))
  assert.ok(!use({...row,camera:'禁止特写'}))
  assert.ok(!use({...row,action:'听完停笔，交接尚未结束。'}))
  const line={...row,dialogue:'稍等。',dialogue_mode:'on_screen'}
  for(const sfxRoute of ['post','none','native'])
    assert.ok(!use({...line,camera:'切近'},{speechRoute:'native',sfxRoute}))
  assert.ok(use({...line,dialogue_mode:'voice_over'},{mode:'voice_over',speechRoute:'native'}))
})
test('声音主次遵守已登记的两条声音路由，环境声和未分配音效不触发原生混音建议',()=>{
  const row=clip(1,'雨声盖住关键一句。',{dialogue:'稍等。',dialogue_mode:'on_screen'})
  const track={shot_id:row.shot_id,mode:'on_screen',speechRoute:'native',sfxRoute:'native',sfx:'雨声'}
  const use=audio=>ids(role('04','',facts([row],{audio_tracks:[audio]}))).includes(sound)
  assert.ok(use(track))
  for(const change of [{speechRoute:'none'},{sfxRoute:'none',sfx:''},{sfxRoute:'post'},{mode:'ambience'},{mode:'mute'}])
    assert.ok(!use({...track,...change}))
})
test('前镜的固定转场优先，前镜机位描述不作为待续的叙事动作',()=>{
  const a=clip(1,'母亲留下未拆的信离开。')
  const b=clip(2,'收信人望向封口。',{scene_id:'L2'})
  const use=prev=>ids(role('04','',crewMethodFacts({shots:[prev,b]},[b]))).includes(scene)
  assert.ok(use(a))
  for(const change of [{camera:'指定硬切'},{edit_cue:'黑场'},{action:'母亲离开。',camera:'未拆的信留在画右'}])
    assert.ok(!use({...a,...change}))
})
test('群戏区分已交代与尚未交代的位置',()=>{
  const use=action=>ids(role('04','',facts([clip(1,action,{character_ids:cast})]))).includes(group)
  for(const note of ['插话者的位置已经交代。','插话者方位已明确。','位置已交代，第三人突然开口。'])assert.ok(!use(note))
  for(const note of ['插话者的位置尚未交代。','没有交代新说话人的位置。'])assert.ok(use(note))
})

test('原生对白无原生音效时保留声源核对，只有两条原生轨才核对主次',()=>{
  for(const mode of ['voice_over','on_screen','post','mute']){
    for(const sfxRoute of ['none','post','native']){
      const speechRoute=mode==='post'?'post':mode==='mute'?'none':'native'
      const audio_tracks=[{shot_id:'CLIP_001',mode,speechRoute,sfxRoute}]
      const use=(action,camera='')=>ids(role('04','',facts([
        clip(1,action,{camera,dialogue:'等一下。',dialogue_mode:mode==='voice_over'?mode:'on_screen'})
      ],{audio_tracks})))
      assert.equal(use('辨认声源。').includes('shot-audio-source-layer'),speechRoute==='native')
      assert.equal(use('雨声盖住对白。').includes(sound),speechRoute==='native' && sfxRoute==='native')
      if(mode==='on_screen')assert.ok(!use('听完停笔。','切近').includes(close))
    }
  }
})

test('作者返修按本次问题选动机建议，旧正文、小传与摘录不改变退回主题',()=>{
 const note='他没有答话，留下纸条，动机未明。'
 const run=(seed,feedback)=>ids(consultMethods({},{role_id:'00',label:'故事首稿 · 正文与事件',prompt:JSON.stringify({seed}),methodProblem:JSON.stringify(feedback)},'story')).includes(mind)
 const issues=[{fix_instruction:'核实题字'}]
 for(const old of [{previous:note},{character_bios:[{inner:note}]},{events:[note]}]){
   assert.equal(run('只见纸条。',{previous:'纸条',...old,issues}),false)
 }
 assert.equal(run(note,{previous:'物件持有者已经核实。',issues:[{fix_instruction:'核查动机。'}]}),true)
 assert.equal(run(note,{previous:'纸条',issues:[{fix_instruction:'物件持有者和动机不明。'}]}),false)
 assert.equal(run(note,{previous:'纸条',issues:[]}),false)
})

test('摄影只用本镜确有的动作和反应，反应栏不能提供景别或取得相邻镜的建议',()=>{
  const shot=clip(1,'她看向窗外。',{shot_size_intent:'特写',character_ids:['C1']})
  const check=(reaction,more={})=>ids(role('05','',facts([{...shot,reaction,...more}]))).includes(close)
  for(const s of ['听完报价，笔尖停住。','她不禁愣住。','她并未停笔，听完后愣住。']) assert.ok(check(s))
  for(const s of ['反应特写。','没有听完，不曾停笔。','上一镜她愣住。','若她听完后愣住。','无反应。']) assert.ok(!check(s))
  for(const action of ['她并未停笔。','她没有反应。','空镜，钟摆停住。']) assert.ok(!check('',{action}))
  assert.ok(!check('听完后切近。',{shot_size_intent:'中景'}))
  const two=clip(2,'她望向来人。',{reaction:'她停笔。',shot_size_intent:'特写'})
  const hit=role('05','',facts([shot,two]))
  assert.deepEqual(hit.record.shotIds,{[close]:['CLIP_002']})
  assert.doesNotMatch(hit.advice,/CLIP_001|她停笔/u)
})

test('单列的听者反应不能越过交接、口型、空镜、固定机位和景别约束',()=>{
  const shot=clip(1,'她看向来人。',{shot_size_intent:'特写',reaction:'听完她愣住。',character_ids:['C1']})
  const use=change=>ids(role('05','',facts([{...shot,...change}]))).includes(close)
  for(const change of [{dialogue:'等一下。',dialogue_mode:'on_screen'},{character_ids:[]},
    {camera:'一镜到底'},{camera:'不要推近'},{prop_handoff:'正在交接，尚未松手。'},
    {action:'听完停笔。',reaction:'物件还没接稳。'},{action:'听完停笔。',reaction:'禁止特写。'}])
    assert.ok(!use(change))
  assert.ok(use({dialogue:'等一下。',dialogue_mode:'voice_over'}))
  assert.ok(use({prop_handoff:'已经接稳。'}))
  assert.ok(use({action:'听完停笔。',reaction:'无其他反应。'}))
})
