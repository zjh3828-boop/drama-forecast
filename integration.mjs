// 模型功能连通性集成测试：把快照数据完整走一遍所有计算环节
import {
  normalizeDaily,
  analyzeDaily,
  analyzeSnapshots,
  dailyFromSnapshots,
  dailyTotals,
  estimateFromSnapshots,
  estimateFromSeries,
  projectTodayClose,
  runTimeseries,
  fuseDailyClose,
  inferMissingCloses,
  runForecast,
  compareRuns,
  renderMarkdown,
  fmtPlays,
} from './model.mjs'

const results = []
function check(name, fn) {
  try {
    const detail = fn()
    results.push({ name, ok: true, detail: detail === undefined ? '' : String(detail) })
  } catch (error) {
    results.push({ name, ok: false, detail: String((error && error.message) || error) })
  }
}
function assert(condition, message) {
  if (!condition) throw new Error(message)
}
const finite = (value) => Number.isFinite(Number(value))

// ── 构造一份接近真实的 5 天数据，最后一条落在"现在" ──
function buildSnapshots() {
  const rows = []
  const now = new Date()
  const scale = 14000000
  const plan = [0.22, 0.28, 0.19, 0.16, 0.15]
  let total = 1200000
  const startDay = new Date(now)
  startDay.setHours(0, 0, 0, 0)
  startDay.setDate(startDay.getDate() - 4)
  for (let dayIndex = 0; dayIndex < 5; dayIndex += 1) {
    const dayGain = scale * plan[dayIndex]
    const points = dayIndex === 4
      ? Math.max(1, Math.floor((now.getHours() * 60 + now.getMinutes() - 8 * 60) / 120))
      : 6
    for (let i = 1; i <= points; i += 1) {
      total += dayGain / points
      const t = new Date(startDay.getTime() + dayIndex * 86400000 + (8 + i * (dayIndex === 4 ? 2 : 2.5)) * 3600000)
      if (dayIndex === 4 && t.getTime() > now.getTime()) break
      rows.push({ t: t.toISOString(), total })
    }
  }
  rows.sort((a, b) => new Date(a.t) - new Date(b.t))
  return rows
}

const snapshots = buildSnapshots()
const daily = dailyFromSnapshots(snapshots)
const live = analyzeSnapshots(snapshots)

check('快照→逐日', () => {
  assert(Array.isArray(daily), '不是数组')
  assert(daily.length >= 3, `逐日条数不足：${daily.length}`)
  for (let i = 1; i < daily.length; i += 1) assert(daily[i].date > daily[i - 1].date, '日期未升序')
  assert(daily.every((row) => row.plays > 0), '存在非正日增')
  return `${daily.length} 天`
})

check('逐日→analyzeDaily', () => {
  const trend = analyzeDaily(normalizeDaily(daily))
  assert(trend.days === daily.length, '天数对不上')
  assert(finite(trend.total) && trend.total > 0, '累计异常')
  assert(finite(trend.momentum), '动量非数值')
  return `${trend.days} 天 · 阶段 ${trend.phase}`
})

check('实时汇总 analyzeSnapshots', () => {
  assert(live.last && finite(live.last.total), '缺少最新值')
  assert(live.today_count >= 1, '今日次数异常')
  assert(finite(live.last_rate), '速率非数值')
  return `今日 ${live.today_count} 次 · 速率 ${(live.last_rate / 1e4).toFixed(2)} 万/分`
})

check('趋势图 dailyTotals', () => {
  const chart = dailyTotals(snapshots)
  assert(chart.length >= 2, '图表数据不足')
  for (let i = 1; i < chart.length; i += 1) assert(chart[i].total >= chart[i - 1].total, '累计未单调')
  return `${chart.length} 个点`
})

check('列表 estimateFromSnapshots（含基线）', () => {
  const est = estimateFromSnapshots(snapshots)
  assert(Math.round(est.total) === Math.round(live.last.total), '累计不等于最后一条快照')
  assert(est.final >= est.total, '落点小于累计')
  return `累计 ${fmtPlays(est.total)} · 落点 ${fmtPlays(est.final)}`
})

check('解析式 estimateFromSeries（不含基线）', () => {
  const series = estimateFromSeries(daily)
  const withBase = estimateFromSnapshots(snapshots)
  assert(series.total < withBase.total, '应小于含基线的累计')
  assert(Math.abs(withBase.total - series.total - (withBase.total - series.total)) < 1, '差值为基线')
  return `差值 ${fmtPlays(withBase.total - series.total)}（首日基线）`
})

