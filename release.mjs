// 发版脚本：生成 version.json（含每个文件的 sha256）
// 用法：node release.mjs [--dsh 0.2.2-rc.5] [--notes "本次更新说明"]
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const pkg = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8'))

const args = process.argv.slice(2)
const argOf = (name, fallback) => {
  const i = args.indexOf(name)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}

const FILES = [
  'index.js',
  'browser.mjs',
  'usage.mjs',
  'export.mjs',
  'model.mjs',
  'ui.js',
  'client.js',
  'build-client.mjs',
  'smoke.mjs',
  'integration.mjs',
  'privacy.mjs',
  'release.mjs',
  'package.json',
  'cordis.patch.yml',
  'icon.svg',
  'LICENSE',
  'DISCLAIMER.md',
  'locale/en.json',
  'locale/zh.json',
  'README.md',
]

const files = {}
for (const rel of FILES) {
  const full = join(here, rel)
  try {
    statSync(full)
  } catch {
    continue
  }
  files[rel] = createHash('sha256').update(readFileSync(full)).digest('hex')
}

const manifest = {
  version: pkg.version,
  dsh: argOf('--dsh', '0.2.2-rc.5'),
  releasedAt: new Date().toISOString().slice(0, 10),
  notes: argOf('--notes', pkg.description || ''),
  files,
}

writeFileSync(join(here, 'version.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8')
console.log(JSON.stringify({ ok: true, version: manifest.version, dsh: manifest.dsh, files: Object.keys(files).length }))
