import { readFileSync } from 'node:fs'
import { runForecast } from './model.mjs'
import { openLogin, status as loginStatus, collect as collectPlays } from './browser.mjs'
import { checkUpdate, applyUpdate } from './update.mjs'
import { readUsage } from './usage.mjs'
import { exportProject } from './export.mjs'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

export const inject = ['tools']

const PLATFORM_KEYS = ['douyin', 'kuaishou', 'hongguo', 'wechat', 'other']
const GENRE_KEYS = [
  'zhanshen', 'mengbao', 'tianchong', 'chongsheng', 'nixi',
  'zongcai', 'fuchou', 'jiating', 'guzhuang', 'xuanyi', 'other',
]

const DESCRIPTION = [
  '推算一部短剧的最终跑量落点：给出达到 2000 万、5000 万、1 亿的累计概率、80% 区间、趋势阶段和缺口。',
  '有 3 天以上逐日数据时，按发布后第 30 天为视窗外推，不需要预算；最少只要剧名加一串日增播放（万），如 daily_plays_wan: [120, 156, 198]。',
  '没有逐日数据时，退回按预算和题材的粗估；省略参数时默认抖音、战神/兵王、30 万元预算、质量分 6、70 集。',
  '给了 previous 快照时会与上一次输入对比，判断上调/下调。',
  '这是结构化推演，不是用真实历史数据训练出的模型：数值用于比较和排序，不要当成精确预测。',
].join('')

const parameters = {
  type: 'object',
  properties: {
    name: { type: 'string', description: '剧名。' },
    platform: {
      type: 'string',
      enum: PLATFORM_KEYS,
      description: '发行平台，默认 douyin。不同平台的盘子系数不同。',
    },
    genre: {
      type: 'string',
      enum: GENRE_KEYS,
      description: '题材，默认 zhanshen（战神/兵王）。决定题材天花板的先验。',
    },
    budget_yuan: { type: 'number', description: '投放预算，单位元。只填 0 时按自然起量估算。' },
    hook: { type: 'number', description: '前 3 集钩子强度，1–10，默认 6。' },
    script: { type: 'number', description: '剧本完成度，1–10，默认 6。' },
    acting: { type: 'number', description: '演员与制作水平，1–10，默认 6。' },
    episodes: { type: 'number', description: '集数，默认 70。' },
    daily: {
      type: 'array',
      description: '逐日数据，按时间正序。可直接给数字数组（当日新增播放，单位次），也可给对象数组。有 3 天以上时改成按日增和衰减直接外推。',
      items: {
        oneOf: [
          { type: 'number' },
          {
            type: 'object',
            properties: {
              date: { type: 'string', description: '日期，可省略。' },
              plays: { type: 'number', description: '当日新增播放，单位次。' },
              spend: { type: 'number', description: '当日消耗，单位元，可省略。' },
            },
            required: ['plays'],
          },
        ],
      },
    },
    daily_plays_wan: {
      type: 'array',
      description: '更省事的写法：每天新增播放一串数字，单位万，按时间正序，例如 [120, 156, 198]。只给这一串也能分析。',
      items: { type: 'number' },
    },
    baseline_plays_wan: {
      type: 'number',
      description: '日常新增序列没覆盖到的起始累计播放，单位万。例如首日已跑到 200 万、daily_plays_wan 只从第 2 天开始，就填 200。',
    },
    horizon_days: {
      type: 'number',
      description: '推演视窗：发布后第几天为止，默认 30。',
    },
    elapsed_days: {
      type: 'number',
      description: '已经过去的天数（从发布日算）。例如 12.07 发布、今天 12.10 收盘，填 4。',
    },
    start_date: {
      type: 'string',
      description: '发布日，ISO 日期，如 2026-12-07。用于给推演节点标日期。',
    },
    observed_plays: { type: 'number', description: '已播总播放，单位次。没有 daily 时使用。' },
    observed_days: { type: 'number', description: '已上线天数。与 observed_plays 配对。' },
    extra_spend_yuan: { type: 'number', description: '假设追加的投放预算，单位元；填了会额外给出加投增量。' },
    previous: {
      type: 'object',
      description: '上一次推演快照：{at, input:{budget_yuan,quality,observed_plays,trend_phase}, result:{p50,tier_probs}}。用于对比研判。',
      additionalProperties: true,
    },
    samples: { type: 'number', description: '蒙特卡洛样本数，默认 20000。' },
  },
  required: ['name'],
}

const outputSchema = {
  type: 'object',
  properties: {
    markdown: { type: 'string', description: '可直接阅读的推演报告。' },
    tier_probs: { type: 'object', description: '四档概率。' },
    quantiles: { type: 'object', description: 'P10 / P50 / P90 / 均值。' },
  },
  additionalProperties: true,
}

