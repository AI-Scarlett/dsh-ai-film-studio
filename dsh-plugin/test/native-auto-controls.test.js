import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {webcrypto as crypto} from 'node:crypto'
import {zh,en} from '../client-src/client-copy.mjs'
const template=readFileSync(new URL('../client-src/client-template.js',import.meta.url),'utf8')
const desk=template.slice(template.indexOf('const PLAN_STAGES ='),template.indexOf('const PREP_STAGES ='))
const h=(type,props,...children)=>({type,props:props||{},children:children.flat(Infinity)})
function nodes(root){return root?.children?[root,...root.children.flatMap(nodes)]:[root]}
function harness(copy){
  const calls=[],downloads=[],slots=[]
  let index=0
  const kit=vm.runInNewContext(desk+'\n;({readPlanningFile,draftLimits,planningPayload,newPlanningDraft,AutoProduction})',{
    h,TextDecoder,crypto,Btn:'Btn',Pre:'Pre',Field:'Field',Spinner:'Spinner',Badge:'Badge',
    useRef:current=>slots[index++]??={current},useEffect:()=>{},useState:value=>{const i=index++;slots[i]??={v:typeof value==='function'?value():value};return [slots[i].v,v=>{slots[i].v=v}]},
    localStorage:{setItem(){},getItem(){return null}},selectionKey:v=>v?`${v.provider}/${v.model}`:'',
    downloadText:(...args)=>{downloads.push(args);return true},downloadDraftZip:job=>{downloads.push(job);return true},
    postStoryboard:async(path,r)=>{
      calls.push(r)
      return {runId:r.runId,status:r.action==='resume'?'running':'blocked',limits:{maxRequests:7,maxRepairPasses:0},usage:{requests:7,byRole:{'01':{generation:{requests:4,observedTokens:125},review:{requests:3,observedTokens:72}}}},progress:[{id:'01',name:'Writer',status:'blocked',detail:'Hit cap'}],checkpointSummary:[{role_id:'01',completed:2,total:5}],artifacts:[{id:'screenplay-md',data:'# Draft'}]}
    },
  })
  let state={...kit.newPlanningDraft(),text:'source'}
  const studio={project:{name:'A',project_id:'p1'},t:k=>copy[k],modelCatalog:{default:{provider:'m',model:'test'}}}
  const render=()=>{index=0;return nodes(kit.AutoProduction({studio,state,models:[],sourceText:'project',linked:false,patch:values=>state={...state,...values}}))}
  const button=k=>render().find(n=>n?.type==='Btn'&&n.children[0]===copy['planning.'+k]).props
  const change=(k,value)=>render().find(n=>n?.props?.['aria-label']===copy['planning.'+k]).props.onChange({target:{value}})
  return {kit,render,button,change,calls,downloads}
}
test('strict local text import rejects binary bytes, damaged UTF-8, excess size and blank input',async()=>{
  const {kit}=harness(zh)
  const load=(name,content)=>kit.readPlanningFile(new File([content],name),20,'invalid')
  for(const suffix of ['MD','txt','srt','csv','tsv','vtt','json','fountain'])assert.equal(await load('source.'+suffix,'故事正文'),'故事正文')
  for(const args of [['a.pdf','a'],['a.md','\x00'],['a.md',new Uint8Array([255])],['a.txt','A'.repeat(21)],['a.md','   ']])await assert.rejects(load(...args),/invalid/)
})
for(const copy of [zh,en])test(`${copy['planning.autoTitle']} limits, explicit budget raise, progress and local downloads`,async()=>{
  const {kit,render,button,change,calls,downloads}=harness(copy)
  assert.equal(kit.draftLimits('',undefined).maxRepairPasses,4)
  assert.ok(!('maxRequests' in kit.draftLimits('',4)))
  for(const n of ['0','-1','2.5','1e2','1001',' ']){change('autoMaxRequests',n);assert.ok(button('autoSource').disabled);assert.ok(button('autoProject').disabled)}
  change('autoMaxRequests','7');change('autoPasses','0');assert.equal(calls.length,0)
  await button('autoProject').onClick();assert.equal(calls[0].options.maxRequests,7);assert.equal(calls[0].options.maxRepairPasses,0)
  const text=render().filter(n=>typeof n==='string').join(' ')
  for(const value of ['01 · 2 / 5','Hit cap','Tokens 125','Tokens 72',copy['planning.autoPhase.review']])assert.ok(text.includes(value),value)
  button('autoScript').onClick();button('autoZip').onClick();assert.equal(downloads[0][1],'# Draft');assert.equal(downloads[1].runId,calls[0].runId)
  assert.ok(button('autoResume').disabled);change('autoRaise','7');assert.ok(button('autoResume').disabled)
  change('autoRaise','8');assert.equal(calls.length,2);await button('autoResume').onClick();assert.equal(calls[2].action,'resume');assert.equal(calls[2].options.maxRequests,8);assert.equal(calls[2].selection,undefined)
})
