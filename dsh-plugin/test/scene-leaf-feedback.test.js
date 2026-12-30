import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewStage} from '../src/stage-review.mjs'

const pack=(...texts)=>({scenes:texts.map(prompt=>({image_prompts:{prompt,prompt_en:'Empty room.'}}))})
const issue='第二场中文提示遗漏窗边座位的朝向。'
const patch=(path,value)=>({path,value,basis:'source'})
const fix=(...patches)=>({decision:'repair',issues:[issue],patches})
const pass={decision:'pass',issues:[],patches:[]}
const leaf=i=>['scenes',i,'image_prompts','prompt']
function run(draft,answers,calls,validate){
  return reviewStage({stage:'crew_scene_designer',role_id:'08',selection:{model:'fixture'},draft,verifyLastRepair:true,
    validate,allowPatch:path=>path[0]==='scenes',bridge:{stageReview:true,completeJson:async({prompt})=>{
      calls.push(JSON.parse(prompt))
      return answers[calls.length-1]||pass
    }}})
}

test('场景短路径退回保留原问题和实际下标，合法同批项也不能部分生效',async()=>{
  const calls=[],draft=pack('甲','乙')
  const result=await run(draft,[fix(patch(leaf(0),'不得写入'),patch(['image_prompts','prompt'],'错误路径内容')),
    fix(patch(leaf(1),'乙，朝北')),pass],calls)
  assert.deepEqual(calls[1].draft,draft)
  assert.ok(calls[1].feedback.includes(issue))
  for(const i of [0,1])assert.ok(calls[1].feedback.join().includes(JSON.stringify(leaf(i))))
  assert.ok(!calls[1].feedback.join().includes('错误路径内容'))
  assert.deepEqual(result.draft,pack('甲','乙，朝北'))
  assert.deepEqual(calls[2].draft,result.draft)
  assert.equal(result.report.status,'passed')
  assert.equal(result.report.changes.length,1)
})

test('地标坐标误报可重审原稿，缺项的程序硬错误仍拦截',async()=>{
  const calls=[],draft=pack('座位朝北')
  const proposal=fix(patch(['image_prompts','prompt'],'新增坐标'))
  const result=await run(draft,[proposal,pass],calls)
  assert.match(calls[1].feedback.join(),/layout\.points/)
  assert.deepEqual(result.draft,draft)
  assert.equal(result.report.changes.length,0)
  await assert.rejects(run(draft,[proposal,pass,pass],[],()=>['缺地标']),{code:'STAGE_REVIEW_BLOCKED'})
})

test('拒收路径不能写入不存在的场景或改动受保护字段',async()=>{
  const calls=[],draft=pack('甲')
  const proposals=[fix(patch(['image_prompts','prompt_en'],'x')),
    fix(patch(['scenes',0,'scene_id'],'L002')),fix(patch(leaf(7),'乙，朝北'))]
  await assert.rejects(run(draft,proposals,calls),{code:'STAGE_REVIEW_BLOCKED'})
  for(const c of calls)assert.deepEqual(c.draft,draft)
  assert.ok(calls[1].feedback.join().includes('["scenes",0,"image_prompts","prompt_en"]'))
})

test('其他岗位的越权补丁也保留原异议，不复述被拒的内容或场景路径',async()=>{
  const calls=[]
  const draft={shots:[{shot_id:'CLIP_001',prompt:'start'}]}
  const result=await reviewStage({stage:'automatic_prompt',role_id:'11',allowPatch:path=>path[0]==='shots',selection:{model:'fixture'},draft,verifyLastRepair:true,
    bridge:{stageReview:true,completeJson:async({prompt})=>{
      calls.push(JSON.parse(prompt))
      return calls.length===1?{decision:'repair',issues:['核对原声'],patches:[patch(['prompt'],'错误编号')]}:pass
    }}})
  assert.deepEqual(result.draft,draft)
  assert.ok(calls[1].feedback.includes('核对原声'))
  assert.doesNotMatch(calls[1].feedback.join(),/错误编号|layout\.points/)
})

test('末次复验回传刚应用的相同叶值只补一次独立判断，不自动放行或继续改稿',async()=>{
  const a=fix(patch(leaf(0),'乙'))
  const b=fix(patch(leaf(0),'丙'))
  const invalid=fix(patch(['image_prompts','prompt'],'丙'))
  for(const [last,answer,expected] of [[b,pass,5],[b,b,5],[b,a,5],[a,pass,4],[invalid,pass,4]]){
    const calls=[]
    const job=run(pack('甲'),[a,invalid,b,last,answer],calls)
    if(last===b && answer===pass){
      const out=await job
      assert.equal(out.report.echoRecheck,true)
      assert.equal(out.report.changes.length,2)
      assert.deepEqual(out.draft,pack('丙'))
    }else await assert.rejects(job,{code:'STAGE_REVIEW_BLOCKED'})
    assert.equal(calls.length,expected)
    if(expected===5){
      assert.match(calls[4].feedback.join(),/逐项相同/)
      assert.deepEqual(calls[4].draft,pack('丙'))
      assert.equal(calls[4].remaining,0)
    }
  }
})
