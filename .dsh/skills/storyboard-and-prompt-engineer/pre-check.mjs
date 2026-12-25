import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {precheckDelivery} from '../../../dsh-plugin/src/production/delivery-precheck.mjs'
export {precheckDelivery}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  const args=process.argv.slice(2)
  const raw=readFileSync(args.find(v=>v!=='--strict')||0,'utf8')
  const result=precheckDelivery(raw.trimStart().startsWith('{')?JSON.parse(raw):raw)
  console.log(JSON.stringify(result,null,2))
  process.exitCode=!result.ok?1:args.includes('--strict') && !result.ready?2:0
}