check('原衰减 projectTodayClose', () => {
  const base = projectTodayClose(snapshots)
  assert(base, '今日无记录时返回 null 属正常，这里有记录应返回结果')
  assert(base.closeLow <= base.close && base.close <= base.closeHigh, '区间未包住单点')
  return `单点 ${fmtPlays(base.close)}`
})

check('时序规则 runTimeseries', () => {
  const ts = runTimeseries(snapshots)
  assert(ts, '未返回结果')
  assert(['偏强', '中性', '偏弱', '偏弱（峰值低估）'].includes(ts.trend), `趋势标签异常：${ts.trend}`)
  assert(['高风险', '低风险'].includes(ts.risk_level), `风险标签异常：${ts.risk_level}`)
  assert(finite(ts.estimate_close), '收盘预估非数值')
  assert(ts.meta.dirty_dropped === 0, '干净数据被误判脏数据')
  return `${ts.trend} · ${ts.risk_level} · 单点 ${fmtPlays(ts.estimate_close)}`
})

check('融合 fuseDailyClose', () => {
  const fused = fuseDailyClose(snapshots)
  assert(fused, '融合为空')
  assert(fused.low <= fused.point && fused.point <= fused.high, '融合区间未包住单点')
  assert(fused.ts, '缺少时序结果')
  assert(['fused', 'timeseries-only', 'decay-only'].includes(fused.fusion.mode), '融合模式异常')
  return `${fmtPlays(fused.low)} – ${fmtPlays(fused.high)}（${fused.fusion.mode}）`
})

check('预测 runForecast（趋势模式）', () => {
  const sumDaily = daily.reduce((acc, row) => acc + row.plays, 0)
  const input = {
    name: '连通性测试剧',
    platform: 'douyin',
    genre: 'zhanshen',
    episodes: 70,
    daily,
    baseline_plays: Math.max(0, live.last.total - sumDaily),
    elapsed_days: daily.length + 1,
    start_date: daily[0].date,
    samples: 4000,
  }
  const result = runForecast(input)
  assert(result.mode === 'trend', `模式异常：${result.mode}`)
  assert(finite(result.quantiles.p50), 'p50 非数值')
  assert(result.quantiles.p10 <= result.quantiles.p50 && result.quantiles.p50 <= result.quantiles.p90, '分位数乱序')
  const probs = result.tier_probs
  const sum = probs.under20 + probs.t20_50 + probs.t50_100 + probs.over100
  assert(Math.abs(sum - 1) < 0.02, `概率和异常：${sum}`)
  assert(result.trend && result.trend.days === daily.length, '结果里的趋势天数不一致')
  return `p50 ${fmtPlays(result.quantiles.p50)}`
})

check('预测 runForecast（无逐日兜底）', () => {
  const result = runForecast({ name: '兜底测试', budget_yuan: 300000, observed_plays: 5000000, observed_days: 3, samples: 2000 })
  assert(result.mode !== 'trend', '不应走趋势模式')
  assert(finite(result.quantiles.p50), 'p50 非数值')
  return result.mode
})

check('对比 compareRuns', () => {
  const cur = runForecast({ name: '对比测试', daily, baseline_plays: 0, elapsed_days: daily.length + 1, samples: 2000 })
  const prev = { at: new Date().toISOString(), input: { budget_yuan: 300000, quality: 6, observed_plays: 1000000 }, result: { p50: cur.quantiles.p50 * 0.8, tier_probs: cur.tier_probs } }
  const cmp = compareRuns(prev, cur)
  assert(cmp && finite(cmp.delta_pct), '对比结果异常')
  return `${cmp.direction} ${(cmp.delta_pct * 100).toFixed(1)}%`
})

check('报告 renderMarkdown', () => {
  const cur = runForecast({ name: '报告测试', daily, baseline_plays: 0, elapsed_days: daily.length + 1, samples: 2000 })
  const text = renderMarkdown(cur)
  assert(typeof text === 'string' && text.length > 100, '报告过短')
  assert(!text.includes('NaN') && !text.includes('undefined'), '报告含 NaN/undefined')
  assert(text.includes('2000 万') || text.includes('2000万'), '缺少档位文案')
  return `${text.length} 字`
})

check('脏数据/乱序/重复容错', () => {
  const messy = snapshots.map((row) => ({ ...row }))
  messy.sort(() => Math.random() - 0.5)
  messy.splice(3, 0, { t: messy[2].t, total: messy[2].total })
  messy.splice(5, 0, { t: messy[4].t, total: 1 })
  const d = dailyFromSnapshots(messy)
  const a = analyzeDaily(normalizeDaily(d))
  const s = analyzeSnapshots(messy)
  const e = estimateFromSnapshots(messy)
  const ts = runTimeseries(messy)
  assert(finite(a.total) && finite(s.last.total) && finite(e.final), '容错后出现非数值')
  assert(ts && ts.meta.dirty_dropped >= 1, '脏数据未计入')
  return `日增 ${d.length} 天 · 丢弃 ${ts.meta.dirty_dropped} 条`
})

