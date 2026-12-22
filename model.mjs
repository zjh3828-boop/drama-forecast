// 短剧增量推演 · 纯计算内核
// 无任何 import；Host 工具与本地面板共用同一份算法（面板侧由 build-client.mjs 内联）。

export const TIER1 = 20_000_000
export const TIER2 = 50_000_000
export const TIER3 = 100_000_000

export const PLATFORMS = {
  douyin: { label: '抖音', factor: 1.30 },
  kuaishou: { label: '快手', factor: 1.10 },
  hongguo: { label: '红果', factor: 1.00 },
  wechat: { label: '微信小程序', factor: 0.80 },
  other: { label: '其他', factor: 0.90 },
}

export const GENRES = {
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

export const DEFAULTS = {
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

export function fmtPlays(value) {
  const n = Number.isFinite(value) ? value : 0
  if (n >= 1e8) return `${trimNumber(n / 1e8, 4)} 亿`
  if (n >= 1e4) return `${trimNumber(n / 1e4, 2)} 万`
  return `${trimNumber(n, 0)}`
}

export function fmtMoney(yuan) {
  const n = Number.isFinite(yuan) ? yuan : 0
  if (n >= 1e8) return `${(n / 1e8).toFixed(2)} 亿元`
  if (n >= 1e4) return `${(n / 1e4).toFixed(0)} 万元`
  return `${Math.round(n)} 元`
}

export function fmtPct(v) {
  return `${(v * 100).toFixed(1)}%`
}

export function tierOf(value) {
  if (value >= TIER3) return 3
  if (value >= TIER2) return 2
  if (value >= TIER1) return 1
  return 0
}

export function tierLabel(tier) {
  if (tier >= 3) return '1 亿以上'
  if (tier === 2) return '5000 万 – 1 亿'
  if (tier === 1) return '2000 万 – 5000 万'
  return '2000 万以下'
}

export function phaseLabel(phase) {
  if (phase === 'accelerating') return '加速起量'
  if (phase === 'decaying') return '衰减'
  if (phase === 'plateau') return '平台期'
  return '数据不足'
}

/** 把多种形态的逐日输入归一成 [{date, plays, spend}]。
 *  支持：对象数组 / 纯数字数组（当日新增播放，单位次）/ 以空格或换行分隔的数字串（可带「万」「亿」）。
 */
export function normalizeDaily(input) {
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
export function analyzeDaily(daily) {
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
export function analyzeSnapshots(snapshots) {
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
export function dailyFromSnapshots(snapshots) {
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
export function projectTodayClose(snapshots, nowMs) {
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
export function dailyTotals(snapshots) {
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
export function estimateFromSnapshots(snapshots, horizonDays) {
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
export function estimateFromSeries(daily, horizonDays) {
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
export function runTrackForecast(raw, trend) {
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

export function runForecast(input) {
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

export function compareRuns(previous, current) {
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

export function renderMarkdown(r) {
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
export const TIMESERIES_DEFAULTS = {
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
export function runTimeseries(snapshots, options = {}) {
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
export function fuseDailyClose(snapshots, options = {}) {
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

export function inferMissingCloses(snapshots, options = {}) {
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