// 面板 UI：项目列表 + 单剧实时详情（由 build-client.mjs 与 model.mjs 一起内联进 client.js）
// 作用域内已有：h、React、runForecast、estimateFromSeries、analyzeSnapshots、dailyFromSnapshots、
// fmtPlays、fmtPct、tierOf、tierLabel、phaseLabel、TIER1、TIER2、TIER3、PLATFORMS、GENRES

const PROJECTS_KEY = 'drama-forecast/projects/v1'
const HISTORY_KEY = 'drama-forecast/history/v5'
const LEGACY_SERIES_KEY = 'drama-forecast/series/v1'
const COLLECT_MODE_KEY = 'drama-forecast/collect-mode/v1'

function loadCollectMode() {
  try {
    return window.localStorage.getItem(COLLECT_MODE_KEY) === 'search' ? 'search' : 'favorites'
  } catch (error) {
    return 'favorites'
  }
}

function saveCollectMode(mode) {
  try {
    window.localStorage.setItem(COLLECT_MODE_KEY, mode === 'search' ? 'search' : 'favorites')
  } catch (error) {
    /* ignore */
  }
}
const CATEGORY_PRESETS = ['在更', '已完结', '储备', '未分类']

function fmtCompact(value) {
  const n = Number(value) || 0
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`
  return String(Math.round(n))
}

// 剧名相似度：编辑距离归一化，用来容忍错别字
function similarity(a, b) {
  const left = String(a || '')
  const right = String(b || '')
  if (!left || !right) return 0
  if (left === right) return 1
  const rows = left.length + 1
  const cols = right.length + 1
  let previous = new Array(cols)
  let current = new Array(cols)
  for (let j = 0; j < cols; j += 1) previous[j] = j
  for (let i = 1; i < rows; i += 1) {
    current[0] = i
    for (let j = 1; j < cols; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost)
    }
    const swap = previous
    previous = current
    current = swap
  }
  return 1 - previous[cols - 1] / Math.max(left.length, right.length)
}

// 合并快照：同一分钟覆盖，按时间排序；默认拒绝倒退，手动修正时可放行
function mergeSnapshots(base, adds, options = {}) {
  const minuteKey = (iso) => Math.floor(new Date(iso).getTime() / 60000)
  const map = new Map()
  for (const row of base || []) map.set(minuteKey(row.t), row)
  for (const row of adds || []) map.set(minuteKey(row.t), row)
  const sorted = Array.from(map.values()).sort((a, b) => new Date(a.t) - new Date(b.t))
  if (!options.allowDecrease) {
    for (let i = 1; i < sorted.length; i += 1) {
      if (Number(sorted[i].total) < Number(sorted[i - 1].total)) {
        return {
          error: `序列会倒退：${fmtFullDateTime(sorted[i].t)} ${fmtPlays(sorted[i].total)} 小于前一条 ${fmtPlays(sorted[i - 1].total)}`,
        }
      }
    }
  }
  return { next: sorted, dropped: 0 }
}

const S = {
  page: { padding: '20px 16px 40px', maxWidth: 960, margin: '0 auto', color: 'var(--dsw-alias-label-primary)', fontSize: 14, lineHeight: 1.55 },
  h1: { fontSize: 20, fontWeight: 600, margin: '0 0 4px' },
  sub: { fontSize: 13, color: 'var(--dsw-alias-label-secondary)', margin: '0 0 16px' },
  card: { background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid var(--dsw-alias-border-l1)', borderRadius: 12, padding: '14px 16px', marginBottom: 14 },
  cardTitle: { fontSize: 14, fontWeight: 600, margin: '0 0 10px' },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12 },
  field: { display: 'flex', flexDirection: 'column', gap: 6 },
  label: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' },
  input: { background: 'var(--dsw-alias-bg-base)', border: '1px solid var(--dsw-alias-border-l2)', borderRadius: 8, padding: '7px 10px', color: 'var(--dsw-alias-label-primary)', fontSize: 14, width: '100%', boxSizing: 'border-box', fontFamily: 'inherit' },
  textarea: { background: 'var(--dsw-alias-bg-base)', border: '1px solid var(--dsw-alias-border-l2)', borderRadius: 8, padding: '9px 10px', color: 'var(--dsw-alias-label-primary)', fontSize: 13, width: '100%', boxSizing: 'border-box', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', lineHeight: 1.6, resize: 'vertical' },
  primary: { background: 'var(--dsw-alias-brand-primary)', color: 'var(--dsw-alias-label-primary-inverted, #ffffff)', border: 'none', borderRadius: 8, padding: '8px 20px', fontSize: 14, fontWeight: 500, cursor: 'pointer' },
  ghost: { background: 'transparent', color: 'var(--dsw-alias-label-secondary)', border: '1px solid var(--dsw-alias-border-l2)', borderRadius: 8, padding: '8px 14px', fontSize: 13, cursor: 'pointer' },
  row: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  hint: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)', marginTop: 6 },
  chip: { display: 'inline-block', padding: '2px 8px', borderRadius: 999, fontSize: 11.5, border: '1px solid var(--dsw-alias-border-l2)', color: 'var(--dsw-alias-label-secondary)' },
  notice: { fontSize: 12.5, color: 'var(--dsw-alias-state-warn-primary)', marginBottom: 10 },
  error: { fontSize: 12.5, color: 'var(--dsw-alias-state-error-primary)', marginBottom: 10 },
  projectRow: { display: 'block', width: '100%', textAlign: 'left', background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid var(--dsw-alias-border-l1)', borderRadius: 10, padding: '10px 12px', marginBottom: 8, cursor: 'pointer', color: 'inherit', font: 'inherit' },
  th: { fontSize: 11.5, color: 'var(--dsw-alias-label-secondary)', textAlign: 'right', fontWeight: 400 },
  td: { fontSize: 12.5, textAlign: 'right', fontVariantNumeric: 'tabular-nums', padding: '4px 0' },
  big: { fontSize: 22, fontWeight: 650, fontVariantNumeric: 'tabular-nums' },
}

function nf(value) {
  const n = Number(String(value ?? '').replace(/[,，]/g, ''))
  return Number.isFinite(n) ? n : NaN
}

function pad2(v) {
  return String(v).padStart(2, '0')
}

function fmtClock(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

function fmtDateTime(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

function fmtFullDateTime(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

function todayInput() {
  const d = new Date()
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

function nowInput() {
  const d = new Date()
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

function toLocalInput(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return nowInput()
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

function statusLabel(status) {
  if (status === 'accelerating') return '加速'
  if (status === 'slowing') return '放缓'
  if (status === 'steady') return '平稳'
  return '数据不足'
}

function statusColor(status) {
  if (status === 'accelerating') return 'var(--dsw-alias-state-success-primary)'
  if (status === 'slowing') return 'var(--dsw-alias-state-error-primary)'
  return 'var(--dsw-alias-label-secondary)'
}

function trendColor(trend) {
  if (trend === '偏强') return 'var(--dsw-alias-state-success-primary)'
  if (trend === '偏弱' || trend === '偏弱（峰值低估）') return 'var(--dsw-alias-state-error-primary)'
  return 'var(--dsw-alias-label-secondary)'
}

/** 粘贴：每行「日期 累计总播放(万)」；无日期按今天处理。 */
function parseTotals(text) {
  const rows = []
  let ignored = 0
  const base = new Date()
  let cursor = 0
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const dateMatch = line.match(/(\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?|\d{1,2}[-/.]\d{1,2}|\d{1,2}月\d{1,2}日?)/)
    const date = dateMatch ? dateMatch[1] : ''
    const rest = dateMatch ? line.replace(dateMatch[1], ' ') : line
    const match = rest.match(/(-?\d[\d,，]*(?:\.\d+)?)\s*(亿|万|w|千|k)?/i)
    if (!match) {
      ignored += 1
      continue
    }
    const value = Number(match[1].replace(/[,，]/g, ''))
    if (!Number.isFinite(value) || value <= 0) {
      ignored += 1
      continue
    }
    const unit = (match[2] || '').toLowerCase()
    const total = unit === '亿' ? value * 1e8 : unit === '万' || unit === 'w' ? value * 1e4 : unit === '千' || unit === 'k' ? value * 1e3 : value >= 10000 ? value : value * 1e4
    let when = null
    if (date) {
      const parts = date.match(/^(?:(\d{4})[-/.年])?(\d{1,2})[-/.月](\d{1,2})日?$/)
      if (parts) {
        const year = parts[1] ? Number(parts[1]) : base.getFullYear()
        const month = Number(parts[2])
        const day = Number(parts[3])
        const candidate = new Date(year, month - 1, day, 12, 0, 0)
        if (!Number.isNaN(candidate.getTime()) && candidate.getMonth() === month - 1) {
          // 不带年份的日期如果跑到未来，按去年算
          if (!parts[1] && candidate.getTime() - base.getTime() > 183 * 86400000) {
            candidate.setFullYear(year - 1)
          }
          when = candidate
        }
      }
    }
    if (!when) when = new Date(base.getTime() + cursor * 60000)
    rows.push({ t: when.toISOString(), total })
    cursor += 1
  }
  return { rows, ignored }
}

function isValidSnapshots(rows) {
  return Array.isArray(rows)
    ? rows
        .filter((row) => row && Number.isFinite(new Date(row.t).getTime()) && Number.isFinite(Number(row.total)) && Number(row.total) >= 0)
        .map((row) => ({ t: new Date(row.t).toISOString(), total: Number(row.total), inferred: Boolean(row.inferred) }))
    : []
}

function migrateSeries(series) {
  if (!Array.isArray(series) || !series.length) return []
  let running = 0
  return series
    .filter((row) => row && Number(row.plays) > 0)
    .map((row) => {
      running += Number(row.plays)
      const date = row.date && String(row.date).length >= 8 ? new Date(`${row.date}T12:00:00`) : new Date()
      return { t: (Number.isNaN(date.getTime()) ? new Date() : date).toISOString(), total: running }
    })
}

function loadProjects() {
  try {
    const raw = JSON.parse(window.localStorage.getItem(PROJECTS_KEY) || '[]')
    if (Array.isArray(raw) && raw.length) {
      return raw.map((project) => ({
        id: project.id || `p${Math.random().toString(36).slice(2, 8)}`,
        name: project.name || '未命名短剧',
        category: project.category || '在更',
        platform: project.platform || 'douyin',
        genre: project.genre || 'zhanshen',
        episodes: Number(project.episodes) || 70,
        snapshots: isValidSnapshots(project.snapshots && project.snapshots.length ? project.snapshots : migrateSeries(project.series)),
        pinned: Boolean(project.pinned),
        createdAt: project.createdAt || Date.now(),
        updatedAt: project.updatedAt || Date.now(),
      }))
    }
  } catch (error) {
    /* 落到迁移逻辑 */
  }
  try {
    const legacy = JSON.parse(window.localStorage.getItem(LEGACY_SERIES_KEY) || '{}') || {}
    const names = Object.keys(legacy)
    if (names.length) {
      const migrated = names.map((name, index) => ({
        id: `p${index}`,
        name,
        category: '在更',
        platform: 'douyin',
        genre: 'zhanshen',
        episodes: 70,
        snapshots: migrateSeries(legacy[name]),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }))
      saveProjects(migrated)
      return migrated
    }
  } catch (error) {
    /* 忽略 */
  }
  return []
}

function saveProjects(list) {
  try {
    window.localStorage.setItem(PROJECTS_KEY, JSON.stringify(list))
    return true
  } catch (error) {
    return false
  }
}

function loadHistory() {
  try {
    const raw = JSON.parse(window.localStorage.getItem(HISTORY_KEY) || '[]')
    if (!Array.isArray(raw)) return { list: [], damaged: 0 }
    const list = raw.filter((value) => value && value.snapshot && value.snapshot.result && Number.isFinite(Number(value.snapshot.result.p50)))
    return { list, damaged: raw.length - list.length }
  } catch (error) {
    return { list: [], damaged: 0 }
  }
}

function saveHistory(list) {
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(list))
    return true
  } catch (error) {
    return false
  }
}

function fingerprint(project, input) {
  return JSON.stringify([
    project.id,
    input.name,
    input.platform,
    input.genre,
    input.episodes,
    (input.daily || []).map((d) => [d.date, Math.round(d.plays)]),
  ])
}

function TrendChart(props) {
  const data = props.data || []
  const px = props.px || 24
  const scrollRef = props.scrollRef
  const [hover, setHover] = React.useState(-1)
  if (data.length < 2) {
    return h('div', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, '至少两天数据才能画趋势')
  }
  const H = 120
  const PAD = 10
  const W = Math.max(300, data.length * px)
  const maxTotal = Math.max.apply(null, data.map((d) => d.total).concat([1]))
  const maxDaily = Math.max.apply(null, data.map((d) => d.daily).concat([1]))
  const x = (i) => PAD + i * px + px / 2
  const yTotal = (v) => H - PAD - (v / maxTotal) * (H - PAD * 2)
  const yDaily = (v) => H - PAD - (v / maxDaily) * (H - PAD * 2)
  const totalPoints = data.map((d, i) => `${x(i).toFixed(1)},${yTotal(d.total).toFixed(1)}`).join(' ')
  const dailyPoints = data.map((d, i) => `${x(i).toFixed(1)},${yDaily(d.daily).toFixed(1)}`).join(' ')
  const active = hover >= 0 ? data[hover] : null
  const labelStep = Math.max(1, Math.ceil(44 / px))

  return h(
    'div',
    { ref: scrollRef, style: { overflowX: 'auto', overflowY: 'hidden', paddingBottom: 2 } },
    h(
      'div',
      { style: { position: 'relative', width: W } },
      h('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, 'aria-hidden': true },
        h('polyline', { points: totalPoints, fill: 'none', stroke: 'var(--dsw-alias-brand-primary)', strokeWidth: 2, strokeLinejoin: 'round', strokeLinecap: 'round' }),
        h('polyline', { points: dailyPoints, fill: 'none', stroke: 'var(--dsw-alias-state-success-primary)', strokeWidth: 2, strokeLinejoin: 'round', strokeLinecap: 'round', opacity: 0.85 }),
        active
          ? h('line', { x1: x(hover), y1: 0, x2: x(hover), y2: H, stroke: 'var(--dsw-alias-border-l2)', strokeWidth: 1, strokeDasharray: '3 3' })
          : null,
        data.map((d, i) =>
          h('rect', {
            key: `hit-${d.date}`,
            x: x(i) - px / 2,
            y: 0,
            width: px,
            height: H,
            fill: 'transparent',
            onMouseEnter: () => setHover(i),
            onMouseLeave: () => setHover(-1),
          }),
        ),
      ),
      h(
        'div',
        { style: { position: 'relative', height: 16 } },
        data.map((d, i) =>
          i % labelStep === 0 || i === data.length - 1
            ? h(
                'span',
                {
                  key: `label-${d.date}`,
                  style: {
                    position: 'absolute',
                    left: x(i),
                    transform: 'translateX(-50%)',
                    fontSize: 10.5,
                    color: 'var(--dsw-alias-label-secondary)',
                    whiteSpace: 'nowrap',
                  },
                },
                d.date.slice(5),
              )
            : null,
        ),
      ),
      active
        ? h(
            'div',
            {
              style: {
                position: 'absolute',
                top: 0,
                left: Math.min(W - 90, Math.max(90, x(hover))),
                transform: 'translateX(-50%)',
                background: 'var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-layer-2))',
                border: '1px solid var(--dsw-alias-border-l2)',
                borderRadius: 8,
                padding: '6px 9px',
                fontSize: 12,
                whiteSpace: 'nowrap',
                pointerEvents: 'none',
                zIndex: 2,
              },
            },
            h('div', { style: { fontWeight: 600 } }, active.date),
            h('div', null, `累计 ${fmtPlays(active.total)}`),
            h('div', null, active.first ? `首日累计 ${fmtPlays(active.daily)}` : `当日新增 +${fmtPlays(active.daily)}`),
          )
        : null,
    ),
  )
}

function Sparkline(props) {
  const rows = props.rows || []
  if (rows.length < 2) return null
  const width = 280
  const height = 56
  const max = rows.reduce((m, r) => Math.max(m, r.plays), 1)
  const points = rows
    .map((r, i) => {
      const x = (i / (rows.length - 1)) * (width - 8) + 4
      const y = height - 4 - (r.plays / max) * (height - 10)
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
  return h(
    'svg',
    { viewBox: `0 0 ${width} ${height}`, width: '100%', height: 56, preserveAspectRatio: 'none', 'aria-hidden': true },
    h('polyline', { points, fill: 'none', stroke: 'var(--dsw-alias-brand-primary)', strokeWidth: 2, strokeLinejoin: 'round', strokeLinecap: 'round' }),
  )
}

function Bar(props) {
  const v = Math.max(0, Math.min(1, props.value))
  return h(
    'div',
    { style: { display: 'flex', alignItems: 'center', gap: 10 } },
    h('div', { style: { width: 108, flex: '0 0 auto', fontSize: 12.5, color: 'var(--dsw-alias-label-secondary)' } }, props.label),
    h('div', { style: { flex: 1, minWidth: 50, height: 8, borderRadius: 999, background: 'var(--dsw-alias-bg-layer-2)', overflow: 'hidden' } },
      h('div', { style: { width: `${v * 100}%`, height: '100%', background: props.color, borderRadius: 999 } })),
    h('div', { style: { width: 48, flex: '0 0 auto', textAlign: 'right', fontSize: 12.5, fontVariantNumeric: 'tabular-nums' } }, fmtPct(v)),
  )
}

function Reach(props) {
  return h(
    'div',
    { style: { textAlign: 'center', padding: '10px 6px', borderRadius: 10, background: 'var(--dsw-alias-bg-layer-2)' } },
    h('div', { style: { fontSize: 20, fontWeight: 600, fontVariantNumeric: 'tabular-nums' } }, fmtPct(props.value)),
    h('div', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)', marginTop: 2 } }, props.label),
  )
}

function Field(props) {
  return h('label', { style: S.field }, h('span', { style: S.label }, props.label), props.children)
}

export function DramaSectionIcon(props) {
  const size = props && props.size ? props.size : 16
  return h(
    'svg',
    { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
    h('rect', { x: 3, y: 13, width: 4, height: 8, rx: 1, fill: 'currentColor', opacity: 0.55 }),
    h('rect', { x: 10, y: 9, width: 4, height: 12, rx: 1, fill: 'currentColor', opacity: 0.8 }),
    h('rect', { x: 17, y: 4, width: 4, height: 17, rx: 1, fill: 'currentColor' }),
  )
}

function ProjectList(props) {
  const { projects, onOpen, onCreate, onRemove, onPin, version } = props
  const [filter, setFilter] = React.useState('全部')
  const [updateInfo, setUpdateInfo] = React.useState(null)
  const [updating, setUpdating] = React.useState(false)
  const [usage, setUsage] = React.useState(null)

  React.useEffect(() => {
    if (typeof fetch !== 'function') return undefined
    let alive = true
    const load = () => {
      fetch('/api/drama-forecast/usage', { cache: 'no-store' })
        .then((res) => res.json())
        .then((data) => {
          if (alive && data && data.ok) setUsage(data)
        })
        .catch(() => {})
    }
    load()
    const timer = typeof window.setInterval === 'function' ? window.setInterval(load, 60000) : null
    return () => {
      alive = false
      if (timer) window.clearInterval(timer)
    }
  }, [])

  async function exportOne(project) {
    try {
      let dir = null
      if (typeof dramaPickDirectory === 'function') {
        try {
          dir = await dramaPickDirectory()
        } catch (error) {
          dir = null
        }
      }
      if (!dir && typeof window.prompt === 'function') {
        const typed = window.prompt('输入导出目录的完整路径（不存在的文件夹会自动创建）', '')
        if (!typed) return
        dir = typed
      }
      if (!dir) return
      const res = await fetch('/api/drama-forecast/export', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ dir, project }),
      })
      const data = await res.json()
      if (!data || !data.ok) throw new Error((data && data.message) || '导出失败')
      if (typeof window.alert === 'function') {
        window.alert(`已导出：\n${data.docx}\n${data.txt}`)
      }
    } catch (error) {
      if (typeof window.alert === 'function') {
        window.alert(`导出失败：${error && error.message ? error.message : error}`)
      }
    }
  }

  async function checkNow() {
    try {
      const res = await fetch('/api/drama-forecast/update/check', { cache: 'no-store' })
      const data = await res.json()
      setUpdateInfo(data && data.ok === false ? { ...data, error: true } : data)
    } catch (err) {
      setUpdateInfo({ ok: false, error: true, message: '检查失败：访问不了 GitHub，请稍后重试' })
    }
  }

  async function applyNow() {
    setUpdating(true)
    try {
      const res = await fetch('/api/drama-forecast/update/apply', { cache: 'no-store' })
      const data = await res.json()
      setUpdateInfo((prev) => ({ ...(prev || {}), ...data, applied: Boolean(data.ok) }))
    } catch (err) {
      setUpdateInfo((prev) => ({ ...(prev || {}), applied: false, message: '更新失败，请稍后重试' }))
    } finally {
      setUpdating(false)
    }
  }

  const categories = ['全部'].concat(Array.from(new Set(projects.map((p) => p.category || '未分类'))))
  const filtered = filter === '全部' ? projects : projects.filter((p) => (p.category || '未分类') === filter)
  const shown = filtered.slice().sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)))
  const summaries = React.useMemo(() => {
    const map = {}
    for (const project of projects) map[project.id] = estimateFromSnapshots(project.snapshots)
    return map
  }, [projects])

  const wallet = usage && usage.balance && Array.isArray(usage.balance.wallets) ? usage.balance.wallets[0] : null
  const bonus = usage && usage.balance && Array.isArray(usage.balance.bonus) ? usage.balance.bonus[0] : null
  const activeSession = usage && Array.isArray(usage.sessions) && usage.sessions.length
    ? usage.sessions.slice().sort((a, b) => Number(b.lastAt) - Number(a.lastAt))[0]
    : null
  const usageParts = []
  if (usage) {
    usageParts.push(wallet ? `余额 ¥${Number(wallet.balance).toFixed(2)}` : '余额 —')
    if (bonus && Number(bonus.balance) > 0) usageParts.push(`赠送 ¥${Number(bonus.balance).toFixed(2)}`)
    if (activeSession) {
      usageParts.push(`本项目 ${fmtCompact((activeSession.input || 0) + (activeSession.output || 0))} tok`)
    }
  }
  const usageText = usageParts.join(' · ')

  return h(
    'div',
    { style: S.page },
    h('div', { style: { ...S.row, marginBottom: 4 } },
      h('h1', { style: S.h1 }, '短剧跑量看板'),
      version ? h('span', { style: { ...S.chip, marginLeft: 2 } }, `v${version}`) : null,
      h('button', { style: { ...S.ghost, marginLeft: 'auto' }, onClick: checkNow, type: 'button' }, '检查更新'),
      h('button', { style: S.primary, onClick: onCreate, type: 'button' }, '＋ 新建项目'),
    ),
    h('p', { style: S.sub }, `${projects.length} 部剧在跟踪。点开一部，随时填当前总播放量。`),

    h('div', { style: { ...S.row, marginBottom: 12 } },
      categories.length > 1
        ? categories.map((cat) =>
            h('button', {
              key: cat,
              type: 'button',
              onClick: () => setFilter(cat),
              style: {
                ...S.chip,
                cursor: 'pointer',
                padding: '3px 10px',
                fontSize: 12,
                background: filter === cat ? 'var(--dsw-alias-brand-primary)' : 'transparent',
                color: filter === cat ? 'var(--dsw-alias-label-primary-inverted, #fff)' : 'var(--dsw-alias-label-secondary)',
                borderColor: filter === cat ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-border-l2)',
              },
            }, cat),
          )
        : null,
      usageText
        ? h('span', {
            style: { marginLeft: 'auto', fontSize: 12, color: 'var(--dsw-alias-label-secondary)', whiteSpace: 'nowrap' },
            title: activeSession
              ? `本项目会话：输入 ${activeSession.input} · 输出 ${activeSession.output} · 缓存命中 ${activeSession.cacheRead} · ${activeSession.messages} 次请求`
              : undefined,
          }, usageText)
        : null,
    ),

    shown.length === 0
      ? h('div', { style: S.card },
          h('div', { style: { fontSize: 14, marginBottom: 6 } }, '还没有项目'),
          h('div', { style: S.hint }, '点右上角「＋ 新建项目」，一部剧一个；之后随时填当前总播放量即可。'))
      : shown.map((project) =>
          h('div', { key: project.id, style: { position: 'relative' } },
            h('button', { style: { ...S.projectRow, paddingRight: 215 }, onClick: () => onOpen(project.id), type: 'button' },
              h('div', { style: { ...S.row, gap: 8 } },
                h('span', { style: { fontWeight: 600, fontSize: 14.5 } }, project.name),
                project.pinned ? h('span', { style: { ...S.chip, color: 'var(--dsw-alias-brand-primary)', borderColor: 'var(--dsw-alias-brand-primary)' } }, '置顶') : null,
                project.category ? h('span', { style: S.chip }, project.category) : null,
                h('span', { style: { marginLeft: 'auto', fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } },
                  summaries[project.id] && summaries[project.id].days ? `${summaries[project.id].days} 天 · ${phaseLabel(summaries[project.id].phase)}` : '还没数据'),
              ),
              h('div', { style: { fontSize: 12.5, color: 'var(--dsw-alias-label-secondary)', marginTop: 4 } },
                summaries[project.id] && summaries[project.id].days
                  ? `累计 ${fmtPlays(summaries[project.id].total)} · 昨日 ${fmtPlays(summaries[project.id].last)} · 环比 ${summaries[project.id].ratio === null ? '—' : fmtPct(summaries[project.id].ratio)} · 30 天落点 ~${fmtPlays(summaries[project.id].final)}`
                  : '点开记录第一次数据'),
            ),
            h('div', { style: { position: 'absolute', top: '50%', right: 10, transform: 'translateY(-50%)', display: 'flex', gap: 6 } },
              h('button', {
                type: 'button',
                onClick: (event) => {
                  event.stopPropagation()
                  exportOne(project)
                },
                style: {
                  background: 'transparent',
                  border: '1px solid var(--dsw-alias-border-l2)',
                  borderRadius: 6,
                  color: 'var(--dsw-alias-label-secondary)',
                  cursor: 'pointer',
                  fontSize: 12,
                  padding: '4px 9px',
                  lineHeight: 1.4,
                  whiteSpace: 'nowrap',
                },
                'aria-label': '导出项目数据',
              }, '导出'),
              h('button', {
                type: 'button',
                onClick: (event) => {
                  event.stopPropagation()
                  onPin(project.id)
                },
                style: {
                  background: project.pinned ? 'var(--dsw-alias-brand-primary)' : 'transparent',
                  border: `1px solid ${project.pinned ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-border-l2)'}`,
                  borderRadius: 6,
                  color: project.pinned ? 'var(--dsw-alias-label-primary-inverted, #fff)' : 'var(--dsw-alias-label-secondary)',
                  cursor: 'pointer',
                  fontSize: 12,
                  padding: '4px 9px',
                  lineHeight: 1.4,
                  whiteSpace: 'nowrap',
                },
                'aria-label': project.pinned ? '取消置顶' : '置顶项目',
              }, project.pinned ? '取消置顶' : '置顶'),
              h('button', {
                type: 'button',
                onClick: (event) => {
                  event.stopPropagation()
                  if (window.confirm(`删除「${project.name}」？数据不可恢复。`)) onRemove(project.id)
                },
                style: {
                  background: 'transparent',
                  border: '1px solid var(--dsw-alias-border-l2)',
                  borderRadius: 6,
                  color: 'var(--dsw-alias-label-secondary)',
                  cursor: 'pointer',
                  fontSize: 12,
                  padding: '4px 9px',
                  lineHeight: 1.4,
                },
                'aria-label': '删除项目',
              }, '删除'),
            ),
          ),
        ),

    h('div', { style: { marginTop: 18, padding: '10px 2px 0', borderTop: '1px solid var(--dsw-alias-border-l1)', fontSize: 11.5, color: 'var(--dsw-alias-label-secondary)', lineHeight: 1.75 } },
      h('div', null, '本插件仅作技术辅助：播放量可能滞后，趋势与概率为估算，不构成投放或投资建议；自动抓取需遵守平台协议与当地法律，账号风险由使用者承担。'),
      h('a', {
        href: 'https://github.com/zjh3828-boop/drama-forecast/blob/main/DISCLAIMER.md',
        target: '_blank',
        rel: 'noreferrer',
        style: { color: 'var(--dsw-alias-brand-primary)', textDecoration: 'none' },
      }, '查看完整免责声明 →'),
    ),

    updateInfo
      ? h('div', { style: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 60 } },
          h('div', { style: { background: 'var(--dsw-alias-bg-layer-1)', borderRadius: 14, padding: '20px 22px', width: 360, color: 'var(--dsw-alias-label-primary)', boxShadow: '0 12px 40px rgba(0,0,0,0.35)' } },
            h('div', { style: { fontSize: 15, fontWeight: 600, marginBottom: 10 } }, '版本更新'),
            updateInfo.error
              ? h('div', { style: { fontSize: 13, color: 'var(--dsw-alias-state-error-primary)' } }, updateInfo.message)
              : h('div', null,
                  h('div', { style: { fontSize: 13, marginBottom: 6 } },
                    `当前 v${updateInfo.current || '?'} · 最新 v${updateInfo.latest || '?'}`),
                  updateInfo.notes
                    ? h('div', { style: { fontSize: 12.5, color: 'var(--dsw-alias-label-secondary)', lineHeight: 1.6, marginBottom: 6 } }, updateInfo.notes)
                    : null,
                  h('div', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)', marginBottom: 10 } },
                    `对应 DSH ${updateInfo.dsh || '—'}${updateInfo.releasedAt ? ` · ${updateInfo.releasedAt}` : ''}`),
                  updateInfo.applied
                    ? h('div', { style: { fontSize: 13, color: 'var(--dsw-alias-state-success-primary)', lineHeight: 1.6 } },
                        updateInfo.message || '已更新，请重启 DSH 生效')
                    : updateInfo.updateAvailable
                      ? h('button', { style: S.primary, onClick: applyNow, disabled: updating, type: 'button' }, updating ? '更新中…' : '立即更新')
                      : h('div', { style: { fontSize: 13 } }, '已经是最新版本'),
                ),
            h('div', { style: { ...S.row, marginTop: 14 } },
              h('button', { style: S.ghost, onClick: () => setUpdateInfo(null), type: 'button' }, '关闭'),
            ),
          ),
        )
      : null,
  )
}