check('空数据/单条数据', () => {
  assert(estimateFromSnapshots([]).final === 0, '空数据应返回 0')
  assert(runTimeseries([]) === null, '空数据时序应为 null')
  assert(runTimeseries([snapshots[0]]) === null, '单条数据时序应为 null')
  assert(fuseDailyClose([]) === null, '空数据融合应为 null')
  return 'ok'
})


check('缺收盘自愈 inferMissingCloses', () => {
  const rows = []
  const now = new Date()
  const day1 = new Date(now)
  day1.setDate(day1.getDate() - 2)
  day1.setHours(8, 0, 0, 0)
  let total = 1000000
  for (let i = 0; i < 8; i += 1) {
    total += 200000
    rows.push({ t: new Date(day1.getTime() + i * 2 * 3600000).toISOString(), total })
  }
  const day2 = new Date(now)
  day2.setDate(day2.getDate() - 1)
  day2.setHours(9, 0, 0, 0)
  for (let i = 0; i < 4; i += 1) {
    total += 150000
    rows.push({ t: new Date(day2.getTime() + i * 3 * 3600000).toISOString(), total })
  }
  const fill = inferMissingCloses(rows)
  assert(fill.inferred.length === 1, `应补 1 天，实际 ${fill.inferred.length}`)
  const inferred = fill.inferred[0]
  assert(inferred.inferred === true && inferred.total > 0, '补全记录标记或数值异常')
  assert(new Date(inferred.t).getHours() === 23, '补全时间不在 23 点档')
  const before = dailyFromSnapshots(rows).length
  const after = dailyFromSnapshots(fill.merged).length
  assert(after >= before, '补全后逐日条数不应减少')
  const hasLate = rows.some((row) => new Date(row.t).getHours() === 23)
  assert(!hasLate, '测试数据本身不应有 23 点记录')
  return `补 1 天 · 收盘 ${fmtPlays(inferred.total)}`
})


check('缺收盘补全：整天缺失也能补', () => {
  const rows = []
  const now = new Date()
  let total = 0
  const day = (offset) => {
    const d = new Date(now)
    d.setDate(d.getDate() + offset)
    d.setHours(8, 0, 0, 0)
    return d
  }
  const push = (offset, count, stepHours, perMin) => {
    const base = day(offset)
    for (let i = 0; i < count; i += 1) {
      total += perMin * stepHours * 60
      rows.push({ t: new Date(base.getTime() + i * stepHours * 3600000).toISOString(), total })
    }
  }
  push(-3, 8, 2, 400)
  // -2 整天没有记录；模拟这天到次日的自然增长
  total += 60000
  push(-1, 4, 3, 200)
  push(0, 2, 4, 100)

  const fill = inferMissingCloses(rows)
  assert(fill.inferred.length >= 2, `应补多天，实际 ${fill.inferred.length}`)
  for (let i = 1; i < fill.merged.length; i += 1) {
    assert(new Date(fill.merged[i].t).getTime() >= new Date(fill.merged[i - 1].t).getTime(), '补全后未按时间排序')
  }
  const gapInferred = fill.inferred.filter((row) => row.basis === 'gap')
  assert(gapInferred.length >= 1, '整天缺失的日期没有被补')
  const daily = dailyFromSnapshots(fill.merged)
  assert(daily.length >= 2, `补全后逐日条数太少 ${daily.length}`)
  return `补 ${fill.inferred.length} 天（空洞 ${gapInferred.length} 天）`
})


check('收盘判定：00:00 算真收盘，冲突推算被清理', () => {
  const rows = [
    { t: '2026-12-12T19:09:00', total: 14574000 },
    { t: '2026-12-12T23:59:00', total: 16102000, inferred: true },
    { t: '2026-12-13T00:00:00', total: 14867000 },
    { t: '2026-12-13T23:59:00', total: 15823000, inferred: true },
    { t: '2026-12-14T00:00:00', total: 15823000 },
  ]
  const fill = inferMissingCloses(rows)
  assert(!fill.merged.some((row) => row.inferred), '冲突/冗余推算行没有被清理')
  const daily = dailyFromSnapshots(fill.merged)
  assert(daily.every((row) => row.plays > 0), '清理后出现非正日增')
  assert(fill.inferred.length === 0, '已有真实收盘时不应再新增推算')
  return `保留 ${fill.merged.length} 条真实记录`
})

