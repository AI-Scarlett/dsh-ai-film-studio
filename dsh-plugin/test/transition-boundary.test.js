import test from 'node:test'
import assert from 'node:assert/strict'
import {resolveTransitions} from '../src/story-transitions.mjs'

const first='她把包挎在肩上。',second='她跑进屋，把包扔在桌上。'
async function run(fn,between='',current=second){
 const bible={world_and_assets:{characters:[{character_id:'C1',name:'小李'}],core_props:[{prop_id:'P1',name:'包'}]},
  visual_events:[{event_id:'V1',source_quote:first,description:'旧描述',preconditions:{C1:'手中',P1:'手中'},end_state:{C1:'挎包',P1:'肩上'}},
   {event_id:'V2',source_quote:current,description:'进屋扔包',preconditions:{C1:'肩上挎包',P1:'挂在肩上'},end_state:{C1:'屋里',P1:'桌上'}}]}
 const errors=['C1','P1'].map(key=>({transition:{key,from:0,to:1},message:'核实'}))
 const calls=[]
 const bridge={completeJson:async r=>{
  const p=JSON.parse(r.prompt)
  calls.push(p)
  return {rows:(p.changes||p.proposed).map(row=>({id:row.id,quote:first,reason:'同一肩上挎包状态',
    ...(p.changes?{kind:'equivalent'}:{status:'PASS'}),...fn(row,p,r)}))}
 }}
 const receipts=await resolveTransitions({bridge,bible,errors,request:{},prose:{body:first+'\n'+between+current},round:1,repairLimit:2,report(){}})
 return {calls,receipts,errors}
}
test('连续人物动作和同时变化的道具只展示相邻两端，原始回执仍保留完整记录',async()=>{
 const {receipts,calls}=await run((r,p,req)=>{
  assert.deepEqual(Object.keys(r.previous).sort(),['after','event','quote'])
  assert.deepEqual(Object.keys(r.current).sort(),['before','event','quote'])
  assert.match(req.system,/本次动作尚未发生/u)
 })
 assert.equal(calls.length,2)
 assert.equal(receipts.length,2)
 assert.equal(receipts[1].current.after,'桌上')
})
test('不能只引本次扔包证明此前画外交接，两次没有补齐则阻断对应项',async()=>{
 const {receipts,errors,calls}=await run(r=>r.id==='T2'?{kind:'offscreen',quote:second}:{})
 assert.deepEqual(receipts.map(r=>r.id),['T1'])
 assert.equal(errors.length,1)
 assert.match(calls[1].corrections[0].problem,/offscreen/u)
 assert.deepEqual(calls[1].changes.map(r=>r.id),['T2'])
})
test('中间确有逐字动作的原文仍可核对完整时序',async()=>{
 const {receipts}=await run(r=>{assert.ok(r.current.after)},'中途她把包交给同伴又取回。')
 assert.equal(receipts.length,2)
})
test('独审也须提交先于动作的证据，不允许只凭本场结果放行',async()=>{
 const {calls,receipts,errors}=await run((r,p)=>r.id!=='T2'?{}:p.changes?{kind:'offscreen'}:{quote:second})
 assert.deepEqual(receipts.map(r=>r.id),['T1'])
 assert.equal(errors.length,1)
 assert.deepEqual(calls.at(-1).corrections.map(r=>r.id),['T2'])
})
test('不同编号的事实不能彼此替代，补交明确冲突时仍保留拒绝',async()=>{
 const {receipts,errors}=await run((r,p)=>r.id!=='T2'?{}:
  p.corrections?{kind:'conflict',quote:first,reason:'持有者的身份缺少依据'}:{kind:'offscreen',quote:second})
 assert.deepEqual(receipts.map(r=>r.id),['T1'])
 assert.equal(errors[0].evidence.reason,'持有者的身份缺少依据')
})

test('“已经合拢”只说明当前结果，不是先前发生画外交接的依据',async()=>{
 const later='它竟成了赘疣，口眼已经合拢，像只伏着的老鼠。'
 const {receipts,errors,calls}=await run(r=>r.id==='T1'?{kind:'offscreen',quote:later}:{},'',later)
 assert.equal(errors.length,1)
 assert.deepEqual(receipts.map(r=>r.id),['T2'])
 assert.deepEqual(calls[1].changes.map(r=>r.id),['T1'])
})
test('本次引文明确写出此前交接，仍交独审判断',async()=>{
 const later='她进门时，包此前已交给同伴。'
 const {calls,receipts}=await run(r=>r.id==='T2'?{kind:'offscreen',quote:later}:{},'',later)
 assert.equal(calls.length,2)
 assert.equal(receipts.length,2)
})

