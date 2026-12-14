// 交互冒烟测试：项目列表 → 新建 → 记录两次 → 看差额/速度 → 补多天 → 出预测
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('./client.js', import.meta.url), 'utf8')

let factory
const storage = new Map()
const sandbox = {
  console,
  navigator: {},
  window: {
    __ModuleLoader__: { load: (spec) => { factory = spec.factory } },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
    },
    setTimeout: (fn) => { fn(); return 0 },
    clearTimeout: () => {},
    confirm: () => true,
  },
}
vm.createContext(sandbox)
vm.runInContext(source, sandbox)

const scopes = new Map()
let scope = { slots: [], cursor: 0 }

function withScope(component, fn) {
  const key = component.name || 'anonymous'
  let slots = scopes.get(key)
  if (!slots) {
    slots = []
    scopes.set(key, slots)
  }
  const previous = scope
  scope = { slots, cursor: 0 }
  try {
    return fn()
  } finally {
    scope = previous
  }
}

const React = {
  createElement(type, props, ...children) {
    return { type, props: props || {}, children: children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false) }
  },
  useState(init) {
    const index = scope.cursor++
    const slots = scope.slots
    if (!(index in slots)) slots[index] = typeof init === 'function' ? init() : init
    return [slots[index], (next) => { slots[index] = typeof next === 'function' ? next(slots[index]) : next }]
  },
  useMemo(fn) { return fn() },
  useRef(init) {
    const index = scope.cursor++
    if (!(index in scope.slots)) scope.slots[index] = { current: init }
    return scope.slots[index]
  },
  useEffect(fn) { fn() },
}
const requireStub = (name) => {
  if (name === 'react') return React
  throw new Error(`unexpected require: ${name}`)
}

const mod = factory(requireStub)
let section
mod.apply({
  slots: {
    inject(_key, cb) {
      const reg = cb()
      if (reg.options && reg.options.name === 'settings.section') section = reg.Component
    },
    register(options, Component) { return { options, Component } },
  },
})

function expand(node) {
  if (!node || typeof node !== 'object') return node
  if (Array.isArray(node)) return node.map(expand)
  if (typeof node.type === 'function') {
    const Component = node.type
    const props = node.children.length ? { ...node.props, children: node.children } : node.props
    return expand(withScope(Component, () => Component(props)))
  }
  return { ...node, children: (node.children || []).map(expand) }
}

function render() {
  return expand(withScope(section, () => section({ close() {} })))
}

function walk(node, visit) {
  if (!node || typeof node !== 'object') return
  visit(node)
  for (const child of node.children || []) walk(child, visit)
}

function find(tree, predicate) {
  let found = null
  walk(tree, (node) => { if (!found && predicate(node)) found = node })
  return found
}

function button(tree, label) {
  return find(tree, (n) => n.type === 'button' && String(n.children.join('')) === label)
}

function placeholder(tree, text) {
  return find(tree, (n) => n.type === 'input' && n.props.placeholder === text)
}

function text(tree) { return JSON.stringify(tree) }

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

// 1. 空列表 → 新建
let tree = render()
assert(text(tree).includes('还没有项目'), '空状态未渲染')
button(tree, '＋ 新建项目').props.onClick()
tree = render()
assert(text(tree).includes('当前数据'), '未进入详情页')

// 2. 第一次记录（指定时间）
find(tree, (n) => n.type === 'input' && n.props.type === 'datetime-local').props.onChange({ target: { value: '2026-12-11T09:00' } })
tree = render()
placeholder(tree, '例如 1929').props.onChange({ target: { value: '120' } })
tree = render()
button(tree, '记录').props.onClick()
tree = render()
assert(text(tree).includes('最新'), '只有一条记录时未显示实时卡')

// 3. 第二次记录（不同分钟）→ 差额 + 每分钟
find(tree, (n) => n.type === 'input' && n.props.type === 'datetime-local').props.onChange({ target: { value: '2026-12-11T09:05' } })
tree = render()
placeholder(tree, '例如 1929').props.onChange({ target: { value: '160' } })
tree = render()
button(tree, '记录').props.onClick()
tree = render()
assert(text(tree).includes('较上次'), '未显示与上次的差额')
assert(text(tree).includes('万 / 分钟'), '未显示每分钟速度')
assert(text(tree).includes('2 次记录'), '记录数不对')

// 4. 补多天 → 满 3 天可比后出预测
button(tree, '批量粘贴多天').props.onClick()
tree = render()
const paste = find(tree, (n) => n.type === 'textarea')
assert(paste, '粘贴框未出现')
paste.props.onChange({ target: { value: '2026-12-12 160\n2026-12-13 190\n2026-12-14 230\n2026-12-15 270' } })
tree = render()
button(tree, '解析并追加').props.onClick()
tree = render()
assert(text(tree).includes('达到 2000 万'), '补足天数后未出概率')
assert(text(tree).includes('逐日趋势'), '未渲染趋势')

