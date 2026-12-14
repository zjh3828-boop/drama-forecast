// 导出：生成 .docx（Word）和 .txt（播放量原始数据）
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { analyzeSnapshots, dailyFromSnapshots, estimateFromSnapshots } from './model.mjs'

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function pad2(value) {
  return String(value).padStart(2, '0')
}

function fmtTime(iso) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

function fmtWan(value) {
  const num = Number(value) || 0
  return `${(num / 1e4).toFixed(2)} 万`
}

// ── 极简 ZIP（store，无压缩） ────────────────────────────────
const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i += 1) {
    let c = i
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[i] = c >>> 0
  }
  return table
})()

function crc32(buffer) {
  let crc = 0xffffffff
  for (let i = 0; i < buffer.length; i += 1) crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function zip(files) {
  const chunks = []
  const central = []
  let offset = 0
  for (const file of files) {
    const name = Buffer.from(file.name, 'utf8')
    const data = Buffer.from(file.data)
    const crc = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(0, 8)
    local.writeUInt16LE(0, 10)
    local.writeUInt16LE(0, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)
    chunks.push(local, name, data)
    const cd = Buffer.alloc(46)
    cd.writeUInt32LE(0x02014b50, 0)
    cd.writeUInt16LE(20, 4)
    cd.writeUInt16LE(20, 6)
    cd.writeUInt16LE(0x0800, 8)
    cd.writeUInt16LE(0, 10)
    cd.writeUInt16LE(0, 12)
    cd.writeUInt16LE(0, 14)
    cd.writeUInt32LE(crc, 16)
    cd.writeUInt32LE(data.length, 20)
    cd.writeUInt32LE(data.length, 24)
    cd.writeUInt16LE(name.length, 28)
    cd.writeUInt16LE(0, 30)
    cd.writeUInt16LE(0, 32)
    cd.writeUInt16LE(0, 34)
    cd.writeUInt16LE(0, 36)
    cd.writeUInt32LE(0, 38)
    cd.writeUInt32LE(offset, 42)
    central.push(Buffer.concat([cd, name]))
    offset += local.length + name.length + data.length
  }
  const centralBuf = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(0, 4)
  end.writeUInt16LE(0, 6)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(centralBuf.length, 12)
  end.writeUInt32LE(offset, 16)
  end.writeUInt16LE(0, 20)
  return Buffer.concat([...chunks, centralBuf, end])
}

// ── DOCX 组装 ────────────────────────────────────────────────
function run(text, options = {}) {
  const size = options.size || 21
  const bold = options.bold ? '<w:b/>' : ''
  const color = options.color ? `<w:color w:val="${options.color}"/>` : ''
  return `<w:r><w:rPr>${bold}${color}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr><w:t xml:space="preserve">${esc(text)}</w:t></w:r>`
}

function para(text, options = {}) {
  const spacing = options.after === false ? '<w:spacing w:after="0"/>' : ''
  const align = options.center ? '<w:jc w:val="center"/>' : ''
  return `<w:p><w:pPr>${spacing}${align}</w:pPr>${run(text, options)}</w:p>`
}

function heading(text, level = 1) {
  const size = level === 1 ? 32 : 26
  return `<w:p><w:pPr><w:spacing w:before="240" w:after="120"/></w:pPr>${run(text, { bold: true, size })}</w:p>`
}

function table(rows, widths) {
  const grid = widths.map((width) => `<w:gridCol w:w="${width}"/>`).join('')
  const trs = rows
    .map((row, rowIndex) => {
      const cells = row
        .map((cell, cellIndex) => {
          const width = widths[cellIndex] || 2000
          return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr><w:p>${run(String(cell), { bold: rowIndex === 0, size: 19 })}</w:p></w:tc>`
        })
        .join('')
      return `<w:tr>${cells}</w:tr>`
    })
    .join('')
  return `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders><w:top w:val="single" w:sz="4" w:color="BFBFBF"/><w:bottom w:val="single" w:sz="4" w:color="BFBFBF"/><w:insideH w:val="single" w:sz="4" w:color="D9D9D9"/></w:tblBorders></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${trs}</w:tbl>${`<w:p/>`}`
}

function buildDocumentXml(project) {
  const snapshots = (Array.isArray(project.snapshots) ? project.snapshots : [])
    .filter((row) => row && Number.isFinite(new Date(row.t).getTime()) && Number.isFinite(Number(row.total)))
    .sort((a, b) => new Date(a.t) - new Date(b.t))
  const live = analyzeSnapshots(snapshots)
  const daily = dailyFromSnapshots(snapshots)
  const estimate = estimateFromSnapshots(snapshots)

  const meta = [
    ['剧名', project.name || '未命名'],
    ['分类', project.category || '未分类'],
    ['平台', project.platform || 'douyin'],
    ['题材', project.genre || 'zhanshen'],
    ['集数', String(project.episodes || 70)],
    ['置顶', project.pinned ? '是' : '否'],
    ['记录条数', String(snapshots.length)],
    ['导出时间', fmtTime(new Date().toISOString())],
  ]
  const liveRows = [
    ['项目', '数值'],
    ['最新累计', live.last ? fmtWan(live.last.total) : '—'],
    ['最新记录时间', live.last ? fmtTime(live.last.t) : '—'],
    ['较上次增量', live.today !== undefined ? fmtWan(live.today) : '—'],
    ['最近速度', live.last_rate ? `${(live.last_rate / 1e4).toFixed(2)} 万/分钟` : '—'],
    ['今日记录次数', String(live.today_count || 0)],
    ['30 天落点', fmtWan(estimate.final || 0)],
  ]
  const dailyRows = [['日期', '当日新增']].concat(daily.map((row) => [row.date, fmtWan(row.plays)]))
  const recordRows = [['时间', '总播放', '较上次', '万/分钟', '来源']].concat(
    snapshots.map((row, index) => {
      const prev = index > 0 ? snapshots[index - 1] : null
      const minutes = prev ? (new Date(row.t) - new Date(prev.t)) / 60000 : 0
      const delta = prev ? Number(row.total) - Number(prev.total) : null
      const rate = prev && minutes > 0 ? (delta / minutes / 1e4).toFixed(2) : '—'
      return [
        fmtTime(row.t),
        fmtWan(row.total),
        delta === null ? '—' : fmtWan(delta),
        rate,
        row.inferred ? '推算' : '记录',
      ]
    }),
  )

  const body = [
    `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${run(project.name || '未命名', { bold: true, size: 36 })}</w:p>`,
    `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${run('短剧跑量数据分析报告', { size: 22, color: '808080' })}</w:p>`,
    heading('一、项目信息'),
    table(meta, [2400, 4800]),
    heading('二、核心指标'),
    table(liveRows, [2800, 4400]),
    heading('三、逐日数据'),
    dailyRows.length > 1 ? table(dailyRows, [3000, 3600]) : para('暂无可比逐日数据。'),
    heading('四、全部记录'),
    recordRows.length > 1 ? table(recordRows, [2600, 1900, 1900, 1500, 1200]) : para('暂无记录。'),
    heading('五、说明'),
    para('1. 播放量数据以「当前总播放量」为准，单位按万换算。'),
    para('2. 每日数据取当天最后一条记录；00:30 以内的记录归入前一天。'),
    para('3. 30 天落点为「发布后第 30 天」的解析估算，仅供比较，不是精确预测。'),
  ].join('')

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="851" w:footer="992" w:gutter="0"/></w:sectPr></w:body></w:document>`
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`

const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`

const DOC_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="宋体"/><w:sz w:val="21"/><w:szCs w:val="21"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults></w:styles>`

function buildDocx(project) {
  return zip([
    { name: '[Content_Types].xml', data: CONTENT_TYPES },
    { name: '_rels/.rels', data: RELS },
    { name: 'word/document.xml', data: buildDocumentXml(project) },
    { name: 'word/_rels/document.xml.rels', data: DOC_RELS },
    { name: 'word/styles.xml', data: STYLES },
  ])
}

function buildTxt(project) {
  const snapshots = (Array.isArray(project.snapshots) ? project.snapshots : [])
    .filter((row) => row && Number.isFinite(new Date(row.t).getTime()) && Number.isFinite(Number(row.total)))
    .sort((a, b) => new Date(a.t) - new Date(b.t))
  const daily = dailyFromSnapshots(snapshots)
  const lines = [
    `剧名：${project.name || '未命名'}`,
    `分类：${project.category || '未分类'}`,
    `平台：${project.platform || 'douyin'} / 题材：${project.genre || 'zhanshen'} / 集数：${project.episodes || 70}`,
    `导出时间：${fmtTime(new Date().toISOString())}`,
    `记录条数：${snapshots.length}`,
    '',
    '【原始记录】',
    '时间\t总播放(次)\t总播放(万)\t来源',
  ]
  for (const row of snapshots) {
    lines.push(`${fmtTime(row.t)}\t${Number(row.total)}\t${(Number(row.total) / 1e4).toFixed(2)}\t${row.inferred ? '推算' : '记录'}`)
  }
  lines.push('', '【逐日新增】', '日期\t当日新增(次)\t当日新增(万)')
  for (const row of daily) {
    lines.push(`${row.date}\t${row.plays}\t${(row.plays / 1e4).toFixed(2)}`)
  }
  return lines.join('\r\n') + '\r\n'
}

export async function exportProject(body) {
  const project = body && body.project
  const dir = body && body.dir
  if (!project || typeof project !== 'object') throw new Error('缺少项目数据')
  if (!dir || typeof dir !== 'string' || !dir.trim()) throw new Error('缺少导出目录')
  const name = String(project.name || '未命名').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40)
  const now = new Date()
  const stamp = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`
  await mkdir(dir, { recursive: true })
  const docxPath = join(dir, `短剧跑量-${name}-${stamp}.docx`)
  const txtPath = join(dir, `播放量-${name}-${stamp}.txt`)
  await writeFile(docxPath, buildDocx(project))
  await writeFile(txtPath, buildTxt(project), 'utf8')
  return { ok: true, docx: docxPath, txt: txtPath }
}
