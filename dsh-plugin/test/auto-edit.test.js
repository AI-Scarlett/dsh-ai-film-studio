import test from 'node:test'
import assert from 'node:assert/strict'
import {adaptEdit,insertCut} from '../src/production/auto-edit.mjs'

test('automatic edits borrow only within a contiguous scene and remain millisecond-exact',()=>{
 const clips=[3.0001,1.2,1.1,1].map((minSec,i)=>({sourceShotId:i,minSec,startSec:i*2,endSec:i*2+2,editSec:2,durationSec:4}))
 const source={oii:true,shots:clips.map((c,id)=>({id,oii:{sceneId:id===2?'B':'A'}}))}
 const issues=[]
 assert.equal(adaptEdit(source,clips,{},issues),8.201)
 assert.deepEqual(clips.map(c=>c.editSec),[3.001,1.2,2,2])
 assert.equal(clips[2].startSec,4.201)
 assert.equal(clips[3].endSec,8.201)
 assert.equal(issues[0].code,'auto_retime')
 assert.ok(clips.every((c,i)=>!i || clips[i-1].endSec===c.startSec))
 const plain=[{minSec:2,durationSec:6,startSec:0,endSec:6}]
 for(const s of [{episodes:[1]},{intent:{locks:{shotDuration:true}}}])assert.equal(adaptEdit(s,plain,{targetSec:3},[]),undefined)
 assert.equal(adaptEdit({},plain,{targetSec:3},[{severity:'error'}]),undefined)
 assert.equal(plain[0].editSec,undefined)
 assert.equal(adaptEdit({},plain,{targetSec:3},[]),3)
 assert.equal(plain[0].durationSec,6)
})
test('insert shots require an evidenced action and never split dialogue, negative or ambiguous directions',()=>{
 const camera='全景推出切手拍车座特写，再切女孩面部特写。'
 const shot={dialogueIds:[],action:'大叔推车出来，停在她面前，大手轻轻拍了拍黑色车座'}
 const split=insertCut(shot,{camera})
 assert.deepEqual(split,[{camera:'全景推出',action:'大叔推车出来，停在她面前'},{camera:'手拍车座特写',action:'大手轻轻拍了拍黑色车座'}])
 for(const locks of ['shotCount','shotDuration','camera'])assert.equal(insertCut(shot,{camera},{[locks]:true}),undefined)
 for(const extra of [{dialogueIds:['D001']},{parts:[{}]},{sceneLine:9},{action:'大叔推车，未拍车座'},{action:'大叔按住车座，拍了拍车座'},{action:'大叔推车，拍打后座'}])
   assert.equal(insertCut({...shot,...extra},{camera}),undefined)
 assert.equal(insertCut(shot,{camera:'中景切菜时拍车座特写'}),undefined)
})

test('complete editable film timing can use dialogue handles but preserves silence, source stamps and locks',()=>{
 const source={oii:true,targetSec:9,shots:['A','B','C'].map((sceneId,i)=>({id:i,startSec:i*3,endSec:i*3+3,oii:{sceneId}}))}
 const create=()=>[4,1,1].map((minSec,i)=>({sourceShotId:i,minSec,durationSec:6,editSec:3,startSec:i*3,endSec:i*3+3,dialogue:i===2?'':'有原话'}))
 const clips=create(),issues=[]
 assert.equal(adaptEdit(source,clips,{},issues),9)
 assert.deepEqual(clips.map(c=>c.editSec),[4,2,3])
 assert.equal(issues[0].redistributedSec,1)
 assert.equal(clips.at(-1).endSec,9)
 assert.equal(source.shots[0].endSec,3)
 for(const locks of [{shotCount:true},{camera:true}])assert.equal(adaptEdit(source,create(),{locks},[]),10)
 const broken=structuredClone(source)
 broken.shots[1].startSec+=.001
 assert.equal(adaptEdit(broken,create(),{},[]),10)
 const tight=create();tight[1].minSec=2.7
 assert.equal(adaptEdit(source,tight,{},[]),9.7)
 assert.deepEqual(tight.map(c=>c.editSec),[4,2.7,3])
})
