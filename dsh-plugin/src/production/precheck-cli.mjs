import {readEventSheet} from './event-sheet.mjs'
import {verifyMedia} from './media-check.mjs'
import {groupMessages} from './reading-contract.mjs'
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
    if(paired && ['--source','--peer','--task','--baseline','--media'].includes(k)){
      const path=argv[++i]
      if(inputs[k.slice(2)]||!path||path.startsWith('-'))invalidPair=true
      else inputs[k.slice(2)]=path
    }else args.push(k)
  }
  const files=args.filter(a=>a==='-'||!a.startsWith('-'))
  const invalid=args.find(a=>a!=='-' && a.startsWith('-') && a!=='--strict' && !flags.includes(a))
  const accept=flags.includes('--accept') && args.includes('--accept')
  let result,bytes,baseline
  try{
    if(invalidPair)throw Error('--source、--peer、--task、--media 和 --baseline 须各自指定一个本地文件，不得重复')
    if(invalid || files.length>1)throw Error('用法 node pre-check.mjs [--strict] '+flags.map(f=>'['+f+']').join(' ')+' [文件或 -]')
    bytes=readFileSync(!files.length || files[0]==='-'?0:files[0])
    const raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes)
    if(accept && args.some(a=>flags.includes(a) && a!=='--accept'&&a!=='--reading'))throw Error('--accept 已固定全案、制片和渠道检查，请勿混用其他范围')
    if(!raw.trim())throw Error('输入为空，请提供文件或标准输入')
    const options={}
    let media
    for(const [key,path] of Object.entries(inputs)){
      const data=readFileSync(path)
      const text=new TextDecoder('utf-8',{fatal:true}).decode(data)
      if(!text.trim())throw Error('对照文件为空')
      extra[key+'Sha256']=hash(data)
      if(key==='media'){media=JSON.parse(text);continue}
      if(key==='baseline'){
        const ref=JSON.parse(text)
        baseline=ref.receipt||ref
        if((ref.receipt||ref).inputSha256!==hash(bytes))throw Error('最终文件已变更，旧验收回执失效，请重新验收')
        continue
      }
      if(key==='task'){
        options.task=text.trimStart().startsWith('#')?readEventSheet(text):JSON.parse(text)
        if(!options.task)throw Error('任务记录不能为空')
      }else options[key]=key==='peer' && text.trimStart().startsWith('{')?JSON.parse(text):text
    }
    if(baseline)for(const key of ['taskSha256','sourceSha256','peerSha256'])
      if(baseline[key]&&baseline[key]!==extra[key])throw Error('验收依据变化或缺失 '+key+'，旧回执失效')
    result=check(raw,args,options)
    if(inputs.media){
      const plan=result.evidence?.uploadPlan
      if(result.failures.length)throw Error('请先修复文件阻断，再核对素材')
      result.evidence.media=verifyMedia(media,inputs.media,plan)
      Object.assign(result.evidence.layers,{materials:'matched',request:'local_match'})
    }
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
    const layers=output.evidence?.layers
    const proof=output.evidence?.proof
    const label=status=>({passed:'通过',review_required:'待核',blocked:'阻断'})[status]||'未核验'
    console.log(['# 阅读版验收',output.ready?'本地文字检查通过':'未通过正式交付检查',
      output.failures.length+' 项阻断，'+output.warnings.length+' 项待核',
      ...(layers?['文字 '+label(layers.text)+' · 渠道 '+label(layers.channel)+' · 编译来源未核验 · 实图'+(layers.materials==='not_applicable'?'不适用':layers.materials==='matched'?'与本地清单一致':'未核验')+' · 未实投',
        '检查范围　十二章阅读版 · '+(inputs.task?'已对照任务':'仅核对文件内部')+' · 文件指纹 '+hash(bytes)]:[]),
      ...(proof?['剧情核对　'+({task:'含独立事件清单',internal:'只核对文本线索',unverified:'未取得事件依据'})[proof.events.scope],
        ...proof.events.rows.map(e=>'- '+e.id+'　'+(e.hits.map(h=>h.id+' '+h.at+(h.end===h.at?'':'–'+h.end)+'秒').join('、')||'未定位')),
        '审片引文命中 '+proof.review.quoted+'/'+proof.review.units+' 镜，三遍审片和独立判断仍需单独核验']:[]),
      ...groupMessages(output.failures.map(v=>v.detail??v)).map(v=>'- 阻断　'+v),...groupMessages(output.warnings.map(v=>v.detail??v)).map(v=>'- 待核　'+v)].join('\n'))
  }else console.log(JSON.stringify(output,null,2))
  process.exitCode=exitCode
}
