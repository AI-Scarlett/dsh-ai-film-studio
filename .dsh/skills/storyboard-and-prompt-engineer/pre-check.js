// Compatibility entry in the ESM package. The .mjs bundle also runs alone.
import {isPrecheckEntry,runDeliveryCli} from './pre-check.bundle.js'
export * from './pre-check.bundle.js'

if(isPrecheckEntry(import.meta.url))runDeliveryCli()
