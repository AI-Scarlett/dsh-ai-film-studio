import assert from 'node:assert/strict'
import test from 'node:test'
import * as transitions from '../src/story-transitions.mjs'

const keys=s=>String(s||'').replace(/\[(\d+)\]/gu,'.$1').split('.').filter(Boolean)
const base='visual_events.8.preconditions'
const allowed=[keys(base),keys('visual_events.8.end_state')]
const check=(patches,paths=allowed)=>transitions.overlappingStates(paths,patches,keys)
const table={field:base,value:{P1:'闸门外'}}
const leaf={field:'visual_events[8].preconditions.P1',value:'闸门内'}
test('整表与单键不能互相覆盖，路径归一后也不允许重复',()=>{
 for(const items of [[table,leaf],[leaf,table],[leaf,leaf],[table,table],[table,{...leaf,op:'remove'}],[table,{...leaf,field:base+'.知情'}]]){
  const before=structuredClone(items)
  assert.deepEqual(check(items),[base])
  assert.deepEqual(items,before)
 }
})
test('单键并列、前后状态分开修改和未授权路径不构成整表重复提交',()=>{
 assert.deepEqual(check([leaf,{...leaf,field:base+'.P2'},{...leaf,field:base+'.知情'}]),[])
 assert.deepEqual(check([table,{...table,field:'visual_events.8.end_state'}]),[])
 assert.deepEqual(check([table,leaf],[keys('visual_events.1.preconditions')]),[])
 assert.deepEqual(check([table,leaf],[keys(leaf.field)]),[])
 assert.deepEqual(check([{field:'visual_events[8]',value:{preconditions:table.value}},leaf],[keys('visual_events.8')]),[base])
 assert.deepEqual(check([{field:'visual_events[8]',value:{description:'入场'}},leaf],[keys('visual_events.8')]),[])
})

test('整表和单键值完全一致时只写整表，顺序不影响结果',()=>{
 const echo={...leaf,value:table.value.P1}
 for(const items of [[table,echo],[echo,table]]){
  const original=structuredClone(items)
  assert.deepEqual(transitions.collapseStateEchoes(allowed,items,keys),[table])
  assert.deepEqual(items,original)
 }
})
test('值不同、删除、多写、未授权整表均不消除冲突',()=>{
 const echo={...leaf,value:table.value.P1}
 for(const items of [[table,leaf],[table,{...echo,op:'remove'}],[table,echo,echo],[table,table,echo],[table,{...echo,value:echo.value+' '}]]){
  assert.deepEqual(transitions.collapseStateEchoes(allowed,items,keys),items)
 }
 assert.equal(transitions.collapseStateEchoes([keys(leaf.field)],[table,echo],keys).length,2)
})
