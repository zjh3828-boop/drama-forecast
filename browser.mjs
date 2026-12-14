// 插件自管浏览器：启动 / 登录 / 抓取
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const BROWSERS = [
  { key: 'chrome', exe: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' },
  { key: 'chrome', exe: 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe' },
  { key: 'edge', exe: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe' },
  { key: 'edge', exe: 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe' },
]

const BASE_DIR = join(homedir(), '.dsh', 'drama-forecast-browser')
const LAST_FILE = join(BASE_DIR, 'last-browser.json')
const OFFSCREEN = { left: -32000, top: -32000 }
const ONSCREEN = { left: 120, top: 80 }

function readLastBrowser() {
  try {
    return JSON.parse(readFileSync(LAST_FILE, 'utf8')).key || null
  } catch (error) {
    return null
  }
}

function writeLastBrowser(key) {
  try {
    mkdirSync(BASE_DIR, { recursive: true })
    writeFileSync(LAST_FILE, JSON.stringify({ key }), 'utf8')
  } catch (error) {
    /* ignore */
  }
}

const state = {
  child: null,
  port: null,
  profile: null,
  browserName: null,
  visible: true,
}

const CLICK = (text) => `(() => {
  const hits = []
  for (const el of Array.from(document.querySelectorAll('button,div,span,a,li,p'))) {
    if (el.offsetParent === null) continue
    if ((el.textContent || '').trim() !== ${JSON.stringify(text)}) continue
    const r = el.getBoundingClientRect()
    if (r.width === 0) continue
    hits.push({ el, area: r.width * r.height })
  }
  if (!hits.length) return false
  hits.sort((a, b) => a.area - b.area)
  ;(hits[0].el.closest('button,a') || hits[0].el).click()
  return true
})()`

const EXTRACT = `(() => {
  const pattern = /^(?:付费)?(.+?)([\\d,，]+(?:\\.\\d+)?)\\s*(万|亿)?\\s*播放/
  const seen = new Set()
  const out = []
  for (const el of Array.from(document.querySelectorAll('div'))) {
    if (!el.offsetParent) continue
    const t = (el.textContent || '').trim()
    if (!t || t.length > 90) continue
    const m = t.match(pattern)
    if (!m) continue
    let title = (m[1] || '').trim()
    if (title.indexOf('更新至') >= 0) title = title.split('更新至')[0].trim()
    if (!title || title.length < 2) continue
    if (seen.has(title)) continue
    const num = parseFloat(String(m[2]).replace(/[,，]/g, ''))
    if (!Number.isFinite(num) || num <= 0) continue
    let unit = m[3] || ''
    let assumed = false
    if (!unit) {
      if (num < 10000) { unit = '万'; assumed = true } else { unit = '' }
    }
    const plays = unit === '亿' ? num * 1e8 : unit === '万' ? num * 1e4 : num
    seen.add(title)
    out.push({ title, plays, raw: String(m[2]) + (m[3] || (assumed ? '万(推定)' : '')) })
  }
  return out
})()`

const FIND_QR = `(() => {
  const imgs = Array.from(document.querySelectorAll('img')).filter((i) => {
    const r = i.getBoundingClientRect()
    return r.width >= 100 && (i.src || '').startsWith('data:image')
  })
  if (!imgs.length) return null
  const i = imgs[0]
  const r = i.getBoundingClientRect()
  return { src: i.src, w: Math.round(r.width), h: Math.round(r.height) }
})()`

function post(port, path) {
  return fetch(`http://127.0.0.1:${port}${path}`).then((r) => r.json())
}

async function connect(port) {
  const list = await post(port, '/json/list')
  const pages = (Array.isArray(list) ? list : []).filter((t) => t.type === 'page')
  const page = pages.find((t) => /douyin\.com/.test(t.url)) || pages[0]
  if (!page) throw new Error('没有可用的页面标签')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  const pending = new Map()
  let id = 0
  ws.addEventListener('message', (event) => {
    let msg
    try {
      msg = JSON.parse(event.data)
    } catch (error) {
      return
    }
    const slot = pending.get(msg.id)
    if (!slot) return
    pending.delete(msg.id)
    if (msg.error) slot.reject(new Error(JSON.stringify(msg.error)))
    else slot.resolve(msg.result)
  })
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve)
    ws.addEventListener('error', () => reject(new Error('CDP 连接失败')))
  })
  return {
    send(method, params = {}) {
      return new Promise((resolve, reject) => {
        const mid = ++id
        pending.set(mid, { resolve, reject })
        ws.send(JSON.stringify({ id: mid, method, params }))
      })
    },
    close() {
      ws.close()
    },
    targetId: page.id,
  }
}

async function evaluate(cdp, expression) {
  const res = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (res.exceptionDetails) throw new Error('页面脚本执行失败')
  return res.result.value
}

async function launch(visible, prefer) {
  const preferKey = prefer || readLastBrowser()
  const candidates = preferKey
    ? [...BROWSERS.filter((b) => b.key === preferKey), ...BROWSERS.filter((b) => b.key !== preferKey)]
    : BROWSERS
  let lastError = null
  for (const browser of candidates) {
    if (!existsSync(browser.exe)) continue
    const profile = join(BASE_DIR, browser.key)
    mkdirSync(profile, { recursive: true })
    const portFile = join(profile, 'DevToolsActivePort')
    try {
      if (existsSync(portFile)) rmSync(portFile, { force: true })
    } catch (error) {
      /* ignore */
    }
    const pos = visible ? ONSCREEN : OFFSCREEN
    const child = spawn(
      browser.exe,
      [
        '--remote-debugging-port=0',
        `--user-data-dir=${profile}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-background-timer-throttling',
        '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding',
        '--window-size=1280,900',
        `--window-position=${pos.left},${pos.top}`,
        'about:blank',
      ],
      { stdio: 'ignore', windowsHide: true },
    )
    let port = null
    for (let i = 0; i < 60; i += 1) {
      if (existsSync(portFile)) {
        const first = readFileSync(portFile, 'utf8').split('\n')[0]
        if (first && Number(first) > 0) {
          port = Number(first)
          break
        }
      }
      if (child.exitCode !== null) break
      await sleep(500)
    }
    if (port) {
      state.child = child
      state.port = port
      state.profile = profile
      state.browserName = browser.key
      state.visible = visible
      writeLastBrowser(browser.key)
      return { port, browser: browser.key }
    }
    lastError = new Error(`${browser.key} 启动失败`)
    try {
      child.kill()
    } catch (error) {
      /* ignore */
    }
  }
  throw lastError || new Error('没有可用的浏览器')
}

async function adoptExisting() {
  for (const browser of BROWSERS) {
    const profile = join(BASE_DIR, browser.key)
    const portFile = join(profile, 'DevToolsActivePort')
    if (!existsSync(portFile)) continue
    const port = Number(readFileSync(portFile, 'utf8').split('\n')[0])
    if (!port) continue
    const alive = await fetch(`http://127.0.0.1:${port}/json/version`).then((r) => r.ok).catch(() => false)
    if (alive) {
      state.port = port
      state.profile = profile
      state.browserName = browser.key
      state.child = null
      state.visible = false
      return true
    }
  }
  return false
}

async function ensureBrowser(visible) {
  if (!state.port && (await adoptExisting())) {
    if (state.visible !== visible) await setPosition(visible)
    return state
  }
  if (state.port) {
    const alive = await post(state.port, '/json/version').then(() => true).catch(() => false)
    if (alive) {
      if (state.visible !== visible) await setPosition(visible)
      return state
    }
    state.port = null
    state.child = null
  }
  await launch(visible)
  return state
}

async function setPosition(visible) {
  if (!state.port) return
  const cdp = await connect(state.port)
  try {
    const { windowId } = await cdp.send('Browser.getWindowForTarget', { targetId: cdp.targetId })
    const pos = visible ? ONSCREEN : OFFSCREEN
    await cdp.send('Browser.setWindowBounds', {
      windowId,
      bounds: { left: pos.left, top: pos.top, width: 1280, height: 900 },
    })
    state.visible = visible
  } catch (error) {
    /* 位置调整失败不影响主流程 */
  } finally {
    cdp.close()
  }
}

async function isLoggedIn() {
  const cdp = await connect(state.port)
  try {
    const res = await cdp.send('Network.getCookies', { urls: ['https://www.douyin.com'] })
    const names = (res.cookies || []).map((c) => c.name)
    return names.some((n) => /sessionid|sid_guard|sid_tt/i.test(n))
  } finally {
    cdp.close()
  }
}

async function openLogin() {
  await ensureBrowser(true)
  const cdp = await connect(state.port)
  try {
    await cdp.send('Page.navigate', { url: 'https://www.douyin.com/' })
    await sleep(7000)
    for (let i = 0; i < 5; i += 1) {
      const opened = await evaluate(cdp, '(document.body.innerText || "").includes("扫码登录")')
      if (opened) break
      await evaluate(cdp, CLICK('登录'))
      await sleep(1500)
    }
    return { ok: true, browser: state.browserName, window: 'visible' }
  } finally {
    cdp.close()
  }
}

async function status() {
  if (!state.port) return { loggedIn: false, running: false }
  const alive = await post(state.port, '/json/version').then(() => true).catch(() => false)
  if (!alive) {
    state.child = null
    state.port = null
    return { loggedIn: false, running: false }
  }
  const cdp = await connect(state.port)
  try {
    const res = await cdp.send('Network.getCookies', { urls: ['https://www.douyin.com'] })
    const names = (res.cookies || []).map((c) => c.name)
    const loggedIn = names.some((n) => /sessionid|sid_guard|sid_tt/i.test(n))
    if (loggedIn) {
      if (state.visible) await setPosition(false)
      writeLastBrowser(state.browserName)
      return { loggedIn: true, running: true, stage: 'success' }
    }
    let qr = null
    let scanned = false
    try {
      qr = await evaluate(cdp, FIND_QR)
      const text = await evaluate(cdp, '(document.body.innerText || "").slice(0, 800)')
      scanned = /扫描成功|请在手机上|确认登录|已扫码|扫码成功/.test(String(text || ''))
    } catch (error) {
      qr = null
    }
    return {
      loggedIn: false,
      running: true,
      stage: scanned ? 'scanned' : 'waiting',
      qr: qr && qr.src ? qr.src : null,
    }
  } finally {
    cdp.close()
  }
}

const SCROLL = `(() => {
  const candidates = Array.from(document.querySelectorAll('div')).filter(
    (el) => el.offsetParent && el.scrollHeight > el.clientHeight + 300,
  )
  candidates.sort((a, b) => b.scrollHeight - a.scrollHeight)
  for (const el of candidates) {
    const before = el.scrollTop
    el.scrollTop = Math.min(el.scrollHeight, el.scrollTop + Math.max(400, el.clientHeight * 0.9))
    if (el.scrollTop > before) return true
  }
  const doc = document.scrollingElement
  if (doc) {
    const before = doc.scrollTop
    doc.scrollTop = Math.min(doc.scrollHeight, doc.scrollTop + window.innerHeight * 0.9)
    if (doc.scrollTop > before) return true
  }
  return false
})()`

async function collect(targetName) {
  await ensureBrowser(false)
  if (!(await isLoggedIn())) return { ok: false, login: false, message: '还没登录抖音' }
  const cdp = await connect(state.port)
  try {
    await cdp.send('Network.enable', {})
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
    await cdp.send('Page.navigate', { url: `https://www.douyin.com/user/self?dsh_ts=${Date.now()}` })
    await sleep(6500)
    const clickedCollect = await evaluate(cdp, CLICK('收藏'))
    await sleep(2500)
    const clickedShort = await evaluate(cdp, CLICK('短剧'))
    await sleep(3500)

    const target = String(targetName || '').replace(/\s+/g, '')
    const norm = (value) => String(value || '').replace(/\s+/g, '')
    const seen = new Map()
    let matched = false
    let rounds = 0
    for (let round = 0; round < 12; round += 1) {
      rounds = round + 1
      const batch = await evaluate(cdp, EXTRACT)
      for (const item of batch || []) {
        if (item && item.title && !seen.has(item.title)) seen.set(item.title, item)
      }
      if (target) {
        matched = Array.from(seen.keys()).some((title) => {
          const value = norm(title)
          return value.includes(target) || target.includes(value)
        })
        if (matched) break
      } else if (round === 0) {
        break
      }
      const moved = await evaluate(cdp, SCROLL)
      if (!moved) break
      await sleep(1200)
    }

    const items = Array.from(seen.values())
    writeLastBrowser(state.browserName)
    return {
      ok: true,
      updatedAt: new Date().toISOString(),
      items,
      matched,
      rounds,
      clickedCollect,
      clickedShort,
      browser: state.browserName,
    }
  } finally {
    cdp.close()
  }
}

export { openLogin, status, collect }
