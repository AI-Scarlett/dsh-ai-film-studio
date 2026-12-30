#!/usr/bin/env node
/** External Node hosts (including WorkBuddy) share the plugin's engines. */
import {pathToFileURL} from 'node:url'
import {resolveProductionOptions} from '../dsh-plugin/src/production/defaults.mjs'
import {planProduction} from '../dsh-plugin/src/production/plan.mjs'

export {resolveProductionOptions}

function invalid(message){throw Object.assign(new Error(message),{status:400,code:'PRODUCTION_INPUT'})}
const object=v=>v!==null && typeof v==='object' && !Array.isArray(v)
const string=v=>typeof v==='string' && !!v.trim() && !v.includes('\0')
function rejectCapabilities(input,depth=0){
  if(depth>24)invalid('生产请求嵌套过深')
  if(!input || typeof input!=='object')return
  if(!Array.isArray(input) && ![null,Object.prototype].includes(Object.getPrototypeOf(input)))invalid('生产请求只接受普通 JSON 数据')
  for(const key of Object.keys(input)) {
    if(/^(?:__proto__|constructor|prototype|bridge|store|storeDir|signal|onProgress|credentials|api[_-]?key|(?:access[_-]?|refresh[_-]?)?token|secret|cookie|authorization|password|endpoint|base[_-]?url)$/iu.test(key))invalid('宿主能力及凭证不能通过生产请求传入')
    const descriptor=Object.getOwnPropertyDescriptor(input,key)
    if(!descriptor || !('value' in descriptor) || ['function','symbol','bigint'].includes(typeof descriptor.value))invalid('生产请求只接受普通 JSON 数据')
    rejectCapabilities(descriptor.value,depth+1)
  }
}

// The only trusted capabilities are passed separately by the host. A JSON
// request cannot choose a module, read a file, enable a model or select a store.
function selectionOf(selection) {
  if(selection==null)return undefined
  if(!object(selection) || !string(selection.provider) || !string(selection.model))invalid('请完整指定 selection.provider 与 selection.model')
  return {provider:selection.provider.trim(),model:selection.model.trim()}
}

function requestOf(input,project,preferences){
  if(!object(input))invalid('生产输入应为 JSON 对象')
  rejectCapabilities(input)
  if(Object.hasOwn(input,'projectId') || Object.hasOwn(input,'project_id'))invalid('外部适配器不直接操作正式项目')
  const action=input.action ?? 'start'
  if(!['start','resume'].includes(action))invalid('只支持 start 或 resume')
  const selection=selectionOf(input.selection ?? input.model ?? input.options?.selection)
  if(action==='resume') {
    // Never materialize today's defaults over a checkpoint's saved decisions.
    return {action,runId:input.runId,...(selection && {selection})}
  }
  if(!string(input.text) || input.text.length>150000)invalid('请提供非空正文，最多 150000 字符')
  if(input.pack!=null && (typeof input.pack!=='string' || input.pack.length>400000))invalid('原包须为最多 400000 字符的文本')
  const options=resolveProductionOptions(input,project,preferences)
  return {action,runId:input.runId,text:input.text,options,...(selection && {selection}),
    ...(input.pack && {pack:input.pack}),...(input.edits!=null && {edits:input.edits})}
}

/** Does not infer host credentials or discover services from the environment. */
export async function runProductionAdapter(input,{bridge,store,storeDir,signal,onProgress,project,preferences}={}) {
  signal?.throwIfAborted()
  const request=requestOf(input,project,preferences)
  // Share the engine's lease key rules without loading SQLite for ordinary offline plans.
  if(request.runId!==undefined || request.action==='resume' || (bridge && request.options.approvalMode==='unattended')){
    const {validRunId}=await import('../dsh-plugin/src/production/run-store.mjs')
    if(!validRunId(request.runId))invalid('请提供有效的 runId（16–80 位英文字母、数字、下划线或短横线），重试或续跑时沿用原编号')
  }
  if(!bridge) {
    if(request.action==='resume')invalid('离线试算不执行自动续跑；请由宿主显式注入 bridge 和原存储')
    const result=await planProduction(request,{signal})
    return {...result,adapterMode:'offline',modelCalled:false}
  }
  if(typeof bridge.completeJson!=='function' && typeof bridge.complete!=='function')invalid('宿主须提供可用的 bridge.completeJson 或 bridge.complete')
  if(!store && !string(storeDir))invalid('自动运行需要宿主提供 store 或隔离的 storeDir')
  if(onProgress!=null && typeof onProgress!=='function')invalid('onProgress 须为函数')
  const {runAutomatic,createRunStore}=await import('../dsh-plugin/src/production/automatic.mjs')
  const runStore=store || createRunStore(storeDir)
  try{
    const result=await runAutomatic(request,{bridge,store:runStore,signal,onProgress})
    return {...result,adapterMode:'automatic'}
  }finally{
    if(!store)runStore.close()
  }
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  try {
    if(process.argv.length!==2)invalid('离线命令仅接受标准输入 JSON；不接收路径或凭证参数')
    const chunks=[]
    let bytes=0
    for await(const chunk of process.stdin) {
      bytes+=chunk.length
      if(bytes>4*1024*1024)invalid('输入超出 4 MiB，请按集提供')
      chunks.push(chunk)
    }
    const data=JSON.parse(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/u,''))
    const result=await runProductionAdapter(data)
    process.stdout.write(JSON.stringify(result)+'\n')
    if(result.status==='blocked')process.exitCode=2
  } catch(error) {
    // SyntaxError may include script fragments. Do not copy raw errors to logs.
    const bad=error.code==='PRODUCTION_INPUT'
    process.stderr.write(JSON.stringify({code:bad?error.code:'ADAPTER_ERROR',message:bad?error.message:'输入或执行异常；请在宿主检查请求格式与引擎状态'})+'\n')
    process.exitCode=1
  }
}
