import test from 'node:test'
import assert from 'node:assert/strict'
import {runCrewRole} from '../src/crew/runner.mjs'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {ROLES} from '../src/crew/roles.mjs'
import {sourceKey,dependencies,autoDraftReadiness,currentRoles,coverageIssues,decideRole} from '../src/crew/workflow.mjs'
import {crewSnapshot} from '../src/production/run-store.mjs'
import {reviewPass} from './fixtures/review.mjs'

const first={character_id:'C001',name:'阿文'},next={character_id:'C002',name:'小玉'}
const actor={...first,behavior:'阿文扶住花盆。',psychology:{desire:'让花盆站稳'}}
const relation={...first,actual_relation:'独自看护',knowledge_boundary:'只知道花盆快倒了'}
const make=(...characters)=>({characters,relations:[]})
const model={provider:'test',model:'offline'}
const role=ROLES.find(r=>r.id==='03')
function setup(cast=[first]){
  const project={project_id:'fixture',auto_draft:true,characters:cast,shots:[],screenplays:[{version:1,body:'阿文扶住花盆。'}]}
  const state={history:[],outputs:{},trace:[],checkpoints:{},partial:{}}
  const docs={'01':{scene_blocks:[{scene_block_id:'B'}]},'02':{overall_score:90,issues:[]}}
  function seed(r,data){
    state.outputs[r.id]={role_id:r.id,version:1,mode:'draft',status:'DRAFT',auto_draft:true,generation_status:'completed',
      source_key:sourceKey(project,r),dependencies:dependencies(r,state.outputs),data}
  }
  for(const r of ROLES.slice(0,2))seed(r,docs[r.id])
  const calls=[],reviews=[]
  const run=(answers,review=true)=>runCrewRole({project,store:crewSnapshot(state,()=>{}),roleId:'03',model,autoDraft:true,skip_upstream_reason:'fixture',
    bridge:{complete:async req=>{
      const data=answers[calls.length] || answers.at(-1)
      calls.push(req)
      if(data instanceof Error)throw data
      if(typeof data==='string')return data
      return JSON.stringify(data)
    },...(review?{stageReview:true,completeJson:async req=>{reviews.push(req);return typeof review==='function'?review(req):reviewPass(req)}}:{})}})
  return {calls,reviews,run,state,project,seed,ready:()=>autoDraftReadiness(project,state.outputs)}
}

test('03 损坏的 JSON 按原上限返修，坏片段不进提示，完整名单才进独审',async()=>{
  const fx=setup()
  const broken='{"characters":[{"name":"损坏片段不可回送"}'
  const {output}=await fx.run([broken,broken,make(actor)])
  assert.equal(output.generation_status,'completed')
  assert.equal(fx.calls.length,3)
  assert.equal(new Set(fx.calls.map(c=>c.prompt)).size,3)
  assert.equal(fx.calls[0].repair,undefined)
  for(const [i,c] of fx.calls.slice(1).entries()){
    assert.equal(c.repair,true)
    assert.equal(c.retries,i+1)
    assert.ok(c.prompt.includes('格式返修 第'+(i+1)+'次'))
    assert.match(c.prompt,/顶层 characters 和 relations/)
    assert.doesNotMatch(c.prompt,/损坏片段不可回送/)
    assert.equal(c.methodProblem,undefined)
  }
  assert.equal(fx.reviews.length,1)
  assert.deepEqual(JSON.parse(fx.reviews[0].prompt).draft.characters,[actor])
  const history=fx.state.trace.filter(e=>e.kind==='generation')
  assert.deepEqual(history.map(e=>e.status),['invalid_json','invalid_json','returned'])
  assert.equal(new Set(history.map(e=>e.input_hash)).size,3)
})

test('03 名单返修中发生格式错误，仍带原名单要求与姓名校验',async()=>{
  for(const ok of [false,true]){
    const fx=setup([first,next])
    const {output}=await fx.run([make(actor),'[]',make(actor,ok?next:{...next,name:first.name})])
    assert.equal(fx.calls.length,3)
    assert.match(fx.calls[2].prompt,/名单返修.*缺少登记角色 C002/)
    assert.match(fx.calls[2].prompt,/格式返修 第2次/)
    assert.equal(fx.calls[1].methodProblem,fx.calls[2].methodProblem)
    assert.equal(fx.reviews.length,ok?1:0)
    assert.equal(output.generation_status,ok?'completed':'partial')
    if(!ok)assert.equal(output.error_code,'CHARACTER_ROSTER')
  }
})

