import test from 'node:test'
import assert from 'node:assert/strict'
import {scriptCounts,lockShots,countErrors} from '../src/prop-counts.mjs'
import {normalizeDecomposition} from '../src/ai.mjs'
import {compileBoundaryFrame} from '../src/storyboard/image-prompt-compiler.mjs'
import {compileProjectPrompts} from '../src/storyboard/video-prompt-compiler.mjs'
import {loadRules,resolveAxes} from '../src/storyboard/engine.mjs'
import {validShotIR} from './fixtures/shot-ir.mjs'
const props=[{id:'cup',name:'杯子',quantity:3,name_en:'cups'}]
const shot={prop_ids:['cup'],action:'桌上有三只杯子'}
test('default R2V binds real identity slots and never silently falls back to text',()=>{
  const ref={asset_id:'C1',name:'Lin',role:'identity_face',view:'front'}
  const compile=refs=>compileProjectPrompts({assets:{characters:refs},shots:[validShotIR({duration_sec:5,ai_mode:undefined,modality:undefined,reference_images:refs,refs:refs.map(r=>r.asset_id)})]},'',{deliveryKind:'prompt_text'})[0]
  const missing=compile([]),bound=compile([ref])
  assert.equal(missing.status,'failed');assert.match(missing.errors.join(),/缺少参考图/)
  assert.equal(bound.modality,'ref_video');assert.equal(bound.status,'success',bound.errors.join())
  assert.match(bound.compiled_prompt,/\[Image 1\]/)
  assert.deepEqual(resolveAxes(loadRules(),{vendors:['kling30@fal']}).modalities,['multi_ref'])
})
test('script and shot counts block unexplained changes, including after a cutaway',()=>{
  assert.ok(scriptCounts('【物品数量：杯子=3】【物品数量：杯子=2】').errors.length)
  const doc=normalizeDecomposition({items:props,shots:[shot,{action:'望窗外'},{...shot,action:'桌上有两只杯子'}]},{body:'桌上有三只杯子。'})
  assert.ok(doc.delivery_blocked)
  assert.match(doc.quantity_errors.join(),/杯子/)
  const close={...shot,action:'特写一只杯子',prop_states:[{prop_id:'cup',visible_quantity:1}]}
  assert.deepEqual(lockShots([close],props)[0].quantity_errors,[])
})
test('script-backed count change persists and boundary images reflect each end',()=>{
  const ledger=scriptCounts('【物品数量：杯子=3】【物品变化：杯子=3→2；打碎一只】')
  const change={...shot,start_state:'杯子在桌上',end_state:'杯子在桌上',prop_states:[{prop_id:'cup',end_quantity:2,event_id:'E1',quantity_reason:'打碎一只'}]}
  const rows=lockShots([change,{...shot,action:'桌上有两只杯子'}],props,ledger)
  assert.deepEqual(rows.flatMap(s=>s.quantity_errors),[])
  assert.match(compileBoundaryFrame(rows[0],'start').prompt,/总数严格为3/)
  assert.match(compileBoundaryFrame(rows[0],'end').prompt,/总数严格为2/)
  assert.equal(rows[1].prop_counts[0].start_quantity,2)
})
test('defaults and explicit overrides, final prompt quantity and rewrite checks',()=>{
  const rules=loadRules(),axes=resolveAxes(rules,{vendors:[]})
  assert.equal(axes.aspect.id,'16:9');assert.equal(axes.vendors[0].id,'seedance25@vercel-gateway')
  const custom=resolveAxes(rules,{vendors:['kling30@fal'],aspect_ratio:'9:16'})
  assert.equal(custom.aspect.id,'9:16');assert.equal(custom.vendors[0].id,'kling30@fal')
  const [r,bad]=compileProjectPrompts({assets:{props},shots:[validShotIR({duration_sec:5,prop_ids:['cup']}),validShotIR({duration_sec:5,prop_ids:['cup'],image_description:'两只杯子'})]},'',{deliveryKind:'prompt_text',modality:'t2v'})
  assert.equal(r.status,'success',r.errors.join());assert.match(r.compiled_prompt,/杯子总数严格为3/)
  assert.ok(countErrors('杯子总数严格为2',r.prop_counts,'zh').length)
  assert.equal(bad.status,'failed');assert.equal(bad.compiled_prompt,'')
})
