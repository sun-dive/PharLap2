// © 2026 sun-dive — Business Source License 1.1 (see LICENSE).
/**
 * foenxyz eggs and birds in My NFTs, in a real browser. Each token the wallet holds shows in a section of its own, above
 * the collections: what it is, its fees or its price, a strip of its traits, and when each spend that waits opens, read
 * against the network's time (the median of the last 11 blocks). Check Incoming finds one given to this wallet. The
 * collection views (combine as an EP, publishers' updates) leave them out, and no request names one as a collection.
 *
 * Headless Chromium, a fresh profile, every outside host unresolvable. BananaBlocks, which the wallet asks first, and
 * WhatsOnChain, its fallback, are answered by this test from what it holds (the network's time, a transaction's block,
 * the wallet's history), everything else not found; with BananaBlocks down, WhatsOnChain answers. The requests reach
 * the test as the wallet's one queue sends them, every call after the one before it, and that is checked too. Opened at
 * localhost, the page asks its own /woc/ and /banana/ paths, which this test's server answers as the local proxy does.
 * The wallet's key never leaves the page: a token given to it is built here by another key.
 *
 *   node test/foenxyz-browser.mjs [--shots <folder>]        (CHROMIUM=/path/to/chromium to choose the browser)
 */
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { readFile, mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises'
import { existsSync, readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join, extname, normalize, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { link } from './link.mjs'
import { Signer } from '../impl/js/signer.mjs'
import { toHex } from '../impl/js/bytes.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const sleep = ms => new Promise(r => setTimeout(r, ms))
let pass = 0, fail = 0
const ok = (c, what) => { if (c) pass++; else { fail++; console.log('  ✗ ' + what) } }
const shotsAt = process.argv.indexOf('--shots')
const SHOTS = shotsAt > 0 ? resolve(process.argv[shotsAt + 1]) : null

const linked = mkdtempSync(join(tmpdir(), 'fxw-'))
for (const m of ['foenxyz', 'foenxyzBuilder']) await link({ entryPoints: [join(ROOT, 'src', `${m}.js`)], outfile: join(linked, `${m}.mjs`) })
const F = await import(pathToFileURL(join(linked, 'foenxyz.mjs')).href)
const B = await import(pathToFileURL(join(linked, 'foenxyzBuilder.mjs')).href)
rmSync(linked, { recursive: true, force: true })

// ── the network, as this test answers it ──────────────────────────────────────────────────────────────────────────
const NOW = Math.floor(Date.now() / 1000)
const MTP = NOW - 3600                                           // the network's clock, an hour behind, as it runs
const sha = (s) => createHash('sha256').update(s).digest('hex')
const blocks = new Map()                                         // txid → { blockheight, blocktime }
const raw = new Map()                                            // txid → its bytes, hex
const unspent = new Map()                                        // script hash → rows
let history = []
let walletAddress = ''
let bananaDown = false
let loads = 0
const requests = []
const BANANA = 'bananablocks.com', WOC = 'api.whatsonchain.com'
function answer(url, method) {
  const u = new URL(url)
  if (method === 'OPTIONS') return { status: 204, body: '' }
  const json = (v) => ({ status: 200, body: JSON.stringify(v), type: 'application/json' })
  let m
  if (u.host === BANANA) {
    if (bananaDown) return null
    if (u.pathname === '/api/v1/bsv/main/chain/info') return json({ blocks: 980000, mediantime: MTP })
    if ((m = /^\/api\/v1\/tx\/([0-9a-f]{64})$/.exec(u.pathname)) && blocks.has(m[1])) {
      const b = blocks.get(m[1])
      return json({ txid: m[1], block_height: b.blockheight, block_time: b.blocktime, confirmations: 1 })
    }
    return { status: 404, body: '' }
  }
  if (u.host !== WOC) return null
  const p = u.pathname.replace(/^\/v1\/bsv\/main/, '')
  if (p === '/chain/info') return json({ blocks: 980000, mediantime: MTP })
  if ((m = /^\/tx\/hash\/([0-9a-f]{64})$/.exec(p))) return blocks.has(m[1]) ? json({ txid: m[1], ...blocks.get(m[1]) }) : { status: 404, body: '' }
  if ((m = /^\/tx\/([0-9a-f]{64})\/hex$/.exec(p))) return raw.has(m[1]) ? { status: 200, body: raw.get(m[1]), type: 'text/plain' } : { status: 404, body: '' }
  if ((m = /^\/address\/(\w+)\/confirmed\/history$/.exec(p))) return json({ result: m[1] === walletAddress ? history : [] })
  if (/^\/address\/\w+\/(unconfirmed\/history|unspent\/all|unconfirmed\/unspent)$/.test(p)) return json({ result: [] })
  if ((m = /^\/script\/([0-9a-f]{64})\/unspent(\/all)?$/.exec(p))) return json({ result: unspent.get(m[1]) ?? [] })
  return { status: 404, body: '' }
}

// ── the page ───────────────────────────────────────────────────────────────────────────────────────────────────
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' }
const proxied = []
const server = createServer(async (req, res) => {
  let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '')
  // the page's own paths on localhost, passed on as the local proxy passes them: /woc/ to WhatsOnChain, /banana/ to BananaBlocks
  const api = path.startsWith('/woc/') ? `https://${WOC}${req.url.slice(4)}` : path.startsWith('/banana/') ? `https://${BANANA}${req.url.slice(7)}` : null
  if (api != null) {
    proxied.push({ url: api, method: req.method, host: new URL(api).host, at: Date.now(), load: loads })
    const a = answer(api, req.method) ?? { status: 502, body: '' }
    res.writeHead(a.status, { 'content-type': a.type ?? 'text/plain' }); res.end(a.body); return
  }
  if (path.endsWith('/')) path += 'index.html'
  try { const body = await readFile(join(ROOT, path)); res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }); res.end(body) } catch { res.writeHead(404); res.end() }
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const BASE = `http://127.0.0.1:${server.address().port}/`

const profile = await mkdtemp(join(tmpdir(), 'fxb-'))
const browser = spawn(process.env.CHROMIUM ?? 'chromium', ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run',
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost', '--window-size=900,1400', 'about:blank'], { stdio: 'ignore' })
let ws
async function done(code) {
  try { ws?.close() } catch { /* closing */ }
  browser.kill(); server.close(); await sleep(300); await rm(profile, { recursive: true, force: true })
  process.exit(code)
}
let devPort = null
for (let i = 0; i < 100 && devPort == null; i++) { await sleep(100); const f = join(profile, 'DevToolsActivePort'); if (existsSync(f)) devPort = readFileSync(f, 'utf8').split('\n')[0] }
if (devPort == null) { console.log('⚠ Chromium did not start (set CHROMIUM to its path)'); await done(1) }
const tab = await (await fetch(`http://127.0.0.1:${devPort}/json/new?about:blank`, { method: 'PUT' })).json()
ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r)
let id = 0; const pending = new Map(); const waiters = []
const send = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })) })
const CORS = [{ name: 'Access-Control-Allow-Origin', value: '*' }, { name: 'Access-Control-Allow-Headers', value: '*' }, { name: 'Access-Control-Allow-Methods', value: 'GET, POST, OPTIONS' }]
ws.onmessage = m => {
  const d = JSON.parse(m.data)
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id) }
  if (d.method === 'Fetch.requestPaused') {
    const { requestId, request } = d.params
    requests.push({ url: request.url, method: request.method, host: new URL(request.url).host, at: Date.now(), load: loads })
    const a = answer(request.url, request.method)
    if (a == null) void send('Fetch.failRequest', { requestId, errorReason: 'NameNotResolved' })
    else void send('Fetch.fulfillRequest', { requestId, responseCode: a.status, body: Buffer.from(a.body).toString('base64'),
      responseHeaders: [...CORS, { name: 'Content-Type', value: a.type ?? 'text/plain' }] })
  }
  if (d.method) for (const w of [...waiters]) if (w.method === d.method) { waiters.splice(waiters.indexOf(w), 1); w.res(d) }
}
const ev = async e => {
  const r = await Promise.race([send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }),
    sleep(20000).then(() => { throw new Error('page call hung: ' + e.slice(0, 80)) })])
  if (r.result?.exceptionDetails) throw new Error('page: ' + (r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text))
  return r.result?.result?.value
}
const event = method => new Promise(res => waiters.push({ method, res }))
async function go(url) { loads++; const loaded = event('Page.loadEventFired'); await send('Page.navigate', { url }); await loaded }
async function waitFor(f, ms = 15000) { for (let t = 0; t < ms; t += 100) { if (f()) return true; await sleep(100) } return false }
async function until(expr, ms = 10000) { for (let t = 0; t < ms; t += 100) { if (await ev(expr)) return true; await sleep(100) } return false }
/** The wallet shown. A first visit shows a new wallet first: its words written down, three typed back, no passphrase. */
async function walletShown() {
  for (let i = 0; i < 100; i++) {
    await sleep(100)
    await ev(`(() => { const m = document.querySelector('.modal .nw-written')?.closest('.modal'); if (!m) return 0
      const w = [...m.querySelectorAll('.nw-step1 .seed-word')].map(e => e.dataset.word)
      m.querySelector('.nw-written').click()
      for (const i of m.querySelectorAll('.nw-check input')) i.value = w[Number(i.dataset.n) - 1]
      m.querySelector('.nw-checkgo').click(); m.querySelector('.nw-make').click(); return 1 })()`)
    if ((await ev("document.getElementById('address')?.textContent ?? ''")) !== '') return true
  }
  return false
}
async function shot(name) {
  if (SHOTS == null) return
  const r = await ev("(() => { const b = document.getElementById('tokens').getBoundingClientRect(); return { x: b.x, y: b.y + scrollY, w: b.width, h: Math.min(b.height, 1300) } })()")
  const s = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: r.x, y: r.y, width: r.w, height: r.h, scale: 1 } })
  await mkdir(SHOTS, { recursive: true }); await writeFile(join(SHOTS, name), Buffer.from(s.result.data, 'base64'))
}
const cards = () => ev(`[...document.querySelectorAll('#tokens .fx-section .fx-token')].map(c => ({
  title: c.querySelector('.token-name')?.textContent ?? '', thumb: c.querySelector('.fx-thumb')?.textContent ?? '',
  lines: [...c.querySelectorAll('.state')].map(s => s.textContent.trim()), bars: c.querySelectorAll('.fx-strip rect').length,
  id: c.querySelector('.copy-id')?.dataset.copy ?? '' }))`)

