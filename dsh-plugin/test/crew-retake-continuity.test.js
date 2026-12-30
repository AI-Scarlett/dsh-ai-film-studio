import test from 'node:test'
import assert from 'node:assert/strict'
import {retakeLayout} from '../src/crew/runner.mjs'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {ROLES} from '../src/crew/roles.mjs'

test('同场不连续返修分别核对最近保留镜，不把后镜站位倒灌给前镜',()=>{
  const rows=['A','B','C','D','E','F'].map((shot_id,i)=>({shot_id,scene_id:i===5?'L2':'L',
    spatial_lock:{layout:{points:{台:[0,1]}},positions:[{character_id:'C'+i}]}}))
  const plans=retakeLayout(rows,rows,['B','D','E'])
  assert.deepEqual(plans.map(p=>[p.anchor,p.targets,p.positions[0].character_id]),[['A',['B'],'C0'],['C',['D','E'],'C2']])
  const early=retakeLayout(rows,rows,['A','C','E'])
  assert.equal(early[0].positions,undefined)
  assert.equal(early.at(-1).anchor,'D')
  assert.deepEqual(retakeLayout(rows,rows,['F']),[])
})

async function inspect(prompt_en,repair){
  const sheet={prompt_zh:'身边人三视图',prompt_en}
  const draft={character_visual_assets:[{character_id:'C005',base_reference_sheet_spec:sheet}]}
  const seen=[]
  const bridge={stageReview:true,completeJson:async({prompt})=>{
    seen.push(JSON.parse(prompt))
    if(repair && seen.length===1)return {decision:'repair',issues:['英文混入汉字'],patches:[{
      path:['character_visual_assets',0,'base_reference_sheet_spec','prompt_en'],basis:'format',value:repair}]}
    return {decision:'pass',issues:[],patches:[]}
  }}
  const role=ROLES.find(r=>r.id==='07')
  try{
    const result=await reviewCrewBatch({bridge,selection:{model:'fixture',provider:'fixture'},role,batch:[],source:'角色名单',autoDraft:true,draft})
    return {seen,result}
  }catch(error){assert.equal(error.code,'STAGE_REVIEW_BLOCKED');return {seen,error}}
}
test('07 的英文角色提示词夹带括注汉字时不得仅凭独审通过',async()=>{
  const bad=await inspect('People nearby (左右), three views')
  assert.ok(bad.error)
  assert.match(bad.seen[0].errors.join(),/C005.*prompt_en.*汉字/u)
  const good=await inspect('People nearby, three views')
  assert.deepEqual(good.seen[0].errors,[])
  assert.ok(good.result)
})
test('07 对应英文叶字段返修后重新独审，保留中文和 ID',async()=>{
  const en='People nearby, three views'
  const {seen,result}=await inspect('People nearby (左右)',en)
  assert.match(seen[0].errors.join(),/prompt_en/)
  assert.equal(seen.length,2)
  assert.deepEqual(seen[1].errors,[])
  assert.deepEqual(result.draft.character_visual_assets,[{character_id:'C005',base_reference_sheet_spec:{prompt_zh:'身边人三视图',prompt_en:en}}])
})
