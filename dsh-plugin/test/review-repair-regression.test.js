import test from 'node:test'
import assert from 'node:assert/strict'
import {addRepair,freshRepairs,literaryFixes,repairTargets,sceneNotes} from '../src/crew/first-pass.mjs'
import {createRunStore,runAutomatic} from '../src/production/automatic.mjs'
import {compareDrafts} from '../src/production/quality-compare.mjs'
import {contentHash} from '../src/production-spec.mjs'

test('the current scene, not an older raw draft or a different scene, is the literary evidence',()=>{
  const script={scene_blocks:['听到第三句追问后','听到追问后'].map((content,i)=>({scene_block_id:`S00${i+1}`,action_and_dialogue:[{type:'action',content}]}))}
  const issue={severity:'B',location:'S002，动作',original_content:'“听到第三句追问后”',evidence:'听到追问后',suggestion:'复核动作'}
  assert.equal(literaryFixes({issues:[issue]},'听到第三句追问后',script).length,0)
  assert.equal(literaryFixes({issues:[{...issue,original_content:'“听到追问后”'}]},'',script).length,1)
})

test('source shot IDs bind silent and split shots; fallback never spreads across an act',()=>{
  const block=(content,source_shot_id,line)=>({source_shot_id,action_and_dialogue:[{type:'action',content},{type:'dialogue',line}]})
  const shots=['重复','重复','','独有','未提及'].map((dialogue,i)=>({shot_id:`x${i}`,source_shot_id:i<2?'S1':`S${i}`,act:1,dialogue}))
  const scene_blocks=[block('开门','S1'),block('坐下','S2'),block('冲突',null,'重复'),block('转身',null,'独有'),block('过期','S9','未提及')]
  assert.deepEqual(sceneNotes({scene_blocks},shots),{x0:'开门',x1:'开门',x2:'坐下',x3:'转身'})
})

test('only verified rejection reaches the responsible role; stale or scoped-out evidence returns to review',()=>{
  const fingerprint='a'.repeat(64),prompt='必须核对的前后镜头动作'
  const preview={clips:[{id:'p'},{id:'c',fingerprint,prompt,reviewState:'rework',sourceKind:'crew'}]}
  const issue={responsible_agent:'05',severity:'B',suggestion:'核对焦点'}
  const row={shot_id:'c',context_compared:['p','c'],prompt_quote:fingerprint,verdict:'REVISION_REQUIRED',issues:[issue],rework_tasks:[issue]}
  const check=patch=>repairTargets({reviews:[{...row,...patch}]},preview).tasks
  assert.equal(check({}).get('05').get('c'),'核对焦点')
  assert.equal(check({prompt_quote:prompt}).get('05').get('c'),'核对焦点')
  for(const patch of [{context_compared:['c']},{prompt_fingerprint:'b'.repeat(64)},{compiled_prompt:'旧稿'},{prompt_quote:'短语'}])assert.deepEqual([...check(patch).keys()],['12'])
})

test('per-role repair limit survives reordering, version changes and unrelated newly exposed tickets',()=>{
  const tasks=new Map()
  for(const reason of ['甲','乙','甲'])addRepair(tasks,'04','A',reason)
  addRepair(tasks,'04','B','04-v3：局部问题')
  addRepair(tasks,'08','C','新暴露问题')
  const old=[{targets:{'04':[['B','04-v1：局部问题'],['A','甲；乙']]}}]
  const {fresh,skipped}=freshRepairs(tasks,old)
  assert.deepEqual([...fresh.keys()],['08']);assert.equal(skipped.length,2)
  addRepair(tasks,'04','D','第三张票')
  assert.equal(freshRepairs(tasks,[...old,...old]).fresh.has('04'),false)
})

test('quality comparison protects full fingerprints in quote, never contrary explicit evidence',()=>{
  const prompt='足够长的本镜正文',fingerprint=contentHash(prompt)
  const review={shot_id:'c',context_compared:['c'],prompt_quote:fingerprint,verdict:'APPROVED'}
  const before={source:{},clips:[{id:'c',prompt,fingerprint,review,sourceKind:'crew',reviewState:'model_reviewed',draftState:'draft'}]}
  for(const patch of [{prompt_fingerprint:'x'},{prompt_fingerprint:fingerprint,prompt_hash:'x'},{final_prompt:prompt,compiled_prompt:'旧稿'}]){
    const after=structuredClone(before);Object.assign(after.clips[0].review,patch)
    const result=compareDrafts(before,after)
    assert.equal(result.rows[0].before.evidence,'fingerprint');assert.equal(result.rows[0].after.evidence,'stale')
    assert.equal(result.recommendPrevious,true)
  }
})

test('00 exposes timing failures before a paid call and does not silently reuse obsolete repair requests',async()=>{
  const store=createRunStore(':memory:'),runId='review-timing-test-001'
  const text='镜头 01\n时间：时长 1s｜开始 00:00.000｜结束 00:01.000\n画面描述：小夏抬头。\n角色：小夏\n台词对白：小夏：“明天下午我们一起去书店吧。”'
  try{
    const result=await runAutomatic({runId,text,options:{mode:'timed'},selection:{provider:'fixture',model:'offline'}},{store})
    assert.equal(result.status,'blocked');assert.equal(result.timing.blocked,true);assert.equal(result.usage.requests,0)
    assert.equal(result.progress[0].status,'blocked')
    const old=store.read(runId);assert.ok(old.preflight.timingIssues.some(i=>i.code==='speech_window'))
    old.pendingRepair={'01':[['*','过期意见']]};old.baseline={clips:[{}],markdown:'旧稿'}
    const lease=store.claim(runId);try{lease.save(old)}finally{lease.release()}
    await runAutomatic({runId,action:'resume'},{store});const state=store.read(runId)
    assert.equal(state.pendingRepair,undefined);assert.deepEqual(state.legacyTiming.pendingRepair,old.pendingRepair)
  }finally{store.close()}
})

test('终审按当前镜正文复算引用，不采信旧指纹、重复拼接、串镜或矛盾别名',async()=>{
 const {citationReadback}=await import('../src/crew/review-evidence.mjs')
 const text='晚风把她手里的信纸吹起了一角。',hash=contentHash(text)
 const s={shot_id:'S',compiled_prompt:text,prompt_fingerprint:hash}
 const read=(q,values={},row=s)=>citationReadback([s],[{shot_id:'S',prompt_quote:q,...values}],[row])
 assert.match(read(hash),/完整指纹","一致/)
 assert.match(read(text.slice(0,10)),/正文引文或待核值","一致/)
 for(const value of [read(hash+hash),read('错误'),read(hash,{prompt_hash:'a'.repeat(64)}),read(hash,{}, {...s,compiled_prompt:text+'另一稿'})])
  assert.match(value,/","不一致"/)
 assert.equal(read(hash,{}, {...s,shot_id:'X'}),'')
})
