import test from 'node:test'
import assert from 'node:assert/strict'
import {planProduction} from '../src/production/plan.mjs'
import {translateBatch} from '../src/production/prompt-translation.mjs'

const selection={provider:'fixture',model:'offline'}
async function exercise({offscreen=true,removeLabel=false,duplicate=false,omitRoute=0}={}){
  const line=offscreen?'小明（画外音）：“早。”':'小明：“早。”'
  const pack=await planProduction({text:'《舞台》\n第一场 内 礼堂 日\n小夏抬起头。\n'+line,options:{vendor:'veo31@gateway',modality:'multi_ref'}},{adaptive:true})
  const clip=pack.clips.at(-1)
  if(offscreen)clip.prompt=clip.prompt.replace('小夏抬起头','小明画外音发声期间小夏抬起头，听完后才停下')
  const drafts=[],reviews=[],accepted=[]
  const bridge={stageReview:true,async completeJson({system,prompt}){
    const input=JSON.parse(prompt)
    if(input.stage){
      reviews.push({system,...input})
      if(removeLabel && reviews.length===1){
        const value=input.draft.shots[0].prompt.replace('Off-screen voice of','Voice of')
        return {decision:'repair',issues:['误把动作同步与音轨标签判为重复'],patches:[{path:['shots',0,'prompt'],value,basis:'source'}]}
      }
      return {decision:'pass',issues:[],patches:[]}
    }
    const shot=input.shots[0]
    drafts.push({system,...shot})
    const text=shot.compiled_prompt.replace('小明画外音发声期间小夏抬起头，听完后才停下','Xia raises her head during the line and stops only after the line ends')
      .replaceAll('小明开口说话','Ming speaks').replaceAll('小明','Ming')
    if(drafts.length<=omitRoute){
      const missing=text.replace(/⟦\d+⟧ (?=Ming,)/u,'Voice: ')
      assert.notEqual(missing,text)
      return {shots:[{shot_id:shot.shot_id,prompt:missing}]}
    }
    const marker='⟦'+shot.offscreen_voice_index+'⟧'
    return {shots:[{shot_id:shot.shot_id,prompt:duplicate==='after'?text.replace(marker,marker+' Off-screen voice of'):duplicate?text.replace(marker,'Off-screen voice of '+marker):text}]}
  }}
  const failures=await translateBatch({batch:[clip],source:pack.source,options:pack.options,bridge,selection,onAccepted:rows=>accepted.push(...rows)})
  return {drafts,reviews,accepted,failures}
}

test('画外音标记对初译透明，译审分开核对同步、听完后的动作与声音标签',async()=>{
  const {drafts,reviews,accepted,failures}=await exercise()
  assert.deepEqual(failures,[])
  const s=drafts[0]
  assert.ok(Number.isInteger(s.offscreen_voice_index))
  assert.ok(s.compiled_prompt.includes('⟦'+s.offscreen_voice_index+'⟧ 小明'))
  for(const req of [s,reviews[0]])assert.match(req.system,/Off-screen voice of.*during the line.*only after the line ends.*不能以去重/)
  assert.match(accepted[0].prompt,/Speech timing: begin at 0\.25s\. Off-screen voice of Ming/u)
  assert.doesNotMatch(s.compiled_prompt,/Speech timing|begin at 0\.25s/u)
  assert.match(accepted[0].prompt,/during the line.*only after the line ends.*Off-screen voice of Ming, 3.8 characters per second: "早。"/)
})

test('错误去重删除画外音标签时拒绝补丁，保留原稿重新审校',async()=>{
  const {reviews,accepted,failures}=await exercise({removeLabel:true})
  assert.deepEqual(failures,[])
  assert.equal(reviews.length,2)
  assert.match(reviews[1].feedback.join(),/原文为Off-screen voice of/)
  assert.deepEqual(reviews[1].draft,reviews[0].draft)
  assert.deepEqual(accepted,reviews[0].draft.shots)
})

