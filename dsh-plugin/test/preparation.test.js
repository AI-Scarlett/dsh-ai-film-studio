import {reviewPass} from './fixtures/review.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {prepareMaterials} from '../src/preparation.mjs'
import {profileFixture} from './story-profiles.test.js'
import {generateStoryboard} from '../src/storyboard-routes.mjs'
import {loadRules} from '../src/storyboard/engine.mjs'
import {runMatrix} from '../../scripts/vendor-prompt-benchmark.mjs'
const rules=loadRules()
const vendor='kling45-preview@kling'
const meta={vendors:[vendor],modalities:['t2v'],aspect_ratio:'16:9',duration_budget:'auto'}
const current=()=>({provider:'test',model:'writer'})
const assets={characters:[{id:'C1',name:'岑岚',prompt:'青年女守塔人短黑发，棕眼蓝外套。',prompt_en:'young keeper, short black hair, brown eyes, blue wool coat',anchors:['短发','蓝外套','棕眼'],background_mode:'gray',views:['front']}],scenes:[{id:'SCENE_01',name:'灯塔值班室',prompt:'无人空镜，左侧木窗透出晨光',prompt_en:'empty room, daylight through the window',background_mode:'empty'}],props:[{id:'PROP_01',name:'铜铃',prompt:'单件掌心大小的铜铃',prompt_en:'a palm-sized brass bell',background_mode:'gray'}]}
const sample=runMatrix().find(x=>x.profile.id===vendor && x.mode==='t2v' && x.index===0)
const run=(bridge,stage,input,options=meta)=>prepareMaterials({bridge,rules,generateStoryboard,request:{stage,input,meta:options,polish:false}})

test('independent pipeline: one stage output feeds the next without a saved project or media service',()=>runFixture(false))
test('two-shot independent draft: read first, preserve prose and reuse confirmed profiles',()=>runFixture(true))

