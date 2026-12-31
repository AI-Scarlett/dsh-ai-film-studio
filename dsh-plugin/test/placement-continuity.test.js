import test from 'node:test'
import assert from 'node:assert/strict'
import {spatialSequence,layoutErrors} from '../src/production/scene-space.mjs'
const cast=[{character_id:'C1',name:'周禾'}]
const layout={points:{周禾站位:[0,0],椅子:[0,1],面碗格:[1,0],筷子起放位:[1,1]},
 furniture:[{name:'椅子',places:['椅子'],count:1,facing:'向南'}],slots:[{place:'面碗格',item:'热面'}],landmarks:[]}
const phone={owner:'C1',part:'手',feature:'左手持手机',side:'left',absent:'右手无手机'}
const release='周禾收回右手，左手把手机翻扣在桌上'
function shot(id,action,grips=[],move){
 return {shot_id:id,scene_id:'L',action,character_ids:['C1'],spatial_lock:{
  layout,asymmetry:grips,view:{eye:[0,-2],target:[0,0],hfov:60},
  positions:[{character_id:'C1',screen_side:'auto',world_mark:move===undefined?'周禾站位':'椅子',move_evidence:move}]}}
}
const first=shot('a','周禾左手持手机',[phone])
const check=(rows,history=[first])=>spatialSequence(rows,{cast,history}).filter(f=>/站位由|单侧状态|仍登记持有/.test(f.message))
test('放回桌面结束左手持物，下一镜具名落座，右手再取物，无须伪造换手',()=>{
 const put=shot('b',release),sit=shot('c','周禾落座',[],'周禾落座')
 const take=shot('d','周禾拿起筷子',[{...phone,side:'right',feature:'右手拿筷子',absent:'左手无筷子'}],'')
 assert.deepEqual(check([put,sit,take]),[])
 assert.deepEqual(check([sit,take],[first,put]),[])
 assert.deepEqual(check([shot('b','周禾左手将手机放在床上')]),[])
})
test('不能借用否定、转述、条件、错手、错物或他人的放物动作消除缺失',()=>{
 for(const action of ['周禾收回右手','周禾说「左手把手机翻扣在桌上」','周禾左手没有把手机翻扣在桌上','周禾右手把手机翻扣在桌上','苏岚左手把手机翻扣在桌上','周禾左手把纸条翻扣在桌上','如果下雨，左手把手机翻扣在桌上','周禾左手把手机翻扣在桌上又拿起']){
  assert.match(check([shot('b',action)])[0].message,/单侧状态/,action)
 }
 assert.match(check([shot('b',release,[phone])])[0].message,/仍登记持有/)
})
test('落座须有逐字引文及唯一座位，不能借其他演员动作或随意换座',()=>{
 for(const cue of ['苏岚落座','周禾准备落座','周禾没有落座','周禾在原座坐着','周禾落座了吗？']){
  assert.equal(check([shot('b',cue,[phone],cue)]).length,1)
 }
 assert.equal(check([shot('b','周禾落座',[phone],'')]).length,1)
 const row=structuredClone(shot('b','周禾落座',[phone],'周禾落座'))
 row.spatial_lock.layout.furniture.push({name:'凳子',count:1,places:['凳位'],facing:'东'})
 row.spatial_lock.layout.points.凳位=[3,1]
 assert.equal(check([row]).length,1)
})