// 5. 返回列表看汇总
button(tree, '← 全部项目').props.onClick()
tree = render()
assert(text(tree).includes('累计'), '列表未显示汇总')
assert(text(tree).includes('30 天落点'), '列表未显示 30 天落点')

// 6. 坏历史隔离
storage.set('drama-forecast/history/v5', JSON.stringify([null, { name: 'x' }, { name: 'ok', snapshot: { result: { p50: 1000 } } }]))
scopes.clear()
tree = render()
find(tree, (n) => n.type === 'button' && JSON.stringify(n).includes('新项目 1')).props.onClick()
tree = render()
assert(text(tree).includes('损坏记录'), '坏历史未提示')

// 7. 00:30 归日 + 列表基线 + 倒序拦截
const t = mod.__test
const day = t.analyzeSnapshots([
  { t: '2026-12-11T20:00:00', total: 12800000 },
  { t: '2026-12-12T00:03:00', total: 13000000 },
  { t: '2026-12-12T10:00:00', total: 14000000 },
])
assert(day.today_count === 1, '00:03 的记录没有归到前一天')
assert(Math.round(day.today) === 1000000, '较前一日收盘没有用归日后的基线')

const est = t.estimateFromSnapshots([
  { t: '2026-12-07T10:00:00', total: 150000 },
  { t: '2026-12-08T10:00:00', total: 152000 },
  { t: '2026-12-09T10:00:00', total: 154000 },
])
assert(Math.round(est.total) === 154000, '列表累计丢了首日基线')
assert(est.final >= est.total, '30 天落点小于当前累计')

const bad = t.mergeSnapshots([{ t: '2026-12-11T09:00:00', total: 100 }], [{ t: '2026-12-11T10:00:00', total: 50 }])
assert(Boolean(bad.error), '倒序/倒退的数据没有被拦截')

const relaxed = t.mergeSnapshots(
  [{ t: '2026-12-11T09:00:00', total: 100 }],
  [{ t: '2026-12-11T10:00:00', total: 50 }],
  { allowDecrease: true },
)
assert(!relaxed.error && relaxed.next.length === 2, '手动修正应允许倒退写入')

const many = []
for (let i = 0; i < 1000; i += 1) many.push({ t: new Date(2026, 0, 1, 0, i).toISOString(), total: i + 1 })
const capped = t.mergeSnapshots([], many)
assert(capped.next.length === 1000, '记录不应该有上限')
assert(capped.dropped === 0, '不应该删除任何记录')

// 8. 时序规则：峰值低估、脏数据丢弃、融合区间
function dayRows(dayOffset, startTotal, perMin) {
  const rows = []
  let total = startTotal
  const day = new Date()
  day.setHours(8, 0, 0, 0)
  day.setDate(day.getDate() + dayOffset)
  for (let i = 0; i < 28; i += 1) {
    total += perMin * 30
    rows.push({ t: new Date(day.getTime() + i * 30 * 60000).toISOString(), total })
  }
  return { rows, close: total }
}
const tsRows = (() => {
  const a = dayRows(-3, 0, 1000)
  const b = dayRows(-2, a.close, 3000)
  const c = dayRows(-1, b.close, 500)
  const d = dayRows(0, c.close, 100)
  return [...a.rows, ...b.rows, ...c.rows, ...d.rows]
})()
const ts = t.runTimeseries(tsRows)
assert(ts, '时序规则没有返回结果')
assert(ts.trend === '偏弱（峰值低估）', `趋势标签不对：${ts.trend}`)
assert(ts.is_peak_underestimate === true, '峰值低估没有触发')
assert(ts.risk_level === '高风险' || ts.risk_level === '低风险', '风险等级不是高/低')
assert(Number.isFinite(ts.estimate_close), '预估收盘不是数值')

const dirtyRows = tsRows.map((row) => ({ ...row }))
dirtyRows.splice(10, 0, { t: tsRows[9].t, total: 1 })
assert(t.runTimeseries(dirtyRows).meta.dirty_dropped >= 1, '脏数据没有被丢弃')

const fused = t.fuseDailyClose(tsRows)
assert(fused, '融合结果为空')
assert(fused.low <= fused.point && fused.point <= fused.high, '融合区间不包含单点')
assert(fused.ts && fused.ts.trend, '融合结果缺少时序标签')

console.log('all smoke checks passed')
