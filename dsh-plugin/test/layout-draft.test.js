import test from 'node:test'
import assert from 'node:assert/strict'
import {planarDraft} from '../src/crew/layout-draft.mjs'
const chairs=()=>({spatial_lock:{layout:{points:{A:[0,0],B:[1,0]},furniture:['A','B'].map(id=>({name:'座椅',count:1,places:[id],facing:'朝北'}))},view:{target:[1,0,0],eye:[0,1,2]}}})
test('canonicalize identical inventory and neutral elevation only in reviewable drafts',()=>{
 const row=chairs(),r=planarDraft(row)
 assert.deepEqual(r.spatial_lock.layout.furniture,[{name:'座椅',count:2,places:['A','B'],facing:'朝北'}])
 assert.deepEqual(r.spatial_lock.view,{target:[1,0],eye:[0,1,2]})
 assert.deepEqual(row,chairs())
 assert.equal(planarDraft(r),r)
 for(const flag of ['approved','locked','field_decisions','human_decision']){
  const x=chairs();x.spatial_lock[flag]=true
  assert.equal(planarDraft(x),x)
 }
})
test('ambiguous layouts remain available to the validation chain',()=>{
 for(const change of [f=>f.furniture[0].count=3,f=>f.furniture[1].facing='朝南',f=>f.points.B=[0,0],f=>f.furniture[0].note='另有用途']){
  const x=chairs()
  change(x.spatial_lock.layout)
  assert.equal(planarDraft(x).spatial_lock.layout,x.spatial_lock.layout)
 }
})
