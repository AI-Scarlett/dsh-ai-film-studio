import {runPrecheck} from '../../../dsh-plugin/src/production/precheck-cli.mjs'
import {precheckDelivery} from '../../../dsh-plugin/src/production/delivery-precheck.mjs'
export {precheckDelivery}

runPrecheck(import.meta.url,(raw,args)=>precheckDelivery(
  raw.trimStart().startsWith('{')?JSON.parse(raw):raw,
  {full:args.includes('--full'),all:args.includes('--all')}
),['--full','--all'])
