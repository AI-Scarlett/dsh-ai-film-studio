#!/usr/bin/env node
import { pathToFileURL } from 'node:url'
import { runMatrix } from '../dsh-plugin/test/helpers/vendor-prompt-benchmark.mjs'

export { inspectText, preferred, runMatrix } from '../dsh-plugin/test/helpers/vendor-prompt-benchmark.mjs'

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rows = runMatrix()
  const failures = rows.filter(x => x.errors.length)
  const summary = { profiles: new Set(rows.map(x => x.profile.id)).size, modes: [...new Set(rows.map(x => x.mode))], scenarios: new Set(rows.map(row => row.index)).size, total: rows.length, failed: failures.length, rendered: false }
  console.log(JSON.stringify(summary))
  for (const f of failures) console.error(`${f.profile.id} ${f.mode} ${f.title}: ${f.errors.join('；')}`)
  if (failures.length) process.exitCode = 1
}
