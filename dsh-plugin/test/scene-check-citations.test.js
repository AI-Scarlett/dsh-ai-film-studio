import test from 'node:test'
import assert from 'node:assert/strict'
import {blockTargets,checkLiteraryEvidence} from '../src/literary-review.mjs'
import {resolveCitations} from '../src/crew/doctor-citations.mjs'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {ROLES} from '../src/crew/roles.mjs'

const script={scene_blocks:[
  {scene_block_id:'E001',action_and_dialogue:[
    {type:'action',content:'母亲打开抽屉。'},
    {type:'dialogue',speaker:'母亲',line:'你还留着？',emotion_cue:'强忍笑意'}]},
  {scene_block_id:'E002',scene_name:'旧书房',beat_result:'母女终于和解',visible_ids:['C002'],
    action_and_dialogue:[{type:'action',content:'女儿点头。\n伸手托住信封。'},
      {type:'dialogue',speaker:'女儿',line:'每一封都在。',emotion_cue:'说到最后一个字才松开手。'}]}
]}
const checks=(scene,turn='每一封都在')=>[
  ['S1','母亲打开抽屉','删掉就见不到母亲发现信封的契机'],
  ['S2',scene,'删掉就缺少女儿松手交还旧信的反应'],
  ['D1','还留着','母亲试探女儿是否介意往事'],
  ['D2',turn,'回答数量也向母亲表明自己的珍惜']
]

test('02 同场动作、对白及同步反应均可逐字引证，提示不跨字段或行',()=>{
  const targets=blockTargets(script)
  assert.deepEqual(targets.map(t=>t.id),['S1','S2','D1','D2'])
  assert.equal(targets[1].source,'女儿点头。')
  for(const quote of ['女儿点头','伸手托住信封','每一封都在','最后一个字才松开手']){
    assert.deepEqual(resolveCitations({location:'E002',original_content:quote},script),[{scene:'E002',quote}])
    assert.equal(checkLiteraryEvidence(targets,checks(quote))[1].quote,quote)
  }
  const revised=structuredClone(script)
  revised.scene_blocks[1].action_and_dialogue[1].emotion_cue='说完便把信放好。'
  assert.match(checkLiteraryEvidence(blockTargets(revised),checks('最后一个字才松开手')),/S2.*E002.*逐字/)
})

test('02 拒绝跨行、跨场、旧稿与元数据，D 项仅可逐字引用该句',()=>{
  const units=blockTargets(script)
  for(const quote of ['点头。伸手','点头。\n伸手','信封。\n每一封','强忍笑意','母女终于和解','旧书房','C002','女儿悄悄点头','母亲']){
    assert.match(checkLiteraryEvidence(units,checks(quote)),/S2.*第2行第2列.*E002.*emotion_cue.*review_targets/)
  }
  for(const turn of ['说到最后','伸手托住','你还留着','女儿']){
    assert.match(checkLiteraryEvidence(units,checks('女儿点头',turn)),/D2.*E002.*本句对白/)
  }
})

test('02 返修提示指明答复行和合法字段，重交后保留原文和结论',async()=>{
  const before=structuredClone(script)
  const inputs=[]
  const result=await reviewCrewBatch({
    role:ROLES.find(r=>r.id==='02'),selection:{provider:'offline',model:'fixture'},autoDraft:true,
    draft:{overall_score:90,issues:[]},batch:[],script,
    bridge:{stageReview:true,completeJson:async({system,prompt})=>{
      const data=JSON.parse(prompt)
      inputs.push(data)
      assert.match(system,/S 只引本场单个 content、line 或 emotion_cue/)
      assert.deepEqual(data.review_targets[1],['S2','E002','女儿点头。'])
      return {decision:'pass',issues:[],patches:[],checks:checks(inputs.length===1?'母女终于和解':'最后一个字才松开手')}
    }}
  })
  assert.equal(inputs.length,2)
  assert.match(inputs[1].feedback.join(),/S2.*第2行第2列.*E002.*emotion_cue.*只修正 checks.*原序/)
  assert.equal(result.report.checks[1].quote,'最后一个字才松开手')
  assert.equal(result.report.checks[1].result,checks('')[1][2])
  assert.deepEqual(script,before)
})
