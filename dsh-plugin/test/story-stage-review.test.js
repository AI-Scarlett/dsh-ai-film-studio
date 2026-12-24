import {reviewPass} from './fixtures/review.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {profileFixture} from './story-profiles.test.js'
import {prepareBible,requireBible,marker} from '../src/asset-bible.mjs'
import {writeCompleteStory,writeScreenplay} from '../src/ai.mjs'

const model={provider:'sample',model:'chosen'}
const original='分镜表：林夏提起皮箱。\n人物：林夏暖肤细纹。\n制作建议：镜头缓慢移动。'
const pass={decision:'pass',issues:[],patches:[]}
function sample(){
  const b=profileFixture()
  b.timeline=[{id:'T01',scene:'候车室',date:'1998-06-03',characters:['林夏'],props:['皮箱']}]
  return b
}

test('照片与画外音可使用最小档案，时间轴与视觉锁可读，真人不可缺字段',()=>{
  const b=sample()
  b.characters.push({name:'妈妈',appearance_type:'photo',face:'微笑圆脸',hair:'黑长发',en:{name:'Mama',face:'round smiling face',hair:'long black hair'}},
    {name:'广播员',appearance_type:'voice',voice:'清亮女中音',speech:'缓慢播报',en:{name:'Announcer',voice:'clear alto',speech:'slow delivery'}})
  b.timeline[0].characters.push('妈妈','广播员')
  b.timeline.push({...b.timeline[0],id:'T02',date:'1998-06-04'})
  const plan=requireBible(b)
  assert.match(plan.lines.join('\n'),/妈妈｜仅照片｜微笑圆脸/)
  assert.match(plan.lines.join('\n'),/广播员｜仅画外音｜清亮女中音/)
  assert.doesNotMatch(JSON.stringify(plan.rows),/undefined/)
  delete b.characters[0].gait
  delete b.characters[1].appearance_type
  delete b.characters[2].voice
  const errors=prepareBible(b).errors.join('\n')
  assert.match(errors,/林夏.*gait/)
  assert.match(errors,/妈妈.*height/)
  assert.match(errors,/广播员.*voice/)
})

test('原始混合资料进入同一模型：故事档案补缺、复检、剧本定向修复、重跑约束检查',async()=>{
  const b=sample(),time=marker(requireBible(b).frames[0])
  delete b.characters[0].skin
  const calls=[]
  const bridge={stageReview:true,completeJson:async req=>{
    assert.deepEqual(req.selection,model)
    calls.push(req.label)
    if(req.label.startsWith('故事概要')){
      assert.ok(req.prompt.includes(original))
      assert.match(req.prompt,/按内容而非文档格式分流/)
      return {character_bios:[{name:'林夏',tier:'B',inner:'着急',behavior:'急着出发',evidence:'林夏提起皮箱'}],body:'候车室里，林夏提起皮箱。',ending:'林夏提起皮箱。',asset_bible:b}
    }
    if(req.label.startsWith('生产约束检查'))return {summary:'正常',findings:[]}
    const {source,stage,draft,errors}=JSON.parse(req.prompt)
    assert.equal(source.original,original)
    if(stage==='story' && !draft.asset_bible.characters[0].skin){
      assert.match(errors.join(''),/skin/)
      return {decision:'repair',issues:['回查原文肤质'],patches:[{path:['asset_bible','characters',0,'skin'],value:'暖肤细纹',basis:'source'}]}
    }
    if(stage==='screenplay' && !draft.lines.includes('故事大纲：林夏提箱。')){
      assert.match(errors.join(''),/大纲/)
      return {decision:'repair',issues:['缺少大纲'],patches:[{path:['lines',3],value:'故事大纲：林夏提箱。',basis:'format'}]}
    }
    assert.deepEqual(errors,[])
    return reviewPass(req)
  },complete:async req=>{
    assert.deepEqual(req.selection,model)
    return ['项目信息：归家','故事梗概：林夏候车。','人物设定：林夏。','待补大纲','第一场',time,'【状态锁】时间：上午；地点：候车室；天气：晴；服装：林夏=蓝呢扣衫；手持物：林夏=皮箱','场景描述：车站内。','动作：林夏提起皮箱。','林夏：车到了。'].join('\n')
  }}
  const result=await writeScreenplay(bridge,{model,project_id:'p',readProject:async()=>({brief:original}),synopsis:original,require_asset_bible:true})
  assert.equal(result.synopsis,original)
  assert.equal(result.story_preview.body,'候车室里，林夏提起皮箱。')
  assert.equal(result.story_preview.character_bios[0].behavior,'急着出发')
  assert.equal(result.story_review.status,'passed')
  assert.equal(result.stage_review.status,'passed')
  assert.equal(result.delivery_blocked,false)
  assert.equal(result.asset_bible.characters[0].skin,'暖肤细纹')
  assert.equal(b.characters[0].skin,undefined)
  assert.equal(calls.filter(x=>x.startsWith('生产约束检查')).length,2)
})

test('无需补字段也能拦截无法判断的语义冲突；模拟桥有档案错误不能自称通过',async()=>{
  const b=sample()
  const bridge={stageReview:true,completeJson:async req=>req.label.startsWith('故事概要')?
    {body:'林夏在车站。',ending:'林夏在车站。',asset_bible:b}:{decision:'clarify',issues:['结局冲突'],patches:[]}}
  await assert.rejects(writeCompleteStory(bridge,{model,synopsis:original}),{code:'STAGE_NEEDS_CONFIRMATION'})
  delete b.world.country
  await assert.rejects(writeScreenplay({completeJson:async()=>pass},{model,asset_bible:b,synopsis:original}),{code:'STAGE_REVIEW_BLOCKED'})
})
