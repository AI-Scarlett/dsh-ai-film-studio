#!/usr/bin/env node
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, relative, resolve } from "node:path"
import { deflateRawSync } from "node:zlib"
import { fileURLToPath } from "node:url"

const root = resolve(fileURLToPath(new URL("..", import.meta.url)))
const packageJson = JSON.parse(await readFile(join(root, "package.json"), "utf8"))
const version = packageJson.version
const tag = `v${version}`
const archiveName = `${packageJson.name}-${version}.zip`
const shaName = `${archiveName}.sha256`
const manifestPath = join(root, "release", version, "manifest.json")
const cliArgs = process.argv.slice(2)
const mode = cliArgs.includes("verify") ? "verify" : "build"
const outputArgument = cliArgs.find((argument) => argument !== "verify")
const outputDir = resolve(outputArgument || join(root, "release", version, "artifacts"))
const archivePath = join(outputDir, archiveName)
const shaPath = join(outputDir, shaName)
const expectedOutputDir = resolve(root, "release", version, "artifacts")
if (outputDir !== expectedOutputDir && !outputDir.startsWith(`${expectedOutputDir}/`)) throw new Error("release artifacts must stay under the versioned release directory")

function sha256(bytes) { return createHash("sha256").update(bytes).digest("hex") }
function dosDateTime(date = new Date("2026-01-01T00:00:00Z")) {
  const year = Math.max(1980, date.getUTCFullYear())
  return { date: ((year - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate(), time: (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | (date.getUTCSeconds() >> 1) }
}
function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc ^= byte
    for (let i = 0; i < 8; i += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}
function zip(entries) {
  const local = []
  const central = []
  let offset = 0
  const dt = dosDateTime()
  for (const { name, data } of entries) {
    const filename = Buffer.from(name.replaceAll("\\", "/"))
    const body = Buffer.isBuffer(data) ? data : Buffer.from(data)
    const packed = deflateRawSync(body, { level: 9 })
    const crc = crc32(body)
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50, 0); header.writeUInt16LE(20, 4); header.writeUInt16LE(0x800, 6); header.writeUInt16LE(8, 8)
    header.writeUInt16LE(dt.time, 10); header.writeUInt16LE(dt.date, 12); header.writeUInt32LE(crc, 14)
    header.writeUInt32LE(packed.length, 18); header.writeUInt32LE(body.length, 22); header.writeUInt16LE(filename.length, 26)
    local.push(header, filename, packed)
    const directory = Buffer.alloc(46)
    directory.writeUInt32LE(0x02014b50, 0); directory.writeUInt16LE(20, 4); directory.writeUInt16LE(20, 6); directory.writeUInt16LE(0x800, 8); directory.writeUInt16LE(8, 10)
    directory.writeUInt16LE(dt.time, 12); directory.writeUInt16LE(dt.date, 14); directory.writeUInt32LE(crc, 16)
    directory.writeUInt32LE(packed.length, 20); directory.writeUInt32LE(body.length, 24); directory.writeUInt16LE(filename.length, 28); directory.writeUInt32LE(0, 38); directory.writeUInt32LE(offset, 42)
    central.push(directory, filename)
    offset += header.length + filename.length + packed.length
  }
  const directorySize = central.reduce((size, part) => size + part.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(directorySize, 12); end.writeUInt32LE(offset, 16)
  return Buffer.concat([...local, ...central, end])
}

async function build() {
  await mkdir(outputDir, { recursive: true })
  const scratch = await import("node:fs/promises").then(({ mkdtemp }) => mkdtemp(join(tmpdir(), "film-studio-release-")))
  try {
    const packOutput = execFileSync("npm", ["pack", "--json", "--pack-destination", scratch], { cwd: root, encoding: "utf8" })
    const pack = JSON.parse(packOutput)[0]
    const tgz = join(scratch, pack.filename)
    const unpack = join(scratch, "unpacked")
    await mkdir(unpack)
    execFileSync("tar", ["-xzf", tgz, "-C", unpack], { cwd: root, stdio: "pipe" })
    const packageRoot = join(unpack, "package")
    const files = []
    async function walk(directory) {
      for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
        const absolute = join(directory, entry.name)
        if (entry.isDirectory()) await walk(absolute)
        else {
          const name = relative(packageRoot, absolute).split("\\").join("/")
          files.push({ name: `package/${name}`, data: await readFile(absolute) })
        }
      }
    }
    await walk(packageRoot)
    const installGuide = await readFile(join(root, "INSTALL.md"))
    files.push({ name: "INSTALL.md", data: installGuide })
    const license = files.find((entry) => entry.name === "package/dsh-plugin/LICENSE" || entry.name === "package/LICENSE")
    if (!license) throw new Error("MIT LICENSE missing from package archive")
    const archiveBytes = zip(files.sort((a, b) => a.name.localeCompare(b.name)))
    await writeFile(archivePath, archiveBytes)
    const digest = sha256(archiveBytes)
    await writeFile(shaPath, `${digest}  ${archiveName}\n`)
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"))
    manifest.distributionVersion = version
    manifest.artifact.file = archiveName
    manifest.artifact.bytes = archiveBytes.length
    manifest.artifact.regularFileCount = files.length
    manifest.artifact.sha256 = digest
    manifest.artifact.sha256File = shaName
    manifest.artifact.downloadUrl = `https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/download/${tag}/${archiveName}`
    manifest.artifact.sha256Url = `https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/download/${tag}/${shaName}`
    manifest.release.tag = tag
    manifest.release.pageUrl = `https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/tag/${tag}`
    manifest.release.manifestUrl = `https://raw.githubusercontent.com/AI-Scarlett/dsh-ai-film-studio/${tag}/release/${version}/manifest.json`
    manifest.license.url = `https://github.com/AI-Scarlett/dsh-ai-film-studio/blob/${tag}/dsh-plugin/LICENSE`
    manifest.source.tag = tag
    manifest.source.installSpec = `github:AI-Scarlett/dsh-ai-film-studio#${tag}`
    const manifestText = `${JSON.stringify(manifest, null, 2)}\n`
    await writeFile(manifestPath, manifestText)
    await writeFile(join(outputDir, "manifest.json"), manifestText)
    const releaseReadme = [
      `${packageJson.name} ${version} release assets`,
      "",
      "Installable product: package/ (DSH Bundle)",
      `Use the official DSH plugin manager with the fixed source: ${manifest.source.installSpec}`,
      `License: ${manifest.license.file} (${manifest.license.spdxId})`,
      `Source: ${manifest.source.repository}/tree/${tag}`,
      "Install guide: INSTALL.md",
      "Release manifest: manifest.json",
      `Checksum: ${shaName}`,
      "",
    ].join("\n")
    await writeFile(join(outputDir, "README.txt"), releaseReadme)
    console.log(JSON.stringify({ version, tag, archivePath, bytes: archiveBytes.length, files: files.length, sha256: digest, manifestPath, releaseManifest: join(outputDir, "manifest.json"), releaseReadme: join(outputDir, "README.txt") }, null, 2))
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
}

async function verify() {
  const archiveBytes = await readFile(archivePath)
  const digest = sha256(archiveBytes)
  const sidecar = (await readFile(shaPath, "utf8")).trim()
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"))
  const errors = []
  if (sidecar !== `${digest}  ${archiveName}`) errors.push("SHA256 sidecar mismatch")
  if (manifest.distributionVersion !== version || manifest.release.tag !== tag) errors.push("release identity mismatch")
  if (manifest.artifact.bytes !== archiveBytes.length || manifest.artifact.sha256 !== digest) errors.push("manifest size/hash mismatch")
  if (manifest.license.spdxId !== "MIT") errors.push("license mismatch")
  if (manifest.artifact.downloadUrl !== `https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/download/${tag}/${archiveName}`) errors.push("download URL mismatch")
  if (manifest.release.manifestUrl !== `https://raw.githubusercontent.com/AI-Scarlett/dsh-ai-film-studio/${tag}/release/${version}/manifest.json`) errors.push("manifest URL mismatch")
  if (manifest.source.installSpec !== `github:AI-Scarlett/dsh-ai-film-studio#${tag}`) errors.push("fixed install spec mismatch")
  if (!/^[a-f0-9]{64}$/.test(manifest.artifact.sha256 || "")) errors.push("invalid SHA-256")
  if (manifest.license.file !== "package/dsh-plugin/LICENSE") errors.push("license file path mismatch")
  if (manifest.license.url !== `https://github.com/AI-Scarlett/dsh-ai-film-studio/blob/${tag}/dsh-plugin/LICENSE`) errors.push("license URL mismatch")
  const releaseCopy = JSON.parse(await readFile(join(outputDir, "manifest.json"), "utf8"))
  if (JSON.stringify(releaseCopy) !== JSON.stringify(manifest)) errors.push("release manifest copy mismatch")
  const releaseReadme = await readFile(join(outputDir, "README.txt"), "utf8")
  for (const value of [version, tag, manifest.source.installSpec, manifest.license.spdxId, shaName]) {
    if (!releaseReadme.includes(value)) errors.push(`release README is missing ${value}`)
  }
  const names = execFileSync("unzip", ["-Z1", archivePath], { encoding: "utf8" }).trim().split(/\r?\n/u).filter(Boolean)
  if (names.length !== manifest.artifact.regularFileCount) errors.push("archive file count mismatch")
  if (names.some((name) => name.startsWith("/") || name.split("/").includes("..") || /(^|\/)(?:\.git|node_modules|\.env|\.dsh)(?:\/|$)|\.(?:token|sqlite|log)$/iu.test(name))) errors.push("archive contains a private or unsafe path")
  if (!names.includes("package/dsh-plugin/LICENSE") || !names.includes("INSTALL.md") || !names.includes("package/README.md")) errors.push("archive is missing license, install guide, or README")
  const scratch = await mkdtemp(join(tmpdir(), "film-studio-verify-"))
  try {
    execFileSync("unzip", ["-q", archivePath, "-d", scratch], { stdio: "pipe" })
    const bundledPackage = JSON.parse(await readFile(join(scratch, "package", "package.json"), "utf8"))
    const installGuide = await readFile(join(scratch, "INSTALL.md"), "utf8")
    const readme = await readFile(join(scratch, "package", "README.md"), "utf8")
    const pluginReadme = await readFile(join(scratch, "package", "dsh-plugin", "README.md"), "utf8")
    if (bundledPackage.version !== version) errors.push("archive package version mismatch")
    for (const [label, content] of [["INSTALL", installGuide], ["README", readme], ["plugin README", pluginReadme]]) {
      if (!content.includes(version) || !content.includes(tag)) errors.push(`${label} version/tag mismatch`)
    }
    for (const [label, content] of [["INSTALL", installGuide], ["README", readme], ["plugin README", pluginReadme]]) {
      if (!content.includes(manifest.artifact.sha256Url) || !content.includes("MIT")) errors.push(`${label} checksum/license link mismatch`)
    }
    if (!readme.includes(manifest.source.repository) || !pluginReadme.includes(manifest.source.repository)) errors.push("source repository link missing")
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
  if (errors.length) throw new Error(errors.join("; "))
  console.log(JSON.stringify({ verified: true, tag, archive: archiveName, bytes: archiveBytes.length, sha256: digest }, null, 2))
}

if (mode === "verify") await verify()
else await build()
