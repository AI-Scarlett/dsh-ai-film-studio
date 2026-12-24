import test from 'node:test'
import assert from 'node:assert/strict'
import {decomposeScreenplay} from '../src/ai.mjs'
import {generateStoryboard,redrawStoryboardShot} from '../src/storyboard-routes.mjs'
import {loadRules} from '../src/storyboard/engine.mjs'
import {rewriteStoryboardPrompts} from '../src/storyboard/prompt-rewrite.mjs'
import {validShotIR} from './fixtures/shot-ir.mjs'

const rules=loadRules(), model={provider:'mock',model:'review'}
const vendor='veo31@gateway'
const meta={vendors:[vendor],modalities:['t2v'],audio_mode:'silent_for_dubbing'}
const pass={decision:'pass',issues:[],patches:[]}
const repair=(path,value)=>({decision:'repair',issues:['上游约束未满足'],patches:[{path,basis:'source',value}]})
const store={lockedAssetLists:()=>({characters:[],scenes:[],props:[]}),enabledLearned:()=>[],saveProject:async input=>input}
const script='第一场 办公室 日 内\n林抬手指向门。'
const bridgeFor=completeJson=>({current:()=>model,stageReview:true,completeJson})

test('breakdown: repair before binding and retaining the source; block dialogue changes',async()=>{
  const draft=validShotIR({action:'',script_anchor:'林抬手指向门。'})
  const run=review=>decomposeScreenplay(bridgeFor(async ({label,prompt})=>{
    if(label.startsWith('智能复核')) return review(JSON.parse(prompt))
    if(label.startsWith('生产约束检查')) return {summary:'已查',findings:[]}
    return {shots:[draft]}
  }),{model,body:script,external_draft:true,modalities:['t2v'],vendors:[vendor]})
  const doc=await run(({draft,source,errors})=>{
    assert.match(source.chunk,/林抬手/)
    if(draft.shots[0].action) return pass
    assert.match(errors.join(' '),/action/)
    return repair(['shots',0,'action'],'林抬手指向门。')
  })
  assert.equal(doc.shots[0].action,'林抬手指向门。')
  assert.equal(doc.stage_reviews[0].attempts,2)
  assert.equal(doc.screenplay.body,script)
  await assert.rejects(run(()=>repair(['shots',0,'dialogue'],'伪造台词')),{code:'STAGE_REVIEW_BLOCKED'})
})

test('known prop missing English is repaired before destructive normalization, locked prompt untouched',async()=>{
  const locked={name:'钟',id:'prop_70',prompt:'锁定的钟',prompt_quality:{valid:true}}
  const bridge=bridgeFor(async ({label,prompt,selection})=>{
    assert.deepEqual(selection,model)
    if(label==='视觉资产') return {props:[{name:'钟',prompt:'替换'},{name:'铜铃',prompt:'单件手持铜铃，直径5厘米',background_mode:'white'}]}
    const {draft,errors}=JSON.parse(prompt)
    assert.deepEqual(draft.props.map(row=>row.name),['铜铃'])
    return errors.length?repair(['props',0,'prompt_en'],'A single brass bell 5 cm across on white.'):pass
  })
  const result=await generateStoryboard({bridge,store:{...store,lockedAssetLists:()=>({...store.lockedAssetLists(),props:[locked]})},rules,
    script:'她指向钟，举起铜铃。',knownAssets:{props:[{name:'铜铃'}]},meta:{assets_only:true}})
  assert.equal(result.assets.props[0].prompt,'锁定的钟')
  assert.match(result.assets.props[1].prompt_en,/brass bell/)
  assert.equal(result.stage_reviews[0].attempts,2)
  assert.equal(result.asset_quality_failures.length,0)
})

test('planned and free generation: recompile reviewed repairs with separate model routes',async()=>{
  for (const planShots of [[],[{shot_id:'S1',duration_sec:4,action:'Lin raises her right hand and points toward the closed door',camera:'fixed medium shot',dialogue:''}]]) {
    const bridge=bridgeFor(async ({label,prompt,selection})=>{
      if(label==='视觉资产') return {props:[{name:'铜铃',prompt:'单件手持铜铃，直径5厘米',prompt_en:'A single brass bell.',background_mode:'white'}]}
      if(!label.startsWith('智能复核')) return {shots:[validShotIR({lighting:''})]}
      const {stage,draft,source,errors}=JSON.parse(prompt)
      if(stage==='assets') {assert.equal(selection.model,'assets');return pass}
      assert.equal(selection.model,'shots')
      if(!draft.shots[0].lighting) {
        assert.ok(errors.length)
        return repair(['shots',0,'lighting'],'soft white overhead light')
      }
      assert.match(source.outputs[0].prompts.t2v[vendor],/overhead light/)
      return pass
    })
    const result=await generateStoryboard({bridge,store,rules,script,meta,planShots,selectionAssets:'mock/assets',selectionShots:'mock/shots'})
    assert.equal(result.shots[0].generation_status,'draft')
    assert.equal(result.stage_reviews[1].attempts,2)
    assert.equal(result.shots[0].duration_sec,4)
  }
})

