import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'

const bundle=readFileSync(new URL('../src/client.js',import.meta.url),'utf8')
const card=bundle.slice(bundle.indexOf('function bioText('),bundle.indexOf('function projectStory('))+bundle.slice(bundle.indexOf('function AiWriterCard('),bundle.indexOf('function inspectImageHeader('))
const tick=()=>new Promise(resolve=>setImmediate(resolve))
const text='小禾在车站拾到一张旧车票。'
// Run the actual built card's hooks and click handlers against isolated jobs.
function desk(){
  const cache=new Map(),jobs=new Map(),calls=[]
  let data={},cursor=0,slots=[],nodes=[],effects=[]
  const studio={t:k=>k,project:null,modelSettings:{writer:{provider:'local',model:'mock'}},
    notify(){},refresh:async()=>{},chooseProject:id=>calls.push(['choose',id])}
  const sandbox={
    h:(type,props,...children)=>({type,props:props||{},children}),useState:initial=>{
      const i=cursor++
      if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial
      return [slots[i],v=>{slots[i]=typeof v==='function'?v(slots[i]):v}]
    },
    useRef:v=>slots[cursor++]??={current:v},
    useEffect(fn,deps){
      const i=cursor++,prev=slots[i]
      if(!prev || deps.some((x,j)=>x!==prev.deps[j])){
        prev?.cleanup?.()
        effects.push(()=>{slots[i]={deps,cleanup:fn()}})
      }
    },
    localStorage:{getItem:k=>cache.get(k),setItem:(k,v)=>cache.set(k,v),removeItem:k=>cache.delete(k)},
    loadDefaultSelection:()=>'',projectWorld:()=>({}),cleanWorld:()=>({}),projectStory:p=>p.brief,
    DEFAULT_GENRE_KEY:'genre',WORLD_FIELDS:[],allModelOptions:()=>[],selectionKey:()=>'',preferredRuleId:()=>'',
    apiStoryboardBootstrap:async()=>({rules:{genres:[]}}),loadWriterJobRecord:()=>null,saveWriterJobRecord:()=>{},
    startAiJob:async(kind,payload)=>{
      calls.push([kind,payload])
      const result=kind==='synopsis'?{body:text,synopsis:text,creation_input:payload}:
        {status:'COMPLETED',input:payload,handoff:{screenwriter:{a:1,b:2}},structure:{},bible:{}}
      jobs.set(kind,{kind,projectId:payload.project_id||'',status:'done',result})
      return {job_id:kind}
    },
    getAiJob:async id=>jobs.get(id),
    apiCall:async(kind,params,body)=>{
      calls.push([kind,params])
      if(kind==='film_create_project')return {project_id:'p'}
      if(kind==='film_update_project')data={...data,...structuredClone(body)}
      if(kind==='film_get_project'){
        if(data.story_development.handoff)data.story_development.handoff.screenwriter={b:2,a:1}
        return data
      }
    },
    ...Object.fromEntries(['Card','Field','Badge','Btn','Pre','WorldEditor','WorldPresetDatalists'].map(k=>[k,k]))
  }
  const render=vm.runInNewContext(card+'\nAiWriterCard',sandbox)
  function visit(tree){
    if(Array.isArray(tree))return tree.forEach(visit)
    if(!tree?.type)return
    nodes.push(tree);visit(tree.children)
  }
  function paint(){
    cursor=0;nodes=[];effects=[]
    visit(render({studio}))
    for(const effect of effects)effect()
  }
  function unmount(){for(const slot of slots)slot?.cleanup?.();slots=[]}
  const btn=name=>nodes.find(n=>n.type==='Btn'&&n.children[0]===name)
  const field=placeholder=>nodes.find(n=>n.props.placeholder===placeholder)
  const input=(name,value)=>{field(name).props.onChange({target:{value}});paint()}
  const click=async name=>{const node=btn(name);assert.ok(node && !node.props.disabled,name);await node.props.onClick();paint()}
  return {studio,sandbox,cache,calls,jobs,paint,unmount,btn,field,input,click}
}

test('refresh reconnects to a finished story without reissuing, a new project hands off only after a matching read',async()=>{
  const d=desk()
  d.paint();d.input('ai.synopsisPlaceholder','一张旧票');d.input('ai.writerPlaceholder','保留车站')
  await d.click('ai.storyGenerate')
  assert.deepEqual(d.calls.map(x=>x[0]),['synopsis'])
  assert.ok(![...d.cache.values()].join('').includes(text))
  d.unmount();d.paint();await tick();d.paint()
  assert.equal(d.field('ai.synopsisPlaceholder').props.value,text)
  assert.equal(d.field('ai.writerPlaceholder').props.value,'保留车站')
  d.input('projects.namePlaceholder','车站')
  await d.click('storyDev.run')
  d.input('ai.writerPlaceholder','改为机场')
  assert.equal(d.btn('ai.generate').props.disabled,true)
  d.input('ai.writerPlaceholder','保留车站')
  await d.click('ai.generate')
  assert.deepEqual(d.calls.map(x=>x[0]),['synopsis','story_development','film_create_project','film_update_project','film_get_project','choose','writer'])
  assert.equal(d.calls.at(-1)[1].story_development.input.requirement,'保留车站')
  assert.equal(d.cache.size,0)
})

test('a late story response cannot populate a different project',async()=>{
  const d=desk()
  let finish
  d.sandbox.getAiJob=()=>new Promise(resolve=>{finish=resolve})
  d.paint();d.input('ai.synopsisPlaceholder','上一稿')
  const old=d.click('ai.storyGenerate')
  await tick()
  d.studio.project={brief:'另一个故事',project_id:'other'}
  d.paint();d.paint()
  finish(d.jobs.get('synopsis'));await old
  assert.equal(d.field('projects.storyPlaceholder').props.value,'另一个故事')
})

test('readback mismatch halts before the writer request',async()=>{
  const d=desk()
  d.paint();d.input('projects.namePlaceholder','车站');d.input('ai.synopsisPlaceholder','车票')
  await d.click('storyDev.run')
  const read=d.sandbox.apiCall
  d.sandbox.apiCall=async(...args)=>args[0]==='film_get_project'?{}:read(...args)
  await d.click('ai.generate')
  assert.equal(d.calls.some(x=>x[0]==='writer'),false)
})

test('the writer saves and reads the exact paired preview before create, and only rewrites use the previous cast',async()=>{
 const d=desk()
 const start=d.sandbox.startAiJob
 d.sandbox.startAiJob=async (kind,payload)=>{
   const job=await start(kind,payload)
   if(kind==='synopsis')Object.assign(d.jobs.get(kind).result,{character_bios:[{name:'小禾',tier:'A',inner:'犹豫'}],bio_version:'pair-1'})
   return job
 }
 d.paint();d.input('ai.synopsisPlaceholder','车票')
 await d.click('ai.storyGenerate')
 await d.click('ai.storyGenerate')
 assert.equal(d.calls.at(-1)[1].story.bio_version,'pair-1')
 d.input('ai.synopsisPlaceholder','另一个结局')
 await d.click('ai.storyGenerate')
 assert.equal(d.calls.at(-1)[1].story,undefined)
 d.input('projects.namePlaceholder','车站')
 await d.click('ai.generate')
 assert.deepEqual(d.calls.slice(-5).map(r=>r[0]),['film_create_project','film_update_project','film_get_project','choose','writer'])
 assert.equal(d.calls.at(-1)[1].story.character_bios[0].name,'小禾')
 assert.equal(d.calls.at(-1)[1].preserve_story,true)
})
