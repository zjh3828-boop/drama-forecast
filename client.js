window.__ModuleLoader__.load({
  id: '@local/drama-forecast',
  factory(require) {
    const React = require('react')
    let ReactDOM = null
    try {
      ReactDOM = require('react-dom')
    } catch (error) {
      ReactDOM = null
    }
    const portalTarget = ReactDOM && typeof ReactDOM.createPortal === 'function'
      ? ReactDOM
      : ReactDOM && ReactDOM.default && typeof ReactDOM.default.createPortal === 'function'
        ? ReactDOM.default
        : null
    const h = React.createElement

// 短剧增量推演 · 纯计算内核
// 无任何 import；Host 工具与本地面板共用同一份算法（面板侧由 build-client.mjs 内联）。

const TIER1 = 20_000_000
const TIER2 = 50_000_000
const TIER3 = 100_000_000

const PLATFORMS = {
  douyin: { label: '抖音', factor: 1.30 },
  kuaishou: { label: '快手', factor: 1.10 },
  hongguo: { label: '红果', factor: 1.00 },
  wechat: { label: '微信小程序', factor: 0.80 },
  other: { label: '其他', factor: 0.90 },
}

const GENRES = {
  zhanshen: { label: '战神/兵王', base: 4500 },
  mengbao: { label: '萌宝', base: 3200 },
  tianchong: { label: '甜宠', base: 3000 },
  chongsheng: { label: '重生', base: 2700 },
  nixi: { label: '逆袭/赘婿', base: 2600 },
  zongcai: { label: '总裁/豪门', base: 2500 },
  fuchou: { label: '复仇/打脸', base: 2400 },
  jiating: { label: '家庭伦理', base: 2100 },
  guzhuang: { label: '古装', base: 1900 },
  xuanyi: { label: '悬疑', base: 1600 },
  other: { label: '其他', base: 2200 },
}

const DEFAULTS = {
  cpaMedian: 0.04,
  cpaSigma: 0.40,
  organicSigma: 0.35,
  ceilingSigma: 0.45,
  seedShare: 0.08,
  tauMin: 5,
  tauMax: 11,
  obsSigma: 0.45,
  samples: 20000,
  seed: 20261211,
  defaultObservedDays: 7,
}

function mulberry32(seed) {
  let a = seed >>> 0
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function gauss(rnd) {
  let u = 0
  let v = 0
  while (u === 0) u = rnd()
  while (v === 0) v = rnd()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

function lognormal(rnd, median, sigma) {
  return median * Math.exp(sigma * gauss(rnd))
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function num(value, fallback) {
  const n = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''))
  return Number.isFinite(n) ? n : fallback
}

function median(values) {
  if (!values.length) return 0
  const sorted = values.slice().sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function weightedQuantile(pairs, p) {
  const sorted = pairs.slice().sort((a, b) => a.v - b.v)
  let total = 0
  for (const item of sorted) total += item.w
  if (total <= 0) return 0
  const target = p * total
  let acc = 0
  for (const item of sorted) {
    acc += item.w
    if (acc >= target) return item.v
  }
  return sorted[sorted.length - 1].v
}

function weightedMean(pairs) {
  let total = 0
  let sum = 0
  for (const item of pairs) {
    total += item.w
    sum += item.v * item.w
  }
  return total > 0 ? sum / total : 0
}

function weightedCorr(a, b, w) {
  let sw = 0
  let ma = 0
  let mb = 0
  for (let i = 0; i < a.length; i += 1) {
    sw += w[i]
    ma += a[i] * w[i]
    mb += b[i] * w[i]
  }
  if (sw <= 0) return 0
  ma /= sw
  mb /= sw
  let cov = 0
  let va = 0
  let vb = 0
  for (let i = 0; i < a.length; i += 1) {
    const da = a[i] - ma
    const db = b[i] - mb
    cov += da * db * w[i]
    va += da * da * w[i]
    vb += db * db * w[i]
  }
  if (va <= 0 || vb <= 0) return 0
  return cov / Math.sqrt(va * vb)
}

function trimNumber(value, digits) {
  return String(Number(value.toFixed(digits)))
}

function fmtPlays(value) {
  const n = Number.isFinite(value) ? value : 0
  if (n >= 1e8) return `${trimNumber(n / 1e8, 4)} 亿`
  if (n >= 1e4) return `${trimNumber(n / 1e4, 2)} 万`
  return `${trimNumber(n, 0)}`
}

function fmtMoney(yuan) {
  const n = Number.isFinite(yuan) ? yuan : 0
  if (n >= 1e8) return `${(n / 1e8).toFixed(2)} 亿元`
  if (n >= 1e4) return `${(n / 1e4).toFixed(0)} 万元`
  return `${Math.round(n)} 元`
}

function fmtPct(v) {
  return `${(v * 100).toFixed(1)}%`
}

function tierOf(value) {
  if (value >= TIER3) return 3
  if (value >= TIER2) return 2
  if (value >= TIER1) return 1
  return 0
}

function tierLabel(tier) {
  if (tier >= 3) return '1 亿以上'
  if (tier === 2) return '5000 万 – 1 亿'
  if (tier === 1) return '2000 万 – 5000 万'
  return '2000 万以下'
}

function phaseLabel(phase) {
  if (phase === 'accelerating') return '加速起量'
  if (phase === 'decaying') return '衰减'
  if (phase === 'plateau') return '平台期'
  return '数据不足'
}

/** 把多种形态的逐日输入归一成 [{date, plays, spend}]。
 *  支持：对象数组 / 纯数字数组（当日新增播放，单位次）/ 以空格或换行分隔的数字串（可带「万」「亿」）。
 */
function normalizeDaily(input) {
  if (input === null || input === undefined) return []
  if (typeof input === 'string') {
    return input
      .split(/[\s,，、;；]+/)
      .map((token) => {
        const match = token.match(/^(-?\d+(?:\.\d+)?)(亿|万|w|千|k)?$/i)
        if (!match) return null
        const value = Number(match[1])
        if (!Number.isFinite(value) || value <= 0) return null
        const unit = (match[2] || '').toLowerCase()
        const plays = unit === '亿' ? value * 1e8 : unit === '万' || unit === 'w' ? value * 1e4 : unit === '千' || unit === 'k' ? value * 1e3 : value
        return { date: '', plays, spend: 0 }
      })
      .filter(Boolean)
  }
  if (!Array.isArray(input)) return []
  const rows = []
  for (const item of input) {
    if (typeof item === 'number') {
      if (Number.isFinite(item) && item > 0) rows.push({ date: '', plays: item, spend: 0 })
      continue
    }
    if (typeof item === 'string') {
      const parsed = normalizeDaily(item)
      if (parsed.length) rows.push(parsed[0])
      continue
    }
    if (item && typeof item === 'object') {
      const plays = num(item.plays ?? item.v ?? item.views ?? item.count, NaN)
      if (!Number.isFinite(plays) || plays <= 0) continue
      rows.push({
        date: item.date ? String(item.date) : '',
        plays,
        spend: Math.max(0, num(item.spend ?? item.cost, 0)),
      })
    }
  }
  return rows
}

/** 逐日趋势分析：输入 [{date, plays, spend}]，按时间正序。 */
function analyzeDaily(daily) {
  const rows = (Array.isArray(daily) ? daily : [])
    .map((row) => ({
      date: row && row.date ? String(row.date) : '',
      plays: Math.max(0, num(row && row.plays, 0)),
      spend: Math.max(0, num(row && row.spend, 0)),
    }))
    .filter((row) => row.plays > 0)

  const n = rows.length
  const empty = {
    days: n,
    total: 0,
    rows,
    ratios: [],
    last3: 0,
    prev3: 0,
    momentum: 1,
    phase: 'unknown',
    peak: null,
    declining_streak: 0,
    cpa_trend: null,
    tau_estimate: null,
    forecast7: 0,
    growth_ratio: 1,
    signals: [],
  }
  if (n === 0) return empty

  const total = rows.reduce((sum, row) => sum + row.plays, 0)
  if (n === 1) {
    return { ...empty, total, last3: rows[0].plays, prev3: rows[0].plays, signals: ['只有 1 天数据，无法判断趋势。'] }
  }

  const ratios = []
  for (let i = 1; i < n; i += 1) {
    const prev = rows[i - 1].plays
    ratios.push(prev > 0 ? rows[i].plays / prev : 1)
  }

  const tail = (count) => rows.slice(Math.max(0, n - count))
  const avg = (list) => (list.length ? list.reduce((s, r) => s + r.plays, 0) / list.length : 0)
  const last3 = avg(tail(3))
  const windowSize = Math.min(3, Math.max(1, Math.floor(n / 2)))
  const lastWindow = avg(rows.slice(n - windowSize))
  const prevWindow = avg(rows.slice(Math.max(0, n - 2 * windowSize), n - windowSize))
  const prev3 = prevWindow
  const momentum = prevWindow > 0 ? lastWindow / prevWindow : 1

  let phase = 'plateau'
  if (momentum > 1.12) phase = 'accelerating'
  else if (momentum < 0.88) phase = 'decaying'

  let peak = { index: 0, plays: rows[0].plays, date: rows[0].date }
  for (let i = 1; i < n; i += 1) {
    if (rows[i].plays > peak.plays) peak = { index: i, plays: rows[i].plays, date: rows[i].date }
  }

  let decliningStreak = 0
  for (let i = n - 1; i > 0; i -= 1) {
    if (rows[i].plays < rows[i - 1].plays) decliningStreak += 1
    else break
  }

  const spendRows = rows.filter((row) => row.spend > 0)
  let cpaTrend = null
  if (spendRows.length >= 2) {
    const cpas = spendRows.map((row) => row.spend / row.plays)
    const first = median(cpas.slice(0, Math.ceil(cpas.length / 2)))
    const last = median(cpas.slice(Math.floor(cpas.length / 2)))
    cpaTrend = {
      first,
      last,
      delta_pct: first > 0 ? (last - first) / first : 0,
    }
  }

  const recentRatios = ratios.slice(-5)
  const g = clamp(median(recentRatios), 0.55, 1.15)
  const gForecast = clamp(median(recentRatios), 0.55, 1.03)
  let tauEstimate = null
  if (n >= 3 && g < 0.995) tauEstimate = clamp(-1 / Math.log(g), 2, 30)

  const base = last3
  let forecast7 = 0
  for (let i = 1; i <= 7; i += 1) forecast7 += base * Math.pow(gForecast, i)

  const signals = []
  if (phase === 'accelerating') signals.push(`近 3 日日均比前一窗口高 ${fmtPct(momentum - 1)}，仍在起量。`)
  if (phase === 'decaying') signals.push(`近 3 日日均比前一窗口低 ${fmtPct(1 - momentum)}，已进入衰减。`)
  if (phase === 'plateau') signals.push(`近 3 日日均变化 ${fmtPct(momentum - 1)}，进入平台期。`)
  if (decliningStreak >= 2) signals.push(`已连续 ${decliningStreak} 天日增下滑，注意拐点。`)
  if (n >= 3 && peak.index < n - 3) signals.push(`峰值出现在第 ${peak.index + 1} 天，此后未再突破。`)
  if (cpaTrend && cpaTrend.delta_pct > 0.2) signals.push(`单播放成本上升 ${fmtPct(cpaTrend.delta_pct)}，买量变贵。`)
  if (cpaTrend && cpaTrend.delta_pct < -0.15) signals.push(`单播放成本下降 ${fmtPct(Math.abs(cpaTrend.delta_pct))}，买量效率提升。`)

  return {
    days: n,
    total,
    rows,
    ratios,
    last3,
    prev3,
    momentum,
    phase,
    peak,
    declining_streak: decliningStreak,
    cpa_trend: cpaTrend,
    tau_estimate: tauEstimate,
    forecast7,
    growth_ratio: g,
    signals,
  }
}

function pad2(value) {
  return String(value).padStart(2, '0')
}

function localDayKey(time) {
  const date = new Date(time)
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

// 每天 00:30 以内记的记录算前一天（凌晨补录的容差）
const DAY_CUTOFF_MS = 30 * 60 * 1000
function dataDayKey(time) {
  return localDayKey(new Date(time).getTime() - DAY_CUTOFF_MS)
}

/** 实时快照分析：snapshots = [{t, total}]，total 为当时的累计总播放（次）。 */
function analyzeSnapshots(snapshots) {
  const rows = (Array.isArray(snapshots) ? snapshots : [])
    .map((item) => ({ t: new Date(item && item.t).getTime(), total: num(item && item.total, NaN) }))
    .filter((item) => Number.isFinite(item.t) && Number.isFinite(item.total) && item.total >= 0)
    .sort((a, b) => a.t - b.t)

  const empty = {
    count: rows.length,
    first: rows[0] || null,
    last: rows[rows.length - 1] || null,
    intervals: [],
    last_rate: 0,
    prev_rate: 0,
    accel: 0,
    status: 'unknown',
    today: 0,
  }
  if (rows.length < 2) return empty

  const intervals = []
  for (let i = 1; i < rows.length; i += 1) {
    const minutes = (rows[i].t - rows[i - 1].t) / 60000
    if (minutes <= 0) continue
    const delta = rows[i].total - rows[i - 1].total
    intervals.push({ minutes, delta, rate: delta / minutes })
  }
  if (!intervals.length) return empty

  const avgRate = (list) => list.reduce((sum, item) => sum + item.rate, 0) / list.length
  const lastWindow = intervals.slice(-3)
  const prevWindow = intervals.slice(Math.max(0, intervals.length - 6), Math.max(0, intervals.length - 3))
  const lastRate = avgRate(lastWindow)
  const prevRate = prevWindow.length ? avgRate(prevWindow) : lastRate
  const accel = prevRate > 0 ? lastRate / prevRate - 1 : 0

  let status = 'unknown'
  if (intervals.length >= 2) {
    if (accel > 0.1) status = 'accelerating'
    else if (accel < -0.1) status = 'slowing'
    else status = 'steady'
  }

  const todayKey = dataDayKey(rows[rows.length - 1].t)
  const todayRows = rows.filter((row) => dataDayKey(row.t) === todayKey)
  const beforeToday = rows.filter((row) => dataDayKey(row.t) < todayKey)
  const baseline = beforeToday.length ? beforeToday[beforeToday.length - 1].total : todayRows.length ? todayRows[0].total : 0
  const todayTotal = todayRows.length ? todayRows[todayRows.length - 1].total : 0
  const today = todayTotal - baseline

  return {
    count: rows.length,
    first: rows[0],
    last: rows[rows.length - 1],
    intervals,
    last_rate: lastRate,
    prev_rate: prevRate,
    accel,
    status,
    today,
    today_total: todayTotal,
    today_count: todayRows.length,
  }
}

/** 把累计快照按月日聚合成「每日新增」，第一天只当基线。 */
function dailyFromSnapshots(snapshots) {
  const rows = (Array.isArray(snapshots) ? snapshots : [])
    .map((item) => ({ t: new Date(item && item.t).getTime(), total: num(item && item.total, NaN) }))
    .filter((item) => Number.isFinite(item.t) && Number.isFinite(item.total) && item.total >= 0)
    .sort((a, b) => a.t - b.t)

  const byDay = new Map()
  for (const row of rows) byDay.set(dataDayKey(row.t), row.total)
  const days = Array.from(byDay.entries()).sort((a, b) => (a[0] < b[0] ? -1 : 1))

  const series = []
  let previous = null
  for (const [date, total] of days) {
    if (previous !== null) {
      const plays = total - previous
      if (plays > 0) series.push({ date, plays, spend: 0 })
    }
    previous = total
  }
  return series
}

/** 预测今天 24:00 的累计播放：今天已跑量 + 剩余分钟 × 当前速度 × 晚间衰减。 */
function projectTodayClose(snapshots, nowMs) {
  const rows = (Array.isArray(snapshots) ? snapshots : [])
    .map((item) => ({ t: new Date(item && item.t).getTime(), total: num(item && item.total, NaN) }))
    .filter((item) => Number.isFinite(item.t) && Number.isFinite(item.total))
    .sort((a, b) => a.t - b.t)
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const todayKey = dataDayKey(now)
  const todayRows = rows.filter((row) => dataDayKey(row.t) === todayKey)
  if (!todayRows.length) return null
  // 00:00–00:30 的记录归前一天，此时"今天的收盘"已经过去，不做预测
  if (todayKey !== localDayKey(now)) return null

  const lastToday = todayRows[todayRows.length - 1]
  const before = rows.filter((row) => dataDayKey(row.t) < todayKey)
  const baseline = before.length ? before[before.length - 1].total : todayRows[0].total
  const addedSoFar = lastToday.total - baseline

  const dayStart = new Date(now)
  dayStart.setHours(0, 0, 0, 0)
  const minutesLeft = Math.max(0, 24 * 60 - (now - dayStart.getTime()) / 60000)

  let rate = null
  if (todayRows.length >= 2) {
    const prev = todayRows[todayRows.length - 2]
    const minutes = (lastToday.t - prev.t) / 60000
    if (minutes > 0 && minutes <= 360) rate = (lastToday.total - prev.total) / minutes
  }
  let rough = false
  if (rate === null || rate <= 0) {
    const elapsed = Math.max(1, (now - dayStart.getTime()) / 60000)
    rate = addedSoFar / elapsed
    rough = true
  }

  const fade = 0.85
  const projectedAdded = addedSoFar + rate * minutesLeft * fade
  const remaining = Math.max(0, projectedAdded - addedSoFar)
  return {
    close: baseline + projectedAdded,
    closeLow: baseline + addedSoFar + remaining * 0.6,
    closeHigh: baseline + addedSoFar + remaining * 1.4,
    added: projectedAdded,
    addedSoFar,
    current: lastToday.total,
    rate,
    minutesLeft,
    rough: rough || todayRows.length < 3,
  }
}

/** 按日给出「当日收盘累计」和「当日新增」，用于趋势图。 */
function dailyTotals(snapshots) {
  const rows = (Array.isArray(snapshots) ? snapshots : [])
    .map((item) => ({ t: new Date(item && item.t).getTime(), total: num(item && item.total, NaN) }))
    .filter((item) => Number.isFinite(item.t) && Number.isFinite(item.total))
    .sort((a, b) => a.t - b.t)
  const byDay = new Map()
  for (const row of rows) byDay.set(dataDayKey(row.t), row.total)
  const days = Array.from(byDay.keys()).sort()
  const out = []
  for (let i = 0; i < days.length; i += 1) {
    const total = byDay.get(days[i])
    out.push({
      date: days[i],
      total,
      daily: i === 0 ? total : total - byDay.get(days[i - 1]),
      first: i === 0,
    })
  }
  return out
}

/** 列表用：以最后一条快照的真实累计为基数，避免丢掉首日基线。 */
function estimateFromSnapshots(snapshots, horizonDays) {
  const rows = (Array.isArray(snapshots) ? snapshots : [])
    .map((item) => ({ t: new Date(item && item.t).getTime(), total: num(item && item.total, NaN) }))
    .filter((item) => Number.isFinite(item.t) && Number.isFinite(item.total))
    .sort((a, b) => a.t - b.t)
  if (!rows.length) {
    return { days: 0, total: 0, last: 0, ratio: null, final: 0, phase: 'unknown', momentum: 1, last_date: '', remaining: 0, horizon: 30 }
  }
  const estimate = estimateFromSeries(dailyFromSnapshots(snapshots), horizonDays)
  const lastTotal = rows[rows.length - 1].total
  const baseline = lastTotal - (estimate.total || 0)
  return { ...estimate, total: lastTotal, final: (estimate.final || 0) + baseline }
}

/** 列表用的轻量汇总：按发布后第 30 天的同一套衰减假设，解析式估算落点。 */
function estimateFromSeries(daily, horizonDays) {
  const trend = analyzeDaily(normalizeDaily(daily))
  if (!trend.days) {
    return { days: 0, total: 0, last: 0, ratio: null, final: 0, phase: 'unknown', momentum: 1, last_date: '', remaining: 0 }
  }
  const rows = trend.rows
  const lastRow = rows[rows.length - 1]
  const prevRow = rows.length > 1 ? rows[rows.length - 2] : null
  const ratio = prevRow && prevRow.plays > 0 ? lastRow.plays / prevRow.plays - 1 : null

  const horizon = clamp(Math.round(num(horizonDays, 30)), 5, 90)
  const elapsed = trend.days + 1
  const remaining = Math.max(0, horizon - elapsed)
  const g0 = clamp(median(trend.ratios.slice(-5)), 0.55, 1.1)
  const climbing = g0 > 1.02
  const decay = clamp(climbing ? 0.88 : g0, 0.55, 0.98)

  let rate = trend.last3
  let final = trend.total
  let growth = climbing ? 2 : 0
  for (let d = 0; d < remaining; d += 1) {
    if (growth > 0) {
      rate *= 1.03
      growth -= 1
    } else {
      rate *= decay
    }
    final += rate
  }

  return {
    days: trend.days,
    total: trend.total,
    last: lastRow.plays,
    ratio,
    final,
    phase: trend.phase,
    momentum: trend.momentum,
    last_date: lastRow.date || '',
    remaining,
    horizon,
  }
}

/** 有逐日数据时的主模型：不看预算、不看单播放成本，直接用日增和衰减外推最终落点。 */
function runTrackForecast(raw, trend) {
  const seed = num(raw.seed, DEFAULTS.seed) >>> 0
  const samples = clamp(Math.round(num(raw.samples, DEFAULTS.samples)), 1000, 200000)
  const rnd = mulberry32(seed)
  const platform = PLATFORMS[raw.platform] || PLATFORMS.other
  const genre = GENRES[raw.genre] || GENRES.other
  const episodes = Math.max(1, Math.round(num(raw.episodes, 70)))

  const baseRate = Math.max(trend.last3, 1)
  const baseline = Math.max(0, num(raw.baseline_plays, 0))
  if (baseline > 0) trend.total += baseline

  const horizon = clamp(Math.round(num(raw.horizon_days, 30)), 5, 90)
  const inferredElapsed = trend.days + (baseline > 0 ? 1 : 0)
  const elapsed = clamp(Math.round(num(raw.elapsed_days, inferredElapsed)), 1, horizon)
  const remaining = Math.max(0, horizon - elapsed)

  const startDate = raw.start_date ? new Date(raw.start_date) : null
  const dateForDay = (day) => {
    if (!startDate || Number.isNaN(startDate.getTime())) return ''
    const date = new Date(startDate.getTime() + (day - 1) * 86400000)
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
  }

  const g0 = clamp(median(trend.ratios.slice(-5)), 0.55, 1.1)
  const climbing = g0 > 1.02

  const track = Array.from({ length: remaining }, () => [])
  const sims = []
  let decaySum = 0
  for (let i = 0; i < samples; i += 1) {
    let rate = baseRate * lognormal(rnd, 1, 0.12)
    let total = trend.total
    let growth = climbing ? 2 : 0
    const decay = clamp((climbing ? 0.88 : g0) + gauss(rnd) * 0.04, 0.55, 0.98)
    decaySum += decay
    for (let d = 0; d < remaining; d += 1) {
      if (growth > 0) {
        rate *= 1.03
        growth -= 1
      } else {
        rate *= decay
      }
      total += rate
      track[d].push(total)
    }
    sims.push({ final: total, decay })
  }

  const quantileOf = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))))]
  const trajectory = track.map((values, index) => {
    const sorted = values.slice().sort((a, b) => a - b)
    return {
      day: elapsed + index + 1,
      date: dateForDay(elapsed + index + 1),
      p10: quantileOf(sorted, 0.1),
      p50: quantileOf(sorted, 0.5),
      p90: quantileOf(sorted, 0.9),
    }
  })

  const finals = sims.map((s) => s.final).sort((a, b) => a - b)
  const p10 = quantileOf(finals, 0.1)
  const p50 = quantileOf(finals, 0.5)
  const p90 = quantileOf(finals, 0.9)
  const mean = finals.reduce((sum, value) => sum + value, 0) / finals.length
  const decayMean = decaySum / samples

  let pUnder = 0
  let p20 = 0
  let p50t = 0
  let p100 = 0
  for (const s of sims) {
    if (s.final < TIER1) pUnder += 1 / samples
    else if (s.final < TIER2) p20 += 1 / samples
    else if (s.final < TIER3) p50t += 1 / samples
    else p100 += 1 / samples
  }
  const reach = { p20: p20 + p50t + p100, p50: p50t + p100, p100 }

  let nextTier = 0
  if (p50 < TIER1) nextTier = TIER1
  else if (p50 < TIER2) nextTier = TIER2
  else if (p50 < TIER3) nextTier = TIER3
  const gap = nextTier > 0 ? Math.max(0, nextTier - p50) : 0
  const reachNext = nextTier > 0 ? finals.filter((value) => value >= nextTier).length / finals.length : 0

  const horizonText = `发布后第 ${horizon} 天`
  let advice
  if (climbing) {
    advice = `日增还在爬坡（最近动量 +${fmtPct(trend.momentum - 1)}），暂时判不了顶；${horizonText}累计中位 ${fmtPlays(p50)}。`
  } else if (trend.phase === 'decaying') {
    advice = `日增每天约衰减 ${fmtPct(1 - decayMean)}，${horizonText}累计中位 ${fmtPlays(p50)}。`
  } else {
    advice = `日增基本走平，按当前速度外推，${horizonText}累计中位 ${fmtPlays(p50)}。`
  }

  const result = {
    name: String(raw.name || '未命名短剧'),
    mode: 'trend',
    generated_at: new Date().toISOString(),
    profile: {
      platform: raw.platform && PLATFORMS[raw.platform] ? raw.platform : 'other',
      platform_label: platform.label,
      genre: raw.genre && GENRES[raw.genre] ? raw.genre : 'other',
      genre_label: genre.label,
      quality: null,
      hook: null,
      script: null,
      acting: null,
      episodes,
      budget_yuan: 0,
      extra_spend_yuan: 0,
    },
    observed: { plays: trend.total, days: trend.days, assumed_days: false },
    tier_probs: { under20: pUnder, t20_50: p20, t50_100: p50t, over100: p100 },
    reach,
    quantiles: { p10, p50, p90, mean },
    per_episode: p50 / episodes,
    next_tier: { threshold: nextTier, gap, reach_prob: reachNext },
    incremental: null,
    drivers: [
      { key: 'decay', label: '日增衰减速度', corr: -1, weight: 1, direction: '越低越好', phrase: '日增衰减越快，最终落点越低' },
    ],
    trend,
    compare: null,
    advice,
    horizon: { days: horizon, elapsed, remaining, start_date: startDate && !Number.isNaN(startDate.getTime()) ? startDate.toISOString() : null },
    trajectory,
    assumptions: [
      `按 ${trend.days} 天逐日数据外推，不使用预算、题材和单播放成本。`,
      `已过 ${elapsed} 天，推演到发布后第 ${horizon} 天，还剩 ${remaining} 天。`,
      `最近 3 日日均 ${fmtPlays(trend.last3)}，日增衰减比 ${g0.toFixed(3)}${climbing ? '（还在爬坡，按再涨 2 天后转衰减处理）' : ''}。`,
      '播放量口径按平台总播放估算，不含注水、切片分发与二创的重复计数。',
    ],
    sample_count: samples,
  }

  result.compare = compareRuns(raw.previous, result)
  if (result.compare) result.advice = `${advice} ${result.compare.verdict}`
  result.markdown = renderMarkdown(result)
  return result
}

function runForecast(input) {
  const raw = input && typeof input === 'object' ? input : {}
  const trend = analyzeDaily(normalizeDaily(raw.daily))
  if (trend.days >= 3) return runTrackForecast(raw, trend)

  const seed = num(raw.seed, DEFAULTS.seed) >>> 0
  const samples = clamp(Math.round(num(raw.samples, DEFAULTS.samples)), 1000, 200000)
  const rnd = mulberry32(seed)

  const platform = PLATFORMS[raw.platform] || PLATFORMS.other
  const genre = GENRES[raw.genre] || GENRES.other
  const hook = clamp(num(raw.hook, 6), 1, 10)
  const scriptScore = clamp(num(raw.script, 6), 1, 10)
  const acting = clamp(num(raw.acting, 6), 1, 10)
  const q = (hook + scriptScore + acting) / 3
  const budget = Math.max(0, num(raw.budget_yuan, 0))
  const extra = Math.max(0, num(raw.extra_spend_yuan, 0))
  const episodes = Math.max(1, Math.round(num(raw.episodes, 70)))

  const qualityFactor = 0.55 + 0.09 * q
  const ceilingMedian = genre.base * 1e4 * platform.factor * qualityFactor

  const useTau = trend.days >= 3 && trend.tau_estimate !== null
  const tauCenter = useTau ? trend.tau_estimate : (DEFAULTS.tauMin + DEFAULTS.tauMax) / 2

  const samplesArr = []
  for (let i = 0; i < samples; i += 1) {
    const cpa = lognormal(rnd, DEFAULTS.cpaMedian, DEFAULTS.cpaSigma)
    const organic = lognormal(rnd, 0.25 + 0.09 * q, DEFAULTS.organicSigma)
    const K = ceilingMedian * lognormal(rnd, 1, DEFAULTS.ceilingSigma)
    const tau = useTau
      ? clamp(tauCenter * lognormal(rnd, 1, 0.25), 2, 30)
      : DEFAULTS.tauMin + rnd() * (DEFAULTS.tauMax - DEFAULTS.tauMin)
    const seedPlays = K * DEFAULTS.seedShare * (q / 10)

    const paid = budget / cpa
    const paidExtra = (budget + extra) / cpa
    const A = K * organic

    const baseV = paid + seedPlays
    const finalV = baseV + A * (1 - Math.exp(-baseV / A))

    const baseVE = paidExtra + seedPlays
    const finalVE = baseVE + A * (1 - Math.exp(-baseVE / A))

    samplesArr.push({
      cpa,
      organic,
      K,
      tau,
      paid,
      final: finalV,
      finalWithExtra: finalVE,
      delta: finalVE - finalV,
    })
  }

  let observedPlays = num(raw.observed_plays, NaN)
  let observedDays = num(raw.observed_days, NaN)
  let observedAssumed = false
  if (!Number.isFinite(observedPlays) || observedPlays <= 0) {
    if (trend.days >= 2) {
      observedPlays = trend.total
      observedDays = trend.days
    }
  } else if (!Number.isFinite(observedDays) || observedDays <= 0) {
    observedDays = DEFAULTS.defaultObservedDays
    observedAssumed = true
  }
  const hasObserved = Number.isFinite(observedPlays) && observedPlays > 0 && Number.isFinite(observedDays) && observedDays > 0

  const weights = new Array(samplesArr.length).fill(1 / samplesArr.length)
  if (hasObserved) {
    let total = 0
    for (let i = 0; i < samplesArr.length; i += 1) {
      const s = samplesArr[i]
      const predicted = s.final * (1 - Math.exp(-observedDays / s.tau))
      const safe = Math.max(predicted, 1)
      const r = Math.log(observedPlays / safe) / DEFAULTS.obsSigma
      const w = Math.exp(-0.5 * r * r)
      weights[i] = w
      total += w
    }
    if (total > 0) {
      for (let i = 0; i < weights.length; i += 1) weights[i] /= total
    } else {
      for (let i = 0; i < weights.length; i += 1) weights[i] = 1 / samplesArr.length
    }
  }

  const pairs = samplesArr.map((s, i) => ({ v: s.final, w: weights[i] }))
  const extraPairs = samplesArr.map((s, i) => ({ v: s.delta, w: weights[i] }))

  const p10 = weightedQuantile(pairs, 0.1)
  const p50 = weightedQuantile(pairs, 0.5)
  const p90 = weightedQuantile(pairs, 0.9)
  const mean = weightedMean(pairs)

  let pUnder = 0
  let p20 = 0
  let p50t = 0
  let p100 = 0
  for (let i = 0; i < samplesArr.length; i += 1) {
    const v = samplesArr[i].final
    const w = weights[i]
    if (v < TIER1) pUnder += w
    else if (v < TIER2) p20 += w
    else if (v < TIER3) p50t += w
    else p100 += w
  }

  const reach = {
    p20: p20 + p50t + p100,
    p50: p50t + p100,
    p100,
  }

  const driverDefs = [
    { key: 'cpa', label: '单播放成本', get: (s) => s.cpa },
    { key: 'K', label: '题材盘子/天花板', get: (s) => s.K },
    { key: 'organic', label: '自然流量系数', get: (s) => s.organic },
    { key: 'tau', label: '起量速度', get: (s) => s.tau },
  ]
  const finalArr = samplesArr.map((s) => s.final)
  const drivers = driverDefs
    .map((d) => {
      const values = samplesArr.map(d.get)
      const corr = weightedCorr(values, finalArr, weights)
      return { key: d.key, label: d.label, corr, weight: Math.abs(corr) }
    })
    .sort((a, b) => b.weight - a.weight)

  const driverShare = drivers.reduce((sum, d) => sum + d.weight, 0) || 1
  for (const d of drivers) {
    d.weight = d.weight / driverShare
    d.direction = d.corr >= 0 ? '越高越好' : '越低越好'
    d.phrase =
      d.corr >= 0
        ? `${d.label}越高，最终播放越高`
        : `${d.label}越高，最终播放越低`
  }

  const extraMedian = weightedQuantile(extraPairs, 0.5)
  const extraMean = weightedMean(extraPairs)

  let nextTier = 0
  if (p50 < TIER1) nextTier = TIER1
  else if (p50 < TIER2) nextTier = TIER2
  else if (p50 < TIER3) nextTier = TIER3
  const gap = nextTier > 0 ? Math.max(0, nextTier - p50) : 0
  const reachNext = nextTier > 0 ? pairs.filter((p) => p.v >= nextTier).reduce((s, p) => s + p.w, 0) : 0

  const result = {
    name: String(raw.name || '未命名短剧'),
    mode: hasObserved ? 'posterior' : 'prior',
    generated_at: new Date().toISOString(),
    profile: {
      platform: raw.platform && PLATFORMS[raw.platform] ? raw.platform : 'other',
      platform_label: platform.label,
      genre: raw.genre && GENRES[raw.genre] ? raw.genre : 'other',
      genre_label: genre.label,
      quality: Number(q.toFixed(1)),
      hook,
      script: scriptScore,
      acting,
      episodes,
      budget_yuan: budget,
      extra_spend_yuan: extra,
    },
    observed: hasObserved ? { plays: observedPlays, days: observedDays, assumed_days: observedAssumed } : null,
    tier_probs: { under20: pUnder, t20_50: p20, t50_100: p50t, over100: p100 },
    reach,
    quantiles: { p10, p50, p90, mean },
    per_episode: p50 / episodes,
    next_tier: { threshold: nextTier, gap, reach_prob: reachNext },
    incremental: extra > 0 ? { spend: extra, median: extraMedian, mean: extraMean, per_play: extraMedian > 0 ? extra / extraMedian : 0 } : null,
    drivers: drivers.slice(0, 4),
    trend,
    compare: null,
    advice: '',
    assumptions: [],
    sample_count: samples,
  }

  result.compare = compareRuns(raw.previous, result)
  result.advice = result.compare ? result.compare.verdict : buildAdvice(result)
  result.assumptions = buildAssumptions({ budget, extra, q, genre, platform, samples, hasObserved, observedPlays, observedDays, trend, observedAssumed })
  result.markdown = renderMarkdown(result)
  return result
}

function buildAdvice(r) {
  if (!r.observed) {
    return '这是只靠预算和题材的粗估。上线后补 2–3 天逐日数据再推一次，结论会明显不同。'
  }
  const target = r.next_tier
  if (r.trend.phase === 'decaying') {
    return '日增已进入衰减，先不要加投；等日增重新抬头再决定。'
  }
  if (r.trend.phase === 'accelerating') {
    if (target.threshold > 0) {
      return `仍在起量。冲 ${fmtPlays(target.threshold)} 还差约 ${fmtPlays(target.gap)}，概率 ${fmtPct(target.reach_prob)}；要提速只能加投或改善留存。`
    }
    return '已在最高档，重点转成控制单播放成本。'
  }
  if (target.threshold > 0) {
    return `进入平台期，加投的边际收益会下降；冲下一档还差约 ${fmtPlays(target.gap)}。`
  }
  return '已在最高档，重点转成控制单播放成本。'
}

function buildAssumptions(ctx) {
  const list = []
  list.push(`样本 ${ctx.samples.toLocaleString('en-US')} 次蒙特卡洛，未使用真实历史数据校准。`)
  list.push(`预算 ${fmtMoney(ctx.budget)}${ctx.extra > 0 ? `，追加 ${fmtMoney(ctx.extra)}（档位概率不含追加部分）` : ''}；单播放成本先验中位 0.04 元（对数正态 σ=0.40）。`)
  list.push(`题材天花板 ${ctx.genre.label} × ${ctx.platform.label} 系数 ${ctx.platform.factor} × 质量系数 ${(0.55 + 0.09 * ctx.q).toFixed(2)}。`)
  list.push('播放量口径按平台总播放估算，不含注水、切片分发与二创带来的重复计数。')
  if (ctx.hasObserved) {
    list.push(`已播 ${fmtPlays(ctx.observedPlays)} / 上线 ${ctx.observedDays} 天，按起量曲线反推后验权重。`)
  }
  if (ctx.observedAssumed) list.push('只填了已播播放、没填上线天数，按 7 天估算。')
  if (ctx.trend && ctx.trend.tau_estimate) {
    list.push(`起量速度由逐日衰减拟合，tau≈${ctx.trend.tau_estimate.toFixed(1)} 天。`)
  }
  if (ctx.trend && ctx.trend.days > 0) {
    list.push(`逐日数据按「上线第 1 天起连续记录」处理，共 ${ctx.trend.days} 天。`)
  }
  return list
}

function compareRuns(previous, current) {
  if (!previous || typeof previous !== 'object') return null
  const prevResult = previous.result && typeof previous.result === 'object' ? previous.result : previous
  const prevP50 = num(prevResult.p50 ?? (prevResult.quantiles && prevResult.quantiles.p50), NaN)
  if (!Number.isFinite(prevP50) || prevP50 <= 0) return null

  const curP50 = current.quantiles.p50
  const deltaPct = (curP50 - prevP50) / prevP50
  const sameInput = Boolean(previous.same_input === true)
  const direction = Math.abs(deltaPct) <= 0.1 ? '基本持平' : deltaPct > 0 ? '上调' : '下调'

  const prevProbs = prevResult.tier_probs || {}
  const probDelta = {
    under20: (current.tier_probs.under20 || 0) - num(prevProbs.under20, 0),
    t20_50: (current.tier_probs.t20_50 || 0) - num(prevProbs.t20_50, 0),
    t50_100: (current.tier_probs.t50_100 || 0) - num(prevProbs.t50_100, 0),
    over100: (current.tier_probs.over100 || 0) - num(prevProbs.over100, 0),
  }

  const changes = []
  const prevInput = previous.input && typeof previous.input === 'object' ? previous.input : {}
  const same = (a, b) => Number.isFinite(num(a, NaN)) && num(a, 0) === num(b, 0)
  if (!same(prevInput.budget_yuan, current.profile.budget_yuan) && Number.isFinite(num(prevInput.budget_yuan, NaN))) {
    changes.push({ label: '投放预算', from: fmtMoney(num(prevInput.budget_yuan, 0)), to: fmtMoney(current.profile.budget_yuan) })
  }
  if (
    Number.isFinite(num(prevInput.quality, NaN)) &&
    Number.isFinite(num(current.profile.quality, NaN)) &&
    Math.abs(num(prevInput.quality, 0) - num(current.profile.quality, 0)) >= 0.3
  ) {
    changes.push({ label: '质量总分', from: num(prevInput.quality, 0).toFixed(1), to: num(current.profile.quality, 0).toFixed(1) })
  }
  if (Number.isFinite(num(prevInput.observed_plays, NaN)) && current.observed && Math.abs(num(prevInput.observed_plays, 0) - current.observed.plays) > 1) {
    changes.push({ label: '已播播放', from: fmtPlays(num(prevInput.observed_plays, 0)), to: fmtPlays(current.observed.plays) })
  }
  if (prevInput.platform && current.profile.platform && prevInput.platform !== current.profile.platform) {
    changes.push({ label: '平台', from: prevInput.platform_label || prevInput.platform, to: current.profile.platform_label })
  }
  if (prevInput.genre && current.profile.genre && prevInput.genre !== current.profile.genre) {
    changes.push({ label: '题材', from: prevInput.genre_label || prevInput.genre, to: current.profile.genre_label })
  }
  if (Number.isFinite(num(prevInput.episodes, NaN)) && num(prevInput.episodes, 0) !== current.profile.episodes) {
    changes.push({ label: '集数', from: String(num(prevInput.episodes, 0)), to: String(current.profile.episodes) })
  }
  if (previous.input && previous.input.trend_phase && previous.input.trend_phase !== current.trend.phase) {
    changes.push({ label: '趋势阶段', from: phaseLabel(previous.input.trend_phase), to: phaseLabel(current.trend.phase) })
  }

  const fading = current.trend.declining_streak >= 2
  let verdict
  if (sameInput && Math.abs(deltaPct) <= 0.02) {
    verdict = '输入没有变化，结果按同一套参数复算，所以数字一致；要看到变化，得改预算、质量分或补充新数据。'
  } else if (direction === '基本持平') {
    verdict = '与上次基本一致，不需要改投放；继续观察日增有没有转向。'
  } else if (direction === '上调') {
    if (current.trend.phase === 'accelerating' && !fading) {
      verdict = '预期上调，日增仍在加速，可以按新预期追加投放。'
    } else if (current.trend.phase === 'accelerating' && fading) {
      verdict = '预期上调，但日增已连续回落，追加前先看明天能否止跌。'
    } else if (current.trend.phase === 'decaying') {
      verdict = '预期上调但日增在衰减：这次上调来自输入假设（预算 / 质量 / 口径），不是市场变好，不建议追高。'
    } else {
      verdict = '预期上调，但没有逐日数据，变化来自预算 / 质量 / 口径调整，需要上线数据确认。'
    }
  } else {
    if (current.trend.phase === 'decaying') {
      verdict = '预期下调且日增在衰减，先停加投，等日增止跌。'
    } else {
      verdict = '预期下调，先控制追加投放，确认是口径变化还是市场变化。'
    }
  }

  const tail = []
  if (probDelta.over100 > 0.05) tail.push(`破 1 亿概率上升 ${fmtPct(probDelta.over100)}，值得重新评估分账谈判价码。`)
  if (probDelta.t20_50 < -0.08) tail.push(`2000–5000 万档概率下降 ${fmtPct(Math.abs(probDelta.t20_50))}，风险在往低档走。`)

  return {
    at: previous.at || previous.generated_at || null,
    prev_p50: prevP50,
    cur_p50: curP50,
    delta_pct: deltaPct,
    direction,
    same_input: sameInput,
    prob_delta: probDelta,
    changes,
    verdict: [verdict].concat(tail).join(' '),
  }
}

function renderMarkdown(r) {
  const lines = []
  const head = r.mode === 'trend' ? '按逐日数据外推' : r.mode === 'posterior' ? '结合已播数据的推演' : '首次推演（还没有真实数据）'
  lines.push(`## ${r.name} · ${head}`)
  lines.push('')
  const scopeLabel = r.mode === 'trend' && r.horizon ? `发布后第 ${r.horizon.days} 天累计` : '中位档位'
  lines.push(`**${scopeLabel}：${tierLabel(tierOf(r.quantiles.p50))}**（中位 ${fmtPlays(r.quantiles.p50)}，均值 ${fmtPlays(r.quantiles.mean)}，集均 ${fmtPlays(r.per_episode)}）`)
  lines.push('')
  if (r.mode === 'trend') {
    lines.push(`本次口径：${r.profile.platform_label} · ${r.profile.genre_label} · 按 ${r.trend.days} 天逐日数据外推`)
  } else {
    lines.push(`本次口径：${r.profile.platform_label} · ${r.profile.genre_label} · 预算 ${fmtMoney(r.profile.budget_yuan)} · 质量 ${r.profile.quality.toFixed(1)}（钩子 ${r.profile.hook} / 剧本 ${r.profile.script} / 制作 ${r.profile.acting}）`)
  }
  lines.push('')
  if (!r.compare) {
    lines.push(`> ${r.advice}`)
    lines.push('')
  }

  if (r.compare) {
    lines.push('### 与上一次输入对比')
    lines.push(`- 上次中位 ${fmtPlays(r.compare.prev_p50)} → 本次 ${fmtPlays(r.compare.cur_p50)}（${r.compare.direction} ${fmtPct(Math.abs(r.compare.delta_pct))}）`)
    if (r.compare.changes.length) {
      lines.push(`- 变化项：${r.compare.changes.map((c) => `${c.label} ${c.from} → ${c.to}`).join('；')}`)
    }
    lines.push(`- 研判：${r.compare.verdict}`)
    lines.push('')
  }

  if (r.trend && r.trend.days > 0) {
    lines.push(`### 逐日趋势（${r.trend.days} 天）`)
    lines.push(`- 阶段判断：**${phaseLabel(r.trend.phase)}**；近 3 日日均 ${fmtPlays(r.trend.last3)}，动量 ${fmtPct(r.trend.momentum - 1)}`)
    lines.push(`- 累计 ${fmtPlays(r.trend.total)}，峰值 ${fmtPlays(r.trend.peak ? r.trend.peak.plays : 0)}（第 ${r.trend.peak ? r.trend.peak.index + 1 : 0} 天）`)
    if (r.trend.cpa_trend) {
      lines.push(`- 单播放成本 ${r.trend.cpa_trend.first.toFixed(3)} → ${r.trend.cpa_trend.last.toFixed(3)} 元（${fmtPct(r.trend.cpa_trend.delta_pct)}）`)
    }
    lines.push(`- 未来 7 日按当前趋势外推：约 ${fmtPlays(r.trend.forecast7)}`)
    for (const s of r.trend.signals) lines.push(`- ${s}`)
    lines.push('')
  }

  if (r.trajectory && r.trajectory.length && r.horizon) {
    lines.push(`### 发布后 ${r.horizon.days} 天推演`)
    lines.push(`- 已过 ${r.horizon.elapsed} 天，剩余 ${r.horizon.remaining} 天`)
    const checkpoints = [7, 14, 21, 30, r.horizon.days].filter(
      (day, index, list) => day <= r.horizon.days && day > r.horizon.elapsed && list.indexOf(day) === index,
    )
    for (const day of checkpoints) {
      const point = r.trajectory.find((item) => item.day === day)
      if (!point) continue
      lines.push(`- 第 ${day} 天${point.date ? `（${point.date}）` : ''}：中位 ${fmtPlays(point.p50)}，80% 区间 ${fmtPlays(point.p10)} – ${fmtPlays(point.p90)}`)
    }
    lines.push('')
  }

  lines.push('### 三档达标概率')
  lines.push(`- 达到 2000 万：**${fmtPct(r.reach.p20)}**`)
  lines.push(`- 达到 5000 万：**${fmtPct(r.reach.p50)}**`)
  lines.push(`- 达到 1 亿：**${fmtPct(r.reach.p100)}**`)
  lines.push('')
  lines.push('### 落点分布')
  lines.push(`- 2000 万以下：${fmtPct(r.tier_probs.under20)}`)
  lines.push(`- 2000 万 – 5000 万：${fmtPct(r.tier_probs.t20_50)}`)
  lines.push(`- 5000 万 – 1 亿：${fmtPct(r.tier_probs.t50_100)}`)
  lines.push(`- 1 亿以上：${fmtPct(r.tier_probs.over100)}`)
  lines.push('')
  lines.push('### 区间（80%）')
  lines.push(`- 悲观 P10：${fmtPlays(r.quantiles.p10)}`)
  lines.push(`- 中位 P50：${fmtPlays(r.quantiles.p50)}`)
  lines.push(`- 乐观 P90：${fmtPlays(r.quantiles.p90)}`)
  lines.push('')

  if (r.next_tier.threshold > 0) {
    lines.push('### 下一档')
    lines.push(`- 目标：${fmtPlays(r.next_tier.threshold)}`)
    lines.push(`- 距中位缺口：${fmtPlays(r.next_tier.gap)}`)
    lines.push(`- 破档概率：**${fmtPct(r.next_tier.reach_prob)}**`)
    lines.push('')
  }

  if (r.incremental) {
    lines.push(`### 追投测算（+${fmtMoney(r.incremental.spend)}）`)
    lines.push(`- 预计新增播放中位：${fmtPlays(r.incremental.median)}`)
    lines.push(`- 折算边际成本：约 ${r.incremental.per_play.toFixed(3)} 元 / 播放`)
    lines.push('')
  }

  lines.push('### 关键驱动')
  for (const d of r.drivers) {
    lines.push(`- ${d.phrase}（贡献 ${fmtPct(d.weight)}）`)
  }
  lines.push('')
  lines.push('### 本次推演依赖的假设')
  for (const a of r.assumptions) lines.push(`- ${a}`)
  return lines.join('\n')
}

// ── 时序推理规则（经验外推，不模拟平台分发） ───────────────────────────────
const TIMESERIES_DEFAULTS = {
  underestimateRateRatio: 0.4,
  underestimateDailyRatio: 0.45,
  underestimateDropRatio: 0.6,
  underestimateSamples: 3,
  tailCorrection: 0.6,
  lateNightCorrection: 0.5,
  lateNightMinutes: 30,
  jitter: 0.05,
  stallRatePerMin: 100,
  stallMinutes: 30,
  cliffDropRatio: 0.85,
  tailWindowMinutes: 45,
}

function tsTodOf(ms) {
  const date = new Date(ms)
  return date.getHours() * 60 + date.getMinutes()
}

function tsMean(values) {
  const list = values.filter((value) => Number.isFinite(value))
  if (!list.length) return null
  return list.reduce((sum, value) => sum + value, 0) / list.length
}

/**
 * 严格按 Step1–7 执行的经验时序外推。
 * 持久变量通过按时间重放快照重建，保证同一份数据每次得到相同结论。
 */
function runTimeseries(snapshots, options = {}) {
  const cfg = { ...TIMESERIES_DEFAULTS, ...(options || {}) }
  const rows = (Array.isArray(snapshots) ? snapshots : [])
    .map((item) => ({ t: new Date(item && item.t).getTime(), total: num(item && item.total, NaN) }))
    .filter((item) => Number.isFinite(item.t) && Number.isFinite(item.total))
    .sort((a, b) => a.t - b.t)
  if (rows.length < 2) return null

  const dayClose = new Map()
  const daySamples = new Map()
  const rateHistory = []
  const tailHistory = []
  let lastValid = null
  let dirty = 0

  for (const row of rows) {
    const day = dataDayKey(row.t)
    if (!daySamples.has(day)) daySamples.set(day, [])
    daySamples.get(day).push(row)

    // Step1 脏数据：小于上一条有效值，丢弃且不更新任何状态
    if (lastValid && row.total < lastValid.total) {
      dirty += 1
      continue
    }
    // Step2 速率
    if (lastValid) {
      const gap = (row.t - lastValid.t) / 60000
      if (gap > 0) {
        rateHistory.push({
          day,
          tod: tsTodOf(row.t),
          rate: (row.total - lastValid.total) / gap,
          ts: row.t,
        })
      }
    }
    lastValid = row
    dayClose.set(day, row.total)
    // 尾部增量按当日收盘回填（该日结束时统一计算）
  }

  const days = Array.from(dayClose.keys()).sort()
  const dailyIncrease = new Map()
  for (let i = 1; i < days.length; i += 1) {
    dailyIncrease.set(days[i], dayClose.get(days[i]) - dayClose.get(days[i - 1]))
  }

  const currentDay = dataDayKey(lastValid.t)
  for (const day of days) {
    if (day >= currentDay) continue
    const close = dayClose.get(day)
    for (const sample of daySamples.get(day) || []) {
      tailHistory.push({ day, tod: tsTodOf(sample.t), tail: close - sample.total })
    }
  }

  // Step4.1 峰值识别：日增最大，且后续至少两天低于该值
  let peak = null
  const dayList = days.filter((day) => dailyIncrease.has(day))
  if (dayList.length >= 3) {
    let bestIndex = -1
    let best = -Infinity
    dayList.forEach((day, index) => {
      const inc = dailyIncrease.get(day)
      if (inc > best) {
        best = inc
        bestIndex = index
      }
    })
    const later = dayList.slice(bestIndex + 1)
    if (bestIndex >= 0 && later.length >= 2 && later.every((day) => dailyIncrease.get(day) < best)) {
      const peakDay = dayList[bestIndex]
      const samples = daySamples.get(peakDay) || []
      peak = {
        day: peakDay,
        dailyGain: best,
        firstTotal: samples.length ? samples[0].total : 0,
        samples,
        rates: rateHistory.filter((item) => item.day === peakDay).map((item) => ({ tod: item.tod, rate: item.rate })),
      }
    }
  }

  const currentRate = rateHistory.length ? rateHistory[rateHistory.length - 1].rate : null
  if (currentRate === null) return null

  const currentTod = tsTodOf(lastValid.t)
  let prevDay = null
  for (const day of days) {
    if (day < currentDay) prevDay = day
  }
  const dailyIncreaseNow = prevDay ? lastValid.total - dayClose.get(prevDay) : null

  const near = (list, tod, windowMinutes) => list.filter((item) => Math.abs(item.tod - tod) <= windowMinutes)
  const baseRate = tsMean(near(rateHistory.filter((item) => item.day !== currentDay), currentTod, 60).map((item) => item.rate))
  const peakRate = peak ? tsMean(near(peak.rates, currentTod, 60).map((item) => item.rate)) : null

  // Step4.2 峰值低估判定（爬坡期不执行）
  let isPeakUnderestimate = false
  if (peak) {
    const ratioA = peakRate && peakRate > 0 ? currentRate / peakRate : null
    let ratioB = null
    const currentFirst = (daySamples.get(currentDay) || [])[0]
    if (currentFirst && peak.firstTotal !== null) {
      const upto = peak.samples.filter((sample) => tsTodOf(sample.t) <= currentTod)
      const peakCum = upto.length ? upto[upto.length - 1].total - peak.firstTotal : 0
      const currentCum = lastValid.total - currentFirst.total
      if (peakCum > 0) ratioB = currentCum / peakCum
    }
    const lastSamples = rateHistory.slice(-Math.max(1, cfg.underestimateSamples))
    const condC =
      rateHistory.length >= cfg.underestimateSamples &&
      lastSamples.every((item) => {
        const ref = tsMean(near(peak.rates, item.tod, 60).map((x) => x.rate))
        return ref !== null && ref > 0 && item.rate / ref <= 1 - cfg.underestimateDropRatio
      })
    isPeakUnderestimate =
      (ratioA !== null && ratioA <= cfg.underestimateRateRatio) ||
      (ratioB !== null && ratioB <= cfg.underestimateDailyRatio) ||
      condC
  }

  // Step4.3 趋势（单一标签）
  const ratio = baseRate && baseRate > 0 ? currentRate / baseRate : null
  let trend = '中性'
  if (ratio !== null && Math.abs(ratio - 1) <= cfg.jitter) {
    trend = '中性'
  } else if (ratio !== null && ratio >= 1) {
    trend = '偏强'
  } else if (isPeakUnderestimate) {
    trend = '偏弱（峰值低估）'
  } else if (ratio !== null) {
    trend = '偏弱'
  }

  // Step5 收盘预估（单值，不做多情景）
  const minutesLeft = Math.max(0, 1440 - currentTod)
  const tailNear = tailHistory.filter((item) => item.day < currentDay && Math.abs(item.tod - currentTod) <= cfg.tailWindowMinutes)
  const expectedTail = tailNear.length
    ? tsMean(tailNear.map((item) => item.tail))
    : Math.max(0, currentRate) * minutesLeft * 0.85
  const correction =
    (isPeakUnderestimate ? cfg.tailCorrection : 1) * (minutesLeft < cfg.lateNightMinutes ? cfg.lateNightCorrection : 1)
  const estimateClose = lastValid.total + expectedTail * correction

  // Step6 风险（高 / 低）
  const longTail = rateHistory.filter((item) => item.day !== currentDay && (item.tod < 360 || item.tod >= 1320))
  const longTailMean = tsMean(longTail.map((item) => item.rate))
  const recent = rateHistory.filter((item) => lastValid.t - item.ts <= cfg.stallMinutes * 60000)
  const condStall = recent.length >= 2 && recent.every((item) => item.rate <= cfg.stallRatePerMin)
  const condCliff = longTailMean !== null && longTailMean > 0 && currentRate <= longTailMean * (1 - cfg.cliffDropRatio)
  const riskLevel = condStall || condCliff ? '高风险' : '低风险'

  return {
    rate_per_min: currentRate,
    daily_increase: dailyIncreaseNow,
    estimate_close: estimateClose,
    trend,
    risk_level: riskLevel,
    is_peak_underestimate: isPeakUnderestimate,
    meta: {
      phase: peak ? '衰减周期' : '爬坡期',
      peak_day: peak ? peak.day : null,
      peak_daily_gain: peak ? peak.dailyGain : null,
      base_rate: baseRate,
      peak_rate: peakRate,
      expected_tail: expectedTail,
      correction_factor: correction,
      minutes_left: minutesLeft,
      long_tail_mean: longTailMean,
      samples: rateHistory.length,
      dirty_dropped: dirty,
      current_day: currentDay,
      current_tod: currentTod,
    },
  }
}

/**
 * 融合当日收盘区间：保留原有衰减区间，并把经验时序单点按 ±toleranceMinutes 误差并入。
 * 单点仍用原模型的收盘估计，区间取两者并集。
 */
function fuseDailyClose(snapshots, options = {}) {
  const base = projectTodayClose(snapshots)
  const ts = runTimeseries(snapshots, options)
  if (!base && !ts) return null
  if (!base) {
    return {
      point: ts.estimate_close,
      added: ts.daily_increase,
      low: ts.estimate_close,
      high: ts.estimate_close,
      minutesLeft: ts.meta.minutes_left,
      rough: true,
      rate: ts.rate_per_min,
      ts,
      fusion: { tolerance: 0, deviation: 0, mode: 'timeseries-only' },
    }
  }
  if (!ts) {
    return {
      point: base.close,
      added: base.added,
      low: base.closeLow,
      high: base.closeHigh,
      minutesLeft: base.minutesLeft,
      rough: base.rough,
      rate: base.rate,
      ts: null,
      fusion: { tolerance: 0, deviation: 0, mode: 'decay-only' },
    }
  }
  const tolerance = Math.abs(ts.rate_per_min) * num(options.toleranceMinutes, 30)
  const deviation = Math.abs(ts.estimate_close - base.close)
  const band = deviation + tolerance
  return {
    point: base.close,
    added: base.added,
    low: Math.min(base.closeLow, base.close - band),
    high: Math.max(base.closeHigh, base.close + band),
    minutesLeft: base.minutesLeft,
    rough: base.rough,
    rate: base.rate,
    ts,
    fusion: { tolerance, deviation, band: Number(band.toFixed(2)), mode: 'fused' },
  }
}

/**
 * 缺收盘自愈：已完成的某天最后一条记录早于 23:30 时，用历史同时刻尾段增量推算该日收盘。
 * 返回 { inferred: [{t,total,inferred:true,basis}], merged }，merged 已按时间排序。
 */
function isCloseRecord(day, row) {
  const time = new Date(row.t).getTime()
  if (dataDayKey(time) !== day) return false
  if (tsTodOf(time) >= 23 * 60 + 30) return true
  // 00:00–00:29 的记录按 00:30 规则属于前一天，它就是那天的真实收盘
  return localDayKey(time) > day
}

function inferMissingCloses(snapshots, options = {}) {
  const cfg = { ...TIMESERIES_DEFAULTS, ...(options || {}) }
  const source = Array.isArray(snapshots) ? snapshots : []
  // 推算行是派生数据：每次都从真实记录重算（公式改动能立刻作用到旧数据）
  const raw = source.filter((item) => !(item && item.inferred))
  const rows = raw
    .map((item) => ({
      t: new Date(item && item.t).getTime(),
      total: num(item && item.total, NaN),
      inferred: Boolean(item && item.inferred),
    }))
    .filter((item) => Number.isFinite(item.t) && Number.isFinite(item.total))
    .sort((a, b) => a.t - b.t)
  if (rows.length < 2) return { inferred: [], merged: raw }

  const byDay = new Map()
  for (const row of rows) {
    const day = dataDayKey(row.t)
    if (!byDay.has(day)) byDay.set(day, [])
    byDay.get(day).push(row)
  }
  const days = Array.from(byDay.keys()).sort()
  const latest = days[days.length - 1]

  const dayClose = new Map()
  const inferred = []
  const pushClose = (day, total, basis) => {
    const value = Math.max(0, total)
    if (!(value > 0)) return
    const previous = dayClose.get(day)
    if (previous !== undefined && previous >= value) return
    dayClose.set(day, value)
    const when = new Date(`${day}T23:59:00`)
    if (Number.isNaN(when.getTime())) return
    inferred.push({ t: when.toISOString(), total: value, inferred: true, basis })
  }

  // 已知收盘：23:30 之后，或次日 00:00–00:29（按归日规则属于当天）
  for (const day of days) {
    const list = byDay.get(day)
    const closeRecord = list.slice().reverse().find((row) => isCloseRecord(day, row))
    if (closeRecord) dayClose.set(day, closeRecord.total)
  }

  const tailPool = []
  for (const day of days) {
    const close = dayClose.get(day)
    if (close === undefined) continue
    for (const row of byDay.get(day)) tailPool.push({ day, tod: tsTodOf(row.t), tail: close - row.total })
  }

  // 数据日 D 的起点 = D 00:30（00:30 归日规则），到次日 00:30 结束，共 1440 分钟
  const dayStartMs = (key) => {
    const parts = key.split('-').map(Number)
    return new Date(parts[0], parts[1] - 1, parts[2], 0, 30, 0, 0).getTime()
  }
  const daysBetween = (fromKey, toKey) => {
    const out = []
    const from = dayStartMs(fromKey)
    const to = dayStartMs(toKey)
    for (let cursor = from + 86400000; cursor < to; cursor += 86400000) {
      const date = new Date(cursor)
      out.push(`${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`)
    }
    return out
  }

  // ── 历史「日内进度曲线」───────────────────────────────────────
  // f(m) = 数据日开始后第 m 分钟时，已完成的当日增长占当天总增长的比例。
  // 只用「当天有真实收盘 + 前一天也是真实收盘 + 两个日历日相邻」的日子来算。
  const curveSamples = []
  const growthList = []
  for (let index = 1; index < days.length; index += 1) {
    const day = days[index]
    const prevDay = days[index - 1]
    const close = dayClose.get(day)
    const prevClose = dayClose.get(prevDay)
    if (close === undefined || prevClose === undefined) continue
    if (Math.round((dayStartMs(day) - dayStartMs(prevDay)) / 86400000) !== 1) continue
    const total = close - prevClose
    if (!(total > 0)) continue
    growthList.push(total)
    const start = dayStartMs(day)
    const points = []
    for (const row of byDay.get(day)) {
      const minute = Math.max(0, Math.min(1440, (row.t - start) / 60000))
      const value = Math.max(0, Math.min(1, (row.total - prevClose) / total))
      points.push({ m: minute, f: value })
    }
    points.sort((a, b) => a.m - b.m)
    if (points.length >= 2 && points[points.length - 1].f >= 0.9) curveSamples.push(points)
  }

  const progressAt = (minute) => {
    if (!curveSamples.length) return null
    let sum = 0
    for (const points of curveSamples) {
      let prev = { m: 0, f: 0 }
      let value = null
      for (const point of points) {
        if (point.m <= 0) {
          prev = point.f > prev.f ? point : prev
          continue
        }
        if (minute <= point.m) {
          const span = point.m - prev.m
          value = span > 0 ? prev.f + (point.f - prev.f) * ((minute - prev.m) / span) : point.f
          break
        }
        prev = point
      }
      if (value === null) value = prev.f
      sum += Math.max(0, Math.min(1, value))
    }
    return sum / curveSamples.length
  }

  // 日增衰减比：相邻两个真实收盘日的日增之比，取最近 5 个的中位数
  const decayRatios = []
  for (let i = 1; i < growthList.length; i += 1) {
    if (growthList[i - 1] > 0) decayRatios.push(growthList[i] / growthList[i - 1])
  }
  let decayRatio = null
  if (decayRatios.length) {
    const recent = decayRatios.slice(-5).sort((a, b) => a - b)
    const middle = recent.length % 2 ? recent[(recent.length - 1) / 2] : (recent[recent.length / 2 - 1] + recent[recent.length / 2]) / 2
    decayRatio = Math.max(0.3, Math.min(1.5, middle))
  }

  // 第一遍：有记录但缺收盘的已完成日
  for (let index = 0; index < days.length; index += 1) {
    const day = days[index]
    if (day === latest) continue
    if (dayClose.has(day)) continue
    const list = byDay.get(day)
    const last = list[list.length - 1]
    const tod = tsTodOf(last.t)
    const near = tailPool.filter((item) => item.day !== day && Math.abs(item.tod - tod) <= cfg.tailWindowMinutes)
    let tail = near.length ? tsMean(near.map((item) => item.tail)) : null
    let basis = 'history'
    if (tail === null || tail <= 0) {
      const prev = list.length > 1 ? list[list.length - 2] : null
      const minutes = prev ? (last.t - prev.t) / 60000 : 0
      let rate = prev && minutes > 0 ? (last.total - prev.total) / minutes : 0
      if (!(rate > 0) && list.length > 1) {
        const first = list[0]
        const span = (last.t - first.t) / 60000
        rate = span > 0 ? (last.total - first.total) / span : 0
      }
      tail = Math.max(0, rate) * (1440 - tod) * 0.85
      basis = 'fallback'
    }
    let candidate = last.total + Math.max(0, tail)
    // 不得高于其后的真实记录
    const nextReal = rows.find((row) => row.t > last.t && !row.inferred)
    if (nextReal) {
      if (candidate >= nextReal.total && nextReal.total > last.total) {
        // 尾段估计会把下一天已经发生的增长全部吃进来（下一天日增变 0）。
        // 用历史日内进度曲线分摊：昨天剩余份额 ∝ (1 − f(m0))，今天已过份额 ∝ f(m1)。
        const nextRealDay = dataDayKey(nextReal.t)
        const m0 = Math.max(0, Math.min(1440, (last.t - dayStartMs(day)) / 60000))
        const m1 = Math.max(0, Math.min(1440, (nextReal.t - dayStartMs(nextRealDay)) / 60000))
        const f0 = progressAt(m0)
        const f1 = progressAt(m1)
        let share = null
        if (f0 !== null && f1 !== null && (1 - f0) + f1 > 0) share = (1 - f0) / ((1 - f0) + f1)
        if (share === null) {
          // 历史不足，退回按分钟数比例
          const boundary = dayStartMs(nextRealDay)
          const remainMinutes = Math.max(0, (boundary - last.t) / 60000)
          const elapsedAfter = Math.max(0, (nextReal.t - boundary) / 60000)
          share = remainMinutes + elapsedAfter > 0 ? remainMinutes / (remainMinutes + elapsedAfter) : 0.5
          basis = 'time-split'
        } else {
          basis = 'shape'
        }
        candidate = last.total + (nextReal.total - last.total) * share
      }
      candidate = Math.min(candidate, nextReal.total)
    }
    if (candidate <= last.total) candidate = last.total
    if (candidate > dayClose.get(day) || dayClose.get(day) === undefined) pushClose(day, candidate, basis)
  }

  // 第二遍：整段缺失的日期 → 用「日增衰减比 + 日内进度曲线」估算；历史不足才退回按天均分
  for (let index = 0; index < days.length - 1; index += 1) {
    const day = days[index]
    const nextDay = days[index + 1]
    const anchor = dayClose.get(day)
    if (anchor === undefined) continue
    const gaps = daysBetween(day, nextDay)
    if (!gaps.length) continue
    const nextFirst = byDay.get(nextDay)[0]
    const growth = nextFirst.total - anchor
    if (!(growth > 0)) continue

    let allocated = false
    if (decayRatio !== null && curveSamples.length) {
      const m1 = Math.max(0, Math.min(1440, (nextFirst.t - dayStartMs(nextDay)) / 60000))
      const f1 = progressAt(m1)
      if (f1 !== null) {
        const weights = []
        let power = 1
        let totalWeight = 0
        for (let k = 0; k < gaps.length; k += 1) {
          power *= decayRatio
          weights.push(power)
          totalWeight += power
        }
        // 下一天到 nextFirst 为止的份额 = f1 × 下一天整天日增 (g0 × r^(n+1))
        totalWeight += f1 * power * decayRatio
        if (totalWeight > 0) {
          const g0 = growth / totalWeight
          let cumulative = anchor
          gaps.forEach((gapDay, order) => {
            cumulative += g0 * weights[order]
            pushClose(gapDay, cumulative, 'gap-decay')
          })
          allocated = true
        }
      }
    }
    if (!allocated) {
      const per = growth / (gaps.length + 1)
      gaps.forEach((gapDay, order) => pushClose(gapDay, anchor + per * (order + 1), 'gap'))
    }
  }

  if (!inferred.length) return { inferred: [], merged: raw }
  const merged = raw.concat(inferred).sort((a, b) => new Date(a.t) - new Date(b.t))
  return { inferred, merged }
}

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

function DramaSectionIcon(props) {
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

function DramaForecastPanel() {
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

function DramaSidebarAction(props) {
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

function DramaOverlay() {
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

    return {
      inject: ['slots'],
      __test: { analyzeSnapshots, estimateFromSnapshots, mergeSnapshots, dataDayKey, runTimeseries, fuseDailyClose, inferMissingCloses },
      apply(ctx) {
        dramaOpenSettings = () => {
          try {
            if (ctx.layout && typeof ctx.layout.selectPanel === 'function') ctx.layout.selectPanel('settings')
          } catch (error) {
            /* ignore */
          }
        }
        dramaPickDirectory = async () => {
          try {
            const service = (ctx.get && ctx.get('uiWorkspace')) || ctx.uiWorkspace
            if (service && typeof service.pickDirectory === 'function') return await service.pickDirectory()
          } catch (error) {
            /* ignore */
          }
          return null
        }
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'drama-forecast',
          order: 40,
          label: '短剧跑量看板',
        }, DramaForecastPanel))
        ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
          name: 'settings.section.icon',
          id: 'drama-forecast',
          order: 40,
        }, DramaSectionIcon))
        ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action',
          id: 'drama-forecast-entry',
          order: 40,
          label: '跑量看板',
        }, DramaSidebarAction))
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'drama-forecast-overlay',
          order: 40,
        }, DramaOverlay))
      },
    }
  },
})
