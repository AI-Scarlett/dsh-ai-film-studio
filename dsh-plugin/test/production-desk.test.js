import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {zh,en} from '../client-src/client-copy.mjs'

const client=readFileSync(new URL('../client-src/client-template.js',import.meta.url),'utf8')
const fragment=client.slice(client.indexOf('const PLAN_STAGES ='),client.indexOf('const PREP_STAGES ='))
function harness(copy=zh,plan) {
  const calls=[],projects=[],downloads=[],storage=new Map(),selection={provider:'test',model:'writer'}
  let state
  const setState=op=>{state=typeof op==='function'?op(state):op}
  const kit=vm.runInNewContext(`${fragment}\n;({newPlanningDraft,PlanningDesk})`,{
    useState:v=>[v,()=>{}],useRef:()=>({}),useMemo:f=>f(),useEffect:()=>{},
    h:(type,props,...children)=>({type,props:props||{},children:children.flat(Infinity)}),Btn:'Btn',Card:'Card',Badge:'Badge',Field:'Field',Pre:'Pre',Spinner:'Spinner',cx:()=>'',formatTime:String,
    latestScreenplay:p=>p?.screenplays?.[0],projectStory:()=>'',selectionKey:()=>'',allModelOptions:()=>[{selection,key:'test',label:'test'}],
    localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
    downloadText:(...args)=>downloads.push(args),
    apiCall:async(...args)=>{projects.push(args);return {project_id:'new'}},
    postStoryboard:async(path,body)=>{
      calls.push({path,body})
      if(plan) return plan(body)
      const prompt=body.polishIds?'AI':body.edits.C1?.prompt || '初稿'
      return {source:{title:'项目名',type:body.text==='梗概'?'story':'screenplay',issues:body.text.includes('备选')?[{severity:'error',line:1,message:'含备选文字'}]:[],dialogues:[{id:'D1',line:1,text:body.text}],events:[]},
        screenplay:'提取剧本',issues:[{clipId:'C1',message:'片段问题',severity:'error'}],originalAudit:{coverage:{events:{covered:null,total:1}},issues:[{message:'旧包差异'}]},
        master:[{id:'M1',title:'母版',action:'开门'}],assets:[{name:'门',prompt:'门'}],totalSec:6,
        clips:[{id:'C1',prompt,sourceHash:'hash',reviewHash:'review',durationSec:6,polished:!!body.polishIds}],markdown:'已复核'}
    },
  })
  state=kit.newPlanningDraft()
  const studio={t:k=>copy[k],project:{project_id:'approved',name:'现有项目',screenplays:[{body:'项目原稿'}]},modelSettings:{},notify:()=>{},chooseProject:()=>{},refresh:async()=>{},goTab:()=>{}}
  function find(predicate) {
    function walk(n){
      if(!n?.type) return
      if(predicate(n)) return n
      for(const child of n.children){const hit=walk(child);if(hit)return hit}
    }
    return walk(kit.PlanningDesk({studio,state,setState,standalone:'独立稿',close:()=>{}}))
  }
  const label=k=>copy[`planning.${k}`]
  const button=k=>find(n=>n.type==='Btn' && String(n.children[0]).startsWith(label(k)))
  const click=k=>{const node=button(k);assert.ok(node && !node.props.disabled,k);return node.props.onClick()}
  const go=k=>{const node=find(n=>n.type==='button' && String(n.children[0]).endsWith(` ${label(k)}`));assert.ok(node && !node.props.disabled,k);node.props.onClick()}
  const change=(k,value)=>find(n=>n.props['aria-label']?.startsWith(label(k))).props.onChange({target:{value}})
  const check=k=>find(n=>n.type==='label' && n.children.includes(label(k))).children[0]
  const tick=k=>check(k).props.onChange({target:{checked:true}})
  return {calls,projects,storage,downloads,find,button,click,go,change,check,tick,get state(){return state}}
}