test('redraw: cannot change source, refs or vendor metadata',async()=>{
  for (const key of ['duration_sec','refs','dialogue','prompts','script_anchor','ai_mode']) {
    const bridge=bridgeFor(async ({label})=>label==='局部重绘'?{shot:validShotIR()}:repair(['shots',0,key],'tampered'))
    await assert.rejects(redrawStoryboardShot({bridge,rules,meta,selection:model,shot:validShotIR(),instruction:'保持机位'}),{code:'STAGE_REVIEW_BLOCKED'})
  }
})

test('rewrite: fix only failed text and require a separate fidelity review',async()=>{
  const shot=validShotIR({tone_style:'cool natural light',dialogue:'Lin：别走！',dialogue_speaker:'Lin',voice_profile:{timbre:'soft',speaking_rate:'slow'}})
  const candidate='A fixed medium shot, static at eye level beside the desk, 1.5m high, toward Lin. Lens: 50mm at f/4, moderate depth of field, focus on Lin\'s eyes. Lin stands beside a desk, door visible in the background. Keep her face in frame. In soft white overhead light at 5000K, medium contrast, soft light, faint shadow on the right, Lin raises her right hand from hip to chest and points toward the closed door, index finger extended. Her lips move in sync as she speaks in a soft voice at a slow pace in Mandarin: "别走！". Tone & Style: cool natural light.'
  for (const passed of [true,false]) {
    const project={id:'demo',shots:[shot],assets:{},meta:{aspect_ratio:'16:9'}}
    const bridge=bridgeFor(async ({label,prompt})=>{
      if(label.startsWith('提示词润色')) return {rewrites:[{shot_id:'S1',prompt:'bad text'}]}
      if(label.startsWith('提示词守恒复审')) return {reviews:[{visual_check:'从手指看清朝向',audio_check:'对白与后配安排明确',combined_check:'手指停在门的方向',shot_id:'S1',passed,issues:[]}]}
      return JSON.parse(prompt).draft.prompt===candidate?pass:repair(['prompt'],candidate)
    })
    const result=await rewriteStoryboardPrompts({bridge,selection:model,store:{...store,getProject:()=>project},projectId:'demo',vendor,modality:'t2v'})
    assert.equal(result.succeeded,Number(passed),JSON.stringify(result.results[0].errors))
    assert.equal(result.results[0].prompt,passed?candidate:'')
  }
})

test('breakdown requires photography before prompts and can repair a completely absent movement object',async()=>{
  const draft=validShotIR({script_anchor:'林抬手指向门。'})
  delete draft.depth_of_field;delete draft.camera_motion
  const doc=await decomposeScreenplay(bridgeFor(async ({label,prompt})=>{
    if(label.startsWith('生产约束检查'))return {summary:'已查',findings:[]}
    if(!label.startsWith('智能复核'))return {shots:[draft]}
    const {errors}=JSON.parse(prompt)
    if(!errors.length)return pass
    assert.match(errors.join(' '),/depth_of_field/);assert.match(errors.join(' '),/camera_motion.primary/)
    return {decision:'repair',issues:errors,patches:[
      ...repair(['shots',0,'depth_of_field'],'desk and face in focus').patches,
      ...repair(['shots',0,'camera_motion','primary'],'static').patches,
      ...repair(['shots',0,'camera_motion','relation'],'simultaneous').patches,
    ]}
  }),{model,body:script,external_draft:true,modalities:['t2v'],vendors:[vendor]})
  assert.equal(doc.stage_reviews[0].attempts,2)
  assert.equal(doc.shots[0].depth_of_field,'desk and face in focus')
  assert.equal(doc.shots[0].camera_motion.primary,'static')
  assert.equal(doc.shots[0].focus_target,draft.focus_target)
})
