import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'
import { zh, en } from '../client-src/client-copy.mjs'

const template=readFileSync(new URL('../client-src/client-template.js',import.meta.url),'utf8')
const desk=template.slice(template.indexOf('const PLAN_STAGES ='),template.indexOf('const PREP_STAGES ='))
const h=(type,props,...children)=>({type,props:props||{},children:children.flat(Infinity)})
const widgets={h,Btn:'Btn',Badge:'Badge',Pre:'Pre',Spinner:'Spinner',Field:'Field',Card:'Card',formatTime:String}
function find(node,match) {
  if(!node?.type) return
  if(match(node)) return node
  for (const child of node.children) {
    const hit=find(child,match)
    if(hit) return hit
  }
}
function ui({saved={},copy=zh,blocked=false,logs=true}={}) {
  const calls=[],vendors=[{id:'seedance25@vercel-gateway',modes:['t2v','ref_video']},{id:'frames',modes:['i2v']},{id:'mix',modes:['t2v','multi_ref']}]
  let state,opened=0
  const {newPlanningDraft,PlanningDesk}=vm.runInNewContext(`${desk}\n;({newPlanningDraft,PlanningDesk})`,{
    ...widgets,loadWorkbenchMeta:()=>saved,useState:v=>[Array.isArray(v)?vendors:v,()=>{}],useEffect:()=>{},useRef:()=>({}),useMemo:f=>f(),
    cx:()=>'',latestScreenplay:()=>({body:'原稿'}),projectStory:()=>'',allModelOptions:()=>[{key:'test',selection:{provider:'p',model:'m'}}],selectionKey:()=>'',
    postStoryboard:async(path,body)=>{
      calls.push(body)
      const revised=body.edits.A
      const clip={id:'A',sourceHash:'origin',prompt:'原文',spatial:{camera:revised?.camera || '桌边',transition:revised?.transition || '落座',blocked:blocked && !revised?.spatialLock,
        layout:'桌前两人',continuity:'手提桶',review:'核实轴线',action:'侧头',slate:'焦段：50mm\n光圈：f/2.8',lock:{optics:{focal_length:'50mm'}}}}
      if(body.spatialIds) Object.assign(clip,{spatialProposal:{optics:{focal_length:'85mm'}},spatialProposalIssues:copy===zh?['请核对落点']:[]})
      return {source:{title:'测试',events:[],dialogues:[]},assets:[{id:'C',required:true},{id:'D',required:false}],clips:[clip],issues:[],
        ...(logs && {execution:[{id:'00',status:'local'},{id:'07',status:'not_run'}, {id:'08',status:'unexpected'}],handoffs:[{id:'07',name:'造型',status:'NOT_RUN',detail:'尚无交付'}]})}
    },
  })
  const tr=k=>copy['planning.'+k]
  state=newPlanningDraft()
  const render=()=>PlanningDesk({studio:{t:key=>copy[key],project:{name:'已保存',project_id:'project'},modelSettings:{}},state,
    setState:f=>{state=typeof f==='function'?f(state):f},openCrew:()=>{opened++}})
  const get=pred=>find(render(),pred)
  const text=s=>get(n=>n.children.some(c=>typeof c==='string' && c.includes(s)))
  const button=k=>get(n=>n.type==='Btn' && String(n.children[0]).startsWith(tr(k)))
  const click=k=>{const b=button(k); assert.ok(b&&!b.props.disabled,k);return b.props.onClick()}
  const change=(key,value)=>get(n=>n.props['aria-label']?.startsWith(tr(key))).props.onChange({target:{value}})
  const tick=key=>get(n=>n.type==='label' && n.children.includes(tr(key))).children[0].props.onChange({target:{checked:true}})
  const go=step=>{const b=get(n=>n.type==='button' && n.children[0].endsWith(' '+tr(step)));assert.ok(b&&!b.props.disabled,step);b.props.onClick()}
  return {calls,click,change,tick,go,get,text,button,tr,get state(){return state},get opened(){return opened}}
}

