import test from 'node:test'
import assert from 'node:assert/strict'
import {planAssets} from '../src/production/assets.mjs'
import {previewCrewArchive} from '../src/production/crew-preview.mjs'

const id='CLIP_002',layout='layout:CLIP_002:4'
const role=(role_id,data)=>({role_id,version:1,status:'DRAFT',generation_status:'completed',data})
function fixture(){
  const source={characters:[{id:'C001',name:'小夏'}],scenes:[{id:'L001',name:'书店'}],
    props:[{id:'P001',name:'铜铃'},{id:'P002',name:'书签'}],events:[],dialogues:[]}
  const clip={id,durationSec:5,modality:'multi_ref',refs:['L001','C001','P001','P002'],action:'小夏在书店把书签放在铜铃旁。'}
  const options={vendor:'veo31@gateway',modality:clip.modality}
  const plan=planAssets(source,[clip],options)
  assert.deepEqual(plan.bindings[id].map(x=>x.id),[layout])
  const image={shot_id:id,task_type:'I2V_KEYFRAME',reference_slots:[{asset_id:layout}],prompt:'起幅小夏在柜台左侧，铜铃在右，书签仍在手里。'}
  const records=[
    role('07',{character_visual_assets:[{character_id:'C001',base_reference_sheet_spec:{prompt_zh:'短发的小夏',prompt_en:'Short-haired bookseller'}}]}),
    role('08',{scenes:[{scene_id:'L001',image_prompts:{prompt:'木质书架',prompt_en:'Wooden bookshelves'}}]}),
    role('09',{props:[{prop_id:'P001',reference_sheet_spec:{prompt_zh:'黄铜铃',prompt_en:'Brass bell'}},
      {prop_id:'P002',reference_sheet_spec:{prompt_zh:'蓝色书签',prompt_en:'Blue bookmark'}}]}),
    role('10',{image_tasks:[image]}),
    role('11',{shots:[{shot_id:id,duration_sec:5,asset_refs:[layout],action_sequence:{起势:'持书签',物理过程:'放在铜铃旁',落点:'收手'}}]})
  ]
  const planned={...clip,bindings:plan.bindings[id]}
  const input={mode:'auto',source,plannedClips:[planned],plannedAssets:plan.assets,records,options}
  return {input,image,planned,variant:plan.assets.find(x=>x.id===layout),records,props:records[2].data.props}
}
const composite=result=>result.assets.find(a=>a.id===layout)

test('single-slot layout assembles from the opening frame and all four real master descriptions',()=>{
  const {input,image}=fixture(),original=structuredClone(input)
  const result=previewCrewArchive(input),a=composite(result)
  assert.equal(a.evidence,'10+masters')
  assert.ok(a.prompt.includes(image.prompt))
  assert.match(a.prompt,/一张站位合成参考图.*书店（L001）.*小夏（C001）.*铜铃（P001）.*书签（P002）/u)
  assert.match(a.prompt_en,/one composite reference image.*CLIP_002.*I2V_KEYFRAME.*L001.*Wooden bookshelves.*C001.*Short-haired bookseller.*P001.*Brass bell.*P002.*Blue bookmark/u)
  assert.doesNotMatch(a.prompt_en,/\p{Script=Han}|left|right/u)
  assert.deepEqual(result.clips[0].bindings.map(b=>b.id),[layout])
  assert.ok(!result.issues.some(i=>i.code==='variant_incomplete'))
  assert.ok(result.markdown.includes(a.prompt_en))
  assert.deepEqual(input,original)
})

test('native bilingual layout directions take precedence',()=>{
  for(const source of ['plan','task','frame']){
    const {input,variant,image}=fixture()
    const native={prompt:'原生站位参考图',prompt_en:'Original composite'}
    Object.assign(source==='plan'?variant:image,native)
    if(source!=='frame')image.asset_id=layout
    const a=composite(previewCrewArchive(input))
    assert.equal(a.prompt,native.prompt)
    assert.equal(a.prompt_en,native.prompt_en)
  }
})

test('partial, conflicting or unplanned inputs cannot supply a missing English layout',()=>{
  for(const mutate of [
    ({props})=>props.pop(),
    ({props})=>{props[0].reference_sheet_spec.prompt_en='白底 Brass bell'},
    ({props})=>{props[0].reference_sheet_spec.prompt_en=''},
    ({props})=>props.push({...props[0],name:'别的铃'}),
    ({records})=>{records[3].generation_status='partial'},
    ({image})=>{image.task_type='ASSET'},
    ({image})=>{image.source_asset_ids=['P001']},
    ({image})=>{image.prompt='待确认'},
    ({image})=>{image.reference_slots.push({asset_id:'P001'})},
    ({planned})=>{planned.bindings=[]},
    ({planned})=>{planned.bindings[0].componentIds=['P001','P002']},
    ({variant})=>{variant.componentIds[0]='P001'},
    ({variant})=>{variant.clipId='CLIP_003'},
  ]){
    const f=fixture()
    mutate(f)
    const result=previewCrewArchive(f.input)
    assert.equal(composite(result).prompt_en,'',String(mutate))
    assert.ok(result.issues.some(i=>i.code==='variant_incomplete' && i.severity==='warning'),String(mutate))
  }
})
