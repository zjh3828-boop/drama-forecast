// 自更新：从 GitHub raw 拉取 version.json 和文件
import { createHash } from 'node:crypto'
import { mkdir, writeFile, copyFile, readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'

const REPO = 'zjh3828-boop/drama-forecast'
const BRANCH = 'main'
const RAW = `https://raw.githubusercontent.com/${REPO}/${BRANCH}`
const HERE = dirname(fileURLToPath(import.meta.url))

function compareVersion(a, b) {
  const pa = String(a).split(/[.+-]/).map((n) => Number(n) || 0)
  const pb = String(b).split(/[.+-]/).map((n) => Number(n) || 0)
  const len = Math.max(pa.length, pb.length)
  for (let i = 0; i < len; i += 1) {
    const x = pa[i] || 0
    const y = pb[i] || 0
    if (x !== y) return x > y ? 1 : -1
  }
  return 0
}

async function fetchText(url) {
  let lastError = null
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(20000) })
      if (res.ok) return await res.text()
      lastError = new Error(`HTTP ${res.status}`)
    } catch (error) {
      lastError = error
    }
    await new Promise((resolve) => setTimeout(resolve, 800))
  }
  throw new Error(`访问 GitHub 失败：${(lastError && lastError.message) || '超时'}`)
}

async function readManifest() {
  return JSON.parse(await fetchText(`${RAW}/version.json?t=${Date.now()}`))
}

export async function checkUpdate() {
  const pkg = JSON.parse(await readFile(join(HERE, 'package.json'), 'utf8'))
  const manifest = await readManifest()
  return {
    ok: true,
    repo: REPO,
    current: pkg.version,
    latest: manifest.version,
    dsh: manifest.dsh,
    notes: manifest.notes,
    releasedAt: manifest.releasedAt,
    updateAvailable: compareVersion(manifest.version, pkg.version) > 0,
  }
}

export async function applyUpdate() {
  const info = await checkUpdate()
  if (!info.updateAvailable) {
    return { ...info, message: '已经是最新版本' }
  }
  const manifest = await readManifest()
  const backupDir = join(homedir(), '.dsh', 'drama-forecast-backup', `${info.current}-${Date.now()}`)
  const files = manifest.files && typeof manifest.files === 'object' ? manifest.files : {}
  const written = []
  for (const [rel, expected] of Object.entries(files)) {
    if (rel.includes('..') || rel.startsWith('/') || rel.startsWith('\\')) throw new Error(`非法路径：${rel}`)
    const text = await fetchText(`${RAW}/${rel}?t=${Date.now()}`)
    const buf = Buffer.from(text, 'utf8')
    const hash = createHash('sha256').update(buf).digest('hex')
    if (expected && hash !== expected) throw new Error(`文件校验失败：${rel}`)
    const dest = join(HERE, rel)
    if (existsSync(dest)) {
      const backup = join(backupDir, rel)
      await mkdir(dirname(backup), { recursive: true })
      await copyFile(dest, backup)
    }
    await mkdir(dirname(dest), { recursive: true })
    await writeFile(dest, buf)
    written.push(rel)
  }
  return {
    ok: true,
    version: info.latest,
    restart: true,
    backup: backupDir,
    files: written.length,
    message: '已更新，请重启 DSH 生效',
  }
}
