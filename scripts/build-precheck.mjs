import { build } from 'esbuild'
import { readFile, writeFile } from 'node:fs/promises'
import { builtinModules } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const skill = '.dsh/skills/storyboard-and-prompt-engineer'
const output = resolve(root, skill, 'pre-check.bundle.mjs')
// Inline only static, module-relative JSON assets. The runtime CLI retains
// its normal file/stdin reader and never needs to resolve a sibling resource.
const staticData = {
  name: 'static-json',
  setup(builder) {
    builder.onLoad({filter: /\.mjs$/}, async ({path}) => {
      const source = (await readFile(path, 'utf8')).replace(/\r\n/g, '\n')
      const literal = /JSON\.parse\(\s*readFileSync\(\s*new URL\((['"])(\.\/[\w./-]+\.json)\1,\s*import\.meta\.url\),\s*['"]utf8['"]\s*\)\s*\)/g
      const data=new Map()
      for(const [, ,asset] of source.matchAll(literal))
        data.set(asset,await readFile(resolve(dirname(path),asset),'utf8'))
      const contents = source.replace(literal, (_,q,asset) =>
        'JSON.parse('+JSON.stringify(JSON.stringify(JSON.parse(data.get(asset))))+')')
      return {contents,loader:'js'}
    })
  }
}
const result = await build({
  absWorkingDir:root,entryPoints:[skill+'/pre-check.mjs'],outfile:output,
  platform:'node',target:'node18',format:'esm',bundle:true,write:false,metafile:true,
  charset:'utf8',legalComments:'none',plugins:[staticData],
  banner:{js:'// Generated with npm run build:precheck. MIT. Do not edit by hand.'}
})
const code=result.outputFiles[0].text
const external=Object.values(result.metafile.outputs).flatMap(o=>o.imports)
if(external.some(e=>!builtinModules.includes(e.path.replace(/^node:/,''))) ||
    /new URL\([^)]*import\.meta\.url/.test(code))
  throw Error('Offline precheck still references a runtime dependency')
if(process.argv.includes('--check')){
  if((await readFile(output,'utf8')).replace(/\r\n/g,'\n')!==code)throw Error('Run npm run build:precheck')
}else await writeFile(output,code)
console.log('standalone precheck:',Buffer.byteLength(code),'bytes')
