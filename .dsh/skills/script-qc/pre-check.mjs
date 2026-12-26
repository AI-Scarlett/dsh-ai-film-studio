import {runPrecheck} from '../../../dsh-plugin/src/production/precheck-cli.mjs'
import {precheckScript} from '../../../dsh-plugin/src/production/script-precheck.mjs'
import {findBible,scriptLocks} from '../../../dsh-plugin/src/production/story-precheck.mjs'
export * from '../../../dsh-plugin/src/production/script-precheck.mjs'

runPrecheck(import.meta.url,(raw,args)=>{
  const input=raw.trimStart().startsWith('{')?JSON.parse(raw):{script:raw}
  if(typeof input.script!=='string' || !input.script.trim())throw Error('需要剧本文本或包含 script 的 JSON 对象')
  return precheckScript(input.script,{...scriptLocks(findBible(input.script)),...input.locks,...(args.includes('--allow-silent')?{allowSilent:true}:{})})
},['--allow-silent'])
