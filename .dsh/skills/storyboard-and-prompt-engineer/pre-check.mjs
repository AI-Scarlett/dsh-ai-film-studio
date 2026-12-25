import {existsSync,readFileSync,realpathSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {precheckDelivery} from '../../../dsh-plugin/src/production/delivery-precheck.mjs'
export {precheckDelivery}

// Node 18 resolves ESM entry points through symlinks (including macOS /var).
const main=import.meta.main ?? (process.argv[1] && existsSync(process.argv[1]) &&
  pathToFileURL(realpathSync(process.argv[1])).href===import.meta.url)
if(main){
  const args=process.argv.slice(2)
  const raw=readFileSync(args.find(v=>v!=='--strict' && v!=='--full')||0,'utf8')
  const result=precheckDelivery(raw.trimStart().startsWith('{')?JSON.parse(raw):raw,{full:args.includes('--full')})
  console.log(JSON.stringify(result,null,2))
  process.exitCode=!result.ok?1:args.includes('--strict') && !result.ready?2:0
}