import {resolvePickupLinks} from '../src/crew/pickup-layout.mjs'
import {shareLayouts,reviewCrewBatch,sharedLayoutEvidence} from '../src/crew/semantic-review.mjs'
test('逐次比对本批和前批末镜的实值，场景、坐标和未解析引用不能冒充相同图',()=>{
 const a=shot('A','站立'),b=structuredClone(shot('B','看花'))
 assert.match(sharedLayoutEvidence([b],a),/\["A","B"\]/)
 assert.equal(sharedLayoutEvidence([a,{...b,scene_id:'K'}]),'')
 b.spatial_lock.layout_ref='Z'
 assert.equal(sharedLayoutEvidence([a,b]),'')
 delete b.spatial_lock.layout_ref
 b.spatial_lock.layout.points.周禾站位[1]=1
 assert.equal(sharedLayoutEvidence([a,b]),'')
})
import {nestedLayout} from '../src/crew/layout-draft.mjs'
test('未锁草稿唯一错层平面图归位后可引用，冲突、异场和不完整图留给复核',()=>{
 const row={shot_id:'a',scene_id:'L',layout,spatial_lock:{}}
 const receipts=[],next={shot_id:'b',scene_id:'L',spatial_lock:{layout_ref:'a'}}
 const result=nestedLayout(row,[first],receipts)
 assert.equal(result.layout,undefined)
 assert.equal(result.spatial_lock.layout,layout)
 assert.deepEqual(shareLayouts([result,next])[1].spatial_lock.layout,layout)
 assert.deepEqual(row.spatial_lock,{})
 for(const r of [{...row,locked:true},{...row,scene_id:'Z'},{...row,layout:{points:{}}},{...row,spatial_lock:{layout_ref:'x'}},{...row,spatial_lock:{layout}}])
   assert.equal(nestedLayout(r,[first],receipts),r)
 assert.equal(receipts.length,1)
})
import {ROLES} from '../src/crew/roles.mjs'
function setup(){
 const first=structuredClone(shot('1','周禾落座'))
 first.spatial_lock.layout.slots[0].adjacent='筷子起放位'
 const next=shot('2','周禾拿起筷子')
 delete next.spatial_lock.layout
 next.spatial_lock.layout_ref='1'
 const batch=[first,next].map(({spatial_lock,...s})=>s)
 return {shots:[first,next],batch}
}
test('已审动作对应的活动物起点不作为固定邻格，原格位、物件、点位和跨镜引用完整保留',()=>{
 const {shots,batch}=setup(),receipts=[]
 const expanded=shareLayouts(shots)
 assert.match(layoutErrors(expanded[0].spatial_lock.layout)[0],/相邻格/)
 const fixed=resolvePickupLinks(expanded,batch,cast,receipts)
 for(const row of fixed)assert.deepEqual(row.spatial_lock.layout,layout)
 assert.equal(receipts[0].pickup_shot,'2')
 assert.equal(shots[0].spatial_lock.layout.slots[0].adjacent,'筷子起放位')
 assert.equal(shots[1].spatial_lock.layout_ref,'1')
})
test('无取物依据、审批锁、同场布局冲突、重复 ID 或已交接的平面图均不更改',()=>{
 for(const change of [
  (s,b)=>b[1].action='周禾没有拿起筷子',(s,b)=>b[1].action='苏岚拿起筷子',
  (s,b)=>b[1].action='周禾说「周禾拿起筷子」',(s,b)=>b[1].scene_id='B',
  s=>s[0].spatial_lock.layout.approved=true,s=>s[1].spatial_lock.layout.points.面碗格=[2,2],
  s=>s[1].shot_id='1',(s,b,h)=>h.push(s[0]),s=>s[1].locked=true,
  (s,b)=>b[1].spatial_lock={layout}
 ]){
  const {shots,batch}=setup(),expanded=shareLayouts(shots),history=[]
  change(expanded,batch,history)
  assert.equal(resolvePickupLinks(expanded,batch,cast,[],history),expanded)
 }
})
test('04 复核接收联动修正后完整布局，审查记录注明原邻接与取物来源',async()=>{
 const {shots,batch}=setup()
 shots[1].spatial_lock.cut_type="match"
 for(const r of shots)Object.assign(r,{audience_focus:'看向桌边',info_change:'人物开始用餐',edit_cue:'动作完成切',sound_design:'室内环境音'})
 const result=await reviewCrewBatch({
  role:ROLES.find(r=>r.id==='04'),selection:{provider:'fixture',model:'offline'},autoDraft:true,
  vendor:'seedance25@vercel-gateway',draft:{shots},batch,cast,checkShot:()=>[],
  source:'只读场次与构图要求',
  bridge:{stageReview:true,async completeJson({prompt,system}){
    const {draft,errors,source}=JSON.parse(prompt)
    assert.match(system,/逐镜保留完整 spatial_lock.layout/)
    assert.match(source,/同场平面图逐字段完全相同.*\["1","2"\]/)
    assert.deepEqual(errors,[])
    assert.ok(draft.shots.every(s=>s.spatial_lock.layout.slots[0].place==='面碗格' && !s.spatial_lock.layout.slots[0].adjacent))
    return {decision:'pass',issues:[],patches:[]}
  }}})
 assert.equal(result.report.pickupLinks[0].removed_adjacent,'筷子起放位')
})

test('复核路径按本次展开的真实镜头读取，根层副本与未解析引用仍标出',async()=>{
 const {layoutPaths}=await import('../src/crew/semantic-review.mjs')
 const {shots}=setup()
 assert.match(layoutPaths(shots),/1,"2",false,false,false,true/)
 const expanded=shareLayouts(shots)
 assert.match(layoutPaths(expanded),/1,"2",true,false,false,false/)
 expanded[1].layout=layout
 assert.match(layoutPaths(expanded),/1,"2",true,true,false,false/)
 assert.equal(layoutPaths([]),'')
})

test('具名固定机位与取景坐标冲突在导演岗截获，保留换位与相对参照',()=>{
 const row=structuredClone(shot('B','周禾站立'))
 const lock=row.spatial_lock,key='门厅南侧固定机位点'
 lock.layout.points[key]=[0,-7]
 lock.camera_anchor=key+'，朝门厅中心。'
 lock.view.eye=[0,-6]
 const issues=()=>spatialSequence([row],{cast}).filter(x=>x.message.includes('固定机位点“'))
 assert.match(issues()[0].message,/\[0,-7\].*view.eye.*\[0,-6\]/)
 lock.camera_anchor=key+' [0,-7]'
 assert.equal(issues().length,1)
 lock.view.eye=[0,-7]
 assert.deepEqual(issues(),[])
 lock.camera_anchor=key+' [0，-6.5]'
 assert.match(issues()[0].message,/锚点文字标注/)

 lock.view.eye=[0,-6]
 for(const name of [key+'以北一米',key+'，朝门厅中心跟拍。','其他固定机位点','参考'+key,'门厅南侧']){
   lock.camera_anchor=name
   assert.deepEqual(issues(),[])
 }
 lock.view.eye=[0,-7]
 lock.cuts=[{anchor:key,facing:'朝门厅',eye:[0,-6],target:[0,0],hfov:50,at:1}]
 assert.match(issues()[0].message,/cuts\[0\].eye/)
})
