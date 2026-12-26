import {executePrecheck,isPrecheckEntry} from '../../../dsh-plugin/src/production/precheck-cli.mjs'
import {precheckDelivery} from '../../../dsh-plugin/src/production/delivery-precheck.mjs'
export {precheckDelivery,isPrecheckEntry}

export function runDeliveryCli(){
  executePrecheck((raw,args)=>precheckDelivery(
    raw.trimStart().startsWith('{')?JSON.parse(raw):raw,
    {full:args.includes('--full'),all:args.includes('--all')}
  ),['--full','--all'])
}

if(isPrecheckEntry(import.meta.url))runDeliveryCli()
