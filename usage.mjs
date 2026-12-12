// 余额 + 本次运行 token 用量
import { readFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

function collectTokens(ctx) {
  const sessions = ctx.get('sessions')
  if (!sessions || typeof sessions.list !== 'function') return null
  let input = 0
  let output = 0
  let cacheRead = 0
  let cacheWrite = 0
  let reasoning = 0
  let messages = 0
  let live = 0
  for (const session of sessions.list()) {
    live += 1
    let events = []
    try {
      events = session.ownEvents()
    } catch (error) {
      continue
    }
    for (const event of events) {
      if (!event || event.type !== 'assistant/message') continue
      const usage = event.data && event.data.usage
      if (!usage) continue
      input += Number(usage.inputTokens) || 0
      output += Number(usage.outputTokens) || 0
      cacheRead += Number(usage.cacheReadTokens) || 0
      cacheWrite += Number(usage.cacheWriteTokens) || 0
      reasoning += Number(usage.reasoningTokens) || 0
      messages += 1
    }
  }
  return {
    input,
    output,
    cacheRead,
    cacheWrite,
    reasoning,
    messages,
    sessions: live,
  }
}

async function readBalance(ctx) {
  const account = ctx.get('deepseekAccount')
  if (!account || typeof account.getBalance !== 'function') return { signedIn: false }
  try {
    const result = await account.getBalance({
      version: pkg.version,
      locale: 'zh-CN',
      timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
    })
    if (!result) return { signedIn: false }
    if (result.status !== 'ready') return { signedIn: true, status: 'failed' }
    const walletOf = (list) =>
      (Array.isArray(list) ? list : []).map((wallet) => ({
        currency: wallet.currency,
        balance: Number(wallet.balance),
      }))
    return { signedIn: true, status: 'ready', wallets: walletOf(result.value), bonus: walletOf(result.bonusWallets) }
  } catch (error) {
    return { signedIn: true, status: 'failed', message: String((error && error.message) || error) }
  }
}

export async function readUsage(ctx) {
  const [balance, tokens] = await Promise.all([readBalance(ctx), Promise.resolve(collectTokens(ctx))])
  return {
    ok: true,
    at: new Date().toISOString(),
    balance,
    tokens,
  }
}