function ProjectDetail(props) {
  const { project, onChange, onBack } = props
  const [quickTotal, setQuickTotal] = React.useState('')
  const [recordAt, setRecordAt] = React.useState(() => nowInput())
  const [showPaste, setShowPaste] = React.useState(false)
  const [pasteText, setPasteText] = React.useState('')
  const [pasteMsg, setPasteMsg] = React.useState('')
  const [result, setResult] = React.useState(null)
  const [error, setError] = React.useState('')
  const [copied, setCopied] = React.useState(false)
  const [recordedAt, setRecordedAt] = React.useState('')
  const [history, setHistory] = React.useState(() => loadHistory())
  const [collecting, setCollecting] = React.useState(false)
  const [collectMode, setCollectMode] = React.useState(() => loadCollectMode())
  function changeCollectMode(mode) {
    setCollectMode(mode)
    saveCollectMode(mode)
  }
  const modeBase = { border: '1px solid var(--dsw-alias-border-l2)', borderRadius: 999, padding: '4px 12px', fontSize: 12.5, cursor: 'pointer' }
  const modeOn = { ...modeBase, background: 'var(--dsw-alias-brand-primary)', color: 'var(--dsw-alias-label-primary-inverted, #ffffff)' }
  const modeOff = { ...modeBase, background: 'transparent', color: 'var(--dsw-alias-label-secondary)' }
  const [loginMsg, setLoginMsg] = React.useState('')
  const [loginStage, setLoginStage] = React.useState('idle')
  const [zoom, setZoom] = React.useState(24)
  const [rangeFrom, setRangeFrom] = React.useState('')
  const [rangeTo, setRangeTo] = React.useState('')
  const chartScrollRef = React.useRef(null)

  const historyRef = React.useRef(history)
  React.useEffect(() => {
    historyRef.current = history
  }, [history])

  const live = React.useMemo(() => analyzeSnapshots(project.snapshots), [project.snapshots])
  const daily = React.useMemo(() => dailyFromSnapshots(project.snapshots), [project.snapshots])
  const summary = React.useMemo(() => estimateFromSeries(daily), [daily])
  const chartData = React.useMemo(() => dailyTotals(project.snapshots), [project.snapshots])
  const chartFiltered = chartData.filter(
    (item) => (!rangeFrom || item.date >= rangeFrom) && (!rangeTo || item.date <= rangeTo),
  )
  const tableRows = project.snapshots
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => {
      const key = localDayKey(new Date(row.t).getTime())
      return (!rangeFrom || key >= rangeFrom) && (!rangeTo || key <= rangeTo)
    })
  const elapsedDays = React.useMemo(
    () => new Set(project.snapshots.map((row) => new Date(row.t).toDateString())).size,
    [project.snapshots],
  )
  const startIso = project.snapshots.length ? project.snapshots[0].t : ''

  function buildInput(days, totalNow) {
    const sum = days.reduce((acc, row) => acc + row.plays, 0)
    return {
      name: project.name,
      platform: project.platform,
      genre: project.genre,
      episodes: project.episodes,
      daily: days,
      baseline_plays: Math.max(0, (totalNow || 0) - sum),
      elapsed_days: elapsedDays,
      start_date: startIso,
    }
  }

  function recordEntry(input, fp, res) {
    const list = historyRef.current.list
    const last = list.slice().reverse().find((item) => item.projectId === project.id)
    if (last && last.fingerprint === fp) return
    const now = new Date().toISOString()
    const entry = {
      id: `${Date.now().toString(36)}`,
      at: now,
      projectId: project.id,
      name: project.name,
      fingerprint: fp,
      snapshot: {
        at: now,
        same_input: false,
        input: { platform: project.platform, genre: project.genre, episodes: project.episodes },
        result: { p50: res.quantiles.p50, tier_probs: res.tier_probs, reach: res.reach },
      },
    }
    const next = list.concat([entry])
    if (saveHistory(next)) {
      setHistory({ list: next, damaged: historyRef.current.damaged })
      setRecordedAt(now)
    }
  }

  function recompute(record, overrideDaily, overrideTotal) {
    try {
      const days = Array.isArray(overrideDaily) ? overrideDaily : daily
      const totalNow = Number.isFinite(overrideTotal) ? overrideTotal : live.last ? live.last.total : 0
      if (days.length < 3) {
        setResult(null)
        return
      }
      const input = buildInput(days, totalNow)
      const fp = fingerprint(project, input)
      const last = historyRef.current.list.slice().reverse().find((item) => item.projectId === project.id)
      if (last) input.previous = last.fingerprint === fp ? { ...last.snapshot, same_input: true } : last.snapshot
      const next = runForecast(input)
      setResult(next)
      setError('')
      if (record) recordEntry(input, fp, next)
    } catch (err) {
      setError(`推演失败：${err && err.message ? err.message : String(err)}`)
    }
  }

  React.useEffect(() => {
    const timer = window.setTimeout(() => recompute(false), 300)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.name, project.platform, project.genre, project.episodes, project.snapshots])

  React.useEffect(() => {
    const el = chartScrollRef.current
    if (el) el.scrollLeft = el.scrollWidth
  }, [chartData.length, zoom])

  function addSnapshot() {
    const totalWan = nf(quickTotal)
    if (!(totalWan > 0)) {
      setPasteMsg('先填当前总播放量（万）。')
      return
    }
    const total = totalWan * 1e4
    const picked = new Date(recordAt)
    const when = Number.isNaN(picked.getTime()) || Math.abs(Date.now() - picked.getTime()) < 60000 ? new Date() : picked
    const merged = mergeSnapshots(project.snapshots, [{ t: when.toISOString(), total }], { allowDecrease: true })
    const filled = inferMissingCloses(merged.next)
    onChange({ snapshots: filled.merged })
    setQuickTotal('')
    setPasteMsg(filled.inferred.length ? `已补全 ${filled.inferred.length} 天收盘（缺的日期已补齐）` : '')
    recompute(true, dailyFromSnapshots(merged.next), total)
  }

  function applyPaste() {
    const { rows, ignored } = parseTotals(pasteText)
    if (!rows.length) {
      setPasteMsg('没识别出数字，换个写法再试。')
      return
    }
    const merged = mergeSnapshots(project.snapshots, rows, { allowDecrease: true })
    const filled = inferMissingCloses(merged.next)
    const next = filled.merged
    const added = next.length - project.snapshots.length
    onChange({ snapshots: next })
    setPasteText('')
    setPasteMsg(`已写入 ${rows.length} 条（新增 ${Math.max(0, added)} 条${ignored ? `，跳过 ${ignored} 行` : ''}）。`)
    const nextLive = analyzeSnapshots(next)
    recompute(true, dailyFromSnapshots(next), nextLive.last ? nextLive.last.total : 0)
  }

  function removeSnapshot(index) {
    const next = project.snapshots.filter((_, i) => i !== index)
    onChange({ snapshots: next })
    const nextLive = analyzeSnapshots(next)
    recompute(false, dailyFromSnapshots(next), nextLive.last ? nextLive.last.total : 0)
  }

  async function startLogin() {
    setLoginMsg('')
    setLoginStage('waiting')
    try {
      const res = await fetch('/api/drama-forecast/login', { cache: 'no-store' })
      const data = await res.json()
      if (!data || !data.ok) {
        setLoginStage('idle')
        setLoginMsg((data && data.message) || '打开抖音窗口失败')
        setPasteMsg('打开抖音窗口失败，稍后重试。')
      }
    } catch (err) {
      setLoginStage('idle')
      setLoginMsg('无法连接本地登录接口')
    }
  }

  React.useEffect(() => {
    if (loginStage !== 'waiting' && loginStage !== 'scanned') return undefined
    const timer = window.setInterval(async () => {
      try {
        const res = await fetch('/api/drama-forecast/login/status', { cache: 'no-store' })
        const data = await res.json()
        if (data && data.loggedIn) {
          setLoginStage('success')
          setPasteMsg('登录成功，正在抓取…')
          collectNow()
          window.setTimeout(() => setLoginStage('idle'), 1600)
          return
        }
        if (data && data.stage === 'scanned') setLoginStage('scanned')
        if (data && data.running === false) {
          setLoginStage('idle')
          setLoginMsg('登录窗口已关闭，再点一次「从抖音抓取并记录」重试。')
        }
      } catch (error) {
        /* 轮询失败下一轮再试 */
      }
    }, 1500)
    return () => window.clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loginStage])

  async function collectNow() {
    if (collecting) return
    setCollecting(true)
    setPasteMsg(
      collectMode === 'search'
        ? `正在抖音里搜索「#${String(project.name || '').replace(/^#+/, '')}」…（约 20~40 秒；如弹出滑块验证，请在浏览器窗口完成）`
        : '正在从抖音抓取，约 20 秒…',
    )
    try {
      const res = await fetch(
        `/api/drama-forecast/collect?name=${encodeURIComponent(project.name || '')}&mode=${collectMode === 'search' ? 'search' : 'favorites'}`,
        { cache: 'no-store' },
      )
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.json()
      if (data && data.login === false) {
        setPasteMsg('还没登录抖音，正在获取二维码…')
        await startLogin()
        return
      }
      if (data && data.needVerify) {
        setPasteMsg('抖音弹出了滑块验证：请在浏览器窗口完成，然后点「从抖音抓取并记录」再试一次。')
        return
      }
      if (!data || !data.ok) {
        setPasteMsg(`采集失败：${(data && (data.message || data.error)) || '未知原因'}`)
        return
      }
      const items = (Array.isArray(data.items) ? data.items : []).filter(
        (item) => item && Number.isFinite(Number(item.plays)),
      )
      const norm = (value) => String(value || '').replace(/[\s·:：,，.。!！?？…、（）()《》]/g, '')
      const target = norm(project.name)
      let hit = items.find((item) => norm(item.title) === target)
      let fuzzyScore = 0
      if (!hit && target) {
        const candidates = items.filter((item) => {
          const value = norm(item.title)
          return value && (value.includes(target) || target.includes(value))
        })
        if (candidates.length === 1) hit = candidates[0]
        else if (candidates.length > 1) {
          setPasteMsg(
            `抓到 ${candidates.length} 部名字相近的剧：${candidates.slice(0, 5).map((item) => item.title).join('、')}。把项目名写完整些再试。`,
          )
          return
        }
      }
      if (!hit && target) {
        // 容错：允许一个字的错别字（如「隐市并」vs「隐市井」）
        const scored = items
          .map((item) => ({ item, score: similarity(norm(item.title), target) }))
          .sort((a, b) => b.score - a.score)
        const best = scored[0]
        if (best && best.score >= 0.8) {
          hit = best.item
          fuzzyScore = best.score
        } else if (best && best.score >= 0.55) {
          setPasteMsg(
            `没找到「${project.name}」，最接近的是：${scored.slice(0, 3).map((entry) => `「${entry.item.title}」（${Math.round(entry.score * 100)}%）`).join('、')}。改一下项目名再试。`,
          )
          return
        }
      }
      if (!hit) {
        setPasteMsg(
          collectMode === 'search'
            ? `搜索了 ${Number(data.tried) || 0} 条视频，没找到与「${project.name}」匹配的短剧卡${Array.isArray(data.triedTitles) && data.triedTitles.length ? `（看到：${data.triedTitles.slice(0, 3).join('、')}）` : ''}。请确认剧名和抖音上一致（可以试试把项目名改成抖音里的完整剧名）。`
            : `采集到 ${items.length} 部剧（翻页 ${Number(data.rounds) || 1} 轮），但没找到「${project.name}」。确认收藏里有它，或把项目名改成和收藏完全一致。`,
        )
        return
      }
      const previousTotal = project.snapshots.length ? project.snapshots[project.snapshots.length - 1].total : null
      if (previousTotal && Number(hit.plays) >= previousTotal * 100) {
        setPasteMsg(
          `采到 ${hit.raw || fmtPlays(hit.plays)}，比上次的 ${fmtPlays(previousTotal)} 大 100 倍以上，基本是单位问题，先不记录。`,
        )
        return
      }
      const merged = mergeSnapshots(project.snapshots, [{ t: new Date().toISOString(), total: Number(hit.plays) }])
      if (merged.error) {
        const lastTotal = project.snapshots.length ? project.snapshots[project.snapshots.length - 1].total : 0
        const ratio = lastTotal > 0 ? Number(hit.plays) / lastTotal : 1
        setPasteMsg(
          ratio < 0.2
            ? `采到 ${hit.raw || fmtPlays(hit.plays)}，比上次的 ${fmtPlays(lastTotal)} 小很多（不到 20%）。多半是单位/口径不同，先不记录，请核对后再手动填。`
            : `采到 ${hit.raw || fmtPlays(hit.plays)}，比上次小，先不记录（可能是平台缓存）。`,
        )
        return
      }
      const filled = inferMissingCloses(merged.next)
      onChange({ snapshots: filled.merged })
      const delta = previousTotal === null ? null : Number(hit.plays) - previousTotal
      setPasteMsg(
        `已采集并记录 ${hit.raw || fmtPlays(hit.plays)}${delta !== null && delta > 0 ? `（较上次 +${fmtPlays(delta)}）` : ''}${fuzzyScore ? `；按相近剧名「${hit.title}」记录（${Math.round(fuzzyScore * 100)}%），建议把项目名改成一致` : ''}${filled.inferred.length ? `；补全 ${filled.inferred.length} 天收盘` : ''}`,
      )
      recompute(true, dailyFromSnapshots(merged.next), Number(hit.plays))
    } catch (err) {
      setPasteMsg(`采集失败：${err && err.message ? err.message : '无法连接本地采集接口'}`)
    } finally {
      setCollecting(false)
    }
  }

  function copyReport() {
    if (!result) return
    const done = () => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(result.markdown).then(done).catch(() => setCopied(false))
    }
  }

  const r = result
  const trend = r ? r.trend : null
  const lastInterval = live.intervals.length ? live.intervals[live.intervals.length - 1] : null
  const perMinute = Math.max(live.last_rate, 0) / 1e4
  const lastIsToday = live.last ? dataDayKey(live.last.t) === dataDayKey(Date.now()) : false
  React.useEffect(() => {
    if (!project.snapshots || !project.snapshots.length) return
    // 打开项目时按当前公式重算推算行（公式改了也能立刻修正旧数据）
    const filled = inferMissingCloses(project.snapshots)
    if (JSON.stringify(filled.merged) !== JSON.stringify(project.snapshots)) onChange({ snapshots: filled.merged })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.snapshots])
  const fused = project.snapshots.length ? fuseDailyClose(project.snapshots) : null

  return h(
    'div',
    { style: S.page },
    h('button', { style: { ...S.ghost, marginBottom: 12 }, onClick: onBack, type: 'button' }, '← 全部项目'),
    history.damaged > 0 ? h('div', { style: S.notice }, `本机历史里有 ${history.damaged} 条损坏记录，已跳过；不影响推演。`) : null,
    h('input', {
      value: project.name,
      onChange: (e) => onChange({ name: e.target.value }),
      style: { ...S.input, fontSize: 19, fontWeight: 600, border: 'none', background: 'transparent', padding: '2px 0', marginBottom: 2 },
      'aria-label': '剧名',
    }),
    h('div', { style: { ...S.grid, marginTop: 8, marginBottom: 14 } },
      h(Field, { label: '分类' },
        h('select', {
          style: S.input,
          value: CATEGORY_PRESETS.indexOf(project.category) >= 0 ? project.category : '__custom__',
          onChange: (e) => onChange({ category: e.target.value === '__custom__' ? '' : e.target.value }),
        },
          CATEGORY_PRESETS.map((item) => h('option', { key: item, value: item }, item)),
          h('option', { value: '__custom__' }, '自定义…'),
        ),
        CATEGORY_PRESETS.indexOf(project.category) >= 0
          ? null
          : h('input', { style: S.input, value: project.category, onChange: (e) => onChange({ category: e.target.value }), placeholder: '输入自定义分类', 'aria-label': '自定义分类' }),
      ),
      h(Field, { label: '平台' }, h('select', { style: S.input, value: project.platform, onChange: (e) => onChange({ platform: e.target.value }) }, Object.keys(PLATFORMS).map((key) => h('option', { key, value: key }, PLATFORMS[key].label)))),
      h(Field, { label: '题材' }, h('select', { style: S.input, value: project.genre, onChange: (e) => onChange({ genre: e.target.value }) }, Object.keys(GENRES).map((key) => h('option', { key, value: key }, GENRES[key].label)))),
      h(Field, { label: '集数' }, h('input', { style: S.input, value: project.episodes, onChange: (e) => onChange({ episodes: Number(nf(e.target.value)) || 70 }), inputMode: 'numeric' })),
    ),

    h('div', { style: S.card },
      h('div', { style: S.cardTitle }, '当前数据'),
      h('div', { style: { ...S.hint, marginTop: 0, marginBottom: 10 } }, '填「当前总播放量」+ 日期。同一天记多少次都行，按当天最后一条汇总。'),
      h('div', { style: { ...S.grid, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' } },
        h(Field, { label: '日期时间（可补录到分钟）' },
          h('div', { style: { display: 'flex', gap: 6, alignItems: 'stretch' } },
            h('input', { type: 'datetime-local', style: { ...S.input, flex: '1 1 auto', minWidth: 0, width: 'auto' }, value: recordAt, onChange: (e) => setRecordAt(e.target.value) }),
            h('button', { style: { ...S.ghost, flex: '0 0 auto', padding: '6px 10px', fontSize: 12.5, whiteSpace: 'nowrap' }, onClick: () => setRecordAt(nowInput()), type: 'button' }, '现在'),
          ),
        ),
        h(Field, { label: '当前总播放（万）' },
          h('div', { style: { display: 'flex', gap: 6, alignItems: 'stretch' } },
            h('input', { style: { ...S.input, flex: '1 1 auto', minWidth: 0, width: 'auto' }, value: quickTotal, onChange: (e) => setQuickTotal(e.target.value), inputMode: 'decimal', placeholder: '例如 1929' }),
            h('button', { style: { ...S.primary, flex: '0 0 auto', padding: '7px 16px', whiteSpace: 'nowrap' }, onClick: addSnapshot, type: 'button' }, '记录'),
          ),
        ),
      ),
      h('div', { style: { ...S.hint, marginTop: 8 } }, '同一天记多次只影响每分钟速度，当天总量取最后一条。'),
      pasteMsg ? h('div', { style: S.hint }, pasteMsg) : null,

      live.count >= 1
        ? h('div', { style: { marginTop: 12, padding: '12px 14px', borderRadius: 10, background: 'var(--dsw-alias-bg-layer-2)' } },
            h('div', { style: { ...S.row, gap: 8 } },
              h('span', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, `最新 ${fmtFullDateTime(live.last.t)}`),
              h('span', { style: S.big }, fmtPlays(live.last.total)),
              h('span', { style: { ...S.chip, color: statusColor(live.status), borderColor: statusColor(live.status), marginLeft: 'auto' } }, statusLabel(live.status)),
            ),
            lastInterval
              ? h('div', { style: { fontSize: 13, marginTop: 6 } },
                  `较上次 ${fmtFullDateTime(live.last.t - lastInterval.minutes * 60000)}：+${fmtPlays(lastInterval.delta)}，用时 ${lastInterval.minutes < 1 ? '不到 1' : Math.round(lastInterval.minutes)} 分钟 → 约 ${(lastInterval.rate / 1e4).toFixed(2)} 万 / 分钟`)
              : null,
            live.intervals.length
              ? h('div', { style: { fontSize: 13, marginTop: 4, color: 'var(--dsw-alias-label-secondary)' } },
                  `近 3 段平均 ${perMinute.toFixed(2)} 万 / 分钟${live.intervals.length >= 2 ? `（比上一段 ${live.accel >= 0 ? '+' : ''}${fmtPct(live.accel)}）` : ''}`)
              : null,
            h('div', { style: { fontSize: 13, marginTop: 6 } },
              `${lastIsToday ? '今日' : fmtDateTime(live.last.t).slice(0, 5)}累计 ${fmtPlays(live.today_total)}（较前一日收盘 ${live.today >= 0 ? '+' : ''}${fmtPlays(live.today)}，已记 ${live.today_count || 0} 次）`),
            fused
              ? h('div', { style: { marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--dsw-alias-border-l1)' } },
                  fused.ts
                    ? h('div', { style: { ...S.row, gap: 8, marginBottom: 6 } },
                        h('span', { style: { ...S.chip, color: trendColor(fused.ts.trend), borderColor: trendColor(fused.ts.trend) } }, fused.ts.trend),
                        h('span', {
                          style: {
                            ...S.chip,
                            color: fused.ts.risk_level === '高风险' ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-state-success-primary)',
                            borderColor: 'currentColor',
                          },
                        }, fused.ts.risk_level),
                        fused.ts.is_peak_underestimate ? h('span', { style: { ...S.chip } }, '峰值低估') : null,
                        h('span', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, fused.ts.meta.phase),
                      )
                    : null,
                  h('div', { style: { fontSize: 13 } },
                    `预计 24:00 累计 ${fmtPlays(fused.point)}（今日 +${fmtPlays(fused.added)}）`),
                  h('div', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)', marginTop: 2 } },
                    `区间 ${fmtPlays(fused.low)} – ${fmtPlays(fused.high)} · 融合：当前 ${(fused.rate / 1e4).toFixed(2)} 万/分钟 + 晚间衰减 + 经验时序 ±30 分钟${fused.rough ? '（样本少，偏粗）' : ''}`),
                  fused.ts
                    ? h('div', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)', marginTop: 2 } },
                        `经验时序单点 ${fmtPlays(fused.ts.estimate_close)} · 今日新增 ${fused.ts.daily_increase === null ? '—' : fmtPlays(fused.ts.daily_increase)} · 剩余 ${fused.ts.meta.minutes_left} 分钟`)
                    : null,
                )
              : null,
          )
        : h('div', { style: { ...S.hint, marginTop: 12 } }, '还没有记录。填一个当前总播放量开始。'),

      project.snapshots.length
        ? h('div', { style: { marginTop: 12 } },
            h('div', { style: { ...S.row, justifyContent: 'space-between' } },
              h('span', { style: { fontSize: 12.5, color: 'var(--dsw-alias-label-secondary)' } },
                tableRows.length === project.snapshots.length
                  ? `${project.snapshots.length} 次记录 · 累计 ${fmtPlays(live.last ? live.last.total : 0)}`
                  : `显示 ${tableRows.length} / ${project.snapshots.length} 次记录（按上方日期区间）`),
              h('button', {
                style: S.ghost,
                onClick: () => {
                  if (window.confirm(`清空「${project.name}」的全部 ${project.snapshots.length} 条记录？不可恢复。`)) {
                    onChange({ snapshots: [] })
                  }
                },
                type: 'button',
              }, '清空'),
            ),
            h('div', { style: { marginTop: 8 } },
              h('select', {
                style: { ...S.input, marginBottom: 8 },
                value: '',
                onChange: (e) => {
                  const value = e.target.value
                  if (!value) return
                  const row = project.snapshots.find((item) => item.t === value)
                  if (!row) return
                  setRecordAt(toLocalInput(row.t))
                  setQuickTotal(String(Number((row.total / 1e4).toFixed(2))))
                  setPasteMsg(`已载入 ${fmtFullDateTime(row.t)} · ${fmtPlays(row.total)}，改完点「记录」会覆盖这一分钟。`)
                },
                'aria-label': '从历史记录选择',
              },
                h('option', { value: '' }, `从历史记录选择…（共 ${project.snapshots.length} 条）`),
                project.snapshots.slice().reverse().map((row) =>
                  h('option', { key: row.t, value: row.t }, `${fmtFullDateTime(row.t)} · ${fmtPlays(row.total)}`),
                ),
              ),
              h('div', { style: { display: 'flex', gap: 8, paddingBottom: 4, borderBottom: '1px solid var(--dsw-alias-border-l1)' } },
                h('span', { style: { ...S.th, flex: 1, textAlign: 'left' } }, '时间'),
                h('span', { style: { ...S.th, width: 74 } }, '总播放'),
                h('span', { style: { ...S.th, width: 62 } }, '差额'),
                h('span', { style: { ...S.th, width: 84 } }, '万/分钟'),
                h('span', { style: { width: 22 } }, ''),
              ),
              h('div', { style: { maxHeight: 260, overflowY: 'auto' } },
                tableRows.map(({ row, index: absoluteIndex }) => {
                const prev = absoluteIndex > 0 ? project.snapshots[absoluteIndex - 1] : null
                const minutes = prev ? (new Date(row.t) - new Date(prev.t)) / 60000 : 0
                const delta = prev ? row.total - prev.total : null
                const rate = prev && minutes > 0 ? delta / minutes / 1e4 : null
                return h('div', { key: `${row.t}-${absoluteIndex}`, style: { display: 'flex', gap: 8, alignItems: 'center', borderBottom: '1px solid var(--dsw-alias-border-l1)' } },
                  h('span', { style: { ...S.td, flex: 1, textAlign: 'left', color: 'var(--dsw-alias-label-secondary)' } },
                    fmtFullDateTime(row.t),
                    row.inferred ? h('span', { style: { ...S.chip, marginLeft: 6, fontSize: 10.5 } }, '推算') : null,
                  ),
                  h('span', { style: { ...S.td, width: 74 } }, fmtPlays(row.total)),
                  h('span', { style: { ...S.td, width: 62, color: delta === null ? 'var(--dsw-alias-label-secondary)' : delta >= 0 ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-state-error-primary)' } }, delta === null ? '—' : `+${fmtPlays(delta)}`),
                  h('span', { style: { ...S.td, width: 84, color: 'var(--dsw-alias-label-secondary)' } }, rate === null ? '—' : rate.toFixed(2)),
                  h('button', { style: { width: 22, background: 'transparent', border: 'none', color: 'var(--dsw-alias-label-secondary)', cursor: 'pointer', fontSize: 14 }, onClick: () => removeSnapshot(absoluteIndex), type: 'button', 'aria-label': '删除这条记录' }, '×'),
                )
                }),
              ),
            ),
          )
        : null,

      h('div', { style: { ...S.row, marginTop: 12 } },
        h('button', { style: S.ghost, onClick: () => setShowPaste(!showPaste), type: 'button' }, showPaste ? '收起批量粘贴' : '批量粘贴多天'),
        h('button', { style: S.primary, onClick: collectNow, disabled: collecting, type: 'button' }, collecting ? '抓取中…' : (collectMode === 'search' ? '搜索并记录' : '从抖音抓取并记录')),
        h('button', { style: S.ghost, onClick: startLogin, type: 'button' }, '登录抖音'),
      ),
      h('div', { style: { ...S.row, marginTop: 8, gap: 6 } },
        h('span', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, '采集方式'),
        h('button', { style: collectMode === 'favorites' ? modeOn : modeOff, onClick: () => changeCollectMode('favorites'), type: 'button', 'aria-pressed': collectMode === 'favorites' }, '收藏列表'),
        h('button', { style: collectMode === 'search' ? modeOn : modeOff, onClick: () => changeCollectMode('search'), type: 'button', 'aria-pressed': collectMode === 'search' }, '站内搜索'),
        h('span', { style: { ...S.hint, marginTop: 0 } }, collectMode === 'search' ? '按剧名 #话题 搜索 → 短剧卡 → 播放量（可能弹滑块验证）' : '从「收藏 → 短剧」里找同名剧'),
      ),
      showPaste
        ? h('div', { style: { marginTop: 8 } },
            h('textarea', {
              style: { ...S.textarea, minHeight: 90 },
              value: pasteText,
              onChange: (e) => setPasteText(e.target.value),
              placeholder: '每行：日期 累计总播放(万)\n2026-12-10 1200\n2026-12-11 1560\n2026-12-12 1980\n没有日期就按今天算。',
              spellCheck: false,
              'aria-label': '批量粘贴累计播放',
            }),
            h('div', { style: { ...S.row, marginTop: 6 } },
              h('button', { style: S.primary, onClick: applyPaste, type: 'button' }, '解析并追加'),
              h('span', { style: S.hint }, '识别不出的行会跳过。'),
            ),
          )
        : null,
    ),

    h('div', { style: { ...S.row, marginBottom: 10 } },
      h('span', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } },
        recordedAt ? `已记录 ${fmtFullDateTime(recordedAt)} · 输入变化自动重算` : '输入变化会自动重算，不用点按钮'),
      h('button', { style: { ...S.ghost, marginLeft: 'auto' }, onClick: () => recompute(true), type: 'button' }, '记下这次'),
    ),
    error ? h('div', { style: S.error }, error) : null,

    summary.days > 0 && summary.days < 3 && !r
      ? h('div', { style: S.card },
          h('div', { style: S.cardTitle }, '还差一步'),
          h('div', { style: { fontSize: 13 } },
            `目前可比 ${summary.days} 天（累计 ${fmtPlays(live.last ? live.last.total : summary.total)}）。再积累 ${3 - summary.days} 天，才能外推最终落点和三档概率。`))
      : null,

    r
      ? h('div', { 'aria-live': 'polite' },
          h('div', { style: S.card },
            h('div', { style: { ...S.row, alignItems: 'baseline', gap: 10 } },
              h('div', { style: { fontSize: 13, color: 'var(--dsw-alias-label-secondary)' } }, `发布后第 ${r.horizon ? r.horizon.days : 30} 天`),
              h('div', { style: { fontSize: 21, fontWeight: 650 } }, tierLabel(tierOf(r.quantiles.p50))),
              h('div', { style: { fontSize: 13, color: 'var(--dsw-alias-label-secondary)' } }, `中位档 ${fmtPct(r.tier_probs[r.quantiles.p50 >= TIER3 ? 'over100' : r.quantiles.p50 >= TIER2 ? 't50_100' : r.quantiles.p50 >= TIER1 ? 't20_50' : 'under20'])}`),
            ),
            h('div', { style: { ...S.hint, marginTop: 4 } },
              `中位 ${fmtPlays(r.quantiles.p50)} · 均值 ${fmtPlays(r.quantiles.mean)} · 集均 ${fmtPlays(r.per_episode)} · 80% 区间 ${fmtPlays(r.quantiles.p10)} – ${fmtPlays(r.quantiles.p90)}`),
            h('div', { style: { marginTop: 10, padding: '10px 12px', borderRadius: 10, background: 'var(--dsw-alias-bg-layer-2)', fontSize: 13 } }, r.advice),

            h('div', { style: { ...S.grid, marginTop: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(92px, 1fr))' } },
              h(Reach, { label: '达到 2000 万', value: r.reach.p20 }),
              h(Reach, { label: '达到 5000 万', value: r.reach.p50 }),
              h(Reach, { label: '达到 1 亿', value: r.reach.p100 }),
            ),

            h('div', { style: { ...S.hint, marginTop: 12 } }, '落点分布'),
            h('div', { style: { display: 'flex', flexDirection: 'column', gap: 7, marginTop: 6 } },
              h(Bar, { label: '2000 万以下', value: r.tier_probs.under20, color: 'var(--dsw-alias-state-idle-primary)' }),
              h(Bar, { label: '2000 万 – 5000 万', value: r.tier_probs.t20_50, color: 'var(--dsw-alias-brand-primary)' }),
              h(Bar, { label: '5000 万 – 1 亿', value: r.tier_probs.t50_100, color: 'var(--dsw-alias-state-success-primary)' }),
              h(Bar, { label: '1 亿以上', value: r.tier_probs.over100, color: 'var(--dsw-alias-state-warn-primary)' }),
            ),

            h('div', { style: { ...S.row, marginTop: 12 } }, h('button', { style: S.ghost, onClick: copyReport, type: 'button' }, copied ? '已复制' : '复制报告')),
          ),

          r.compare
            ? h('div', { style: S.card },
                h('div', { style: S.cardTitle }, '与上一次对比'),
                h('div', { style: { fontSize: 13 } }, `上次 ${fmtFullDateTime(r.compare.at)} · ${r.compare.direction} ${fmtPct(Math.abs(r.compare.delta_pct))}：${fmtPlays(r.compare.prev_p50)} → ${fmtPlays(r.compare.cur_p50)}`),
                r.compare.changes.length
                  ? h('div', { style: { ...S.hint, marginTop: 4 } }, r.compare.changes.map((c) => `${c.label} ${c.from} → ${c.to}`).join('；'))
                  : null,
              )
            : null,

          trend && trend.days > 0
            ? h('div', { style: S.card },
                h('div', { style: { ...S.row, marginBottom: 8 } },
                  h('div', { style: S.cardTitle }, '逐日趋势'),
                  h('span', { style: { ...S.chip, marginLeft: 'auto' } }, `${trend.days} 天 · ${phaseLabel(trend.phase)}`),
                ),
                h('div', { style: { ...S.row, marginBottom: 8 } },
                  h('input', { type: 'date', style: { ...S.input, width: 136 }, value: rangeFrom, onChange: (e) => setRangeFrom(e.target.value), 'aria-label': '起始日期' }),
                  h('span', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, '至'),
                  h('input', { type: 'date', style: { ...S.input, width: 136 }, value: rangeTo, onChange: (e) => setRangeTo(e.target.value), 'aria-label': '结束日期' }),
                  h('button', { style: S.ghost, onClick: () => { setRangeFrom(''); setRangeTo('') }, type: 'button' }, '全部'),
                  h('div', { style: { marginLeft: 'auto', display: 'flex', gap: 6 } },
                    h('button', { style: S.ghost, onClick: () => setZoom(Math.max(10, zoom - 6)), type: 'button' }, '－'),
                    h('button', { style: S.ghost, onClick: () => setZoom(Math.min(64, zoom + 6)), type: 'button' }, '＋'),
                  ),
                ),
                h('div', { style: { display: 'flex', gap: 14, fontSize: 11.5, color: 'var(--dsw-alias-label-secondary)', marginBottom: 4 } },
                  h('span', null, h('span', { style: { color: 'var(--dsw-alias-brand-primary)' } }, '●'), ' 累计'),
                  h('span', null, h('span', { style: { color: 'var(--dsw-alias-state-success-primary)' } }, '●'), ' 当日新增'),
                ),
                h(TrendChart, { data: chartFiltered, px: zoom, scrollRef: chartScrollRef }),
                h('div', { style: { ...S.hint, marginTop: 4 } }, `显示 ${chartFiltered.length} 天 · 左右拖动可滚动，－ / ＋ 调整密度`),
                h('div', { style: { fontSize: 12.5, color: 'var(--dsw-alias-label-secondary)', margin: '8px 0 8px' } },
                  `近 3 日日均 ${fmtPlays(trend.last3)}，动量 ${fmtPct(trend.momentum - 1)}；累计 ${fmtPlays(trend.total)}；推演到发布后第 ${r.horizon ? r.horizon.days : 30} 天`),
                trend.signals.length
                  ? h('ul', { style: { margin: '8px 0 0', paddingLeft: 18, fontSize: 12.5, color: 'var(--dsw-alias-label-secondary)' } }, trend.signals.map((s, i) => h('li', { key: i }, s)))
                  : null,
              )
            : null,

          r.trajectory && r.trajectory.length && r.horizon
            ? h('div', { style: S.card },
                h('div', { style: { ...S.row, marginBottom: 8 } },
                  h('div', { style: S.cardTitle }, `发布后 ${r.horizon.days} 天推演`),
                  h('span', { style: { ...S.chip, marginLeft: 'auto' } }, `已过 ${r.horizon.elapsed} 天 · 剩 ${r.horizon.remaining} 天`),
                ),
                h('div', { style: { display: 'flex', gap: 8, paddingBottom: 4, borderBottom: '1px solid var(--dsw-alias-border-l1)' } },
                  h('span', { style: { ...S.th, flex: 1, textAlign: 'left' } }, '节点'),
                  h('span', { style: { ...S.th, width: 96 } }, '中位'),
                  h('span', { style: { ...S.th, width: 132 } }, '80% 区间'),
                ),
                [7, 14, 21, 30, r.horizon.days]
                  .filter((day, index, list) => day <= r.horizon.days && day > r.horizon.elapsed && list.indexOf(day) === index)
                  .map((day) => {
                    const point = r.trajectory.find((item) => item.day === day)
                    if (!point) return null
                    return h('div', { key: day, style: { display: 'flex', gap: 8, alignItems: 'center', borderBottom: '1px solid var(--dsw-alias-border-l1)' } },
                      h('span', { style: { ...S.td, flex: 1, textAlign: 'left', color: 'var(--dsw-alias-label-secondary)' } }, `第 ${day} 天${point.date ? ` · ${point.date}` : ''}`),
                      h('span', { style: { ...S.td, width: 96 } }, fmtPlays(point.p50)),
                      h('span', { style: { ...S.td, width: 132, color: 'var(--dsw-alias-label-secondary)' } }, `${fmtPlays(point.p10)} – ${fmtPlays(point.p90)}`),
                    )
                  }),
              )
            : null,

          h('div', { style: S.card },
            h('div', { style: S.cardTitle }, '本次推演依赖的假设'),
            h('ul', { style: { margin: 0, paddingLeft: 18, fontSize: 12.5, color: 'var(--dsw-alias-label-secondary)' } }, r.assumptions.map((a, i) => h('li', { key: i, style: { marginBottom: 4 } }, a))),
          ),
        )
      : null,

    loginStage !== 'idle' || loginMsg
      ? h('div', { style: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 60 } },
          h('div', { style: { background: 'var(--dsw-alias-bg-layer-1)', borderRadius: 14, padding: '20px 22px', width: 330, textAlign: 'center', color: 'var(--dsw-alias-label-primary)', boxShadow: '0 12px 40px rgba(0,0,0,0.35)' } },
            h('div', { style: { fontSize: 15, fontWeight: 600, marginBottom: 6 } },
              loginStage === 'success' ? '登录成功' : loginStage === 'scanned' ? '已扫码' : '请在弹出的窗口里扫码'),
            h('div', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)', marginBottom: 12 } },
              loginStage === 'success' ? '正在抓取数据…' : loginStage === 'scanned' ? '请在手机上点「确认登录」' : '抖音窗口已打开，扫码后自动继续'),
            loginStage === 'success'
              ? h('div', { style: { fontSize: 40, color: 'var(--dsw-alias-state-success-primary)', lineHeight: 1.2 } }, '✓')
              : loginStage === 'scanned'
                ? h('div', { style: { fontSize: 34, color: 'var(--dsw-alias-state-warn-primary)', lineHeight: 1.2 } }, '…')
                : h('div', { style: { fontSize: 12.5, margin: '8px 0', color: 'var(--dsw-alias-label-primary)' } }, '没看到窗口的话，切一下任务栏（标题含「抖音」）'),
            h('div', { style: { fontSize: 12, marginTop: 12, color: loginStage === 'scanned' ? 'var(--dsw-alias-state-warn-primary)' : 'var(--dsw-alias-label-secondary)' } },
              loginStage === 'success' ? '' : loginStage === 'scanned' ? '等待手机确认…' : loginMsg),
            loginStage === 'success'
              ? null
              : h('div', { style: { ...S.row, justifyContent: 'center', marginTop: 14 } },
                  h('button', { style: S.ghost, onClick: startLogin, type: 'button' }, '重新打开窗口'),
                  h('button', { style: S.ghost, onClick: () => { setLoginStage('idle'); setLoginMsg('') }, type: 'button' }, '取消'),
                ),
          ),
        )
      : null,
  )
}

