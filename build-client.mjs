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
    const h = React.createElement

${model}

${ui}

    return {
      inject: ['slots'],
      __test: { analyzeSnapshots, estimateFromSnapshots, mergeSnapshots, dataDayKey },
      apply(ctx) {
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
      },
    }
  },
})
`

writeFileSync(join(here, 'client.js'), bundle, 'utf8')
console.log(`client.js written: ${bundle.length} bytes`)
