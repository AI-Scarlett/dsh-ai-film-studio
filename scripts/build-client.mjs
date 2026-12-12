import { readFileSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const sourceDir = resolve(root, "dsh-plugin/client-src")
const templatePath = resolve(sourceDir, "client-template.js")
const copyPath = resolve(sourceDir, "client-copy.mjs")
const transportPath = resolve(sourceDir, "client-transport.mjs")
const outputPath = resolve(root, "dsh-plugin/src/client.js")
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
output = replaceExactlyOnce(output,"    /*__DELIVERY_CENTER__*/",lf(readFileSync(resolve(sourceDir,"delivery-center.js"),"utf8")).trimEnd(),"delivery center")
const copySource = readFileSync(copyPath, "utf8").replace(/^([ \t]*)export\s+/gmu, "$1")
const transportSource = readFileSync(transportPath, "utf8").replace(/^export\s+/mu, "")
const transportNames = [
  "readEnvelope", "apiCall", "apiState", "apiCreateUpdatePlan", "apiUpdatePlugin", "apiAiModels", "startAiJob", "getAiJob",
  "loadAiJobRecord", "saveAiJobRecord", "clearAiJobRecord", "loadWriterJobRecord", "saveWriterJobRecord", "clearWriterJobRecord",
  "loadDecomposeJobRecord", "saveDecomposeJobRecord", "clearDecomposeJobRecord", "apiStoryboardBootstrap", "apiCrewState", "apiCrewRun",
  "streamStoryboard", "postStoryboard", "auditProductionArtifact", "decideProductionAudit", "loadProductionAudits", "getStoryboard", "downloadText",
  "loadWorkbenchMeta", "saveWorkbenchMeta", "loadDefaultSelection", "saveDefaultSelection", "preferredRuleId", "loadModelSettings",
  "saveModelSettings", "selectionKey", "allModelOptions", "uploadFile", "DEFAULT_GENRE_KEY", "DEFAULT_STYLE_KEY",
]
const mount = `${transportSource}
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
