import test from 'node:test'
import assert from 'node:assert/strict'
import {translatedLightErrors} from '../src/production/lighting.mjs'
import {planProduction} from '../src/production/plan.mjs'
import {translateBatch} from '../src/production/prompt-translation.mjs'
import {translationLockError} from '../src/production/crew-preview.mjs'

const camera={color_temperature:'环境偏冷；车内实景光略暖，延续前镜冷暖关系',lighting_contrast:'中反差',light_quality:'混合光'}
const light=(value,spec=camera)=>translatedLightErrors('Color temperature: '+value+'; Contrast: medium contrast; Light quality: mixed light; Shadows: warm cabin at 3200K.',spec)
test('camera translation reads multiple temperature clauses without borrowing from another field',()=>{
  const pair='cool rainy-night ambience; practical cabin light slightly warm, maintaining the previous warm-cool relationship'
  assert.deepEqual(light(pair),[])
  assert.deepEqual(light(pair.replace(';','；')),[])
  assert.deepEqual(light('cool outside, warm inside'),[])
  for(const text of [pair.replace('slightly warm',''),pair.replace('cool rainy','rainy'),
    'warm cabin','cool outside','cool outside. Cabin light warm','cool outside; Shadows: warm cabin']){
    assert.ok(light(text).some(e=>e.includes('Color temperature')),text)
  }
})
test('each Kelvin value must remain inside the temperature field, including approximations',()=>{
  const plan={...camera,color_temperature:'日光5600K；顶灯3200K'}
  assert.deepEqual(light('daylight at approx. 5600 K; overhead at approx. 3200K',plan),[])
  for(const text of ['daylight 5600K; overhead 3300K','daylight 5600K; Shadows: 3200K','lamp at 3200K','daylight 5600K. Table lamp 3200K']){
    assert.ok(light(text,plan).some(e=>e.includes('Color temperature')),text)
  }
})

const selection={provider:'test',model:'offline'}
async function exercise(count,review,mutate=v=>v){
  const result=await planProduction({text:'《店面》\n第一场 内 厨房 日\n小夏抬起头。\n小夏：“慢慢来。”',
    options:{vendor:'veo31@gateway',modality:'t2v'}},{adaptive:true})
  const clip=result.clips.at(-1)
  clip.prompt='全场仅'+count+'件灶。'+clip.prompt
  const approvals=[],inputs=[]
  const bridge={stageReview:true,async completeJson(req){
    const input=JSON.parse(req.prompt)
    inputs.push(input)
    if(input.stage==='automatic_prompt')return review(input,clip)
    return {shots:input.shots.map(({shot_id,compiled_prompt})=>({shot_id,prompt:mutate(compiled_prompt
      .replace('全场仅⟦0⟧件灶。','There are only ⟦0⟧ stove units in the scene. ')
      .replace(/小夏开口说话|小夏/gu,'Xia'))}))}
  }}
  const failures=await translateBatch({batch:[clip],source:result.source,options:result.options,bridge,selection,
    onAccepted:(rows,report)=>approvals.push({rows,report})})
  return {approvals,inputs,failures}
}
test('a masked single item receives singular agreement before review with all locks still exact',async()=>{
  const {inputs,approvals,failures}=await exercise(1,({draft,errors},clip)=>{
    assert.deepEqual(errors,[])
    assert.match(draft.shots[0].prompt,/There is only 1 stove unit in the scene/)
    assert.ok(draft.shots[0].prompt.includes('"慢慢来。"'))
    assert.equal(translationLockError(clip.prompt,draft.shots[0].prompt),'')
    return {decision:'pass',issues:[],patches:[]}
  })
  assert.deepEqual(inputs[0].shots[0].singular_count_indices,[0])
  assert.deepEqual(failures,[])
  assert.equal(approvals.length,1)
  assert.equal(approvals[0].report.status,'passed')
})
test('multiple items remain plural and a dropped quantity or failed independent review still blocks',async()=>{
  const many=await exercise(2,({draft})=>{
    assert.match(draft.shots[0].prompt,/There are only 2 stove units in the scene/)
    return {decision:'pass',issues:[],patches:[]}
  })
  assert.equal(many.inputs[0].shots[0].singular_count_indices,undefined)
  assert.equal(many.approvals.length,1)
  const lost=await exercise(1,()=>assert.fail('an absent marker reached review'),v=>v.replace('⟦0⟧','one'))
  assert.equal(lost.approvals.length,0)
  assert.match(lost.failures[0].errors.join(),/占位符/)
  await assert.rejects(exercise(1,({draft})=>({decision:'repair',issues:['数量争议'],
    patches:[{basis:'source',path:['shots',0,'prompt'],value:draft.shots[0].prompt.replace('1 stove','one stove')}]})),
    {code:'STAGE_REVIEW_BLOCKED'})
})