export function DramaForecastPanel() {
  const [projects, setProjects] = React.useState(() => loadProjects())
  const [activeId, setActiveId] = React.useState(null)
  const [hostOk, setHostOk] = React.useState(true)
  const [hostVersion, setHostVersion] = React.useState('')
  const active = projects.find((project) => project.id === activeId) || null

  React.useEffect(() => {
    if (typeof fetch !== 'function') return undefined
    let alive = true
    let attempts = 0
    const load = () => {
      attempts += 1
      fetch('/api/drama-forecast/ping', { cache: 'no-store' })
        .then((res) => res.json())
        .then((data) => {
          if (!alive) return
          const ok = Boolean(data && data.ok)
          setHostOk(ok)
          if (ok && data.version) setHostVersion(String(data.version))
          if (!ok && attempts < 6) window.setTimeout(load, 1500)
        })
        .catch(() => {
          if (!alive) return
          if (attempts < 6) window.setTimeout(load, 1500)
          else setHostOk(false)
        })
    }
    load()
    return () => {
      alive = false
    }
  }, [])

  function updateProject(id, patch) {
    setProjects((prev) => {
      const next = prev.map((project) => (project.id === id ? { ...project, ...patch, updatedAt: Date.now() } : project))
      saveProjects(next)
      return next
    })
  }

  function createProject() {
    const project = {
      id: `p${Date.now().toString(36)}`,
      name: `新项目 ${projects.length + 1}`,
      category: '在更',
      platform: 'douyin',
      genre: 'zhanshen',
      episodes: 70,
      snapshots: [],
      pinned: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    const next = projects.concat([project])
    setProjects(next)
    saveProjects(next)
    setActiveId(project.id)
  }

  function togglePin(id) {
    setProjects((prev) => {
      const next = prev.map((project) => (project.id === id ? { ...project, pinned: !project.pinned, updatedAt: Date.now() } : project))
      saveProjects(next)
      return next
    })
  }

  function removeProject(id) {
    const next = projects.filter((project) => project.id !== id)
    setProjects(next)
    saveProjects(next)
    if (activeId === id) setActiveId(null)
  }

  const banner = hostOk
    ? null
    : h('div', { style: { position: 'sticky', top: 0, zIndex: 30, background: 'var(--dsw-alias-state-error-primary)', color: '#fff', padding: '8px 14px', fontSize: 12.5, lineHeight: 1.6 } },
        '后台服务未连接：抓取和登录都用不了。请在 DSH 里重启应用（或把插件关一次再开一次），然后刷新页面。',
      )

  return h('div', null, banner, active
    ? h(ProjectDetail, { project: active, onChange: (patch) => updateProject(active.id, patch), onBack: () => setActiveId(null) })
    : h(ProjectList, { projects, onOpen: setActiveId, onCreate: createProject, onRemove: removeProject, onPin: togglePin, version: hostVersion }))
}

// ── 左侧栏入口 ────────────────────────────────────────────────
let dramaOpenSettings = () => {}
let dramaPickDirectory = null

const dramaOpen = {
  value: false,
  listeners: new Set(),
  set(next) {
    this.value = next
    for (const listener of this.listeners) listener()
  },
  toggle() {
    this.set(!this.value)
  },
  subscribe(listener) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  },
}

