// Only the Host supplies verified mappings or an explicitly enabled uploader.
// Project documents cannot turn arbitrary file paths into upload instructions.
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { createHash } from "node:crypto"

function verifiedTarget(record, asset, vendor) {
  if (!record || record.verified !== true || record.sha256 !== asset.sha256 || record.vendor_id !== vendor ||
      record.role !== asset.role || !(Date.parse(record.expires_at) > Date.now()+60000) ||
      !(Date.parse(record.verified_at) <= Date.now())) return null
  if (record.remote_id && record.kind === "vendor_id" && /^[a-zA-Z0-9_-]{1,160}$/.test(record.remote_id)) return record.remote_id
  try {
    const url = new URL(record.url)
    if (url.protocol !== "https:" || url.username || url.password || url.hash || url.search ||
        /^(localhost|127\.|0\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|\[)|\.local$/i.test(url.hostname)) return null
    return url.href
  } catch { return null }
}
function substitute(value,targets) {
  if (Array.isArray(value)) return value.map(item => substitute(item,targets))
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key,child]) => [key,substitute(child,targets)]))
  return targets.get(value) || value
}

export async function deliverAssets(prompts,base,options) {
  for (const item of prompts) {
    const targets = new Map()
    const failures = []
    for (const asset of item.asset_manifest || []) {
      try {
        if (!/^06_assets\/(references|keyframes)\/[a-zA-Z0-9_.-]+$/.test(asset.file)) throw new Error()
        const bytes = await readFile(join(base,asset.file))
        const hash = createHash("sha256").update(bytes).digest("hex")
        if (asset.sha256 && asset.sha256 !== hash) throw new Error()
        asset.sha256 = hash
        asset.bytes = bytes.length
        if (asset.archive_only) { asset.delivery={status:"archived"}; continue }
        const records = Array.isArray(options.assetMappings) ? options.assetMappings : []
        let record = records.find(row => verifiedTarget(row,asset,item.vendor_id))
        if (!record && options.allowUpload === true && typeof options.uploadAsset === "function") {
          record = await options.uploadAsset({bytes,sha256:hash,vendor_id:item.vendor_id,role:asset.role,signal:options.signal})
        }
        const target = verifiedTarget(record,asset,item.vendor_id)
        if (!target || (targets.has(asset.file) && targets.get(asset.file)!==target)) throw new Error()
        targets.set(asset.file,target)
        asset.delivery = {status:"verified",target,expires_at:record.expires_at,verified_at:record.verified_at}
      } catch {
        const reason = "未通过本地校验，或缺少匹配厂商、用途、哈希和有效期的已验证远程映射"
        asset.delivery = {status:"blocked",reason}
        failures.push((asset.role || asset.asset_id || "素材")+" "+reason)
      }
    }
    const request = substitute(item.request,targets)
    if (JSON.stringify(request || {}).includes("06_assets/")) failures.push("请求仍包含本地素材路径")
    item.asset_delivery = {ready:!failures.length,failures}
    if (!failures.length) {
      item.request = request
      item.compiled_parameters = substitute(item.compiled_parameters,targets)
    } else {
      item.request = {}
      item.compiled_parameters = {}
    }
  }
}
