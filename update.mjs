// 自更新：优先走 GitHub API（不吃 raw CDN 缓存），失败退回 raw
import { createHash } from 'node:crypto'
import { mkdir, writeFile, copyFile, readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'

const REPO = 'zjh3828-boop/drama-forecast'
const BRANCH = 'main'
const RAW = `https://raw.githubusercontent.com/${REPO}/${BRANCH}`
const API = `https://api.github.com/repos/${REPO}/contents`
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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function tryApi(rel) {
  const res = await fetch(`${API}/${rel}?ref=${BRANCH}&t=${Date.now()}`, {
    headers: {
      accept: 'application/vnd.github+json',
      'user-agent': 'drama-forecast-updater',
      'cache-control': 'no-cache',
    },
    signal: AbortSignal.timeout(20000),
  })
  if (!res.ok) throw new Error(`API HTTP ${res.status}`)
  const data = await res.json()
  if (!data || typeof data.content !== 'string') throw new Error('API 返回缺少 content')
  return Buffer.from(data.content, 'base64')
}

async function tryRaw(rel) {
  const res = await fetch(`${RAW}/${rel}?t=${Date.now()}`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  })
  if (!res.ok) throw new Error(`raw HTTP ${res.status}`)
  return Buffer.from(await res.text(), 'utf8')
}

async function download(rel) {
  let lastError = null
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return { buf: await tryApi(rel), source: 'api' }
    } catch (error) {
      lastError = error
    }
    await sleep(500)
  }
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return { buf: await tryRaw(rel), source: 'raw' }
    } catch (error) {
      lastError = error
    }
    await sleep(500)
  }
  throw new Error(`下载 ${rel} 失败：${(lastError && lastError.message) || '网络错误'}`)
}

export async function checkUpdate() {
  const pkg = JSON.parse(await readFile(join(HERE, 'package.json'), 'utf8'))
  const { buf, source } = await download('version.json')
  const manifest = JSON.parse(buf.toString('utf8'))
  return {
    ok: true,
    repo: REPO,
    current: pkg.version,
    latest: manifest.version,
    dsh: manifest.dsh,
    notes: manifest.notes,
    releasedAt: manifest.releasedAt,
    updateAvailable: compareVersion(manifest.version, pkg.version) > 0,
    source,
  }
}

export async function applyUpdate() {
  const info = await checkUpdate()
  if (!info.updateAvailable) {
    return { ...info, message: '已经是最新版本' }
  }
  const { buf: manifestBuf } = await download('version.json')
  const manifest = JSON.parse(manifestBuf.toString('utf8'))
  const backupDir = join(homedir(), '.dsh', 'drama-forecast-backup', `${info.current}-${Date.now()}`)
  const files = manifest.files && typeof manifest.files === 'object' ? manifest.files : {}
  const written = []
  for (const [rel, expected] of Object.entries(files)) {
    if (rel.includes('..') || rel.startsWith('/') || rel.startsWith('\\')) throw new Error(`非法路径：${rel}`)
    const { buf } = await download(rel)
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
