import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {webcrypto as crypto} from 'node:crypto'
import {zh,en} from '../client-src/client-copy.mjs'

// Exercise the real workbench component with an in-memory host. Never invoke
// the configured model or browser storage when testing paid actions.
const src=readFileSync(new URL('../client-src/client-template.js',import.meta.url),'utf8')
const desk=src.slice(src.indexOf('const PLAN_STAGES ='),src.indexOf('const PREP_STAGES ='))
const h=(type,props,...children)=>({type,props:props||{},children:children.flat(Infinity)})
const walk=(n,predicate)=>{
  if(!n?.type)return
  if(predicate(n))return n
  for(const child of n.children){const found=walk(child,predicate);if(found)return found}
}
function harness({copy=zh,storage=new Map(),reply,models=[]}={}) {
  const calls=[],downloads=[],timers=new Map(),slots=[],next=[]
  let state,index=0,opened=0,timer=0
  const kit=vm.runInNewContext(desk+'\n;({AutoProduction,newPlanningDraft})',{
    crypto,h,Btn:'Btn',Spinner:'Spinner',Pre:'Pre',Badge:'Badge',Field:'Field',
    localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
    selectionKey:v=>v?`${v.provider}/${v.model}`:'',
    downloadText:(...args)=>{downloads.push(args);return true},
    postStoryboard:async(path,body)=>{
      assert.equal(path,'/production/auto')
      calls.push(body)
      return reply(body,calls.length)
    },
    useState:initial=>{
      const at=index++
      if(!slots[at])slots[at]={value:typeof initial==='function'?initial():initial}
      return [slots[at].value,v=>{slots[at].value=typeof v==='function'?v(slots[at].value):v}]
    },
    useRef:value=>slots[index++]??=( {current:value} ),
    useEffect:(fn,deps)=>{
      const at=index++,old=slots[at]
      if(!old || deps.some((v,i)=>v!==old.deps[i]))next.push(()=>{old?.cleanup?.();slots[at]={deps,cleanup:fn()}})
    },
    setTimeout:fn=>{timers.set(++timer,fn);return timer},clearTimeout:id=>timers.delete(id),
  })
  state={...kit.newPlanningDraft(),text:'本次原稿',pack:'旧稿不要发',selected:['V01'],edits:{V01:{prompt:'未采用草案'}}}
  const tr=k=>copy['planning.'+k]
  const render=()=>{
    index=0
    const root=kit.AutoProduction({studio:{project:{name:'现有项目',project_id:'project-1',storyboard_meta:{vendors:['saved-vendor'],aspect_ratio:'9:16'}},modelCatalog:{default:{provider:'m',model:'default'}},modelSettings:{},t:k=>copy[k]},
      state,models,patch:v=>{state={...state,...v}},sourceText:'已保存剧本',linked:false,openCrew:()=>opened++})
    for(const fn of next.splice(0))fn()
    return root
  }
  const get=k=>walk(render(),n=>n.type==='Btn' && n.children[0]===tr(k))
  const click=k=>{const n=get(k);assert.ok(n&&!n.props.disabled,k);return n.props.onClick()}
  const change=(k,value)=>walk(render(),n=>n.props['aria-label']===tr(k)).props.onChange({target:{value}})
  const poll=async()=>{render();assert.equal(timers.size,1);const [[id,fn]]=timers;timers.delete(id);await fn();render()}
  const unmount=()=>slots.forEach(s=>s.cleanup?.())
  return {render,get,click,change,poll,unmount,timers,calls,storage,downloads,get opened(){return opened}}
}

for(const copy of [zh,en])test(`${copy['planning.autoTitle']} one click only, selected route, light polls and complete downloads`,async()=>{
  let resolve
  const ui=harness({copy,reply:(b,n)=>{
    const runId=b.runId
    if(n===1)return new Promise(done=>{resolve=()=>done({runId,status:'running'})})
    if(n===2)return {runId,status:'running',progress:[{name:'编剧',status:'active'}]}
    if(n===3)return {runId,status:'draft'}
    return {runId,status:'draft',markdown:'# 试稿',artifacts:[{id:'01',name:'编剧',data:{logline:'角色'}}],usage:{calls:1}}
  }})
  ui.change('autoModel','__other__');ui.change('autoProvider','m');ui.change('autoModelId','gpt-6-luna')
  assert.equal(ui.calls.length,0)
  const click=ui.get('autoSource').props.onClick,first=click();await click()
  assert.equal(ui.calls.length,1)
  const b=ui.calls[0]
  assert.equal(b.action,'start');assert.match(b.runId,/^[a-z0-9]{32}$/u)
  assert.equal(b.text,'本次原稿');assert.equal(b.options.approvalMode,'automatic');assert.equal(b.selection.model,'gpt-6-luna')
  assert.equal(b.options.vendor,'seedance25@vercel-gateway')
  assert.deepEqual(Object.keys(b).sort(),['action','options','runId','selection','text'])
  assert.deepEqual(JSON.parse([...ui.storage.values()][0]),[b.runId])
  resolve();await first;await ui.poll();await ui.poll()
  assert.equal(ui.timers.size,0);assert.deepEqual(ui.calls.map(x=>x.action),['start','status','status','status'])
  assert.deepEqual(Object.keys(ui.calls[1]).sort(),['action','runId']);assert.equal(ui.calls[3].includeDetails,true)
  ui.click('autoMarkdown');ui.click('autoAll');ui.click('autoDownload')
  assert.equal(ui.downloads[0][1],'# 试稿');assert.deepEqual(JSON.parse(ui.downloads[2][1]).data,{logline:'角色'})
  assert.equal(JSON.parse(ui.downloads[1][1]).status,'draft')
})