export function DramaSidebarAction(props) {
  const [open, setOpen] = React.useState(dramaOpen.value)

  React.useEffect(() => dramaOpen.subscribe(() => setOpen(dramaOpen.value)), [])
  const wide = Boolean(props && props.wide)
  return h(
    'button',
    {
      type: 'button',
      onClick: () => {
        const canPortal = typeof document !== 'undefined' && document.body && portalTarget
        if (canPortal) dramaOpen.toggle()
        else dramaOpenSettings()
      },
      title: '短剧跑量看板',
      'aria-label': '短剧跑量看板',
      'aria-pressed': open,
      style: {
        display: 'flex',
        alignItems: 'center',
        justifyContent: wide ? 'flex-start' : 'center',
        gap: 8,
        width: '100%',
        background: open ? 'var(--dsw-alias-bg-layer-2)' : 'transparent',
        border: 'none',
        borderRadius: 8,
        padding: wide ? '6px 8px' : '6px',
        cursor: 'pointer',
        color: open ? 'var(--dsw-alias-label-primary)' : 'var(--dsw-alias-label-secondary)',
        fontSize: 13,
      },
    },
    h(DramaSectionIcon, { size: 16 }),
    wide ? h('span', { style: { whiteSpace: 'nowrap' } }, '跑量看板') : null,
  )
}

