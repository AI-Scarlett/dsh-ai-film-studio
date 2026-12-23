import { readFileSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { createClientTransport } from "../dsh-plugin/client-src/client-transport.mjs"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const sourceDir = resolve(root, "dsh-plugin/client-src")
const templatePath = resolve(sourceDir, "client-template.js")
const copyPath = resolve(sourceDir, "client-copy.mjs")
const transportPath = resolve(sourceDir, "client-transport.mjs")
const outputPath = resolve(root, "dsh-plugin/src/client.js")
const packageVersion = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")).version
const copyMarker = "    /*__CLIENT_COPY__*/"
const transportMarker = "    /*__CLIENT_TRANSPORT__*/"

function replaceExactlyOnce(source, marker, replacement, label) {
  const first = source.indexOf(marker)
  if (first < 0 || source.indexOf(marker, first + marker.length) >= 0) {
    throw new Error(`Expected exactly one ${label} marker in client template.`)
  }
  return `${source.slice(0, first)}${replacement}${source.slice(first + marker.length)}`
}

const lf = value => value.replace(/\r\n/g,"\n")
let output = lf(readFileSync(templatePath, "utf8"))
const catalog = JSON.parse(readFileSync(resolve(root, "dsh-plugin/src/knowledge/casebook.json"), "utf8"))
output = replaceExactlyOnce(output, "/*__METHOD_CATALOG__*/null", JSON.stringify(catalog).replaceAll("<", "\\u003c"), "method catalog")
output = replaceExactlyOnce(output,"    /*__DELIVERY_CENTER__*/",lf(readFileSync(resolve(sourceDir,"delivery-center.js"),"utf8")).trimEnd(),"delivery center")
output = replaceExactlyOnce(output, "__CLIENT_VERSION__", packageVersion, "client version")
const copySource = readFileSync(copyPath, "utf8").replace(/^([ \t]*)export\s+/gmu, "$1")
const transportSource = readFileSync(transportPath, "utf8").replace(/^export\s+/mu, "")
const transportNames = Object.keys(createClientTransport({
  fetchImpl: async () => ({ ok: true, status: 200, text: async () => "{}" }),
  storage: { getItem() { return null }, setItem() {}, removeItem() {} },
}))
if (!transportNames.length || new Set(transportNames).size !== transportNames.length) {
  throw new Error("Client transport registration is empty or contains duplicate names.")
}
const zipSource = readFileSync(resolve(sourceDir,'draft-zip.mjs'),'utf8').replace(/^export /gmu,'')
const mount = `${zipSource}
${transportSource}
    const {
${transportNames.map((name) => `      ${name},`).join("\n")}
    } = createClientTransport({
      fetchImpl: typeof fetch === "function" ? fetch : undefined,
      storage: typeof localStorage === "undefined" ? undefined : localStorage,
      namespace: NS,
      storageKey: STORAGE_KEY,
      desktop: DESKTOP,
    })`

output = replaceExactlyOnce(output, copyMarker, copySource.trimEnd(), "client copy")
output = replaceExactlyOnce(output, transportMarker, mount, "client transport")

output = lf(output)
const existing = lf(readFileSync(outputPath, "utf8"))
if (process.argv.includes("--check")) {
  if (existing !== output) {
    process.stderr.write("dsh-plugin/src/client.js is stale; run npm run build:client.\n")
    process.exitCode = 1
  }
} else if (existing !== output) {
  writeFileSync(outputPath, output)
}