for (const copy of [zh,en]) test(`${copy['planning.title']}：批准前仅离线试算，按选择发送 AI，修改须重审`,async()=>{
  const ui=harness(copy)
  ui.click('script')
  ui.change('pack','旧提示词')
  await ui.click('plan')
  assert.equal(ui.calls[0].path,'/production/plan')
  assert.equal(ui.calls[0].body.text,'项目原稿')
  assert.equal(ui.calls[0].body.pack,'旧提示词')
  assert.ok(!ui.calls[0].body.selection && !ui.calls[0].body.polishIds)
  assert.equal(ui.storage.size,0)
  assert.ok(ui.button('next').props.disabled)
  ui.tick('accepted');ui.click('next');ui.change('mode','timed');ui.change('maxSec','6')
  await ui.click('next')
  assert.equal(ui.calls[1].body.options.maxSec,6)
  assert.equal(ui.calls[1].body.options.mode,'timed')
  assert.equal(ui.state.step,'ledger')
  ui.click('next');ui.click('next');ui.tick('select');await ui.click('polish')
  assert.equal(ui.calls[2].body.selection.model,'writer')
  assert.deepEqual([...ui.calls[2].body.polishIds],['C1'])
  assert.equal(ui.state.edits.C1.prompt,'AI')
  ui.change('prompt','手工修改')
  assert.ok(ui.button('polish').props.disabled)
  await ui.click('retry')
  assert.equal(ui.calls[3].body.edits.C1.sourceHash,'hash')
  assert.equal(ui.calls[3].body.edits.C1.reviewHash,undefined)
  assert.equal(ui.state.step,'audit');ui.click('export')
  assert.match(ui.downloads[0][0],/DRAFT.md$/u)
  assert.equal(ui.downloads[0][1],'已复核')
  assert.equal(ui.projects.length,0)
  ui.click('save');assert.equal(ui.storage.size,1)
  await ui.click('create')
  assert.equal(ui.projects[0][0],'film_create_project')
  assert.equal(ui.projects[1][1].project_id,'new')
  assert.equal(ui.projects[1][2].body,'提取剧本')
})

test('编辑标记阻止确认，逐行更正保留其余原文并重新解析',async()=>{
  const ui=harness()
  ui.change('original','备选\n下一行');await ui.click('plan')
  assert.ok(ui.check('accepted').props.disabled)
  ui.find(n=>n.type==='textarea').props.onChange({target:{value:'定稿'}})
  await ui.click('reparse')
  assert.equal(ui.calls[1].body.text,'定稿\n下一行')
  assert.equal(ui.state.confirmed,false)
  assert.equal(ui.check('accepted').props.disabled,false)
})

test('梗概不伪造剧本，独立生产不覆盖当前项目',async()=>{
  const ui=harness()
  ui.click('desk');assert.equal(ui.state.text,'独立稿')
  ui.change('original','梗概');await ui.click('plan');ui.tick('accepted');ui.go('audit');await ui.click('create')
  assert.equal(ui.projects.length,1)
  assert.equal(ui.projects[0][2].brief,'梗概')
})

test('离线统筹引擎实际字段与台账、模型分片、声音、旧包和导出衔接',async()=>{
  const {planProduction}=await import('../src/production/plan.mjs')
  const ui=harness(zh,planProduction)
  ui.change('original','第一幕\n女孩：“鞋呢？”')
  ui.change('pack','旧包：暂无镜头')
  await ui.click('plan')
  assert.ok(ui.state.result?.originalAudit,ui.state.error)
  ui.tick('accepted');ui.go('ledger');ui.go('master');ui.go('assets');ui.go('clips')
  const initial=ui.state.result.clips[0]
  assert.ok(initial.prompt && initial.sourceHash)
  ui.change('prompt',initial.prompt);await ui.click('retry')
  assert.equal(ui.state.step,'audit',ui.state.error)
  assert.equal(ui.state.result.clips[0].edited,true)
  ui.click('export')
  assert.match(ui.downloads[0][1],/鞋呢/u)
})
