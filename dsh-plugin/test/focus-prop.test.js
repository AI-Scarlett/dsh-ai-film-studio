import assert from 'node:assert/strict'
import test from 'node:test'
import {unplannedFocusProps} from '../src/crew/reference-coverage.mjs'
test('a new cross-shot prop in focus warrants a warning, not a change to the approved reference slots',()=>{
 const check=(field,bindings=[],state={},extra={})=>unplannedFocusProps({shot_id:'A',ai_mode:'ref_video',...extra},
   {shot_id:'A',framing_must_include:field},[{prop_id:'P',name:'银钥匙',state_timeline:[{shot_id:'A',...state},{shot_id:'B'}]}],bindings)
 assert.deepEqual(check(['手心的银钥匙']),['P'])
 assert.deepEqual(check('她的肩膀'),[])
 assert.deepEqual(check('不拍银钥匙'),[])
 assert.deepEqual(check('银钥匙',[],{visible:false}),[])
 assert.deepEqual(check('银钥匙',[],{},{ai_mode:'t2v'}),[])
 for(const b of [{id:'P'},{id:'variant',parentId:'P'},{id:'layout',componentIds:['P']}])assert.deepEqual(check('银钥匙',[b]),[])
})