function json(payload) {
  return new Response(JSON.stringify(payload), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

function originAllowed(request) {
  let origin = null
  try {
    origin = request && request.headers ? request.headers.get('origin') : null
  } catch (error) {
    origin = null
  }
  if (!origin) return true
  try {
    const host = new URL(origin).host
    const self = request.headers.get('host')
    return Boolean(self) && host === self
  } catch (error) {
    return false
  }
}

async function handle(operation, request) {
  if (!originAllowed(request)) {
    return json({ ok: false, message: 'forbidden origin' })
  }
  try {
    return json(await operation())
  } catch (error) {
    return json({ ok: false, message: String((error && error.message) || error) })
  }
}

export function apply(ctx) {
  const mountRoutes = (web) => {
    ctx.effect(() =>
      web.register({
        kind: 'exact',
        path: '/api/drama-forecast/ping',
        resource: async (request) => {
          if (!originAllowed(request)) return json({ ok: false, message: 'forbidden origin' })
          let version = pkg.version
          try {
            version = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version
          } catch (error) {
            /* 退回模块加载时的版本 */
          }
          return json({ ok: true, version, time: new Date().toISOString() })
        },
      }),
    )
    ctx.effect(() =>
      web.register({
        kind: 'exact',
        path: '/api/drama-forecast/collect',
        resource: async (request) => {
          let name = ''
          let mode = 'favorites'
          try {
            const params = new URL(request.url).searchParams
            name = params.get('name') || ''
            mode = params.get('mode') === 'search' ? 'search' : 'favorites'
          } catch (error) {
            name = ''
            mode = 'favorites'
          }
          return handle(() => collectPlays(name, { mode }), request)
        },
      }),
    )
    ctx.effect(() =>
      web.register({
        kind: 'exact',
        path: '/api/drama-forecast/login',
        resource: async (request) => handle(openLogin, request),
      }),
    )
    ctx.effect(() =>
      web.register({
        kind: 'exact',
        path: '/api/drama-forecast/login/status',
        resource: async (request) => handle(loginStatus, request),
      }),
    )
    ctx.effect(() =>
      web.register({
        kind: 'exact',
        path: '/api/drama-forecast/update/check',
        resource: async (request) => handle(checkUpdate, request),
      }),
    )
    ctx.effect(() =>
      web.register({
        kind: 'exact',
        path: '/api/drama-forecast/update/apply',
        resource: async (request) => handle(applyUpdate, request),
      }),
    )
    ctx.effect(() =>
      web.register({
        kind: 'exact',
        path: '/api/drama-forecast/export',
        handler: async (req, res) => {
          const send = (status, payload) => {
            res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
            res.end(JSON.stringify(payload))
          }
          const origin = req.headers.origin
          if (origin) {
            try {
              if (new URL(origin).host !== req.headers.host) {
                send(403, { ok: false, message: 'forbidden origin' })
                return
              }
            } catch (error) {
              send(403, { ok: false, message: 'forbidden origin' })
              return
            }
          }
          if (req.method !== 'POST') {
            send(405, { ok: false, message: 'method not allowed' })
            return
          }
          try {
            const chunks = []
            let size = 0
            for await (const chunk of req) {
              size += chunk.length
              if (size > 8 * 1024 * 1024) throw new Error('请求体过大')
              chunks.push(chunk)
            }
            const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
            send(200, await exportProject(body))
          } catch (error) {
            send(200, { ok: false, message: String((error && error.message) || error) })
          }
        },
      }),
    )
    ctx.effect(() =>
      web.register({
        kind: 'exact',
        path: '/api/drama-forecast/usage',
        resource: async (request) => handle(() => readUsage(ctx), request),
      }),
    )
  }

  // webServer 可能在插件 apply 之后才就绪：就绪前每秒重试，避免每次重启 DSH 都要手动开关插件
  const web = ctx.get('webServer')
  if (web) {
    mountRoutes(web)
  } else {
    let attempts = 0
    const timer = setInterval(() => {
      attempts += 1
      const ready = ctx.get('webServer')
      if (ready) {
        clearInterval(timer)
        mountRoutes(ready)
        return
      }
      if (attempts >= 180) clearInterval(timer)
    }, 1000)
    ctx.effect(() => () => clearInterval(timer))
  }

  ctx.effect(() =>
    ctx.tools.register({
      name: 'drama_forecast',
      description: DESCRIPTION,
      parameters,
      output: {
        schema: outputSchema,
        render(args, value) {
          const text = value && typeof value.markdown === 'string' ? value.markdown : JSON.stringify(value, null, 2)
          return [{ type: 'text', text }]
        },
      },
      async execute(args) {
        const input = args && typeof args === 'object' ? args : {}
        const merged = {
          platform: 'douyin',
          genre: 'zhanshen',
          budget_yuan: 300000,
          ...input,
        }
        if (!merged.daily && Array.isArray(merged.daily_plays_wan)) {
          merged.daily = merged.daily_plays_wan
            .filter((value) => Number.isFinite(Number(value)) && Number(value) > 0)
            .map((value) => ({ plays: Number(value) * 1e4, spend: 0 }))
        }
        if (Number.isFinite(Number(merged.baseline_plays_wan))) {
          merged.baseline_plays = Number(merged.baseline_plays_wan) * 1e4
        }
        return runForecast(merged)
      },
    }),
  )
}
