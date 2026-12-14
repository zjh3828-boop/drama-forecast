// 把 model.mjs + ui.js 内联成浏览器可加载的 client.js
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))

function inline(file) {
  const source = readFileSync(join(here, file), 'utf8')
  return source
    .split(/\r?\n/)
    .map((line) => line.replace(/^export\s+(?=(const|let|var|function|class)\b)/, ''))
    .join('\n')
}

const model = inline('model.mjs')
const ui = inline('ui.js')

const bundle = `window.__ModuleLoader__.load({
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

${model}

${ui}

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
`

writeFileSync(join(here, 'client.js'), bundle, 'utf8')
console.log(`client.js written: ${bundle.length} bytes`)
