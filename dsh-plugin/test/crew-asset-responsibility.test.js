import test from 'node:test'
import assert from 'node:assert/strict'
import {previewCrewArchive} from '../src/production/crew-preview.mjs'
import {planAssets} from '../src/production/assets.mjs'

const id='CLIP_001'
const role=(role_id,data)=>({role_id,version:1,status:'DRAFT',data})
function fixture(slots=['C002','L001']){
  const spatial_lock={axis_id:'desk',camera_side:'A',camera_anchor:'门边',camera_facing:'柜台',cut_type:'reestablish',match_in:'抬头',match_out:'看向窗外',positions:[{character_id:'C001',screen_side:'offscreen',facing:'门边',gaze_target:'柜台'},{character_id:'C002',screen_side:'right',facing:'门边',gaze_target:'窗外'}],reference_ids:['C001','C002','L001']}
  const common={shot_id:id,duration_sec:5,dialogue:''}
  return {mode:'auto',source:{title:'门边',events:[],dialogues:[],characters:[{id:'C001',name:'甲'},{id:'C002',name:'乙'}],props:[],scenes:[{id:'L001',name:'店面'}]},plannedClips:[{id,durationSec:5,dialogue:'',mode:'none',action:'抬头'}],records:[
    role('04',{shots:[{...common,action:'抬头',spatial_lock}]}),
    role('08',{scenes:[{scene_id:'L001',scene_name:'店面',image_prompts:{prompt:'室内',prompt_en:'store'}}]}),
    role('10',{image_tasks:[{shot_id:id,reference_slots:slots.map(asset_id=>({asset_id}))}]}),
    role('11',{shots:[{...common,asset_refs:slots,action_sequence:{起势:'抬头',物理过程:'转向门边',落点:'静止'}}]})]}
}
test('absent master is reported once to 07; offscreen lock conflict stays blocked under 04',()=>{
  const input=fixture(['C002','L001','L001'])
  const result=previewCrewArchive(input)
  assert.deepEqual(result.issues.filter(i=>i.code==='reference_missing').map(i=>i.responsible_agent),['07'])
  assert.ok(result.issues.some(i=>i.code==='reference_scope' && i.responsible_agent==='04' && i.severity==='error'))
  assert.ok(result.issues.some(i=>i.code==='reference_duplicate' && i.responsible_agent==='10'))
  assert.deepEqual(result.clips[0].bindings.map(b=>b.id),['L001'])
  assert.equal(result.clips[0].draftState,'blocked')
})
test('layout cannot mask absent underlying character master; unknown slot stays with 10',()=>{
  const input=fixture(['layout','UNKNOWN'])
  input.plannedAssets=[{kind:'layout',id:'layout',componentIds:['C002','L001'],prompt:'店内站位',prompt_en:'store layout'}]
  const result=previewCrewArchive(input)
  assert.deepEqual(result.issues.filter(i=>i.code==='reference_missing').map(i=>i.responsible_agent),['07','10'])
  assert.ok(!result.assets.some(a=>a.id==='C002'))
})
test('review accepts exact fingerprint in quote, never paraphrase or conflicting evidence',()=>{
  const input=fixture(),clip=previewCrewArchive(input).clips[0]
  assert.ok(clip.prompt)
  const check=patch=>previewCrewArchive({...input,records:[...input.records,role('12',{reviews:[{shot_id:id,verdict:'APPROVED',visual_check:'画面读出人物抬头',audio_check:'静默留下反应时间',combined_check:'停顿后抬头交代反应',context_compared:[id],prompt_quote:clip.fingerprint,...patch}]})]}).issues.some(i=>i.code==='review_evidence')
  assert.equal(check({}),false);assert.equal(check({prompt_quote:'并未出现在原文的转述'}),true)
  assert.equal(check({prompt_fingerprint:'bad'}),true);assert.equal(check({prompt_fingerprint:clip.fingerprint,final_prompt:'stale'}),true)
})
test('used parent master inherits clip ID through a keyframe and state variant, without adding slots',()=>{
  const p=planAssets({characters:[],scenes:[],props:[{id:'P001',name:'麻袋',text:'麻袋封口'}],events:[],dialogues:[],shots:[]},[{id,action:'打开麻袋',refs:['P001']}],{modality:'i2v'})
  assert.equal(p.bindings[id].length,1);assert.ok(p.bindings[id][0].componentIds.some(k=>k.startsWith('P001:')))
  assert.deepEqual(p.assets.find(a=>a.id==='P001').clipIds,[id])
})
