// © 2026 sun-dive — Business Source License 1.1 (see LICENSE).
/**
 * Every request the page makes goes through the one queue: impl/js/chain.mjs's ChainHttp, reached through
 * src/walletProvider.js. Read from the shipped code itself: no other fetch, no XMLHttpRequest, socket, event stream or
 * beacon in any script the page runs. A planted direct fetch is shown to be caught, so a pass means something.
 *
 *   node test/one-queue.mjs
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
let pass = 0, fail = 0
const ok = (c, w) => { c ? pass++ : (fail++, console.log(`  ✗ ${w}`)) }

const files = [
  ...readdirSync(join(ROOT, 'src')).filter(f => f.endsWith('.js')).map(f => `src/${f}`),
  ...readdirSync(join(ROOT, 'impl', 'js')).filter(f => f.endsWith('.mjs')).map(f => `impl/js/${f}`),
  'index.html',
]
const NETWORK = /(?<![\w$])fetch\s*\(|XMLHttpRequest|new\s+WebSocket|new\s+EventSource|sendBeacon|importScripts/
const found = []
for (const f of files) {
  readFileSync(join(ROOT, f), 'utf8').split('\n').forEach((line, i) => { if (NETWORK.test(line)) found.push(`${f}:${i + 1}: ${line.trim().slice(0, 110)}`) })
}
ok(found.length === 0, `★★★ no request skips the queue${found.length ? `:\n    ${found.join('\n    ')}` : ''}`)
ok(files.length > 40 && files.includes('src/app.js') && files.includes('src/walletProvider.js'), `every script the page runs was read (${files.length})`)
ok(NETWORK.test('const r = await fetch(`${APP_BASE}shorten.php`, {') && NETWORK.test('await window.fetch(url)') && NETWORK.test('new WebSocket(url)') &&
   !NETWORK.test('await queuedFetch(url, init)') && !NETWORK.test('this.fetchImpl(url, init)') && !NETWORK.test('fetch.bind(globalThis)'),
   "⛔ the check sees a direct fetch, and passes the queue's own")

console.log(`\n${fail === 0 ? '✅' : '⚠'}  ${pass} passed · ${fail} failed   [one queue · no request the page makes skips it]`)
process.exit(fail === 0 ? 0 : 1)
