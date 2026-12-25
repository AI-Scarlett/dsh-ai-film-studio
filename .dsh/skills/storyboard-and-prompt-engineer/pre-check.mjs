import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {precheckDelivery} from '../../../dsh-plugin/src/production/delivery-precheck.mjs'
export {precheckDelivery}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  const raw=readFileSync(process.argv[2]||0,'utf8')
  const result=precheckDelivery(raw.trimStart().startsWith('{')?JSON.parse(raw):raw)
  console.log(JSON.stringify(result,null,2))
  process.exitCode=result.ok?0:1
}