test('画内对白沿用原有译审要求',async()=>{
  const {drafts,reviews,accepted,failures}=await exercise({offscreen:false})
  assert.deepEqual(failures,[])
  assert.equal(drafts[0].offscreen_voice_index,undefined)
  for(const req of [drafts[0],reviews[0]])assert.doesNotMatch(req.system,/offscreen_voice_index/)
  assert.match(accepted[0].prompt,/On-screen dialogue with synchronized lips by Ming/)
})

test('画外发言标签紧挨自己的占位符时只还原一份，交给独立复核',async()=>{
 const {failures,reviews,accepted}=await exercise({duplicate:true})
 assert.deepEqual(failures,[])
 assert.equal(reviews.length,1)
 assert.equal(accepted[0].prompt.match(/Off-screen voice of/g).length,1)
 assert.deepEqual(reviews[0].draft.shots,accepted)
})

test('漏掉声源占位符后给出本镜原位锚点，画内外分别重译并独立复核',async()=>{
  for(const offscreen of [false,true]){
    const {drafts,reviews,accepted,failures}=await exercise({offscreen,omitRoute:1})
    assert.deepEqual(failures,[])
    assert.equal(drafts.length,2)
    const marker=drafts[0].compiled_prompt.match(/⟦\d+⟧ 小明,/u)[0]
    assert.ok(drafts[1].errors.join().includes(marker))
    assert.ok(drafts[1].errors.join().includes(offscreen?'画外音':'画内同步口型'))
    assert.equal(reviews.length,1)
    assert.deepEqual(reviews[0].draft.shots,accepted)
    assert.ok(accepted[0].prompt.includes(offscreen?'Off-screen voice of Ming,':'On-screen dialogue with synchronized lips by Ming,'))
  }
})
test('重译仍把声源占位符替换成 Voice 标签时不代填、不提交',async()=>{
  const {reviews,accepted,failures}=await exercise({offscreen:false,omitRoute:2})
  assert.deepEqual([reviews.length,accepted.length,failures.length],[0,0,1])
  assert.match(failures[0].errors.join(),/占位符不完整.*画内同步口型/)
})

import {translationReviewErrors} from '../src/production/prompt-translation.mjs'
test('复审区分桌面与桌下，不从台词、其他字段或否定句推断',()=>{
 const c={prompt:'Lens: 35mm; Shadows: 桌面和书包下方保留柔和阴影；弱辅光'}
 const check=(v)=>translationReviewErrors(c,'Lens: 35mm; Shadows: '+v+'; Focus: under the table')
 for(const text of ['soft shadows beneath the table and schoolbag','shadows under a wooden table and bag']){
   assert.match(check(text).join(),/桌面误写为桌下/)
 }
 for(const text of ['soft shadows on the tabletop and beneath the backpack','no shadows beneath the table','under the table lamp','below the table edge','soft shadows. "beneath the table"']){
   assert.deepEqual(check(text),[])
 }
 assert.deepEqual(translationReviewErrors({prompt:'Shadows: 桌子下方保留阴影'},'Shadows: below the table'),[])
})
test('固定画外音标签不含其后的角色译名，禁止用中文原名覆盖英文称谓',()=>{
 const c={audio:{speechRoute:'native',mode:'voice_over'},speaker:'成年儿子'}
 assert.match(translationReviewErrors(c,'Off-screen voice of 成年儿子, softly').join(),/称谓或姓名必须译为英文/)
 assert.deepEqual(translationReviewErrors(c,'Off-screen voice of Adult son, "Off-screen voice of 成年儿子, 早。"'),[])
})
test('程序占位符右侧重复同一画外音标签时只合并相邻标签，声源与整句仍复审',async()=>{
  const {reviews,accepted,failures}=await exercise({duplicate:'after'})
  assert.deepEqual(failures,[])
  assert.equal(reviews.length,1)
  assert.equal(accepted[0].prompt.match(/Off-screen voice of/g).length,1)
  assert.ok(accepted[0].prompt.includes('Off-screen voice of Ming,'))
  assert.deepEqual(reviews[0].draft.shots,accepted)
})
