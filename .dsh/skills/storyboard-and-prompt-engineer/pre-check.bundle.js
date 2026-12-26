// Compatibility entry in the ESM package. The .mjs bundle also runs alone.
import {isPrecheckEntry,runDeliveryCli} from './pre-check.bundle.mjs'
export * from './pre-check.bundle.mjs'

if(isPrecheckEntry(import.meta.url))runDeliveryCli()