async function runFixture(quick){
  const requests=[]
  const story={title:'归船',character_bios:[{name:'岑岚',tier:'A',portrait:'短发',background:'守灯塔',inner:'担心船不归',relationships:'牵挂船员',choice:'守候归船',behavior:'以铜铃报平安',evidence:'她举起铃铛'}],body:'守塔人岑岚每天守着铜铃。雾散了，她在海面上看到了熟悉的白帆。她举起铃铛。船回来了。',ending:'船回来了。'}
  const script='项目信息：归船\n故事梗概：岑岚守灯塔。\n人物设定：岑岚，守塔人。\n故事大纲：岑岚见归船。\n第一场\n【状态锁】时间：早上；地点：灯塔值班室；天气：晴；服装：岑岚=蓝外套；手持物：岑岚=铜铃\n场景描述：灯塔值班室。\n动作：岑岚举起铜铃。\n岑岚：船回来了。'
  if(quick)story.body='清晨她以为渔船再也回不来了。'+story.body
  story.asset_bible=profileFixture()
  const {characters,scenes,props}=story.asset_bible
  Object.assign(characters[0],{name:'岑岚',height:'168cm',costume:'蓝外套'})
  Object.assign(characters[0].en,{name:'Cen Lan',costume:'blue coat'})
  Object.assign(scenes[0],{name:'灯塔值班室',size:'6×4×3m'})
  scenes[0].en.name='Lighthouse room'
  Object.assign(props[0],{name:'铜铃',size:'8×5cm',material:'黄铜',shape:'圆口',position:'岑岚右手'})
  Object.assign(props[0].en,{name:'Bell',material:'brass',shape:'round rim',position:'Cen Lan right hand'})
  story.asset_bible.timeline=[{id:'T01',date:'1998-05-01',scene:'灯塔值班室',characters:['岑岚'],props:['铜铃'],changes:[]}]
  const bridge={current,stageReview:true,complete:async({prompt})=>{assert.ok(prompt.includes(story.body));assert.match(prompt,/以铜铃报平安/);assert.match(prompt,/168cm/);return script.replace('第一场','第一场\n【时间点】T01｜1998-05-01｜春季｜灯塔值班室')},completeJson:async({label,prompt})=>{
    if(label.startsWith('智能复核'))return reviewPass({prompt})
    if(label.startsWith('故事首稿')) return {...story,asset_bible:undefined,events:['举起铜铃','船回来了']}
    if(label.startsWith('故事档案')) return {asset_bible:story.asset_bible}
    if(label.startsWith('故事概要')) return story
    if(label.startsWith('生产约束检查')) return {summary:'ok',findings:[]}
    if(label.includes('资产')) return assets
    const answer={...assets,scenes:[{...assets.scenes[0],opening_anchor:{time:'早上',location:'灯塔值班室',core_state:'晴'}}],items:assets.props,dialogues:[{speaker:'岑岚',text:'船回来了。'}],shots:[{...sample.shot,event_id:'',event_ids:[],audience_focus:'人物目光',info_change:'交代视线落点',edit_cue:'视线停住后切',sound_design:'静默等待回应',narrative_purpose:'迎接归船',dialogue:'船回来了。',dialogue_speaker:'岑岚',index:1,character_ids:['C1'],scene_id:'SCENE_01',prop_ids:['PROP_01'],script_anchor:'岑岚举起铜铃。'}]}
    if(quick){
      const last=answer.shots[0]
      last.index=2;last.script_anchor='船回来了。'
      answer.shots.unshift({...last,shot_id:'BEFORE',index:1,dialogue:'',dialogue_speaker:'',action:'岑岚举起铜铃。',script_anchor:'岑岚举起铜铃。',end_state:last.start_state})
    }
    return answer
  }}
  for(const method of ['completeJson','complete']){
    const original=bridge[method]
    bridge[method]=async req=>{requests.push(req.label);return original(req)}
  }
  let data='守塔人终于看到了归船。'
  for(const stage of ['story','screenplay','breakdown','plan','assets','prompts']) {
    if(stage==='screenplay') {
      await assert.rejects(run(bridge,stage,data),/确认故事资产/)
      data.bible_confirmed=true
    }
    if(quick && stage==='story'){
      const first=await prepareMaterials({bridge,request:{stage,input:data,meta,readableStory:true}})
      assert.equal(first.body,story.body)
      assert.equal(first.asset_bible,undefined)
      assert.equal(requests.length,2)
      data=await prepareMaterials({bridge,request:{stage,input:first,meta,preserve_story:true}})
      assert.equal(data.body,first.body)
      assert.equal(data.bio_version,first.bio_version)
    }else data=await run(bridge,stage,typeof data==='string'?data:JSON.stringify(data))
    if(stage==='assets') {assert.equal(data.assets.props[0].id,'PROP_01');assert.equal(data.asset_source,'confirmed_bible')}
    assert.ok(data.markdown,stage)
    assert.equal(data.status,'draft',JSON.stringify({stage,issues:data.issues,failures:data.coverage_failures,audit:data.constraint_audit?.status,coverage:data.coverage}))
    assert.equal(data.may_proceed,true)
    assert.notEqual(data.status,'approved')
    if(stage==='breakdown') {assert.equal(data.external_draft,true);assert.equal(data.shots[0].visual_specs.length,4)}
  }
  const pack=data.variants[0].structured
  assert.equal(pack.compile_summary.passed,quick?2:1,JSON.stringify(data.issues))
  assert.ok(requests.length<=12,JSON.stringify(requests))
  assert.equal(requests.some(x=>x.includes('资产')),false)
  assert.equal(pack.video_prompt_groups[0].segments[0].vendor_id,vendor)
  for(const term of ['168cm','6×4×3m','8×5cm','1998-05-01','春季','国籍：法国','族裔：华裔']) assert.ok(pack.video_prompt_groups[0].segments[0].compiled_prompt.includes(term),term)
  assert.ok(pack.preproduction.audio.dialogues.length)
  assert.match(data.markdown,/船回来了。/)
  assert.match(data.markdown,/声音生产提示词/)
}

test('independent variants start from original shots, not retimed prior outputs',async()=>{
  const original={shots:[{...sample.shot,duration_sec:40}],assets}
  const planned=await run({current},'plan',original,{...meta,vendors:[vendor,'veo31@gateway','seedance25@vercel-gateway']})
  assert.deepEqual(planned.variants.map(v=>v.clips.length),[1,5,2])
  assert.equal((await run({current},'plan',planned)).shots.length,1)
  for(const v of planned.variants) assert.equal(v.shots.map(x=>x.dialogue).join(''),sample.shot.dialogue)
  assert.equal(original.shots[0].duration_sec,40)
})

test('empty and incomplete responses do not look like complete production runs',async()=>{
  const bridge={current,completeJson:async()=>({shots:[],characters:[],props:[],scenes:[]})}
  const store={saveProject:async p=>p,enabledLearned:()=>[],lockedAssetLists:()=>({characters:[],props:[],scenes:[]})}
  const result=await generateStoryboard({bridge,rules,store,meta,script:'岑岚举起铜铃',knownAssets:{characters:[{name:'岑岚'}],props:[{name:'铜铃'}]}})
  assert.equal(result.generation_status,'failed')
  assert.equal(result.project.meta.partial,true)
  assert.equal(result.project.meta.asset_quality_failures.length,2)
})