export function DramaOverlay() {
  const [open, setOpen] = React.useState(dramaOpen.value)
  const [version, setVersion] = React.useState('')
  React.useEffect(() => {
    if (typeof fetch !== 'function') return undefined
    let alive = true
    fetch('/api/drama-forecast/ping', { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => {
        if (alive && data && data.ok && data.version) setVersion(String(data.version))
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])
  React.useEffect(() => dramaOpen.subscribe(() => setOpen(dramaOpen.value)), [])
  React.useEffect(() => {
    if (!open || typeof window.addEventListener !== 'function') return undefined
    const onKey = (event) => {
      if (event && event.key === 'Escape') dramaOpen.set(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  if (!open) return null
  const node = h(
    'div',
    {
      onClick: (event) => {
        if (event.target === event.currentTarget) dramaOpen.set(false)
      },
      style: {
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        width: '100vw',
        height: '100vh',
        boxSizing: 'border-box',
        background: 'var(--dsw-alias-bg-base, #ffffff)',
        zIndex: 2147483000,
        pointerEvents: 'auto',
        overflow: 'auto',
        padding: 0,
      },
    },
    h(
      'div',
      {
        style: {
          width: '100%',
          minHeight: '100%',
          background: 'var(--dsw-alias-bg-base, #ffffff)',
          color: 'var(--dsw-alias-label-primary)',
        },
      },
      h(
        'div',
        {
          style: {
            position: 'sticky',
            top: 0,
            zIndex: 1,
            display: 'flex',
            justifyContent: 'flex-start',
            alignItems: 'center',
            padding: '10px 16px',
            background: 'var(--dsw-alias-bg-base, #ffffff)',
            borderBottom: '1px solid var(--dsw-alias-border-l1)',
          },
        },
        h(
          'button',
          {
            type: 'button',
            onClick: () => dramaOpen.set(false),
            style: {
              background: 'transparent',
              border: '1px solid var(--dsw-alias-border-l2)',
              borderRadius: 8,
              color: 'var(--dsw-alias-label-secondary)',
              cursor: 'pointer',
              fontSize: 12.5,
              padding: '5px 12px',
            },
          },
          '← 关闭看板',
        ),
        h('span', { style: { marginLeft: 'auto', fontSize: 12.5, color: 'var(--dsw-alias-label-secondary)' } }, version ? `跑量看板 v${version}` : '跑量看板'),
      ),
      h(DramaForecastPanel),
    ),
  )
  if (
    typeof document !== 'undefined' &&
    document.body &&
    portalTarget &&
    typeof portalTarget.createPortal === 'function'
  ) {
    return portalTarget.createPortal(node, document.body)
  }
  return node
}