test('workbench settings override defaults; mode follows changed vendor and duration preference is distinct from cap',async()=>{
  const a=ui();a.click('script');await a.click('plan')
  const {options,projectId,text}=a.calls[0]
  assert.deepEqual([options.vendor,options.modality,options.aspect_ratio,options.audioMode,options.referenceStyle,options.durationBudget],['seedance25@vercel-gateway','ref_video','16:9','native_sync','manual','auto'])
  assert.equal(projectId,'project');assert.equal(text,'原稿');assert.ok(a.text('尚无交付'));a.click('goCrew');assert.equal(a.opened,1)
  a.go('source');a.change('original','独立稿');await a.click('plan');assert.equal(a.calls[1].projectId,undefined)
  const b=ui({saved:{vendors:['mix'],modalities:['multi_ref'],aspect_ratio:'9:16',audio_mode:'silent_for_dubbing',duration_budget:'6-8s'}})
  b.click('script');await b.click('plan');const o=b.calls[0].options
  assert.deepEqual([o.vendor,o.modality,o.aspect_ratio,o.audioMode,o.durationBudget,o.maxSec],['mix','multi_ref','9:16','silent_for_dubbing','6-8s',undefined])
  b.tick('accepted');b.click('next');b.change('vendor','frames');assert.equal(b.state.options.modality,'i2v')
  b.change('vendor','mix');b.change('referenceStyle','native');await b.click('next')
  assert.equal(b.calls[1].options.modality,'multi_ref');assert.equal(b.calls[1].options.referenceStyle,'native')
})

for(const copy of [zh,en]) test(`${copy['planning.spatial']}: camera, proposals and manual locks require fresh checks`,async()=>{
  const x=ui({copy,blocked:true});x.click('script');await x.click('plan');x.tick('accepted');x.go('clips')
  assert.ok(x.text('50mm\n光圈'));assert.ok(x.text('camera_anchor'));assert.ok(x.text(x.tr('preflight')))
  x.tick('select');assert.ok(x.button('polish').props.disabled);await x.click('spatialReview')
  assert.deepEqual([...x.calls[1].spatialIds],['A']);assert.ok(!x.calls[1].polishIds && !x.state.edits.A)
  if(copy===zh){
    assert.ok(x.text('请核对落点'));assert.ok(x.button('applyProposal').props.disabled)
    x.click('copyProposal');x.change('manualLock','{"optics":{"focal_length":"85mm"},"match_out":"碗落桌"}');x.click('applyLock')
  } else x.click('applyProposal')
  assert.equal(x.state.edits.A.spatialLock.optics.focal_length,'85mm')
  x.change('cameraPosition','窗前左侧');x.change('transition','放下碗');assert.ok(x.state.dirty)
  await x.click('retry');assert.equal(x.state.step,'audit');const edit=x.calls[2].edits.A
  assert.deepEqual([edit.camera,edit.transition,edit.sourceHash],['窗前左侧','放下碗','origin'])
  assert.ok(x.text(x.tr('status.not_run')));assert.ok(x.text(x.tr('status.local')));assert.ok(x.text(x.tr('unverified')))
  x.go('assets');assert.ok(x.text(x.tr('requiredAsset')));assert.ok(x.text(x.tr('optionalAsset')))
  x.go('clips');x.change('manualLock','[]');x.click('applyLock');assert.ok(x.text(x.tr('invalidLock')));assert.ok(x.button('next').props.disabled)
  x.change('manualLock','{"camera_anchor":"窗边"}');x.click('applyLock');assert.equal(x.state.edits.A.spatialLock.camera_anchor,'窗边')
  await x.click('retry');x.go('clips');x.tick('select');await x.click('polish');assert.ok(x.calls.at(-1).polishIds && !x.calls.at(-1).spatialIds)
})

test('older results never imply completed role calls and crew events only display selected fields',async()=>{
  const x=ui({logs:false});x.click('script');await x.click('plan');x.tick('accepted');x.go('audit');assert.ok(x.text(x.tr('noExecution')))
  const src=readFileSync(new URL('../client-src/delivery-center.js',import.meta.url),'utf8')
  const render=vm.runInNewContext(src.slice(src.indexOf('function CrewActivity'),src.indexOf('function DeliveryCenter'))+'\n;CrewActivity',widgets)
  let choice
  const activity=render({selectRole:id=>{choice=id},state:{role_progress:[{role_id:'05',role_name:'摄影',logged:false,version:1,status:'REVIEW'}],recent_events:[{role_id:'05',kind:'decision',status:'rework',reason:'机位不清',raw:'NOT_VISIBLE',findings:[{message:'需说明左侧'}]}]}})
  const text=JSON.stringify(activity)
  assert.match(text,/历史交付未记调用/);assert.match(text,/机位不清/);assert.match(text,/需说明左侧/);assert.doesNotMatch(text,/NOT_VISIBLE/)
  find(activity,n=>n.type==='Btn').props.onClick();assert.equal(choice,'05')
})
