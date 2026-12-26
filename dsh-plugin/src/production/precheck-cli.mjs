// CLI adapters only. Importing a skill never reads stdin or changes exitCode.
import {existsSync, readFileSync, realpathSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

export function runPrecheck(url,check,flags=[]){
  const entry=process.argv[1]
  if(!entry || !existsSync(entry) || pathToFileURL(realpathSync(entry)).href!==url)return
  const args=process.argv.slice(2)
  const files=args.filter(a=>a==='-'||!a.startsWith('-'))
  const invalid=args.find(a=>a!=='-' && a.startsWith('-') && a!=='--strict' && !flags.includes(a))
  let result
  try{
    if(invalid || files.length>1)throw Error('用法 node pre-check.mjs [--strict] '+flags.map(f=>'['+f+']').join(' ')+' [文件或 -]')
    const raw=readFileSync(!files.length || files[0]==='-'?0:files[0],'utf8').replace(/^\uFEFF/u,'')
    if(!raw.trim())throw Error('输入为空，请提供文件或标准输入')
    result=check(raw,args)
  }catch(error){
    result={ok:false,failures:[{rule:'PRECHECK_INPUT',detail:error.message}],warnings:[]}
  }
  const status=!result.ok?'blocked':result.warnings?.length?'review_required':'passed'
  const output={...result,status,ready:status==='passed'}
  console.log(JSON.stringify(output,null,2))
  process.exitCode=!output.ok?1:args.includes('--strict') && !output.ready?2:0
}