test('03 格式重试耗尽保留上版，结算不明、请求受限或未返回正文时不按解析错误重发',async()=>{
  for(const [failure,tries] of [
    ['{"characters":[',3],
    [Object.assign(Error('unsettled'),{code:'LLM_BAD_JSON',billing_uncertain:true}),1],
    [Object.assign(Error('stopped'),{code:'LLM_BAD_JSON',recoveryStop:true}),1],
    [Object.assign(Error('no result'),{code:'LLM_BAD_JSON'}),1],
    [Object.assign(Error('limit'),{code:'REQUEST_BUDGET_EXCEEDED'}),1]
  ]){
    const fx=setup()
    fx.seed(role,make(actor))
    const old=structuredClone(fx.state.outputs['03'])
    if(failure.recoveryStop || failure.code==='REQUEST_BUDGET_EXCEEDED')
      await assert.rejects(fx.run([failure]),{code:failure.code})
    else assert.equal((await fx.run([failure])).output.error_code,'LLM_BAD_JSON')
    assert.equal(fx.calls.length,tries)
    assert.equal(fx.reviews.length,0)
    assert.deepEqual(fx.state.outputs['03'],old)
  }
})

test('03 将误填进人物数组的关系行退回重交，只审校重交的唯一人物',async()=>{
  const fx=setup()
  const {output}=await fx.run([make(actor,relation),make(actor)])
  assert.equal(output.generation_status,'completed')
  assert.equal(fx.calls.length,2)
  assert.match(fx.calls[1].prompt,/重复.*C001/)
  assert.match(fx.calls[1].prompt,/relations/)
  assert.equal(fx.reviews.length,1)
  assert.deepEqual(output.data.characters,[actor])
  assert.deepEqual(output.data.relations,[])
  assert.equal(fx.ready().ready.has('03'),true)
})

test('03 旧稿逐项核对项目登记，重复、漏人、越界、串名和仅交关系均不得复用',()=>{
  const fx=setup([first,next])
  for(const bad of [make(),make(actor),make(actor,actor),make(actor,relation,next),
    make(actor,{...next,character_id:'C003'}),make(actor,{...next,name:first.name}),make(relation,next),
    make(actor,{name:next.name}),make(actor,null)]){
    fx.seed(role,bad)
    const result=fx.ready()
    assert.ok(!result.ready.has('03'))
    assert.equal(result.problems['03'][0].code,'CHARACTER_ROSTER')
  }
  fx.seed(role,make(next,actor))
  assert.ok(fx.ready().ready.has('03'))
})

test('03 无语义复审时也拦截反复漏人，失败结果不可覆盖旧版',async()=>{
  const fx=setup([first,next])
  fx.seed(role,make(actor,next))
  const old=structuredClone(fx.state.outputs['03'])
  const {output}=await fx.run([make(actor)],false)
  assert.equal(output.generation_status,'partial')
  assert.equal(output.error_code,'CHARACTER_ROSTER')
  assert.match(output.parse_error,/缺少.*C002/)
  assert.equal(fx.calls.length,3)
  assert.deepEqual(fx.state.outputs['03'],old)
})

test('03 不因同名合并不同登记编号，无人物稿可以空交',async()=>{
  for(const cast of [[],[first,{...next,name:first.name}]]){
    const fx=setup(cast)
    const {output}=await fx.run([make(...cast)])
    assert.equal(output.generation_status,'completed')
    assert.ok(fx.ready().ready.has('03'))
    assert.equal(fx.calls.length,1)
  }
})

