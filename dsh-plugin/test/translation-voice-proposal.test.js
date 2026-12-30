import test from 'node:test'
import assert from 'node:assert/strict'
import {planProduction} from '../src/production/plan.mjs'
import {translateBatch} from '../src/production/prompt-translation.mjs'

const proposal='原文无音频，稳定音色缺证；草案提案为清亮、柔和的年轻女声'
const english="draft voice proposal (no source audio to verify the speaker's usual timbre): a clear, bright, soft young female voice"
async function exercise({raw=proposal,drop=false,conflict=false}={}){
  const pack=await planProduction({text:'《小舞台》\n第一场 内 礼堂 日\n小夏抬起头。\n小夏：“早。”',options:{vendor:'veo31@gateway',modality:'multi_ref'}},{adaptive:true})
  const c=pack.clips.at(-1),drafts=[],reviews=[],accepted=[]
  c.audio.timbre=raw+'。'
  c.prompt=c.prompt.replace('小夏, 3.8','小夏, '+raw+', 3.8')
  const bridge={stageReview:true,async completeJson({prompt,system}){
    const input=JSON.parse(prompt)
    if(input.stage){
      reviews.push(input)
      if(conflict)return {decision:'clarify',issues:['原稿有冲突'],patches:[]}
      return {decision:'pass',issues:[],patches:[]}
    }
    const s=input.shots[0]
    drafts.push({...s,system})
    let text=s.compiled_prompt.replace(/小夏开口说话|小夏/gu,'Xia').replace(raw,'ordinary voice')
    if(drop)text=text.replace('⟦'+s.draft_voice_index+'⟧','')
    return {shots:[{shot_id:c.id,prompt:text}]}
  }}
  const failures=await translateBatch({batch:[c],source:pack.source,options:pack.options,bridge,
    selection:{provider:'fixture',model:'offline'},onAccepted:rows=>accepted.push(...rows)})
  return {drafts,reviews,accepted,failures}
}

test('音色提案保留证据限制、明亮柔和的女声与原速原话，完整译文交独立审校',async()=>{
  const {drafts,reviews,accepted,failures}=await exercise()
  assert.deepEqual(failures,[])
  assert.equal(drafts.length,1)
  assert.equal(reviews.length,1)
  assert.equal(accepted.length,1)
  const s=drafts[0]
  assert.ok(Number.isInteger(s.draft_voice_index))
  assert.ok(s.compiled_prompt.includes('小夏, ⟦'+s.draft_voice_index+'⟧, '))
  assert.ok(reviews[0].source[0].original.includes(proposal))
  assert.equal(reviews[0].draft.shots[0].prompt,accepted[0].prompt)
  assert.equal(accepted[0].prompt.split(english).length,2)
  assert.ok(accepted[0].prompt.includes(english+', 3.8 characters per second: "早。"'))
})

test('已有音频或陌生音色仍走普通翻译，不添加无来源音频的声明',async()=>{
  for(const raw of [proposal.replace('无音频','有音频'),proposal.replace('清亮','沙哑')]){
    const {drafts,accepted,failures}=await exercise({raw})
    assert.deepEqual(failures,[])
    assert.equal(drafts[0].draft_voice_index,undefined)
    assert.doesNotMatch(drafts[0].system,/draft_voice_index/)
    assert.match(accepted[0].prompt,/ordinary voice/)
  }
})

test('两次丢失音色提案占位符时拒绝提交',async()=>{
  const {drafts,reviews,accepted,failures}=await exercise({drop:true})
  assert.equal(drafts.length,2)
  assert.match(failures[0].errors.join(),/占位符不完整/)
  assert.deepEqual(reviews,[])
  assert.deepEqual(accepted,[])
})

test('音色提案不会绕过独立审校的事实争议',async()=>{
  await assert.rejects(exercise({conflict:true}),{code:'STAGE_NEEDS_CONFIRMATION'})
})
