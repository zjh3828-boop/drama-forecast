// 提交前自查：仓库里不应出现你的项目数据
// 用法：node privacy.mjs（或用 DSH 的 node 执行）
// 可选：在插件目录放一个 .data-markers（每行一个词，例如剧名），脚本会额外按这些词扫描；该文件已被 .gitignore 忽略。
import { readdir, readFile, stat } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))
const skipDirs = new Set(['.git', 'node_modules', 'locale'])
const dataFile = /^(播放量-.*\.(txt|docx)|短剧跑量-.*\.(docx|txt|xlsx))$/
const maxBytes = 1024 * 1024

async function walk(dir) {
  const out = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (skipDirs.has(entry.name)) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...(await walk(full)))
    else out.push(full)
  }
  return out
}

let markers = []
try {
  markers = (await readFile(join(root, '.data-markers'), 'utf8'))
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
} catch (error) {
  markers = []
}

const files = await walk(root)
const problems = []
for (const file of files) {
  const rel = relative(root, file)
  if (dataFile.test(rel)) problems.push(`导出文件出现在仓库目录：${rel}`)
  const info = await stat(file)
  if (info.size > maxBytes) problems.push(`文件过大（可能是数据）：${rel} ${(info.size / 1024 / 1024).toFixed(1)}MB`)
  if (markers.length) {
    const text = await readFile(file, 'utf8')
    for (const marker of markers) {
      if (text.includes(marker)) problems.push(`命中数据标记「${marker}」：${rel}`)
    }
  }
}

if (problems.length) {
  console.error('发现可疑内容，提交前请处理：')
  for (const line of problems) console.error(`- ${line}`)
  process.exit(1)
}
console.log(`仓库自查通过：${files.length} 个文件，未发现导出数据或数据标记。`)