test('独立 03 复审不能接受重复人物的逐项“通过”',async()=>{
  const prompts=[]
  await assert.rejects(reviewCrewBatch({role,autoDraft:true,selection:model,batch:[],cast:[first],draft:make(actor,relation),
    bridge:{stageReview:true,completeJson:async req=>{
      prompts.push(JSON.parse(req.prompt));return reviewPass(req)
    }}}),{code:'STAGE_REVIEW_BLOCKED'})
  assert.match(prompts[0].errors.join(),/重复.*C001/)
  assert.equal(prompts[0].review_targets,undefined)
})

test('03 正式交付与旧版审批同样拒绝重复、漏人，未建立编号的剧本可由 03 初次登记',async()=>{
  const fx=setup([first,next])
  fx.seed(role,make(actor,relation))
  for(const out of Object.values(fx.state.outputs)){
    Object.assign(out,{mode:'formal',status:'APPROVED',auto_draft:false,human_decision:{action:'approve'}})
    out.data.production_constraint_audit={status:'passed'}
  }
  const current=()=>currentRoles(fx.project,fx.state.outputs).has('03')
  assert.equal(current(),false)
  await assert.rejects(decideRole(crewSnapshot(fx.state,()=>{}),fx.project,{role_id:'03',action:'approve',version:1}),/重复.*C001/)
  const data=fx.state.outputs['03'].data
  delete data.characters
  assert.equal(current(),false)
  data.characters=[actor]
  assert.equal(current(),false)
  assert.deepEqual(coverageIssues('03',data,[],[]),[])
  data.characters.push(next)
  assert.equal(current(),true)
})

const full={...first,age:null,identity:'花圃管理员',behavior:'扶住花盆。',distinctive_details:'手指先护住将开的花苞。',
  psychology:{desire:'保住花苞',fear:'压坏新枝',arc:'从扶盆到托枝'},
  voice_profile:{voice_id:'V001',timbre:'轻柔',speaking_rate:'缓慢',verbal_habits:'语尾稍停',basis:'根据照料幼苗的动作拟定'}}

test('03 独角戏整条重复时只审一个人，复审提出疑问仍阻断',async()=>{
  const draft=make(full,structuredClone(full)),fx=setup()
  const {output}=await fx.run([draft])
  assert.equal(fx.calls.length,1)
  assert.equal(JSON.parse(fx.reviews[0].prompt).review_targets.length,1)
  assert.deepEqual(output.data.characters,[full])
  const declined=setup()
  await assert.rejects(declined.run([draft],()=>({decision:'clarify',issues:['人物身份冲突须核实'],patches:[]})),
    {code:'STAGE_NEEDS_CONFIRMATION'})
  assert.equal(declined.state.outputs['03'],undefined)
})

test('03 新草稿仅合并一对逐字段相同的完整人物，保留原批次与重审依据',async()=>{
  const fx=setup([first,next])
  const again=Object.fromEntries(Object.entries(structuredClone(full)).reverse())
  const original={...make(full,{...next,behavior:'扶住托盘。'},again),status:'REVIEW',unresolved_issues:[]}
  original.relations=[{source_character:first.character_id,target_character:next.character_id,actual_relation:'同事'}]
  const before=structuredClone(original)
  const {output}=await fx.run([original])
  assert.equal(output.generation_status,'completed')
  assert.equal(output.stage_reviewed,true)
  assert.equal(fx.calls.length,1)
  assert.equal(fx.reviews.length,1)
  const review=JSON.parse(fx.reviews[0].prompt)
  assert.deepEqual(review.draft.characters,original.characters.slice(0,2))
  assert.equal(review.review_targets.length,2)
  assert.deepEqual(output.data.characters,original.characters.slice(0,2))
  assert.deepEqual(output.data.relations,original.relations)
  assert.deepEqual(original,before)
  assert.deepEqual(JSON.parse(output.raw_batches[0].raw),before)
  assert.deepEqual(output.raw_batches[0].profile_duplicate,{character_id:'C001',kept_index:0,removed_index:2})
  assert.equal(fx.state.trace.filter(e=>e.kind==='character_profile_duplicate').length,1)
})

