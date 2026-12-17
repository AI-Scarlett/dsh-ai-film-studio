import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'

const source = readFileSync(new URL('../src/client.js', import.meta.url),'utf8')
const desk = source.slice(source.indexOf('const PREP_STAGES ='),source.indexOf('function WorkbenchSection('))
const bible = {world:{}, characters:[{name:'阿禾', nationality:'中国'}], scenes:[], props:[], timeline:[]}
const story = {title:'归途', body:'阿禾回到家乡。', status:'blocked', asset_bible:bible, issues:['修改日期'],
  visual_locks:['stale'], visual_errors:['stale'], timeline_frames:[{id:'E1',date:'2025-05-21',season:'春',scene:'家乡',characters:[{name:'阿禾',age:0}]}]}

// Execute the built desk, including the same state transitions used by StudioPage.
function render(result) {
  const state={stage:'story',input:'原稿',result}
  const h=(type,props,...children)=>typeof type==='function'?type(props):{type,props:props||{},children}
  const env={h, useState:v=>[v,()=>{}], useMemo:f=>f(), useEffect:()=>{}, allModelOptions:()=>[],
    latestScreenplay:()=>null, latestBreakdownReport:()=>null, promptProfile:()=>({}), selectionKey:()=>'',toneForStatus:()=>'',
    ...Object.fromEntries(['Field','Card','Btn','Badge','Pre','WorldPresetDatalists','WorldEditor'].map(k=>[k,k]))}
  const component=vm.runInNewContext(`${desk}\nPreparationDesk`,env)
  const nodes=[]
  function visit(element) {
    if(Array.isArray(element)) return element.forEach(visit)
    if(!element?.type) return
    nodes.push(element)
    visit(element.children)
  }
  function paint() {
    nodes.length=0
    visit(component({studio:{t:key=>key,modelSettings:{}},state,setState:f=>Object.assign(state,f(state))}))
  }
  paint()
  const checkbox=()=>nodes.find(n=>n.props.type==='checkbox')
  const next=()=>nodes.filter(n=>n.type==='Btn' && n.children[0]?.startsWith('prepare.next'))
  const change=(target,values)=>{target.props.onChange({target:values});paint()}
  const edit=value=>change(nodes.find(n=>n.props['aria-label']==='bible.editor'),{value})
  return {state,nodes,next,checkbox,edit,confirm:()=>change(checkbox(),{checked:true})}
}

test('blocked 资产圣经可修复，编辑即撤销确认，确认后仅传新版给编剧',()=>{
  const {state,nodes,next,checkbox,edit,confirm}=render(story)
  const cells=nodes.filter(n=>n.type==='td').flatMap(n=>n.children)
  assert.deepEqual(cells,['E1','2025-05-21','家乡','春','阿禾: 0'])
  assert.equal(next().length,1)
  assert.equal(next()[0].props.disabled,true)
  next()[0].props.onClick()
  assert.equal(state.stage,'story')
  confirm()
  assert.equal(next()[0].props.disabled,false)
  for(const invalid of ['{','[]','{"world":[]}']) {
    edit(invalid)
    assert.equal(checkbox().props.disabled,true)
    assert.ok(nodes.some(n=>n.props.role==='alert'))
  }
  const revised={...bible,timeline:[{date:'2025-06-01'}]}
  edit(JSON.stringify(revised))
  confirm()
  edit(JSON.stringify(revised,null,2))
  assert.equal(checkbox().props.checked,false)
  confirm()
  next()[0].props.onClick()
  const input=JSON.parse(state.input)
  assert.equal(state.stage,'screenplay')
  assert.equal(state.bibleConfirmed,false)
  assert.deepEqual(input.asset_bible,revised)
  assert.equal(input.bible_confirmed,true)
  assert.equal(input.body,story.body)
  for(const key of ['visual_errors','visual_locks','timeline_frames']) assert.ok(!(key in input))
  assert.ok(story.timeline_frames.length)
})

test('普通草稿仍需确认，旧故事直接转交，生成失败不得继续',()=>{
  const draft=render({...story,status:'draft'})
  assert.equal(draft.next().length,1)
  assert.equal(draft.next()[0].props.disabled,true)
  const legacy=render({status:'draft',body:'旧故事'})
  assert.equal(legacy.checkbox(),undefined)
  legacy.next()[0].props.onClick()
  assert.equal(legacy.state.stage,'screenplay')
  assert.equal(render({...story,status:'failed'}).next().length,0)
  assert.equal(render({status:'blocked'}).next().length,0)
})

test('项目编剧按项目读取圣经，初稿、改稿和优化保存带上圣经',()=>{
  assert.match(source,/startAiJob\("writer", \{\s*mode: "create",\s*project_id: id,\s*require_asset_bible: true,/)
  for(const name of ['result','writerResult','optimized']) assert.ok(source.includes(`asset_bible: ${name}.asset_bible`))
})