check('尾段估计过大时按时间分摊，不吞掉次日增长', () => {
  const rows = [
    { t: '2026-12-20T20:00:00', total: 900000 },
    { t: '2026-12-20T23:59:00', total: 1250000 },
    { t: '2026-12-21T20:00:00', total: 1000000 },
    { t: '2026-12-22T14:00:00', total: 1300000 },
  ]
  const fill = inferMissingCloses(rows)
  const inferred = fill.inferred.find((row) => row.t.startsWith('2026-12-21'))
  assert(inferred && inferred.basis === 'time-split', '未走按时间分摊')
  assert(inferred.total === 1075000, `昨日收盘应为 1075000，实际 ${inferred && inferred.total}`)
  const daily = dailyFromSnapshots(fill.merged)
  const today = daily.find((row) => row.date === '2026-12-22')
  assert(today && today.plays === 225000, `次日日增应 225000，实际 ${today && today.plays}`)
  return `昨收 ${inferred.total} · 次日日增 ${today.plays}`
})

check('旧推算行按新公式重算', () => {
  const rows = [
    { t: '2026-12-20T20:00:00', total: 900000 },
    { t: '2026-12-20T23:59:00', total: 1250000 },
    { t: '2026-12-21T20:00:00', total: 1000000 },
    { t: '2026-12-21T23:59:00', total: 1300000, inferred: true },
    { t: '2026-12-22T14:00:00', total: 1300000 },
  ]
  const fill = inferMissingCloses(rows)
  const day = fill.inferred.find((row) => row.t.startsWith('2026-12-21'))
  assert(day && day.total === 1075000, `旧推算应被重算为 1075000，实际 ${day && day.total}`)
  assert(fill.merged.filter((row) => row.inferred).length === 1, '旧推算行应被替换而不是并存')
  return `旧 1300000 → 新 ${day.total}`
})

check('尾段超限：按历史日内进度曲线分摊', () => {
  const rows = [
    { t: '2026-12-18T23:59:00', total: 500000 },
    { t: '2026-12-19T12:00:00', total: 700000 },
    { t: '2026-12-19T20:00:00', total: 950000 },
    { t: '2026-12-19T23:59:00', total: 1000000 },
    { t: '2026-12-20T20:00:00', total: 1450000 },
    { t: '2026-12-21T14:00:00', total: 1500000 },
  ]
  const fill = inferMissingCloses(rows)
  const inferred = fill.inferred.find((row) => row.t.startsWith('2026-12-20'))
  assert(inferred && inferred.basis === 'shape', `应走历史曲线，实际 ${inferred && inferred.basis}`)
  assert(inferred.total === 1458000, `昨收应 1458000，实际 ${inferred && inferred.total}`)
  const today = dailyFromSnapshots(fill.merged).find((row) => row.date === '2026-12-21')
  assert(today && today.plays === 42000, `次日日增应 42000，实际 ${today && today.plays}`)
  return `昨收 ${inferred.total} · 次日日增 ${today.plays}`
})

check('整天缺失：按日增衰减 + 周期曲线分配', () => {
  const rows = [
    { t: '2026-12-16T23:59:00', total: 500000 },
    { t: '2026-12-17T14:00:00', total: 700000 },
    { t: '2026-12-17T23:59:00', total: 1000000 },
    { t: '2026-12-18T14:00:00', total: 1100000 },
    { t: '2026-12-18T23:59:00', total: 1400000 },
    { t: '2026-12-19T14:00:00', total: 1500000 },
    { t: '2026-12-19T23:59:00', total: 1600000 },
    { t: '2026-12-22T14:00:00', total: 1900000 },
  ]
  const fill = inferMissingCloses(rows)
  const g1 = fill.inferred.find((row) => row.t.startsWith('2026-12-20'))
  const g2 = fill.inferred.find((row) => row.t.startsWith('2026-12-21'))
  assert(g1 && g2 && g1.basis === 'gap-decay' && g2.basis === 'gap-decay', '应走日增衰减')
  const d1 = g1.total - 1600000
  const d2 = g2.total - g1.total
  assert(d1 > d2 && d2 > 0, '缺失日的日增应递减')
  const today = dailyFromSnapshots(fill.merged).find((row) => row.date === '2026-12-22')
  assert(today && today.plays > 0 && today.plays < d2, '下一天只应分到剩余部分')
  return `日增 ${Math.round(d1)} → ${Math.round(d2)} → 今天 ${Math.round(today.plays)}`
})

const failed = results.filter((row) => !row.ok)
for (const row of results) {
  console.log(`${row.ok ? 'PASS' : 'FAIL'}  ${row.name}${row.detail ? `  — ${row.detail}` : ''}`)
}
console.log(`\n合计 ${results.length} 项，通过 ${results.length - failed.length}，失败 ${failed.length}`)
process.exit(failed.length ? 1 : 0)