test('03 不吞关系、嵌套差异、空编号、残缺档案、受保护内容或三重重复',async()=>{
  const pair=patch=>{const a={...full,...patch};return make(a,structuredClone(a))}
  for(const draft of [
    make(full,{...full,psychology:{...full.psychology,arc:'扶稳花盆才转身'}}),
    make(full,{...full,voice_profile:{...full.voice_profile,timbre:'低沉'}}),
    make(full,{...full,age:70}),make(full,{...full,behavior:full.behavior+' '}),
    make(full,relation),make(relation,relation),make(actor,actor),make(full,full,full),
    pair({character_id:' '}),pair({name:''}),pair({voice_profile:{voice_id:'V001'}}),
    pair({actual_relation:'同事'}),pair({locked:true}),{...pair({}),human_decision:{action:'approve'}}
  ]){
    const fx=setup()
    const {output}=await fx.run([draft,make(full)])
    assert.equal(fx.calls.length,2)
    assert.equal(fx.reviews.length,1)
    assert.equal(output.raw_batches[0].error,'CHARACTER_ROSTER')
    assert.ok(!fx.state.trace.some(e=>e.kind==='character_profile_duplicate'))
  }
})

test('03 旧稿、未独立复审和角色未交齐时，即使完全相同也不得直接合并',async()=>{
  const duplicate=make(full,structuredClone(full))
  const fx=setup()
  fx.seed(role,duplicate)
  const saved=structuredClone(fx.state.outputs['03'])
  assert.ok(!fx.ready().ready.has('03'))
  assert.deepEqual(fx.state.outputs['03'],saved)
  const {output}=await fx.run([duplicate],false)
  assert.equal(output.generation_status,'partial')
  assert.deepEqual(fx.state.outputs['03'],saved)
  const missing=setup([first,next])
  const result=await missing.run([duplicate])
  assert.equal(result.output.generation_status,'partial')
  assert.equal(missing.reviews.length,0)
  assert.equal(missing.state.outputs['03'],undefined)
})

test('03 多闭合人物或关系时按最新错误给结构提示，原片段不回传',async()=>{
 const fx=setup()
 const character='{"characters":[{"psychology":{"arc":"保密甲"}},"voice_profile":{"basis":"保密乙"}}],"relations":[]}'
 const relation='{"characters":[],"relations":[{"change_trigger":"保密丙"}}, {"relation_id":"R02"}}]}'
 const {output}=await fx.run([character,relation,make(actor)])
 assert.equal(output.generation_status,'completed')
 assert.equal(fx.calls.length,3)
 assert.equal(fx.reviews.length,1)
 assert.match(fx.calls[1].prompt,/疑似提前闭合人物对象.*psychology.*voice_profile.*同级/u)
 assert.doesNotMatch(fx.calls[1].prompt,/疑似多闭合关系对象/u)
 assert.match(fx.calls[2].prompt,/疑似多闭合关系对象.*change_trigger/u)
 assert.doesNotMatch(fx.calls[2].prompt,/疑似提前闭合人物对象/u)
 for(const c of fx.calls){
   assert.doesNotMatch(c.prompt,/保密[甲乙丙]/u)
   assert.equal(c.methodProblem,undefined)
 }
 assert.deepEqual(fx.state.trace.filter(e=>e.kind==='generation').map(e=>e.status),['invalid_json','invalid_json','returned'])
})
test('03 文本中的括号与字段示例不触发结构猜测，仍保留原格式返修',async()=>{
 const fx=setup()
 const value='}},"voice_profile":{} }},{"relation_id":"不能回传"}'
 await fx.run(['{"characters":[{"name":'+JSON.stringify(value)+'}',make(actor)])
 assert.match(fx.calls[1].prompt,/格式返修/u)
 assert.doesNotMatch(fx.calls[1].prompt,/不能回传|疑似提前闭合人物对象|疑似多闭合关系对象/u)
})
test('03 多人名单在首次生成就核对人物和关系的两种闭合方式',async()=>{
 const third={character_id:'C003',name:'小方'}
 for(const cast of [[first],[first,next,third]]){
   const fx=setup(cast)
   await fx.run([make(...cast.map(c=>({...actor,...c})))])
   assert.equal(fx.calls.length,1)
   assert.equal(fx.calls[0].prompt.includes('人物行有嵌套，关系行是单层对象'),cast.length>=3)
 }
})