test('restore only checks status; continued work uses original run and explicit controls',async()=>{
 const first=harness({reply:b=>({runId:b.runId,status:'running'})})
 first.change('approvalMode','checkpoints');await first.click('autoProject');first.render()
 const b=first.calls[0];assert.equal(b.text,'已保存剧本');assert.equal(b.options.approvalMode,'checkpoints')
 assert.equal(b.projectId,'project-1');assert.equal(b.options.vendor,undefined);assert.equal(b.options.aspect_ratio,undefined);assert.equal(b.options.modality,undefined)
 first.unmount();assert.equal(first.timers.size,0)
 const ui=harness({storage:first.storage,reply:(v,n)=>({runId:v.runId,selection:b.selection,approvalMode:'checkpoints',status:n<=2?'paused':n===3?'running':'cancelled'})})
 await ui.poll();assert.equal(ui.timers.size,0);assert.deepEqual(ui.calls.map(x=>x.action),['status','status'])
 await ui.click('autoResume');ui.render();assert.equal(ui.timers.size,1)
 await ui.click('autoCancel');ui.render();assert.equal(ui.timers.size,0)
 assert.deepEqual(ui.calls.map(v=>v.action),['status','status','resume','cancel','status'])
 for(const v of ui.calls){assert.equal(v.runId,b.runId);assert.ok(!v.text && !v.options && !v.selection)}
})

test('uncertain submission never automatically retries; formal workflow only navigates',async()=>{
 const ui=harness({reply:(b,n)=>{if(n===1)throw new Error('network');return {runId:b.runId,status:'blocked',issues:[{message:'待补图'}]}}})
 ui.change('approvalMode','formal');assert.equal(ui.get('autoSource'),undefined);ui.click('goCrew');assert.equal(ui.opened,1);assert.equal(ui.calls.length,0)
 ui.change('approvalMode','automatic');await ui.click('autoSource');ui.render();assert.equal(ui.calls.length,1);assert.equal(ui.timers.size,0);assert.equal(ui.get('autoSource'),undefined)
 await ui.click('autoCheck');assert.equal(ui.calls[1].runId,ui.calls[0].runId);assert.equal(ui.calls[2].includeDetails,true)
 assert.equal(ui.get('autoMarkdown'),undefined);assert.ok(ui.get('autoAll'))
})

for(const copy of [zh,en])test(copy['planning.autoBoard']+' and frame downloads remain distinct from provisional packs',async()=>{
 const ui=harness({copy,reply:b=>({runId:b.runId,status:'blocked',markdown:'# Preview',summary:{copyable_clips:0,clips:22},
   artifacts:[{id:'craft-md',data:'# Checks'},{id:'storyboard-md',data:'# Board'},{id:'keyframes-md',data:'# Frames'}]})})
 await ui.click('autoSource')
 assert.equal(ui.get('autoMarkdown'),undefined)
 ui.click('autoCraft');ui.click('autoBoard');ui.click('autoImages');ui.click('autoPreview')
 assert.deepEqual(ui.downloads.map(x=>x[1]),['# Checks','# Board','# Frames','# Preview'])
 assert.equal(ui.calls.length,2)
})

test('reopening an unattended run only queries status and renders host recovery from the receipt',async()=>{
 const runId='unattended0000001'
 const storage=new Map([['dsh-film-studio:auto-runs:v1',JSON.stringify([runId])]])
 const ui=harness({storage,reply:b=>({runId:b.runId,status:'blocked',approvalMode:'unattended',
   summary:{unattended:{restarts:1,phase:'stopped',passed:false,reason:'账单待核对'}}})})
 await ui.poll()
 assert.ok(walk(ui.render(),n=>n.children.includes(zh['planning.unattended.stopped'])))
 assert.ok(walk(ui.render(),n=>n.children.includes(zh['planning.unattendedKeepId'])))
 assert.deepEqual(ui.calls.map(b=>b.action),['status','status'])
 assert.equal(ui.timers.size,0)
})
test('桌面无人值守启动携带独立剧情清单，原文和模型设置不被覆盖',async()=>{
 const ui=harness({reply:b=>({runId:b.runId,status:'running'})})
 const sheet='E1｜声音｜门铃响起\nE2｜动作｜交给｜前置＝E1'
 ui.change('approvalMode','unattended')
 ui.change('eventSheet',sheet)
 assert.equal(ui.calls.length,0)
 await ui.click('autoSource')
 assert.equal(ui.calls[0].options.eventSheet,sheet)
 assert.equal(ui.calls[0].options.approvalMode,'unattended')
 assert.equal(ui.calls[0].text,'本次原稿')
})
