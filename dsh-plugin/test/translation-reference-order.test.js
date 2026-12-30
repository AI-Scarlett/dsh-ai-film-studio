import test from 'node:test'
import assert from 'node:assert/strict'
import {planProduction} from '../src/production/plan.mjs'
import {translateBatch} from '../src/production/prompt-translation.mjs'

const selection={provider:'fixture',model:'offline'}
async function run({swap=false,conflict=false}={}){
  const pack=await planProduction({text:'《小舞台》\n第一场 内 礼堂 日\n小夏看小明。\n小夏：“早。”\n小明看小夏。\n小明：“早安。”',options:{vendor:'veo31@gateway',modality:'multi_ref'}},{adaptive:true})
  const batch=pack.clips.filter(c=>c.referenceList.length===2)
  assert.equal(batch.length,2)
  const c=batch[1]
  const reverse=rows=>rows.slice().reverse().map((r,i)=>({...r,picture:i+1,subject:i+1}))
  c.bindings=reverse(c.bindings)
  c.referenceList=reverse(c.referenceList).map((r,i)=>({...r,prompt_name:'Reference '+(i+1)}))
  c.shotMaster.reference_ids=c.bindings.map(r=>r.id)
  const checks=[],accepted=[]
  const bridge={stageReview:true,async completeJson({prompt,system}){
    const input=JSON.parse(prompt)
    if(input.stage){
      checks.push({...input,system})
      if(conflict)return {decision:'clarify',issues:['原文对发言身份有冲突'],patches:[]}
      if(swap && checks.length===1){
        const value=input.draft.shots[1].prompt.replace(/Reference ([12])/gu,(_,n)=>'Reference '+(3-Number(n)))
        return {decision:'repair',issues:['参考编号与前镜相反'],patches:[{path:['shots',1,'prompt'],value,basis:'source'}]}
      }
      return {decision:'pass',issues:[],patches:[]}
    }
    return {shots:input.shots.map(s=>({shot_id:s.shot_id,prompt:s.compiled_prompt.replaceAll('小夏','Xia').replaceAll('小明','Ming').replace('看',' looks at ')}))}
  }}
  const failures=await translateBatch({batch,source:pack.source,options:pack.options,bridge,selection,onAccepted:rows=>accepted.push(...rows)})
  return {failures,checks,accepted}
}

test('同号跨镜映射不同人物，译审按本镜绑定，不按姓名顺序重排或要求重复标注',async()=>{
  const {failures,checks,accepted}=await run()
  assert.deepEqual(failures,[])
  assert.equal(accepted.length,2)
  assert.equal(checks.length,1)
  assert.deepEqual(checks[0].source.map(s=>s.references[0]),[['Reference 1','小夏'],['Reference 1','小明']])
  assert.match(checks[0].system,/跨镜同号可以对应不同素材.*禁止重新编号.*无需在正文补写姓名绑定/)
  assert.doesNotMatch(checks[0].system,/可逐镜重新编号/)
})

test('译审调换参考标签的补丁被拒，下一次复核仍收到未改动的原稿',async()=>{
  const {failures,checks,accepted}=await run({swap:true})
  assert.deepEqual(failures,[])
  assert.equal(checks.length,2)
  assert.match(checks[1].feedback.join(),/原文为Reference 1，译文为Reference 2/)
  assert.match(checks[1].system,/未应用的补丁错误只针对被拒的改稿/)
  assert.deepEqual(checks[1].draft,checks[0].draft)
  assert.deepEqual(accepted,checks[0].draft.shots)
})

test('编号不变时，真实人物身份争议仍然阻断',async()=>{
  await assert.rejects(run({conflict:true}),{code:'STAGE_NEEDS_CONFIRMATION'})
})