await send('Page.enable'); await send('Runtime.enable')
await send('Fetch.enable', { patterns: [{ urlPattern: 'https://*', requestStage: 'Request' }] })

try {
  await go(BASE)
  ok(await walletShown(), 'the wallet opens')
  const pubKeyHex = await ev("document.getElementById('pubkey').textContent.trim()")
  walletAddress = await ev("document.getElementById('address').textContent.trim()")
  const mine = Uint8Array.from(Buffer.from(pubKeyHex, 'hex'))
  let walletKey = mine
  const owner = Signer.fromPrivateKey(new Uint8Array(32).fill(21)).publicKey()
  const plain = new Uint8Array(40).fill(63)
  const bred = Uint8Array.from({ length: 40 }, (_, i) => [40, 63, 90, 126, 0][i % 5])
  const egg = (o, mine = walletKey) => ({ phase: 1, owner, holder: mine, fee: 1, reward: 1, traits: plain, generation: 1, born: new Uint8Array(32), laid: MTP - 86400, stage: 0, ...o })
  const bird = (o, mine = walletKey) => ({ phase: 2, owner, holder: mine, price: 0, traits: bred, generation: 2, born: Buffer.from(sha('born'), 'hex'), hatched: MTP - 5 * 86400, advanced: MTP - 3600, stage: 3, ...o })
  let added = 0
  const addedAt = () => new Date(Date.UTC(2026, 11, 20, 12) - 1000 * added++).toISOString()  // each a second older: newest first is the order written
  const record = (label, lockBytes, extra = {}) => ({ txId: sha(label), outputIndex: 0, collectionId: 'foenxyz', stateData: '', status: 'active',
    addedAt: addedAt(), kind: 'foenxyz', lockHex: toHex(lockBytes), tokenSats: 1, ...extra })
  const bornReady = Buffer.from(sha('ready egg birth'), 'hex'), bornSoon = Buffer.from(sha('soon egg birth'), 'hex')
  blocks.set(Buffer.from(bornReady).reverse().toString('hex'), { blockheight: 979999, blocktime: MTP - 600 })
  blocks.set(Buffer.from(bornSoon).reverse().toString('hex'), { blockheight: 980000, blocktime: MTP + 2040 + 1200 })
  const holdings = (mine) => [
    record('an egg not yet mined', F.foenxyzScript(egg({}, mine))),
    record('an egg ready to hatch', F.foenxyzScript(egg({ born: bornReady, fee: 700, reward: 300 }, mine))),
    record('an egg about to hatch', F.foenxyzScript(egg({ born: bornSoon }, mine))),
    record('a young phoenix', F.foenxyzScript(bird({}, mine))),
    record('a phoenix for sale, ready', F.foenxyzScript(bird({ stage: 20, price: 5000, advanced: MTP - 80000, hatched: MTP - 22 * 86400 }, mine))),
    record('a phoenix fully grown', F.foenxyzScript(bird({ stage: 21 }, mine))),
    record('not a foenxyz script', Uint8Array.from([0x76, 0xa9, 0x14, ...new Uint8Array(20), 0x88, 0xac])),
    { txId: sha('a copy of a collection'), outputIndex: 0, collectionId: sha('a collection'), stateData: '', collectionName: 'A collection',
      status: 'active', addedAt: addedAt() },
  ]
  const held = holdings(mine)
  const asked = (host, re) => requests.filter(q => q.host === host && q.method !== 'OPTIONS' && re.test(new URL(q.url).pathname))
  await ev(`localStorage.setItem('p2:tokens', ${JSON.stringify(JSON.stringify(held))}), 1`)
  await go(BASE); await walletShown()
  await ev("document.querySelector('.tab[data-tab=\"tokens\"]').click(), 1")
  ok(await until("document.querySelectorAll('#tokens .fx-section .fx-token').length === 7"), 'seven foenxyz tokens held, seven cards')
  ok(await until("[...document.querySelectorAll('#tokens .fx-token .state')].some(s => s.textContent === 'ready to hatch')"), "the network's time and the eggs' blocks read")

  console.log('1 · each token, as its card shows it')
  const c = await cards()
  const card = (label) => c.find(x => x.id === sha(label)) ?? { title: '', lines: [], bars: 0, thumb: '' }
  ok(await ev("document.querySelector('#tokens').firstElementChild?.classList.contains('fx-section') && document.querySelector('#tokens .fx-section .count').textContent === '7'"),
     'the foenxyz section comes first, with its count')
  ok(await ev("[...document.querySelectorAll('#tokens .token:not(.fx-token) .token-name')].some(n => n.textContent.startsWith('A collection'))"), 'the collection held shows below it, as before')
  const e1 = card('an egg not yet mined'), e2 = card('an egg ready to hatch'), e3 = card('an egg about to hatch')
  ok(e1.thumb === '🥚' && e1.title === 'Egg · generation 1' && e1.lines[0] === 'replicate: 1 sat to the owner, 1 sat to the holder' &&
     e1.lines[1] === 'hatches about 20 minutes after its block is mined', `an egg not yet mined: ${JSON.stringify(e1.lines)}`)
  ok(e2.lines[0] === 'replicate: 700 sats to the owner, 300 sats to the holder' && e2.lines[1] === 'ready to hatch', `an egg whose block is past: ${JSON.stringify(e2.lines)}`)
  ok(/^hatches in about (19|20|21) min$/.test(e3.lines[1] ?? ''), `an egg whose hatch opens in 20 minutes, by the network's clock: ${e3.lines[1]}`)
  ok(e1.lines[2]?.startsWith("parent's traits") && c.filter(x => x.title !== 'foenxyz').every(x => x.bars === 40), "an egg shows its parent's traits; every card a strip of 40")
  const b1 = card('a young phoenix'), b2 = card('a phoenix for sale, ready'), b3 = card('a phoenix fully grown')
  ok(b1.thumb === '🔥' && b1.title === 'Phoenix · generation 2 · stage 3 of 21' && b1.lines[0] === 'not for sale' &&
     /^next advance from about /.test(b1.lines[1]) && /^bursts from about /.test(b1.lines[2]) && b1.lines[3]?.startsWith('traits'), `a young phoenix: ${JSON.stringify(b1.lines)}`)
  ok(b2.lines[0] === 'for sale at 5,000 sats' && b2.lines[1] === 'ready to advance' && b2.lines[2] === 'ready to burst', `a phoenix whose spends are open: ${JSON.stringify(b2.lines)}`)
  ok(b3.lines[1] === 'fully grown', `a phoenix at stage 21: ${JSON.stringify(b3.lines)}`)
  const bad = card('not a foenxyz script')
  ok(bad.title === 'foenxyz' && bad.lines[0] === 'Its script is not one this wallet reads.' && bad.bars === 0, 'a record whose script is not a token says so, and nothing else')
  const strips = await ev("[...document.querySelectorAll('#tokens .fx-token')].map(k => [...k.querySelectorAll('.fx-strip rect')].map(r => Number(r.getAttribute('height'))).join(' '))")
  const drawn = (traits) => Array.from(traits, v => 2 + Math.round(v / 126 * 14)).join(' ')
  ok(strips[0] === drawn(plain) && strips[3] === drawn(bred) && strips[0] !== strips[3], 'each strip drawn from its own traits: a plain egg level, a bred bird its own heights')
  ok(asked(BANANA, /^\/api\/v1\/bsv\/main\/chain\/info$/).length >= 1 && asked(WOC, /^\/v1\/bsv\/main\/chain\/info$/).length === 0,
     "★ the network's time asked of BananaBlocks first, and WhatsOnChain not needed")
  const readyId = Buffer.from(bornReady).reverse().toString('hex'), unminedId = sha('an egg not yet mined')
  await waitFor(() => asked(WOC, new RegExp(`/tx/hash/${unminedId}$`)).length >= 1)
  const bananaFirst = asked(BANANA, new RegExp(`^/api/v1/tx/${unminedId}$`))[0]?.at <= asked(WOC, new RegExp(`/tx/hash/${unminedId}$`))[0]?.at
  ok(asked(BANANA, new RegExp(`^/api/v1/tx/${readyId}$`)).length === 1 && asked(WOC, new RegExp(`/tx/hash/${readyId}$`)).length === 0 &&
     asked(WOC, new RegExp(`/tx/hash/${unminedId}$`)).length === 1 && bananaFirst,
     "an egg's block asked of BananaBlocks first; WhatsOnChain only for the one BananaBlocks does not know, after it")
  await shot('foenxyz-list.png')

  console.log('2 · the grid, and a tile opened')
  await ev("document.getElementById('btnViewGrid').click(), 1")
  ok(await until("document.querySelectorAll('#tokens .fx-section .token-tile').length === 7"), 'in the grid, seven tiles')
  const tile = await ev("[...document.querySelectorAll('#tokens .fx-section .token-tile')].map(t => t.textContent).slice(0, 4)")
  ok(tile[0] === '🥚Egggen 1' && tile[3] === '🔥Phoenixgen 2', `each tile names it: ${JSON.stringify(tile)}`)
  await shot('foenxyz-grid.png')
  await ev("document.querySelectorAll('#tokens .fx-section .token-tile')[3].click(), 1")
  ok(await until("document.getElementById('tokenModal').style.display === 'flex' && document.querySelector('#tokenModalBody .token-name')?.textContent === 'Phoenix · generation 2 · stage 3 of 21'"),
     'a tile opens its card')
  await ev("document.getElementById('tokenModal').style.display = 'none', document.getElementById('btnViewList').click(), 1")

  console.log('3 · the collection views leave them out')
  await ev(`(() => { document.querySelector('.tab[data-tab="editions"]').click(); const b = document.getElementById('edCombine'); b.checked = true; b.dispatchEvent(new Event('change')); return 1 })()`)
  const combine = await ev("[...document.querySelectorAll('#edCombineList .combine-pick')].map(b => b.value)")
  ok(combine.length === 1 && combine[0] === sha('a collection'), `combine as an EP: the one collection, no foenxyz token (${JSON.stringify(combine)})`)
  await ev("(() => { const b = document.getElementById('edCombine'); b.checked = false; b.dispatchEvent(new Event('change')); return 1 })()")
  await ev("document.querySelector('.tab[data-tab=\"updates\"]').click(), document.getElementById('btnCheckUpdates').click(), 1")
  ok(await until("/No announcements yet/.test(document.getElementById('updatesFeed').textContent)", 20000), "publishers' updates checked")
  ok(requests.some(q => q.url.includes(sha('a collection'))) && !requests.some(q => /foenxyz/i.test(q.url)),
     `the collection asked about, and no request names a foenxyz token as one (${requests.length} made)`)

  console.log('4 · Check Incoming finds one given to this wallet')
  const sender = Signer.fromPrivateKey(new Uint8Array(32).fill(22))
  const given = { txId: sha('the sender\'s egg'), outputIndex: 0, satoshis: 1, lockBytes: F.foenxyzScript(egg({ holder: sender.publicKey(), born: bornReady })) }
  const funding = [{ utxo: { txId: sha('the sender\'s coin'), outputIndex: 0, satoshis: 100000, script: '' } }]
  const r = await B.buildFoenxyzSpendTx({ spend: 'transfer', token: given, key: sender, funding, newHolderPubKey: mine })
  raw.set(r.txId, r.tx.hex())
  history = [{ tx_hash: r.txId, height: 980001 }]
  unspent.set(Buffer.from(createHash('sha256').update(r.tx.outputs[0].script).digest()).reverse().toString('hex'), [{ tx_hash: r.txId, tx_pos: 0, value: 1, height: 980001 }])
  await ev("document.querySelector('.tab[data-tab=\"tokens\"]').click(), document.getElementById('btnIncoming').click(), 1")
  ok(await until("/Scan complete: .* \\+ 1 foenxyz new\\./.test(document.getElementById('status').textContent)", 30000),
     `the scan says so: ${await ev("document.getElementById('status').textContent")}`)
  ok(await until(`[...document.querySelectorAll('#tokens .fx-token .copy-id')].some(e => e.dataset.copy === '${r.txId}')`), 'and its card is there')
  const kept = await ev(`JSON.parse(localStorage.getItem('p2:tokens')).find(t => t.txId === '${r.txId}')`)
  ok(kept?.kind === 'foenxyz' && kept.lockHex === toHex(r.tx.outputs[0].script) && kept.tokenSats === 1 && kept.outputIndex === 0 && kept.heightHint === 980001,
     'kept as a foenxyz token: its script, its bond, its block')
  await ev("document.getElementById('btnIncoming').click(), 1")
  ok(await until("/Scan complete/.test(document.getElementById('status').textContent) && !/foenxyz new/.test(document.getElementById('status').textContent)", 30000) &&
     await ev("document.querySelectorAll('#tokens .fx-section .fx-token').length === 8"), 'checked again, nothing new, and no second card')

  console.log('5 · BananaBlocks down: WhatsOnChain answers')
  bananaDown = true
  const from = requests.length
  await go(BASE); await walletShown()
  await ev("document.querySelector('.tab[data-tab=\"tokens\"]').click(), 1")
  ok(await until("[...document.querySelectorAll('#tokens .fx-token .state')].some(s => s.textContent === 'ready to hatch')") &&
     await ev("[...document.querySelectorAll('#tokens .fx-token .state')].some(s => s.textContent === 'ready to burst')"), "the cards still read the network's time and the eggs' blocks")
  const later = requests.slice(from)
  ok(later.some(q => q.host === BANANA && /chain\/info$/.test(q.url)) && later.some(q => q.host === WOC && /chain\/info$/.test(q.url)),
     'BananaBlocks asked first, then WhatsOnChain')
  bananaDown = false

  console.log("6 · every request through the wallet's one queue")
  const pacedIn = (list) => {
    const mine = list.filter(q => q.method !== 'OPTIONS')
    const gaps = mine.slice(1).flatMap((q, i) => (q.load === mine[i].load ? [q.at - mine[i].at] : []))
    return { n: mine.length, least: gaps.length ? Math.min(...gaps) : null }
  }
  const all = pacedIn(requests)
  ok(all.n >= 6 && all.least >= 250 && new Set(requests.map(q => q.host)).size >= 2,
     `both services, ${all.n} requests: each at least ${all.least} ms after the one before it from the same page, whichever service (the queue spaces them 300 ms)`)

  console.log('7 · at localhost: the page asks its own /woc/ and /banana/ paths, through the one queue')
  const LOCAL = BASE.replace('127.0.0.1', 'localhost')
  const before = requests.length
  await go(LOCAL)
  ok(await walletShown(), 'the wallet opens at localhost')
  walletKey = Uint8Array.from(Buffer.from(await ev("document.getElementById('pubkey').textContent.trim()"), 'hex'))
  await ev(`localStorage.setItem('p2:tokens', ${JSON.stringify(JSON.stringify(holdings(walletKey)))}), 1`)
  await go(LOCAL); await walletShown()
  const local = loads
  await ev("document.querySelector('.tab[data-tab=\"tokens\"]').click(), 1")
  ok(await until("[...document.querySelectorAll('#tokens .fx-token .state')].some(s => s.textContent === 'ready to hatch')") &&
     await ev("document.querySelectorAll('#tokens .fx-section .fx-token').length === 7"), "its seven cards read the network's time and the eggs' blocks")
  const here = proxied.filter(q => q.load === local)
  ok(here.some(q => q.host === BANANA && /\/api\/v1\/bsv\/main\/chain\/info$/.test(q.url)) && here.some(q => q.host === BANANA && /\/api\/v1\/tx\//.test(q.url)),
     `★★ asked of its own /banana/ path first: the network's time and an egg's block (${here.length} calls to its own /woc/ and /banana/)`)
  ok(requests.slice(before).length === 0, `★ nothing sent from the page to the services directly (${requests.slice(before).length})`)
  const lp = pacedIn(here)
  ok(lp.n >= 3 && lp.least >= 250, `its ${lp.n} calls each at least ${lp.least} ms after the one before (the one queue, 300 ms)`)
} catch (e) {
  fail++; console.log('  ✗ ' + e.message)
}
console.log(`\n${fail === 0 ? '✅' : '⚠'}  ${pass} passed · ${fail} failed   [foenxyz in My NFTs · in a browser${SHOTS ? `; pictures in ${SHOTS}` : ''}]`)
await done(fail === 0 ? 0 : 1)
