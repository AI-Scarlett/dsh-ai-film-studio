#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = resolve(fileURLToPath(new URL("..", import.meta.url)))
const readJson = path => JSON.parse(readFileSync(resolve(root, path), "utf8"))
const rootPackage = readJson("package.json")
const pluginPackage = readJson("dsh-plugin/package.json")
const lock = readJson("package-lock.json")
const errors = []

for (const field of ["name", "version", "license", "type"]) {
  if (rootPackage[field] !== pluginPackage[field]) errors.push(`${field} differs between root and dsh-plugin/package.json`)
}
if (rootPackage.repository?.url !== pluginPackage.repository?.url) errors.push("repository URL differs between package manifests")
if (lock.name !== rootPackage.name || lock.version !== rootPackage.version || lock.packages?.[""]?.version !== rootPackage.version) {
  errors.push("root package-lock.json does not match root package.json")
}
if (existsSync(resolve(root, "dsh-plugin/package-lock.json"))) errors.push("redundant dsh-plugin/package-lock.json found; root package-lock.json is canonical")
if (existsSync(resolve(root, "pnpm-lock.yaml"))) errors.push("redundant pnpm-lock.yaml found; this repository uses npm")
if (!existsSync(resolve(root, rootPackage.main || "")) || !existsSync(resolve(root, pluginPackage.main || ""))) {
  errors.push("a declared package entry point is missing")
}
if (rootPackage.dsh?.bundle?.patch !== "./cordis.patch.yml" || pluginPackage.dsh?.bundle?.patch !== "./cordis.patch.yml") {
  errors.push("the root and plugin bundle patch declarations are inconsistent")
}
if (errors.length) throw new Error(errors.join("; "))
console.log(JSON.stringify({ valid: true, version: rootPackage.version, canonical_lock: "package-lock.json", package_manifests: 2 }, null, 2))
