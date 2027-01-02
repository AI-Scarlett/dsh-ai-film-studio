// CLI adapters only. Importing a skill never reads stdin or changes exitCode.
import {existsSync, readFileSync, realpathSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'

export function isPrecheckEntry(url){
  const entry=process.argv[1]
  return !!entry && existsSync(entry) && pathToFileURL(realpathSync(entry)).href===url
}

export function runPrecheck(url,check,flags=[]){
  if(isPrecheckEntry(url))executePrecheck(check,flags)
}

// Wrappers can explicitly request CLI execution after importing a bundle.
const hash=value=>createHash('sha256').update(value).digest('hex')
export function executePrecheck(check,flags=[],entry){
  const argv=process.argv.slice(2),args=[],inputs={},extra={}
  const paired=flags.includes('--accept')&&argv.includes('--accept')
  let invalidPair=false
  for(let i=0;i<argv.length;i++){
    const k=argv[i]
    if(paired&&(k==='--source'||k==='--peer')){
      const path=argv[++i]
      if(inputs[k.slice(2)]||!path||path.startsWith('-'))invalidPair=true
      else inputs[k.slice(2)]=path
    }else args.push(k)
  }
  const files=args.filter(a=>a==='-'||!a.startsWith('-'))
  const invalid=args.find(a=>a!=='-' && a.startsWith('-') && a!=='--strict' && !flags.includes(a))
  const accept=flags.includes('--accept') && args.includes('--accept')
  let result,bytes
  try{
    if(invalidPair)throw Error('--source 和 --peer 须各自指定一个本地文件，不得重复')
    if(invalid || files.length>1)throw Error('用法 node pre-check.mjs [--strict] '+flags.map(f=>'['+f+']').join(' ')+' [文件或 -]')
    bytes=readFileSync(!files.length || files[0]==='-'?0:files[0])
    const raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes)
    if(accept && args.some(a=>flags.includes(a) && a!=='--accept'&&a!=='--reading'))throw Error('--accept 已固定全案、制片和渠道检查，请勿混用其他范围')
    if(!raw.trim())throw Error('输入为空，请提供文件或标准输入')
    const options={}
    for(const [key,path] of Object.entries(inputs)){
      const data=readFileSync(path)
      const text=new TextDecoder('utf-8',{fatal:true}).decode(data)
      if(!text.trim())throw Error('对照文件为空')
      extra[key+'Sha256']=hash(data)
      options[key]=key==='peer' && text.trimStart().startsWith('{')?JSON.parse(text):text
    }
    result=check(raw,args,options)
  }catch(error){
    result={ok:false,failures:[{rule:'PRECHECK_INPUT',detail:error.message}],warnings:[]}
  }
  const status=!result.ok?'blocked':result.warnings?.length?'review_required':'passed'
  const output={...result,status,ready:status==='passed'}
  const exitCode=!output.ok?1:(accept || args.includes('--reading') || args.includes('--strict')) && !output.ready?2:0
  if(accept)output.receipt={
    version:'film-accept/1.0.0',command:'--accept',strict:true,all:true,full:true,promptLimits:true,
    ...extra,inputSha256:bytes?hash(bytes):null,checkerSha256:hash(readFileSync(new URL(entry))),
    status,ready:output.ready,exitCode,failures:output.failures.length,warnings:output.warnings.length}
  if(flags.includes('--reading')&&args.includes('--reading')){
    console.log(['# 阅读版验收',output.ready?'本地文字检查通过':'未通过正式交付检查',
      output.failures.length+' 项阻断，'+output.warnings.length+' 项待核',
      ...output.failures.map(v=>'- 阻断　'+(v.detail??v)),...output.warnings.map(v=>'- 待核　'+(v.detail??v))].join('\n'))
  }else console.log(JSON.stringify(output,null,2))
  process.exitCode=exitCode
}