async function gap(bridgeFn,before='转身后的具体位置未载',middle=''){
 const bible={world_and_assets:{characters:[{character_id:'C1',name:'小李'}],core_props:[]},visual_events:[
  {event_id:'V1',source_quote:'小李转过身。',preconditions:{},end_state:{C1:'原文未交代转身后的位置'}},
  {event_id:'V2',source_quote:'她沿路走远。',end_state:{},preconditions:{C1:before}}]}
 const errors=[{transition:{key:'C1',from:0,to:1},message:'核实'}]
 const calls=[]
 const bridge={completeJson:async r=>{
  const p=JSON.parse(r.prompt)
  calls.push(r)
  const row=bridgeFn(p)
  return {rows:[{id:'T1',quote:'小李转过身。',reason:'核实起点有无明确记载',...row}]}
 }}
 const receipts=await resolveTransitions({bridge,bible,errors,request:{},prose:{body:'小李转过身。'+middle+'她沿路走远。'},round:1,repairLimit:2,report(){}})
 return {calls,errors,receipts}
}
test('相邻人物两端都标明未知时，两岗均须区分缺失记载与无据断言',async()=>{
 const {calls,receipts}=await gap(p=>p.changes?{kind:'equivalent'}:{status:'PASS'})
 assert.equal(calls.length,2)
 assert.equal(receipts.length,1)
 for(const r of calls)assert.match(r.system,/两端均明确未载.*不要求补出/u)
})
test('同样存在缺口但有无据断言，保留独审的否决',async()=>{
 const {calls,errors,receipts}=await gap(p=>p.changes?{kind:'equivalent'}:{status:'FAIL',reason:'位置未载却写明在桥头'} ,'确切位置未载，人在桥头')
 assert.equal(receipts.length,0)
 assert.equal(errors[0].evidence.reason,'位置未载却写明在桥头')
 assert.match(calls[1].system,/必要交接缺证.*conflict/u)
})
test('已写明具体起点或有中间动作时不套用相邻两端均未知的规则',async()=>{
 for(const args of [['站在桥头'],[undefined,'她穿过村口。']]){
  const {calls,errors}=await gap(()=>({kind:'conflict'}),...args)
  assert.equal(errors.length,1)
  assert.equal(calls.length,1)
  assert.doesNotMatch(calls[0].system,/两端均明确未载/u)
 }
})

test('紧邻动作只漏一个换行时，两岗回执均保存正文逐字原句，原回复不改写',async()=>{
 const reply={quote:first+second}
 const {receipts,calls}=await run(()=>reply)
 assert.equal(receipts.length,2)
 assert.equal(calls.length,2)
 assert.equal(receipts[0].quote,first+'\n'+second)
 assert.equal(receipts[1].review.quote,first+'\n'+second)
 assert.equal(reply.quote,first+second)
})
test('拒绝意见只缺段落换行时，仍保留拒绝并回填可核对的逐字引文',async()=>{
 const q='肩上。她跑进屋'
 const {errors,calls}=await run(()=>({kind:'conflict',quote:q}))
 assert.equal(calls.length,1)
 assert.equal(errors[0].evidence?.quote,'肩上。\n她跑进屋')
})
test('错字、漏标点、空行或夹入另一动作时，不拼接两端',async()=>{
 for(const [quote,between] of [[first+second,'中间交还了包。'],[first+second,'\n'],[first.slice(0,-1)+second,''],[first+'他跑进屋','']]){
  const {errors,receipts}=await run(()=>({kind:'conflict',quote}),between)
  assert.equal(receipts.length,0)
  assert.equal(errors[0].evidence,undefined)
  assert.match(errors[0].transitionReview,/退回缺少有效引文/u)
 }
})

async function reuseFixture(){
 const bible={world_and_assets:{characters:[{character_id:'C1',name:'小李'}],core_props:[{prop_id:'P1',name:'包'}]},
  visual_events:[{event_id:'V1',source_quote:first,description:'初始动作',preconditions:{C1:'手中',P1:'手中'},end_state:{C1:'挎包',P1:'肩上'}},
   {event_id:'V2',source_quote:second,preconditions:{C1:'肩上挎包',P1:'挂在肩上'},end_state:{C1:'屋里',P1:'桌上'}}]}
 const verified=new Map(),prose={body:first+'\n'+second}
 async function review(){
  const errors=['C1','P1'].map(key=>({transition:{key,from:0,to:1},message:'核实'}))
  const calls=[]
  const bridge={completeJson:async r=>{
   const p=JSON.parse(r.prompt)
   calls.push(p)
   return {rows:(p.changes||p.proposed).map(({id})=>({id,quote:first,reason:'原文已写挎包',...(p.changes?{kind:'equivalent'}:{status:'PASS'})}))}
  }}
  const accepted=await resolveTransitions({bridge,prose,bible,verified,errors,round:1,request:{},report(){}})
  return {calls,accepted}
 }
 assert.equal((await review()).calls.length,2)
 return {events:bible.visual_events,prose,review}
}
test('仅改本次动作结束状态或前次动作之前，保留同一正文两岗已核准的衔接，更新回执上下文',async()=>{
 const {events,review}=await reuseFixture()
 events[0].preconditions.C1='刚拿起来'
 events[1].end_state.P1='桌面'
 const {calls,accepted}=await review()
 assert.equal(calls.length,0)
 assert.equal(accepted[0].previous.before,'刚拿起来')
 assert.equal(accepted[1].current.after,'桌面')
})
test('人物已通过，伴随实物的实际起点改变仍须按相邻时点重审',async()=>{
 const {events,review}=await reuseFixture()
 events[1].preconditions.P1='右肩上'
 const {calls}=await review()
 assert.equal(calls.length,2)
 for(const c of calls)assert.deepEqual(c.boundaryIds,['T2'])
})
test('正文上下文变化必须重新判读，即便两端文字没有改变',async()=>{
 const {prose,review}=await reuseFixture()
 prose.body='她今天不用上班。'+prose.body
 const {calls}=await review()
 assert.equal(calls.length,2)
 assert.deepEqual(calls[0].boundaryIds,['T1','T2'])
})
test('跨段异议逐字包含中间句时只恢复唯一换行，漏字、增字、空行仍拒收',async()=>{
 const between='她走过院子。'
 for(const [gap,mid,ok] of [[between,between,true],[between,'',false],[between,'她绕过院子。',false],['\n'+between,between,false]]){
  const quote=first+mid+second
  const {errors,receipts}=await run(()=>({kind:'conflict',quote}),gap)
  assert.equal(receipts.length,0)
  assert.equal(errors[0].evidence?.quote,ok?first+'\n'+between+second:undefined)
 }
 const {receipts}=await run(()=>({quote:first+between+second}),between)
 assert.equal(receipts.length,0)
})
