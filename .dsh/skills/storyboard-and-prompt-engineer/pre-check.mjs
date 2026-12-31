import {executePrecheck,isPrecheckEntry} from '../../../dsh-plugin/src/production/precheck-cli.mjs'
import {precheckDelivery} from '../../../dsh-plugin/src/production/delivery-precheck.mjs'
export {precheckDelivery,isPrecheckEntry}
export {renderDelivery} from '../../../dsh-plugin/src/production/delivery-document.mjs'

export function runDeliveryCli(){
  executePrecheck((raw,args,options)=>precheckDelivery(
    raw.trimStart().startsWith('{')?JSON.parse(raw):raw,
    {...options,accept:args.includes('--accept'),full:args.includes('--full'),all:args.includes('--all'),promptLimits:args.includes('--prompt-limits')}
  ),['--full','--all','--prompt-limits','--accept'],import.meta.url)
}

if(isPrecheckEntry(import.meta.url))runDeliveryCli()
