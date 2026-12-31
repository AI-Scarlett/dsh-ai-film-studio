import test from 'node:test'
import assert from 'node:assert/strict'
import {spatialSequence,screenMap,screenText,furnitureDepth} from '../src/production/scene-space.mjs'
import {movementReview} from '../src/crew/cut-contract.mjs'

const cast=[{id:'A',name:'小雨',aliases:['雨姐','店长']},{character_id:'B',name:'小雨姐',aliases:['老白','店长']}]
const shot=(shot_id,action,world_mark='西',evidence={})=>({
  shot_id,scene_id:'门厅',character_ids:['A','B'],action,spatial_lock:{
    layout:{points:{西:[-1,0],东:[1,0],北:[0,1]},landmarks:[],slots:[],furniture:[]},
    view:{eye:[0,-3],target:[0,0],hfov:90},
    positions:[{character_id:'A',world_mark,...evidence},{character_id:'B',world_mark:'东'}]
  }
})
const first=shot('S1','小雨抬头。')
const move=(action,move_evidence,previous=first,actors=cast)=>spatialSequence([shot('S2',action,'北',{move_evidence})],{history:[previous],cast:actors})
const missing=()=>{
  const row=shot('S3','老白回头。')
  row.character_ids.shift()
  row.spatial_lock.positions.shift()
  return row
}

test('同镜多人逐人核对姓名与唯一别名，不能借用他人或同名别名',()=>{
  const cue='走到北门'
  for(const action of ['小雨走到北门。','雨姐走到北门，老白没动。','老白未动，随后小雨走到北门。','小雨走到北门迎接老白。','小雨不紧不慢走到北门。']){
    assert.deepEqual(move(action,cue),[],action)
  }
  for(const action of ['小雨姐走到北门。','店长走到北门。','小雨看着老白走到北门。','小雨停住，老白走到北门。','小雨走到窗前而老白走到北门。','小雨走到窗前但未走到北门。','走到北门。']){
    assert.deepEqual(move(action,cue)[0]?.path,['spatial_lock','positions',0,'move_evidence'],action)
  }
  assert.deepEqual(move('小雨停稳。',cue,shot('S1','雨姐走到北门。')),[])
  assert.match(move('小雨停稳。',cue,shot('S1','老白走到北门。'))[0].message,/物理站位/u)
  assert.deepEqual(move('莫言走到镜头前。','走到镜头前',first,[{id:'A',name:'莫言'}]),[])
  const row=shot('S2','老白走到北门。','北',{move_evidence:cue})
  row.subjects=[{name:'小雨',asset_id:'A'},{name:'老白',asset_id:'B'}]
  assert.match(spatialSequence([first,row])[0].message,/物理站位/u)
})

test('否定、意图、镜头、手势、物件与引语不能提供换位证据',()=>{
  for(const text of ['没','并不','尚未','别','禁止','准备','不打算','打算','请','想象','命令老白','叫老白','说要','仿佛']){
    assert.equal(move('小雨'+text+'走到北门','走到北门').length,1,text)
  }
  for(const [action,cue] of [['小雨说：“往这边，小雨走到北门。”','走到北门'],['小雨转身，镜头移到北门','移到北门'],
    ['小雨指尖移到北门','移到北门'],['小雨把花瓶移到北门','移到北门'],['小雨目光移到北门','移到北门'],
    ['小雨走到北门？','走到北门'],['小雨走神了','走神'],['小雨拿走杯子','拿走杯子']]){
    assert.equal(move(action,cue).length,1,action)
  }
  assert.deepEqual(move('老白喊「往这边，小雨走到北门！」，小雨走到北门。','走到北门'),[])
})

test('无效离场不能清除站位，重新入画时仍会检查缺人',()=>{
  for(const action of ['老白走出房间','小雨没有走出房间','小雨让老白走出房间','小雨准备走出房间','镜头走出房间',
    '小雨说「快点，小雨走出房间。」','小雨姐走出房间','店长走出房间','小雨走出房间？','小雨将走出房间','小雨走出房间吧']){
    const row=shot('S2',action,'西',{exit_evidence:'走出房间'})
    const issues=spatialSequence([row,missing()],{cast})
    assert.deepEqual(issues.map(i=>i.id),['S2','S3'],action)
    assert.deepEqual(issues[0].path,['spatial_lock','positions',0,'exit_evidence'])
    assert.match(issues[1].message,/A 仍在取景内/u)
  }
  for(const [action,exit_evidence] of [['小雨离开座位','离开'],['小雨的手离开门口','离开'],['小雨走出两步','走出']]){
    assert.equal(spatialSequence([shot('S2',action,'西',{exit_evidence}),missing()],{cast}).length,2,action)
  }
  assert.deepEqual(spatialSequence([shot('S2','老白没动，雨姐走出房间。','西',{exit_evidence:'走出房间'}),missing()],{cast}),[])
})

test('同场跨批复核与空间校验共用离场判定，候选句不混入台词与其他人',()=>{
  const current=shot('S2','老白说“好，雨姐走到北门。”，雨姐抬头。','北')
  const review=action=>movementReview([current],[current],cast,[shot('S1',action,'西',{exit_evidence:'走出房间'})])
  assert.match(review('老白走出房间。'),/"clauses":\["雨姐抬头"\]/u)
  assert.match(review('小雨并未走出房间。'),/"from":\["S1"/u)
  assert.equal(review('雨姐走出房间。'),'')
})

test('机后、画外与遮挡分别登记，切机后仍从原坐标投影',()=>{
  const row=structuredClone(first),lock=row.spatial_lock
  lock.layout.points.背后=[0,-4]
  lock.layout.points.侧方=[10,0]
  lock.layout.landmarks.push('背后','侧方')
  lock.view.hidden={西:'立柱遮挡',背后:'前景遮挡'}
  const points=Object.fromEntries(screenMap(lock).map(p=>[p.key,[p.side,p.projectedSide,p.visible,p.visibilityReason]]))
  assert.deepEqual(points,{
    西:['offscreen','left',false,'occluded'],东:['right','right',true,'visible'],
    背后:['offscreen','offscreen',false,'behind_camera'],侧方:['offscreen','offscreen',false,'outside_frame']
  })
  assert.match(screenText(lock),/A被遮挡不入画/u)
  const cut={at:3.5,eye:[0,3],target:[0,0],hfov:90}
  lock.cuts=[cut]
  lock.layout.points.椅位=[-1,1]
  lock.layout.furniture=[{name:'椅子',places:['椅位']}]
  assert.equal(screenMap(lock,cut).find(p=>p.name==='A').side,'right')
  assert.match(furnitureDepth([row]),/"S1",3.5/u)
})
