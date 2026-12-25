// © 2026 sun-dive — Business Source License 1.1 (see LICENSE).
/**
 * foenxyz eggs and birds in My NFTs, in a real browser. Each token the wallet holds shows in a section of its own, above
 * the collections: what it is, its fees or its price, a strip of its traits, and when each spend that waits opens, read
 * against the network's time (the median of the last 11 blocks). Copies of one egg share one card, as a collection's
 * copies do: closed at first, a row for each copy with its own buttons, open still when the wallet draws again. Gift
 * links, from a card's 🎁 Gift: an egg's made, recovered from the chain, one claimed by a friend, the rest reclaimed; an
 * egg's and a bird's opened in this wallet and claimed with 🎁 Claim, paid by the link alone; a bird given by a link,
 * its card kept, then taken back; every one of their transactions judged whole. Messaging, as a collection's copies have it:
 * a Threads room for each egg family held, an egg's line back through the bird that laid its family to the genesis egg, a
 * post and its trail up the line; for the family's owner 📤 laid by you, 📣 Broadcast, 👥 Buyers, its egg sales in the Sales
 * tab, Updates and 📣 everyone; each post judged whole. Check Incoming finds one given to this wallet. The
 * collection views (combine as an EP, publishers' updates) leave them out, and no request names one as a collection.
 *
 * Headless Chromium, a fresh profile, every outside host unresolvable. BananaBlocks, which the wallet asks first, and
 * WhatsOnChain, its fallback, are answered by this test from what it holds (the network's time, a transaction's block,
 * the wallet's history), everything else not found; with BananaBlocks down, WhatsOnChain answers. The requests reach
 * the test as the wallet's one queue sends them, every call after the one before it, and that is checked too. Opened at
 * localhost, the page asks its own /woc/ and /banana/ paths, which this test's server answers as the local proxy does.
 * Its buttons send each spend through the wallet's own coins, confirm and broadcast, and jetmora's SV interpreter (found
 * beside this repository) judges every transaction the page broadcast, whole. The wallet's key never leaves the page: a
 * token given to it is built here by another key. Each card's walk back to the first egg runs on the chain as it was
 * recorded once (test/foenxyz-walk-vectors.json, local; without it that part is skipped, and says so). A phoenix's buy
 * link: its holder's Share copies it, and opened in the wallet it shows the bird where it is now, followed while its
 * seller holds it, with Buy; the buy the page broadcast is judged whole.
 *
 *   node test/foenxyz-browser.mjs [--shots <folder>]        (CHROMIUM=/path/to/chromium to choose the browser)
 */
import { createServer } from 'node:http'
import { spawn, execFileSync } from 'node:child_process'
import { readFile, mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises'
import { existsSync, readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join, extname, normalize, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { link } from './link.mjs'
import { Signer } from '../impl/js/signer.mjs'
import { toHex } from '../impl/js/bytes.mjs'
import { Tx } from '../impl/js/transaction.mjs'
import { LockingScript } from '../impl/js/script.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const sleep = ms => new Promise(r => setTimeout(r, ms))
let pass = 0, fail = 0
const ok = (c, what) => { if (c) pass++; else { fail++; console.log('  ✗ ' + what) } }
const shotsAt = process.argv.indexOf('--shots')
const SHOTS = shotsAt > 0 ? resolve(process.argv[shotsAt + 1]) : null

const linked = mkdtempSync(join(tmpdir(), 'fxw-'))
for (const m of ['foenxyz', 'foenxyzBuilder', 'tokenCodec', 'foenxyzWalk', 'discussion', 'sellerNote']) await link({ entryPoints: [join(ROOT, 'src', `${m}.js`)], outfile: join(linked, `${m}.mjs`) })
const F = await import(pathToFileURL(join(linked, 'foenxyz.mjs')).href)
const B = await import(pathToFileURL(join(linked, 'foenxyzBuilder.mjs')).href)
const TC = await import(pathToFileURL(join(linked, 'tokenCodec.mjs')).href)
const W = await import(pathToFileURL(join(linked, 'foenxyzWalk.mjs')).href)
const DS = await import(pathToFileURL(join(linked, 'discussion.mjs')).href)
const SN = await import(pathToFileURL(join(linked, 'sellerNote.mjs')).href)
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
let coins = []                                                   // the wallet's coins, as WhatsOnChain lists them
const broadcasts = []                                            // every transaction the page broadcast, once each
const headers = new Map()                                        // block hash → its header, as both services give it
const heights = new Map()                                        // block height → its hash and Merkle root
const proofs = new Map()                                         // txid → its Merkle proof, in the TSC form both services give
const spentBy = new Map()                                        // txid:vout → the txid that spent it
const addrHistory = new Map()                                    // an address other than the wallet's → its confirmed history
let bananaDown = false, wocDown = false
let loads = 0
const requests = []
const BANANA = 'bananablocks.com', WOC = 'api.whatsonchain.com'
function answer(url, method, body = '') {
  const u = new URL(url)
  if (method === 'OPTIONS') return { status: 204, body: '' }
  const json = (v) => ({ status: 200, body: JSON.stringify(v), type: 'application/json' })
  const sent = (hex) => {
    const id = createHash('sha256').update(createHash('sha256').update(Buffer.from(hex, 'hex')).digest()).digest().reverse().toString('hex')
    if (!raw.has(id)) { raw.set(id, hex); broadcasts.push({ id, hex }) }
    return json(id)
  }
  let m
  if (u.host === BANANA) {
    if (bananaDown) return null
    if (u.pathname === '/api/v1/tx/broadcast' && method === 'POST') return sent(JSON.parse(body).rawtx)
    if (u.pathname === '/api/v1/bsv/main/chain/info') return json({ blocks: 980000, mediantime: MTP })
    if ((m = /^\/api\/v1\/bsv\/main\/tx\/([0-9a-f]{64})\/proof\/tsc$/.exec(u.pathname))) return proofs.has(m[1]) ? json([proofs.get(m[1])]) : { status: 404, body: '' }
    if ((m = /^\/api\/v1\/bsv\/main\/block\/([0-9a-f]{64})\/header$/.exec(u.pathname)) && headers.has(m[1])) return json(headers.get(m[1]))
    if ((m = /^\/api\/v1\/tx\/([0-9a-f]{64})$/.exec(u.pathname)) && blocks.has(m[1])) {
      const b = blocks.get(m[1])
      return json({ txid: m[1], block_height: b.blockheight, block_time: b.blocktime, block_hash: b.blockhash ?? null, confirmations: 1 })
    }
    if ((m = /^\/api\/v1\/tx\/([0-9a-f]{64})$/.exec(u.pathname)) && raw.has(m[1])) return json({ txid: m[1], block_height: 0 })
    // BananaBlocks answers WhatsOnChain's own reads at /api/v1/bsv/main, as measured; not its bulk POSTs
    if (u.pathname.startsWith('/api/v1/bsv/main/') && method === 'GET') return wocAnswers(u.pathname.replace(/^\/api\/v1\/bsv\/main/, ''), method, body, json, sent)
    return { status: 404, body: '' }
  }
  if (u.host !== WOC || wocDown) return null
  return wocAnswers(u.pathname.replace(/^\/v1\/bsv\/main/, ''), method, body, json, sent)
}
function wocAnswers(p, method, body, json, sent) {
  let m
  if (p === '/chain/info') return json({ blocks: 980000, mediantime: MTP })
  if (p === '/tx/raw' && method === 'POST') return sent(JSON.parse(body).txhex)
  if ((m = /^\/block\/([0-9a-f]{64})\/header$/.exec(p)) && headers.has(m[1])) return json(headers.get(m[1]))
  if ((m = /^\/tx\/hash\/([0-9a-f]{64})$/.exec(p))) return blocks.has(m[1]) ? json({ txid: m[1], ...blocks.get(m[1]) }) : { status: 404, body: '' }
  if ((m = /^\/tx\/([0-9a-f]{64})\/proof\/tsc$/.exec(p))) return proofs.has(m[1]) ? json([proofs.get(m[1])]) : { status: 404, body: '' }
  if ((m = /^\/tx\/([0-9a-f]{64})\/(\d+)\/spent$/.exec(p))) return spentBy.has(`${m[1]}:${m[2]}`) ? json({ txid: spentBy.get(`${m[1]}:${m[2]}`), vin: 0, status: 'confirmed' }) : { status: 404, body: '' }
  if ((m = /^\/block\/height\/(\d+)$/.exec(p)) && heights.has(Number(m[1]))) return json(heights.get(Number(m[1])))
  if ((m = /^\/address\/(\w+)\/unspent\/all$/.exec(p)) && m[1] === walletAddress) return json({ result: coins })
  if ((m = /^\/tx\/([0-9a-f]{64})\/hex$/.exec(p))) return raw.has(m[1]) ? { status: 200, body: raw.get(m[1]), type: 'text/plain' } : { status: 404, body: '' }
  if ((m = /^\/tx\/([0-9a-f]{64})\/out\/(\d+)\/hex$/.exec(p))) {
    const o = raw.has(m[1]) ? Tx.parse(raw.get(m[1])).outputs[Number(m[2])] : null
    return o != null ? { status: 200, body: toHex(o.script), type: 'text/plain' } : { status: 404, body: '' }
  }
  if ((m = /^\/address\/(\w+)\/confirmed\/history$/.exec(p))) return json({ result: m[1] === walletAddress ? history : (addrHistory.get(m[1]) ?? []) })
  if ((m = /^\/address\/(\w+)\/history$/.exec(p)) && addrHistory.has(m[1])) return json(addrHistory.get(m[1]))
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
    const body = await new Promise(r => { let b = ''; req.on('data', c => { b += c }); req.on('end', () => r(b)) })
    const a = answer(api, req.method, body) ?? { status: 502, body: '' }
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
const dialogs = []; let replies = []
const send = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })) })
const CORS = [{ name: 'Access-Control-Allow-Origin', value: '*' }, { name: 'Access-Control-Allow-Headers', value: '*' }, { name: 'Access-Control-Allow-Methods', value: 'GET, POST, OPTIONS' }]
ws.onmessage = m => {
  const d = JSON.parse(m.data)
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id) }
  if (d.method === 'Fetch.requestPaused') {
    const { requestId, request } = d.params
    requests.push({ url: request.url, method: request.method, host: new URL(request.url).host, at: Date.now(), load: loads })
    const body = request.postData ?? (request.postDataEntries ?? []).map(e => Buffer.from(e.bytes ?? '', 'base64').toString()).join('')
    const a = answer(request.url, request.method, body)
    if (a == null) void send('Fetch.failRequest', { requestId, errorReason: 'NameNotResolved' })
    else void send('Fetch.fulfillRequest', { requestId, responseCode: a.status, body: Buffer.from(a.body).toString('base64'),
      responseHeaders: [...CORS, { name: 'Content-Type', value: a.type ?? 'text/plain' }] })
  }
  if (d.method === 'Page.javascriptDialogOpening') {
    dialogs.push({ type: d.params.type, message: d.params.message })
    const r = replies.shift() ?? { accept: true }
    void send('Page.handleJavaScriptDialog', { accept: r.accept, ...(r.text != null ? { promptText: r.text } : {}) })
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
  const plain = new Uint8Array(F.FOENXYZ_TRAITS).fill(63)
  const bred = Uint8Array.from({ length: F.FOENXYZ_TRAITS }, (_, i) => [40, 63, 90, 126, 0][i % 5])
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
  ok(await until("(() => { const s = [...document.querySelectorAll('#tokens .fx-token .state')].map(x => x.textContent); return s.includes('ready to hatch') && s.some(t => /^hatches in about /.test(t)) })()"),
     "the network's time and the eggs' blocks read")

  console.log('1 · each token, as its card shows it')
  const c = await cards()
  const card = (label) => c.find(x => x.id === sha(label)) ?? { title: '', lines: [], bars: 0, thumb: '' }
  ok(await ev("document.querySelector('#tokens').firstElementChild?.classList.contains('fx-section') && document.querySelector('#tokens .fx-section .count').textContent === '7'"),
     'the foenxyz section comes first, with its count')
  ok(await ev("[...document.querySelectorAll('#tokens .token:not(.fx-token) .token-name')].some(n => n.textContent.startsWith('A collection'))"), 'the collection held shows below it, as before')
  const e1 = card('an egg not yet mined'), e2 = card('an egg ready to hatch'), e3 = card('an egg about to hatch')
  const group = await ev(`(() => { const g = document.querySelector('#tokens .fx-section .fx-group'); if (!g) return null; const h = g.querySelector('.token-group-head')
    return { title: h.querySelector('.token-name').textContent, thumb: h.querySelector('.fx-thumb').textContent, lines: [...h.querySelectorAll('.state')].map(s => s.textContent.trim()),
      bars: h.querySelectorAll('.fx-strip rect').length, held: h.querySelector('.token-ids').textContent, open: !g.querySelector('.token-group-items').hidden,
      rows: [...g.querySelectorAll('.token-copy')].map(r => r.querySelector('.copy-id').dataset.copy) } })()`)
  ok(group?.thumb === '🥚' && group.title === 'Egg · generation 1 ×2' && group.lines[0] === 'replicate: 1 sat to the owner, 1 sat to the holder' &&
     group.lines[1]?.startsWith("parent's traits") && group.bars === F.FOENXYZ_TRAITS && group.held === '2 copies held' && !group.open &&
     group.rows.join() === [sha('an egg not yet mined'), sha('an egg about to hatch')].join(),
     `★ two copies of one egg (the same in all but their birth) share one card, closed, its head what they share: ${JSON.stringify(group)}`)
  ok(e1.title === '' && e1.lines[0] === 'hatches about 20 minutes after its block is mined', `in it, the copy not yet mined has its own hatch: ${JSON.stringify(e1.lines)}`)
  ok(e2.thumb === '🥚' && e2.title === 'Egg · generation 1' && e2.lines[0] === 'replicate: 700 sats to the owner, 300 sats to the holder' && e2.lines[1] === 'ready to hatch',
     `an egg whose block is past, a card of its own: ${JSON.stringify(e2.lines)}`)
  ok(/^hatches in about (19|20|21) min$/.test(e3.lines[0] ?? ''), `an egg whose hatch opens in 20 minutes, by the network's clock: ${e3.lines[0]}`)
  ok(e2.lines[2]?.startsWith("parent's traits") && c.filter(x => x.title !== 'foenxyz' && x.title !== '').every(x => x.bars === F.FOENXYZ_TRAITS), `an egg shows its parent's traits; every card a strip of ${F.FOENXYZ_TRAITS}`)
  const b1 = card('a young phoenix'), b2 = card('a phoenix for sale, ready'), b3 = card('a phoenix fully grown')
  ok(b1.thumb === '🔥' && b1.title === 'Phoenix · generation 2 · stage 3 of 21' && b1.lines[0] === 'not for sale' &&
     /^next advance from about /.test(b1.lines[1]) && b1.lines[2] === 'bursts once fully grown' && b1.lines[3]?.startsWith('traits'), `a young phoenix: ${JSON.stringify(b1.lines)}`)
  ok(b2.lines[0] === 'for sale at 5,000 sats' && b2.lines[1] === 'ready to advance' && b2.lines[2] === 'bursts once fully grown',
     `a phoenix at stage 20, its hatch 22 days back: ready to advance, not to burst: ${JSON.stringify(b2.lines)}`)
  ok(b3.lines[1] === 'fully grown' && b3.lines[2] === 'ready to burst', `a phoenix at stage 21, its hatch 5 days back: ready to burst: ${JSON.stringify(b3.lines)}`)
  const bad = card('not a foenxyz script')
  ok(bad.title === 'foenxyz' && bad.lines[0] === 'Its script is not one this wallet reads.' && bad.bars === 0, 'a record whose script is not a token says so, and nothing else')
  const stripOf = (label) => ev(`[...([...document.querySelectorAll('#tokens .fx-token')].find(k => k.querySelector('.copy-id')?.dataset.copy === '${sha(label)}')?.querySelectorAll('.fx-strip rect') ?? [])].map(r => Number(r.getAttribute('height'))).join(' ')`)
  const drawn = (traits) => Array.from(traits, v => 2 + Math.round(v / 126 * 14)).join(' ')
  const plainStrip = await stripOf('an egg ready to hatch'), bredStrip = await stripOf('a young phoenix')
  ok(plainStrip === drawn(plain) && bredStrip === drawn(bred) && plainStrip !== bredStrip, 'each strip drawn from its own traits: a plain egg level, a bred bird its own heights')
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
  ok(await until("document.querySelectorAll('#tokens .fx-section .token-tile').length === 6"), 'in the grid, six tiles: the two copies of one egg are one')
  const tile = await ev("[...document.querySelectorAll('#tokens .fx-section .token-tile')].map(t => t.textContent).slice(0, 3)")
  ok(tile[0] === '🥚Egggen 1 ×2' && tile[1] === '🥚Egggen 1' && tile[2] === '🔥Phoenixgen 2', `each tile names it, the copies' with their count: ${JSON.stringify(tile)}`)
  await shot('foenxyz-grid.png')
  await ev("document.querySelectorAll('#tokens .fx-section .token-tile')[2].click(), 1")
  ok(await until("document.getElementById('tokenModal').style.display === 'flex' && document.querySelector('#tokenModalBody .token-name')?.textContent === 'Phoenix · generation 2 · stage 3 of 21'"),
     'a tile opens its card')
  await ev("document.getElementById('tokenModal').style.display = 'none', document.querySelectorAll('#tokens .fx-section .token-tile')[0].click(), 1")
  ok(await until("document.getElementById('tokenModal').style.display === 'flex' && document.querySelector('#tokenModalBody .fx-group .token-name')?.textContent === 'Egg · generation 1 ×2' && " +
     "!document.querySelector('#tokenModalBody .token-group-items').hidden && document.querySelectorAll('#tokenModalBody .token-copy').length === 2"),
     "the copies' tile opens their card, open, a row for each")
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

  console.log("8 · the buttons: each spend sent through the wallet, its transaction judged whole")
  const JUDGE = resolve(join(ROOT, '..', 'jetmora', 'basic', 'test', 'spend-sv.php'))
  let canJudge = existsSync(JUDGE)
  try { execFileSync('php', ['-v'], { stdio: 'pipe' }) } catch { canJudge = false }
  if (!canJudge) console.log(`⚪  NOT JUDGED  [the buttons' transactions: jetmora's judge is not at ${JUDGE}]`)
  await go(BASE); await walletShown()
  walletKey = Uint8Array.from(Buffer.from(await ev("document.getElementById('pubkey').textContent.trim()"), 'hex'))
  walletAddress = await ev("document.getElementById('address').textContent.trim()")
  const walletLock = Buffer.concat([Buffer.from([0x76, 0xa9, 0x14]), createHash('ripemd160').update(createHash('sha256').update(walletKey).digest()).digest(), Buffer.from([0x88, 0xac])]).toString('hex')
  const COIN = { tx_hash: sha("the wallet's coin"), tx_pos: 0, value: 200000, height: 980000 }
  coins = [COIN]
  const B979 = { hash: '00000000000000001259f4e50896ed83c9df57f1cf9fe2514cf1bf6d51fdf4db', height: 979171, version: 550166528,
    merkleroot: 'abe62e59aae69bc76d8a9ef2ce8597b3a77bd1de77de6a4ad1e49f6e18e0a588', time: 1796877454, nonce: 3686446392, bits: '1818fed4',
    previousblockhash: '00000000000000000c9fa4d3319ba9edff6a5aba4fcad209b25f19d12ac0eb6a' }
  headers.set(B979.hash, B979)
  const u32 = (n) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff]
  const back = (h) => [...Buffer.from(h, 'hex')].reverse()
  const HEADER = Uint8Array.from([...u32(B979.version), ...back(B979.previousblockhash), ...back(B979.merkleroot), ...u32(B979.time), ...u32(parseInt(B979.bits, 16)), ...u32(B979.nonce)])
  const birth = sha('an egg born in block 979,171')
  blocks.set(birth, { blockheight: B979.height, blocktime: B979.time, blockhash: B979.hash })
  const anEgg = (o) => egg({ fee: 500, reward: 200, laid: B979.time - 86400, ...o }, walletKey)
  const P = record('a phoenix to price, advance and burst', F.foenxyzScript(bird({ stage: 20, price: 0, advanced: MTP - 80000, hatched: MTP - 22 * 86400 }, walletKey)))
  const E1 = record('an egg to replicate, give and burn', F.foenxyzScript(anEgg({})))
  const E2 = record('an egg born in block 979,171', F.foenxyzScript(anEgg({ born: Buffer.from(birth, 'hex').reverse() })))
  await ev(`localStorage.setItem('p2:tokens', ${JSON.stringify(JSON.stringify([P, E1, E2]))}), 1`)
  await go(BASE); await walletShown()
  await ev("document.querySelector('.tab[data-tab=\"tokens\"]').click(), 1")
  const cardOf = (txId, i = 0) => `[...document.querySelectorAll('#tokens .fx-token')].find(k => k.querySelector('.copy-id')?.dataset.copy === '${txId}' && k.querySelector('.token-ids').textContent.endsWith(':${i}'))`
  const buttonsOf = (txId, i = 0) => ev(`[...(${cardOf(txId, i)}?.querySelectorAll('button[data-spend]') ?? [])].map(b => b.dataset.spend).join(' ')`)
  ok(await until(`${cardOf(E2.txId)}?.querySelector('button[data-spend="hatch"]') != null`, 15000), 'the egg whose block is past shows Hatch, once its block is read')
  const shown = [await buttonsOf(P.txId), await buttonsOf(E1.txId), await buttonsOf(E2.txId)]
  ok(shown.join(' | ') === 'transfer price advance | replicate transfer burn | replicate transfer hatch burn',
     `★ each card shows the spends it can send now (a phoenix not yet grown, no Burst; an egg not yet mined, no Hatch): ${shown.join(' | ')}`)

  const scripts = new Map([[`${P.txId}:0`, P.lockHex], [`${E1.txId}:0`, E1.lockHex], [`${E2.txId}:0`, E2.lockHex]])
  const values = new Map([[`${COIN.tx_hash}:0`, COIN.value]])
  const sentTxs = []
  const statusNow = () => ev("document.getElementById('status').textContent")
  async function spendVia(txId, i, spend, answers) {
    replies = [...answers]
    const before = broadcasts.length, said = dialogs.length, was = await statusNow()
    const clicked = await ev(`(() => { const b = ${cardOf(txId, i)}?.querySelector('button[data-spend="${spend}"]'); if (!b) return false; b.click(); return true })()`)
    if (!clicked) return { status: `no ${spend} button` }
    await until(`(() => { const t = document.getElementById('status').textContent; return t !== ${JSON.stringify(was)} && /^(✅|Cancelled|The .* failed|Not yet|Enter|This egg)/.test(t) })()`, 30000)
    const status = await statusNow()
    const said2 = dialogs.slice(said)
    if (broadcasts.length === before) return { status, said: said2 }
    const hex = broadcasts[broadcasts.length - 1].hex, tx = Tx.parse(hex), id = tx.txid()
    const spentKey = `${toHex(Uint8Array.from(tx.inputs[0].txid).reverse())}:${tx.inputs[0].vout}`
    sentTxs.push({ spend, hex, tx, lock: scripts.get(spentKey), coins: tx.inputs.slice(1).map(x => values.get(`${toHex(Uint8Array.from(x.txid).reverse())}:${x.vout}`)) })
    tx.outputs.forEach((o, k) => { scripts.set(`${id}:${k}`, toHex(o.script)); values.set(`${id}:${k}`, o.value) })
    return { status, said: said2, tx, id, spentKey }
  }
  const stored = () => ev("JSON.parse(localStorage.getItem('p2:tokens'))")
  const stateOf = (tx, k) => F.parseFoenxyzScript(tx.outputs[k].script)
  const isSent = async (key) => (await stored()).find(t => `${t.txId}:${t.outputIndex}` === key)?.status === 'sent'
  const isHeld = async (id, k) => (await stored()).some(t => t.txId === id && t.outputIndex === k && t.status === 'active' && t.kind === 'foenxyz')

  const priced = await spendVia(P.txId, 0, 'price', [{ accept: true, text: '5000' }, { accept: true }])
  ok(priced.tx != null && stateOf(priced.tx, 0).price === 5000 && /^✅ For sale at 5,000 sats\./.test(priced.status) && await isSent(`${P.txId}:0`) && await isHeld(priced.id, 0),
     `Price: asked the price, then confirmed; the phoenix for sale at 5,000 sats, the old one marked sent, the new one held (${priced.status})`)
  ok(await ev(`document.querySelector('#status .copyid')?.dataset.full`) === priced.id, "the status line's Tx is click-to-copy, as Phar Lap 2 shows a transaction (idChip)")
  ok(priced.said?.[1]?.message.includes('This spends') && /for sale at 5,000 sats/.test(priced.said?.[1]?.message ?? ''), 'its confirm says what it does and what it spends')
  ok(await until(`/for sale at 5,000 sats/.test(${cardOf(priced.id)}?.textContent ?? '')`), 'its card says so')

  const advanced = await spendVia(priced.id, 0, 'advance', [{ accept: true }])
  const a = advanced.tx && stateOf(advanced.tx, 0)
  ok(a?.stage === 21 && a.advanced === MTP - 1 && advanced.tx.locktime === MTP - 1 && advanced.tx.inputs[0].sequence === 0xfffffffe && /^✅ Advanced to stage 21 of 21\./.test(advanced.status),
     `★ Advance: stage 21, locked to the network's time when sent, and its time recorded as the advance (${advanced.status})`)
  ok(await until(`/fully grown/.test(${cardOf(advanced.id)}?.textContent ?? '')`) && await buttonsOf(advanced.id) === 'transfer price burst', 'fully grown: no Advance any more')

  const burst = await spendVia(advanced.id, 0, 'burst', [{ accept: true, text: '7' }, { accept: true, text: '3' }, { accept: true }])
  const b = burst.tx && stateOf(burst.tx, 0)
  ok(b?.phase === 1 && toHex(b.owner) === toHex(walletKey) && b.fee === 7 && b.reward === 3 && b.generation === 3 && b.laid === MTP - 1 && /^✅ Burst into an egg/.test(burst.status) && await isHeld(burst.id, 0) &&
     Number(burst.tx.outputs[0].value) === 3,
     `★ Burst: asked the fee and the reward, then confirmed; an egg this wallet owns, generation 3, holding 3 sats, laid at the network's time (${burst.status})`)

  const twins = await spendVia(E1.txId, 0, 'replicate', [{ accept: true }])
  ok(twins.tx != null && await isHeld(twins.id, 0) && await isHeld(twins.id, 1) && await isSent(`${E1.txId}:0`) && twins.tx.outputs[2].value === 500 && twins.tx.outputs[3].value === 200,
     `Replicate: the egg back and the new one both held, its fee and reward paid (${twins.status})`)
  ok(/200 sats to its holder \(you\)/.test(twins.said?.[0]?.message ?? ''), 'its confirm says the reward comes back to this wallet, its holder')

  const hatched = await spendVia(E2.txId, 0, 'hatch', [{ accept: true }])
  const h = hatched.tx && stateOf(hatched.tx, 0)
  ok(h?.phase === 2 && toHex(h.traits) === toHex(B.hatchTraits(new Uint8Array(F.FOENXYZ_TRAITS).fill(63), HEADER)) && h.hatched === MTP - 1 && toHex(h.born) === toHex(Buffer.from(birth, 'hex').reverse()) &&
     hatched.tx.locktime === MTP - 1 && /^✅ Hatched/.test(hatched.status),
     `★★ Hatch: its block's real header read from BananaBlocks, its traits that header's dice, hatched at the network's time (${hatched.status})`)
  ok(await until(`/Phoenix · generation 1 · stage 0 of 21/.test(${cardOf(hatched.id)}?.textContent ?? '')`), 'its card is a phoenix now')

  const stranger = Signer.fromPrivateKey(new Uint8Array(32).fill(23)).publicKey()
  await ev(`document.getElementById('sendPubKey').value = '${toHex(stranger)}', 1`)
  const gave = await spendVia(twins.id, 1, 'transfer', [{ accept: true }])
  ok(gave.tx != null && toHex(stateOf(gave.tx, 0).holder) === toHex(stranger) && gave.tx.outputs[1].value === 1 && await isSent(`${twins.id}:1`) && !(await isHeld(gave.id, 0)),
     `Transfer: to the key typed above, with its 1-sat notice; gone from this wallet (${gave.status})`)

  const burned = await spendVia(twins.id, 0, 'burn', [{ accept: true }])
  ok(burned.tx != null && burned.tx.outputs.length === 1 && burned.tx.outputs[0].script.length === 25 && await isSent(`${twins.id}:0`) && /destroys the egg for good/.test(burned.said?.[0]?.message ?? ''),
     `Burn: warned it cannot be undone; nothing but the change (${burned.status})`)

  const sentSoFar = broadcasts.length
  const cancelled = await spendVia(burst.id, 0, 'replicate', [{ accept: false }])
  ok(cancelled.status === 'Cancelled: nothing was spent.' && broadcasts.length === sentSoFar && await isHeld(burst.id, 0), 'a confirm answered No: nothing broadcast, the egg still held')

  ok(sentTxs.every(t => t.tx.outputs[t.tx.outputs.length - 1].script.length === 25 && toHex(t.tx.outputs[t.tx.outputs.length - 1].script) === walletLock && t.coins.every(v => v > 1)),
     "every spend paid from the wallet's own coins, its change back to the wallet")
  if (canJudge) {
    const cases = sentTxs.flatMap(t => [{ tx: t.hex, input: 0, lock: t.lock, amount: 1, unlock: toHex(t.tx.inputs[0].script) },
      ...t.tx.inputs.slice(1).map((x, k) => ({ tx: t.hex, input: 1 + k, lock: walletLock, amount: t.coins[k], unlock: toHex(x.script) }))])
    const v = JSON.parse(execFileSync('php', [JUDGE, 'judge'], { input: JSON.stringify(cases), maxBuffer: 1 << 28 }).toString())
    ok(sentTxs.length === 7 && v.every(x => x.ok), `★★★ all ${sentTxs.length} transactions the page broadcast, judged whole: ${v.filter(x => x.ok).length} of ${v.length} inputs accepted${v.some(x => !x.ok) ? ` (${v.map((x, k) => x.ok ? '' : `${k}: ${x.error}`).filter(Boolean).join('; ')})` : ''}`)
  }

  console.log('9 · ⚙ Advanced, foenxyz: no mint; an egg replicated by its outpoint')
  const valueOf = (key) => {
    if (key === `${COIN.tx_hash}:0`) return COIN.value
    for (const b of broadcasts) { const t = Tx.parse(b.hex); const [id, k] = key.split(':'); if (t.txid() === id) return t.outputs[Number(k)]?.value }
    return undefined
  }
  const outpointOf = (x) => `${toHex(Uint8Array.from(x.txid).reverse())}:${x.vout}`
  async function viaPanel(button, answers, outpoint = null) {
    replies = [...answers]
    const before = broadcasts.length, was = await statusNow()
    await ev(`(() => { document.querySelector('.tab[data-tab="wallet"]').click(); ${outpoint == null ? '' : `document.getElementById('fxEggOutpoint').value = ${JSON.stringify(outpoint)};`} document.getElementById('${button}').click(); return 1 })()`)
    await until(`(() => { const t = document.getElementById('status').textContent; return t !== ${JSON.stringify(was)} && /^(✅|Cancelled|The .* failed|Enter|That|Its transaction)/.test(t) })()`, 30000)
    const status = await statusNow()
    if (broadcasts.length === before) return { status }
    const hex = broadcasts[broadcasts.length - 1].hex, tx = Tx.parse(hex)
    return { status, hex, tx, id: tx.txid() }
  }
  ok(await ev("(() => { const p = document.getElementById('advFoenxyz'); return p != null && document.getElementById('btnFxMint') == null && document.getElementById('btnFxMintEgg') == null && !/\\bmint/i.test(p.textContent) })()"),
     '★ the wallet offers no mint, of a first phoenix or a first egg: every genuine egg descends from the genesis egg')

  const nonsense = await viaPanel('btnFxReplicate', [], 'not an outpoint')
  ok(/^Enter the egg's outpoint/.test(nonsense.status) && nonsense.tx == null, `nonsense refused: ${nonsense.status}`)
  const someone = Signer.fromPrivateKey(new Uint8Array(32).fill(24))
  const coinOf = (what) => [{ utxo: { txId: sha(what), outputIndex: 0, satoshis: 100000, script: '' } }]
  const aPhoenix = await B.buildFoenxyzMintTx({ key: someone, funding: coinOf("someone's other coin"), state: bird({}, someone.publicKey()) })
  raw.set(aPhoenix.txId, aPhoenix.tx.hex())
  const notEgg = await viaPanel('btnFxReplicate', [], `${aPhoenix.txId}:0`)
  ok(notEgg.status === 'That is a phoenix: only an egg can be replicated.' && notEgg.tx == null, `a phoenix's outpoint refused: ${notEgg.status}`)

  const theirs = await B.buildFoenxyzMintTx({ key: someone, funding: coinOf("someone's coin"),
    state: egg({ fee: 2, reward: 1, laid: MTP - 86400 }, someone.publicKey()) })
  raw.set(theirs.txId, theirs.tx.hex())
  const copied = await viaPanel('btnFxReplicate', [{ accept: true }], `${theirs.txId}:0`)
  const c1 = copied.tx && F.parseFoenxyzScript(copied.tx.outputs[1].script)
  const payTo = (pub) => '76a914' + createHash('ripemd160').update(createHash('sha256').update(pub).digest()).digest('hex') + '88ac'
  ok(c1 != null && toHex(c1.holder) === toHex(walletKey) && toHex(c1.owner) === toHex(owner) &&
     copied.tx.outputs[2].value === 2 && toHex(copied.tx.outputs[2].script) === payTo(owner) && copied.tx.outputs[3].value === 1 && toHex(copied.tx.outputs[3].script) === payTo(someone.publicKey()) &&
     await isHeld(copied.id, 1) && !(await isHeld(copied.id, 0)) && /^✅ Replicated/.test(copied.status),
     `★ Replicate by outpoint: someone's egg read from its transaction; the new egg this wallet's, theirs left with them, the fee to its owner and the reward to them (${copied.status})`)
  if (canJudge) {
    const cases = [
      { tx: copied.hex, input: 0, lock: toHex(theirs.tx.outputs[0].script), amount: 1, unlock: toHex(copied.tx.inputs[0].script) },
      ...copied.tx.inputs.slice(1).map((x, k) => ({ tx: copied.hex, input: 1 + k, lock: walletLock, amount: valueOf(outpointOf(x)), unlock: toHex(x.script) })),
    ]
    const v = JSON.parse(execFileSync('php', [JUDGE, 'judge'], { input: JSON.stringify(cases), maxBuffer: 1 << 28 }).toString())
    ok(cases.every(x => x.amount > 0) && v.every(x => x.ok), `★★★ the replica, judged whole: ${v.filter(x => x.ok).length} of ${v.length} inputs accepted`)
  }

  console.log('10 · each card traced back to the first egg, through the wallet')
  let V = null
  try { V = JSON.parse(readFileSync(join(ROOT, 'test', 'foenxyz-walk-vectors.json'), 'utf8')) } catch { V = null }
  const ofThisBeta = (rec) => { const [g, k] = rec.genesis.split(':'); return F.parseFoenxyzScript(Tx.parse(rec.seen.tx[g]).outputs[Number(k)].script) != null }
  if (V == null) console.log('⚪  NOT WALKED  [the cards\' walk: test/foenxyz-walk-vectors.json is not here (node tools/gen-foenxyz-walk-vectors.mjs <txid:vout> …)]')
  else if (!ofThisBeta(V)) console.log('⚪  NOT WALKED  [the cards\' walk: the recorded walk is of another beta\'s tokens; record a life of this one (node tools/gen-foenxyz-walk-vectors.mjs <txid:vout> …)]')
  else {
    const txOf = (txId) => Tx.parse(V.seen.tx[txId])
    const [hatchedOne, secondEgg] = V.walks.map(w => w.outpoint)
    const PS = V.walks[0].result.steps, ES = V.walks[1].result.steps
    const UNMINED = secondEgg.split(':')[0]
    for (const [txId, hex] of Object.entries(V.seen.tx)) raw.set(txId, hex)
    for (const [h, x] of Object.entries(V.seen.header)) {
      heights.set(Number(h), { hash: x.hash, height: Number(h), merkleroot: x.merkleRoot })
      if (!headers.has(x.hash)) headers.set(x.hash, { hash: x.hash, height: Number(h), merkleroot: x.merkleRoot })
    }
    for (const [txId, pr] of Object.entries(V.seen.proof)) {
      if (pr == null || txId === UNMINED) continue
      proofs.set(txId, { index: pr.path.reduce((n, s, i) => n + (s.position === 'L' ? 2 ** i : 0), 0), txOrId: txId, target: pr.merkleRoot, nodes: pr.path.map(s => s.hash) })
      blocks.set(txId, { blockheight: pr.blockHeight, blocktime: MTP - 86400, blockhash: V.seen.header[pr.blockHeight].hash })
    }
    for (const [txId, b] of Object.entries(V.seen.blockOf)) if (b != null) blocks.set(txId, { blockheight: b.blockHeight, blocktime: b.time, blockhash: b.blockHash })
    const real = (outpoint) => {
      const [txId, k] = outpoint.split(':')
      return { txId, outputIndex: Number(k), collectionId: 'foenxyz', stateData: '', status: 'active', addedAt: addedAt(), kind: 'foenxyz', lockHex: toHex(txOf(txId).outputs[Number(k)].script), tokenSats: 1 }
    }
    const hashOfScript = (lockHex) => Buffer.from(createHash('sha256').update(Buffer.from(lockHex, 'hex')).digest()).reverse().toString('hex')
    const phoenix = real(hatchedOne), newEgg = real(secondEgg)
    const replicated = txOf(UNMINED).inputs[0]
    const moved = real(`${toHex(Uint8Array.from(replicated.txid).reverse())}:${replicated.vout}`)
    const replicaId = Object.keys(V.seen.tx).find((txId) => { const t = txOf(txId); return t.outputs.length === 5 && t.outputs[1].script.length === F.FOENXYZ_SCRIPT_BYTES })
    const planted = txOf(replicaId); planted.outputs[2] = { value: 1, script: planted.outputs[1].script }
    const forged = { ...real(`${replicaId}:1`), txId: planted.txid(), outputIndex: 2 }
    raw.set(forged.txId, planted.hex())
    for (const t of [phoenix, newEgg]) unspent.set(hashOfScript(t.lockHex), [{ tx_hash: t.txId, tx_pos: t.outputIndex, value: 1, height: 980602 }])
    unspent.set(hashOfScript(moved.lockHex), [{ tx_hash: UNMINED, tx_pos: 0, value: 1, height: 0 }])
    spentBy.set(`${moved.txId}:${moved.outputIndex}`, UNMINED)
    const unreadable = record('not a foenxyz script, walked', Uint8Array.from([0x76, 0xa9, 0x14, ...new Uint8Array(20), 0x88, 0xac]))
    const given = txOf(moved.txId).inputs[0], givenId = toHex(Uint8Array.from(given.txid).reverse())
    const rarer = Uint8Array.from(txOf(givenId).outputs[given.vout].script); rarer[133] ^= 1
    const tampered = { ...real(`${givenId}:${given.vout}`), lockHex: toHex(rarer) }
    const someoneElse = Signer.fromPrivateKey(new Uint8Array(32).fill(25))
    const theirCoin = (label) => [{ utxo: { txId: sha(label), outputIndex: 0, satoshis: 100000, script: '' } }]
    const tokenOf = (t) => ({ txId: t.txId, outputIndex: t.outputIndex, satoshis: 1, lockBytes: Uint8Array.from(Buffer.from(t.lockHex, 'hex')) })
    const myEgg = record('an egg of this wallet, replicated by someone else', F.foenxyzScript(egg({ born: Buffer.from(sha('its birth'), 'hex'), fee: 3, reward: 2 }, walletKey)))
    const replicatedByThem = await B.buildFoenxyzSpendTx({ spend: 'replicate', token: tokenOf(myEgg), key: someoneElse, funding: theirCoin('their coin, to replicate'), newHolderPubKey: someoneElse.publicKey() })
    const myBird = record('a phoenix of this wallet, bought', F.foenxyzScript(bird({ price: 5000 }, walletKey)))
    const bought = await B.buildFoenxyzSpendTx({ spend: 'buy', token: tokenOf(myBird), key: someoneElse, funding: theirCoin('their coin, to buy'), newHolderPubKey: someoneElse.publicKey() })
    const myGift = record('an egg of this wallet, given from another device', F.foenxyzScript(egg({ born: Buffer.from(sha('its own birth'), 'hex') }, walletKey)))
    const gaveAway = await B.buildFoenxyzSpendTx({ spend: 'transfer', token: tokenOf(myGift), key: someoneElse, funding: theirCoin('the coin it was given with'), newHolderPubKey: someoneElse.publicKey() })
    for (const [t, r] of [[myEgg, replicatedByThem], [myBird, bought], [myGift, gaveAway]]) { raw.set(r.txId, r.tx.hex()); spentBy.set(`${t.txId}:0`, r.txId) }
    unspent.set(hashOfScript(myEgg.lockHex), [{ tx_hash: replicatedByThem.txId, tx_pos: 0, value: 1, height: 0 }])
    const KEPT = `p2:fxproved:${V.genesis}`
    await ev(`localStorage.setItem('p2:tokens', ${JSON.stringify(JSON.stringify([unreadable, phoenix, newEgg, moved, forged, tampered, myEgg, myBird, myGift]))}), localStorage.removeItem('p2:fxproved'), localStorage.removeItem('${KEPT}'), 1`)
    const from = requests.length
    await go(BASE); await walletShown()
    await ev("document.querySelector('.tab[data-tab=\"tokens\"]').click(), 1")
    const lineOf = (t) => ev(`${cardOf(t.txId, t.outputIndex)}?.querySelector('.fx-walk')?.textContent ?? ''`)
    const settled = "(() => { const l = [...document.querySelectorAll('#tokens .fx-walk')]; return l.length === 5 && l.every(x => !/tracing/.test(x.textContent)) })()"
    ok(await until(settled, 120000), `every card's walk finished (${JSON.stringify(await ev("[...document.querySelectorAll('#tokens .fx-walk')].map(x => x.textContent)"))})`)
    const said = { phoenix: await lineOf(phoenix), newEgg: await lineOf(newEgg), forged: await lineOf(forged), tampered: await lineOf(tampered) }
    ok(said.phoenix === `✓ proved back to the first egg, ${PS} steps`, `★★★ the hatched phoenix: ${said.phoenix}`)
    ok(said.newEgg === `⏳ waiting for a block, ${ES} steps back to the first egg`, `★ the second wallet's egg, its replication not yet in a block: ${said.newEgg}`)
    const kept10 = await ev("JSON.parse(localStorage.getItem('p2:tokens'))")
    const statusOf = (txId, i) => kept10.find(t => t.txId === txId && t.outputIndex === i)?.status ?? 'not kept'
    const shown = (txId, i) => ev(`${cardOf(txId, i)} != null`)
    ok(await shown(replicatedByThem.txId, 0) && !(await shown(myEgg.txId, 0)) && !(await shown(replicatedByThem.txId, 1)) &&
       statusOf(myEgg.txId, 0) === 'sent' && statusOf(replicatedByThem.txId, 0) === 'active' && statusOf(replicatedByThem.txId, 1) === 'not kept' &&
       kept10.find(t => t.txId === replicatedByThem.txId)?.lockHex === toHex(replicatedByThem.tx.outputs[0].script),
       '★★★ your egg, replicated by someone else: its card follows it to the egg back, output 0, and never to their copy')
    ok(!(await shown(myBird.txId, 0)) && !(await shown(bought.txId, 0)) && statusOf(myBird.txId, 0) === 'sent' && statusOf(bought.txId, 0) === 'not kept',
       '★★ your phoenix, bought: gone from the wallet')
    ok(!(await shown(myGift.txId, 0)) && !(await shown(gaveAway.txId, 0)) && statusOf(myGift.txId, 0) === 'sent' && statusOf(gaveAway.txId, 0) === 'not kept',
       '★★ your egg, given from another device: gone from the wallet')
    ok(!(await shown(moved.txId, moved.outputIndex)) && !(await shown(UNMINED, 0)) && statusOf(moved.txId, moved.outputIndex) === 'sent',
       "an egg its holder replicatedByThem from another wallet, held by that wallet's key: gone, nothing followed")
    ok(/^✗ not proved: output 2 of [0-9a-f]{10}… is not where a replication puts a token$/.test(said.forged), `★★ a token's script planted in a spender's output: ${said.forged}`)
    ok(/^✗ not proved: output \d+ of [0-9a-f]{10}… is not this token: its script differs$/.test(said.tampered), `★★★ a card whose record was changed to a rarer trait than its token's on chain: ${said.tampered}`)
    const here = requests.slice(from).filter(q => q.method !== 'OPTIONS')
    const first = (re) => here.findIndex(q => re.test(new URL(q.url).pathname))
    ok(first(/\/scripts?\/.*unspent/) >= 0 && first(/\/scripts?\/.*unspent/) < first(/\/proof\/tsc$/),
       'the tip check first: the held tokens looked up by their scripts before any proof is asked')
    const proofAsked = (host, txId) => here.filter(q => q.host === host && new URL(q.url).pathname.endsWith(`/tx/${txId}/proof/tsc`)).length
    const minedIds = Object.keys(V.seen.proof).filter(txId => txId !== UNMINED)
    ok(minedIds.every(txId => proofAsked(BANANA, txId) === 1 && proofAsked(WOC, txId) === 0) && proofAsked(BANANA, UNMINED) === 1 && proofAsked(WOC, UNMINED) === 1,
       `★ each of the ${minedIds.length} proofs asked of BananaBlocks first, once across both walks; WhatsOnChain only for the one not yet in a block`)
    const spentAsked = new Set(here.filter(q => /\/spent$/.test(q.url)).map(q => { const s = new URL(q.url).pathname.split('/'); return `${s[s.length - 3]}:${s[s.length - 2]}` }))
    const looked = [moved, forged, tampered, myEgg, myBird, myGift].map(t => `${t.txId}:${t.outputIndex}`).concat(`${replicatedByThem.txId}:0`)
    ok(spentAsked.size === looked.length && looked.every(o => spentAsked.has(o)),
       `its exact spent lookup only for the cards its scripts did not list (${spentAsked.size}), and the egg back once followed, to find it unspent`)
    ok(!here.some(q => q.url.includes(unreadable.txId)), 'a record whose script is not a token, first in the store: no line, nothing asked')
    const wp = pacedIn(requests.slice(from))
    ok(wp.n >= 40 && wp.least >= 250, `★ the walks' ${wp.n} calls through the one queue, each at least ${wp.least} ms after the one before`)
    const keptNow = await ev(`JSON.parse(localStorage.getItem('${KEPT}') ?? '{}')`)
    const keptWant = new Set([...V.walks[0].result.proved.map(([o]) => o), ...V.walks[1].result.proved.map(([o]) => o).filter(o => o !== secondEgg)])
    ok(keptNow[hatchedOne]?.[0] === PS && keptNow[V.genesis]?.[0] === 0 && Object.keys(keptNow).length === keptWant.size && [...keptWant].every(o => keptNow[o] != null),
       `the proved phoenix kept, ${PS} steps, and every outpoint proved below either card (${Object.keys(keptNow).length} kept of ${keptWant.size})`)
    await shot('foenxyz-walk.png')
    const again = requests.length
    wocDown = true
    await go(BASE); await walletShown()
    await ev("document.querySelector('.tab[data-tab=\"tokens\"]').click(), 1")
    ok(await until(`${cardOf(phoenix.txId, 0)}?.querySelector('.fx-walk')?.textContent === '✓ proved back to the first egg, ${PS} steps'`, 3000), 'opened again: the phoenix proved at once')
    ok(await until(settled, 120000), 'opened again: every walk finished')
    const second = requests.slice(again)
    ok(!second.some(q => q.url.includes(`/tx/${phoenix.txId}/`)) && second.some(q => q.url.includes(`/tx/${UNMINED}/proof/tsc`)),
       `★ its walk not run again (nothing asked about its transaction), while the egg still waiting is walked again (${second.length} calls)`)
    const proofsAgain = second.filter(q => /\/proof\/tsc$/.test(new URL(q.url).pathname))
    const provedAgain = proofsAgain.filter(q => minedIds.some(id => q.url.includes(id)))
    ok(proofsAgain.some(q => q.url.includes(UNMINED)) && provedAgain.length === 0,
       `★★★ verified once, kept: on the way back none of the ${minedIds.length} proofs the walk verified is asked again, only the unmined step's (${provedAgain.length} asked again)`)
    ok(await lineOf(newEgg) === `⏳ waiting for a block, ${ES} steps back to the first egg` && second.some(q => q.host === WOC),
       `★★★ WhatsOnChain refusing, as its 429 reaches a page: the egg still reads as waiting for a block, not "Failed to fetch" (${await lineOf(newEgg)})`)
    wocDown = false
  }

  console.log("11 · a phoenix's buy link: shared by its holder, opened and bought in another wallet")
  const seller = Signer.fromPrivateKey(new Uint8Array(32).fill(26)), elsewhere = Signer.fromPrivateKey(new Uint8Array(32).fill(27))
  const scriptHash = (script) => Buffer.from(createHash('sha256').update(script).digest()).reverse().toString('hex')
  /** A phoenix of the seller's, minted on the test's chain, at the price given. */
  function sellersPhoenix(label, price) {
    const script = F.foenxyzScript(bird({ price, stage: 5 }, seller.publicKey()))
    const tx = new Tx(2, [{ txid: Uint8Array.from(Buffer.from(sha(`${label}: its coin`), 'hex')), vout: 0, script: new Uint8Array(0), sequence: 0xffffffff }], [{ value: 1, script }], 0)
    raw.set(tx.txid(), tx.hex())
    unspent.set(scriptHash(script), [{ tx_hash: tx.txid(), tx_pos: 0, value: 1, height: 980001 }])
    return { txId: tx.txid(), outputIndex: 0, satoshis: 1, lockBytes: script, lockHex: toHex(script) }
  }
  const linkTo = (t, n) => `${BASE}?open=${n}#fx=${t.txId}:${t.outputIndex}`
  const modalCard = () => ev(`(() => { const c = document.querySelector('#tokenModalBody .fx-token'); if (document.getElementById('tokenModal').style.display !== 'flex' || !c) return null
    return { outpoint: c.dataset.outpoint, title: c.querySelector('.token-name')?.textContent ?? '', lines: [...c.querySelectorAll('.state')].map(x => x.textContent.trim()),
      buttons: [...c.querySelectorAll('button[data-spend]')].map(b => b.dataset.spend + ':' + b.textContent) } })()`)

  const selling = record('a phoenix this wallet sells', F.foenxyzScript(bird({ price: 7000, stage: 2 }, walletKey)))
  await ev(`localStorage.setItem('p2:tokens', ${JSON.stringify(JSON.stringify([selling]))}), 1`)
  await go(BASE); await walletShown()
  await ev("document.querySelector('.tab[data-tab=\"tokens\"]').click(), 1")
  ok(await until(`${cardOf(selling.txId)}?.querySelector('button[data-share="buy"]') != null`), "a phoenix this wallet holds, for sale: its card shows Share")
  const copied11 = await ev(`(async () => { let got = null; navigator.clipboard.writeText = async (t) => { got = t }
    ${cardOf(selling.txId)}.querySelector('button[data-share="buy"]').click(); await new Promise(r => setTimeout(r, 50)); return got })()`)
  ok(copied11 === `${new URL(BASE).origin}/#fx=${selling.txId}:0` && /^Buy link copied: anyone who opens it can buy this phoenix for 7,000 sats\.$/.test(await statusNow()),
     `★ Share copies its buy link, a plain wallet link: ${copied11}`)

  const sale = sellersPhoenix('a phoenix for sale', 5000)
  const BUYER_COIN = { tx_hash: sha("the buyer's coin"), tx_pos: 0, value: 100000, height: 980000 }
  coins = [BUYER_COIN]
  const sentBefore = broadcasts.length
  await go(linkTo(sale, 1)); await walletShown()
  ok(await until(`document.querySelector('#tokenModalBody .fx-token')?.dataset.outpoint === '${sale.txId}:0'`, 20000), 'the link opened in the wallet: the phoenix\'s card')
  ok(await until("/✗ not proved/.test(document.querySelector('#tokenModalBody .fx-walk')?.textContent ?? '')", 30000), 'its walk run: a phoenix minted from a coin, not proved')
  const seen = await modalCard()
  ok(seen?.title === 'Phoenix · generation 2 · stage 5 of 21' && seen.lines[0] === 'for sale at 5,000 sats' && seen.buttons.join(' ') === 'buy:Buy for 5,000 sats' &&
     await ev("location.hash") === '' && /^For sale at 5,000 sats, straight from its holder's wallet\.$/.test(await statusNow()),
     `★★ its card: its facts, its price, Buy (${JSON.stringify(seen?.buttons)}), the link cleared from the address`)
  replies = [{ accept: true }]
  const said11 = dialogs.length, was11 = await statusNow()
  await ev(`document.querySelector('#tokenModalBody button[data-spend="buy"]').click(), 1`)
  await until(`(() => { const t = document.getElementById('status').textContent; return t !== ${JSON.stringify(was11)} && /^(✅|Cancelled|The .* failed)/.test(t) })()`, 30000)
  const bought11 = broadcasts.length > sentBefore ? Tx.parse(broadcasts[broadcasts.length - 1].hex) : null
  const b11 = bought11 && F.parseFoenxyzScript(bought11.outputs[0].script)
  const p2pkh = (pub) => '76a914' + createHash('ripemd160').update(createHash('sha256').update(pub).digest()).digest('hex') + '88ac'
  ok(b11 != null && toHex(b11.holder) === toHex(walletKey) && b11.price === 0 && bought11.outputs[1].value === 5000 && toHex(bought11.outputs[1].script) === p2pkh(seller.publicKey()) &&
     toHex(Uint8Array.from(bought11.inputs[0].txid).reverse()) === sale.txId && await isHeld(bought11.txid(), 0) && /^✅ Bought: your phoenix is in My NFTs\. Tx /.test(await statusNow()) &&
     await ev("document.getElementById('tokenModal').style.display") === 'none',
     `★★★ Buy: the phoenix this wallet's, off sale; the 5,000 sats to its seller; kept in My NFTs (${await statusNow()})`)
  const ask11 = dialogs.slice(said11)[0]?.message ?? ''
  ok(/^Buy this phoenix for 5,000 sats\?/.test(ask11) && /⚠ It is NOT proved back to the first egg: .*spends no foenxyz token/.test(ask11) && /This spends [\d,]+ sats from your wallet: the price and the network fee\./.test(ask11),
     "★ its confirm says what the walk found before anything is paid")
  if (canJudge && bought11 != null) {
    const valueOf11 = (x) => { const k = `${toHex(Uint8Array.from(x.txid).reverse())}:${x.vout}`; if (k === `${BUYER_COIN.tx_hash}:0`) return BUYER_COIN.value
      for (const b of broadcasts) { const t = Tx.parse(b.hex); if (t.txid() === k.split(':')[0]) return t.outputs[x.vout].value } return undefined }
    const hex11 = bought11.hex()
    const cases = [{ tx: hex11, input: 0, lock: sale.lockHex, amount: 1, unlock: toHex(bought11.inputs[0].script) },
      ...bought11.inputs.slice(1).map((x, k) => ({ tx: hex11, input: 1 + k, lock: walletLock, amount: valueOf11(x), unlock: toHex(x.script) }))]
    const v = JSON.parse(execFileSync('php', [JUDGE, 'judge'], { input: JSON.stringify(cases), maxBuffer: 1 << 28 }).toString())
    ok(cases.every(c => c.amount > 0) && v.every(x => x.ok), `★★★ the buy the page broadcast, judged whole: ${v.filter(x => x.ok).length} of ${v.length} inputs accepted`)
  }

  const repriced = sellersPhoenix('a phoenix repriced since its link was shared', 3000)
  const priced11 = await B.buildFoenxyzSpendTx({ spend: 'price', token: repriced, key: seller, funding: coinOf("the seller's coin"), newPrice: 4000 })
  raw.set(priced11.txId, priced11.tx.hex()); spentBy.set(`${repriced.txId}:0`, priced11.txId)
  await go(linkTo(repriced, 2)); await walletShown()
  ok(await until(`document.querySelector('#tokenModalBody .fx-token')?.dataset.outpoint === '${priced11.txId}:0'`, 20000) && (await modalCard())?.lines[0] === 'for sale at 4,000 sats',
     '★★ a link shared before its holder repriced it: followed to where it is now, at its new price')

  const sold = sellersPhoenix('a phoenix sold since its link was shared', 2000)
  const soldTx = await B.buildFoenxyzSpendTx({ spend: 'buy', token: sold, key: elsewhere, funding: coinOf('a coin of someone else'), newHolderPubKey: elsewhere.publicKey() })
  raw.set(soldTx.txId, soldTx.tx.hex()); spentBy.set(`${sold.txId}:0`, soldTx.txId)
  await ev(`location.hash = '#fx=${sold.txId}:0', 1`)
  ok(await until("/^That phoenix has left its seller's wallet: it was sold or given away\\.$/.test(document.getElementById('status').textContent)", 20000),
     `★ a link to a phoenix sold since, opened in the open wallet: it says so (${await statusNow()})`)

  const offSale = sellersPhoenix('a phoenix not for sale', 0)
  await go(linkTo(offSale, 3)); await walletShown()
  ok(await until(`document.querySelector('#tokenModalBody .fx-token')?.dataset.outpoint === '${offSale.txId}:0'`, 20000) && (await modalCard())?.buttons.length === 0 &&
     await statusNow() === 'This phoenix is not for sale.', 'a phoenix not for sale: its card, no Buy')

  console.log("12 · the cover note, as a collection's: written once on the egg card, carried by no spend, read where its writer's 1 sat sits")
  const noteIn = (tx) => tx.outputs.map((o) => TC.parseNoteScript(LockingScript.fromBinary(o.script))).find(Boolean) ?? null
  const COIN12 = { tx_hash: sha('the coin for the cover notes'), tx_pos: 0, value: 300000, height: 980000 }
  coins = [COIN12]
  const toGive = record('an egg to give, with the note', F.foenxyzScript(egg({}, walletKey)))
  const toList = record('an egg to list, with the note', F.foenxyzScript(egg({}, walletKey)))
  const toCopy = record('an egg to copy, with the note', F.foenxyzScript(egg({}, walletKey)))
  await ev(`localStorage.setItem('p2:tokens', ${JSON.stringify(JSON.stringify([toGive, toList, toCopy]))}), 1`)
  await go(BASE); await walletShown()
  await ev("document.querySelector('.tab[data-tab=\"tokens\"]').click(), 1")
  const actionsOf = (txId) => ev(`[...(${cardOf(txId)}?.querySelectorAll('button[data-action]') ?? [])].map(b => b.dataset.action).join(' ')`)
  ok(await until(`${cardOf(toGive.txId)} != null`, 15000) && await actionsOf(toGive.txId) === 'gift giftlinks reclaim partner note', '★ an egg this wallet holds: its card offers its gift buttons, 🤝 Onboard partner and 📝 Cover note')

  const sent12 = broadcasts.length
  await ev(`${cardOf(toGive.txId)}.querySelector('button[data-action="note"]').click(), 1`)
  ok(await until("document.querySelector('.fxn-status')?.textContent === 'No cover note yet.'", 20000), '📝 Cover note opens its editor: no cover note yet')
  await ev(`(() => { const q = (c) => document.querySelector(c); q('.fxn-heading').value = 'A copy of the very first egg'
    q('.fxn-text').value = 'Raise it under the moon.'; q('.fxn-tags').value = '#foenxyz #genesis'; q('.fxn-kind').value = 'code'; q('.fxn-bonus').value = 'EGG1'
    q('.fxn-publish').click(); return 1 })()`)
  ok(await until("/^Published/.test(document.querySelector('.fxn-status')?.textContent ?? '')", 20000), `published: ${await ev("document.querySelector('.fxn-status')?.textContent")}`)
  const pub12 = broadcasts.length > sent12 ? Tx.parse(broadcasts[broadcasts.length - 1].hex) : null
  const n12 = pub12 && noteIn(pub12)
  const at12 = SN.noteKeyOf(toHex(walletKey), W.FOENXYZ_COLLECTION)
  ok(n12 != null && n12.authorPubKeyHex === toHex(walletKey) && n12.fields.collectionRef === W.FOENXYZ_COLLECTION && n12.fields.heading === 'A copy of the very first egg' &&
     n12.fields.text === 'Raise it under the moon.' && n12.fields.tags.join(' ') === 'foenxyz genesis' && n12.fields.bonusKind === 'code' && n12.fields.bonusValue === 'EGG1' &&
     pub12.outputs.length === 3 && pub12.outputs[1].value === 1 && toHex(pub12.outputs[1].script) === toHex(at12.script),
     "★★ the note published as a collection's cover note is, naming the genesis collection, its 1 sat at the wallet's note address")
  unspent.set(Buffer.from(createHash('sha256').update(at12.script).digest()).reverse().toString('hex'), [{ tx_hash: pub12.txid(), tx_pos: 1, value: 1, height: 0 }])
  coins = [{ tx_hash: pub12.txid(), tx_pos: 2, value: pub12.outputs[2].value, height: 0 }]
  await ev("document.querySelector('.fxn-close').click(), 1")

  const other12 = Signer.fromPrivateKey(new Uint8Array(32).fill(31)).publicKey(), site12 = Signer.fromPrivateKey(new Uint8Array(32).fill(32)).publicKey()
  await ev(`document.getElementById('sendPubKey').value = '${toHex(other12)}', 1`)
  const g12 = await spendVia(toGive.txId, 0, 'transfer', [{ accept: true }])
  ok(g12.tx?.outputs.length === 3 && noteIn(g12.tx) == null && !/cover note/.test(g12.said?.[0]?.message ?? ''),
     `★★★ Transfer writes no note, and its confirm offers none: the egg, its 1-sat notice and the change (${g12.status})`)

  replies = [{ accept: true, text: toHex(site12) }, { accept: true }]
  const was12 = await statusNow(), before12 = broadcasts.length
  await ev(`${cardOf(toList.txId)}.querySelector('button[data-action="partner"]').click(), 1`)
  await until(`(() => { const t = document.getElementById('status').textContent; return t !== ${JSON.stringify(was12)} && /^(✅|Cancelled|The .* failed|That)/.test(t) })()`, 30000)
  const l12 = broadcasts.length > before12 ? Tx.parse(broadcasts[broadcasts.length - 1].hex) : null
  const lh = l12 && F.parseFoenxyzScript(l12.outputs[0].script)
  const link12 = await ev("document.querySelector('.modal .pl-link')?.value ?? ''")
  ok(lh != null && toHex(lh.holder) === toHex(site12) && noteIn(l12) == null && link12 === `${new URL(BASE).origin}/#fx=${l12.txid()}:0`,
     `★★★ 🤝 Onboard partner: the egg to the listing wallet typed in, no note with it; the partner's link is the egg's link (${link12})`)
  await ev("document.querySelector('.modal .pl-close')?.click(), 1")

  const c12 = await spendVia(toCopy.txId, 0, 'replicate', [{ accept: true }])
  ok(c12.tx?.outputs.length === 5 && noteIn(c12.tx) == null &&
     (await stored()).find(t => t.txId === c12.id && t.outputIndex === 1)?.sellerNote === 'Raise it under the moon.',
     "★★★ Replicate of its own egg writes no note; the new egg shows the wallet's own, read where its 1 sat sits")

  const seller12 = Signer.fromPrivateKey(new Uint8Array(32).fill(33))
  const theirEgg12 = F.foenxyzScript(egg({ fee: 2, reward: 1 }, seller12.publicKey()))
  const sellerNote12 = Uint8Array.from(TC.buildNoteScript(toHex(seller12.publicKey()), { collectionRef: W.FOENXYZ_COLLECTION, text: 'From the seller.', heading: 'Their egg' }).toBinary())
  const theirs12 = new Tx(2, [{ txid: Uint8Array.from(Buffer.from(sha('their egg, sent with a note'), 'hex')), vout: 0, script: new Uint8Array(0), sequence: 0xffffffff }],
    [{ value: 1, script: theirEgg12 }, { value: 1, script: sellerNote12 }], 0)
  raw.set(theirs12.txid(), theirs12.hex())
  const e12 = await viaPanel('btnFxReplicate', [{ accept: true }], `${theirs12.txid()}:0`)
  ok(e12.tx != null && noteIn(e12.tx) == null && await isHeld(e12.id, 1) &&
     (await stored()).find(t => t.txId === e12.id && t.outputIndex === 1)?.sellerNote === 'From the seller.',
     "★★ Replicate of someone's egg writes no note; the copy shows the seller's, from where an older wallet left it")

  if (canJudge && g12.tx && l12 && c12.tx && e12.tx) {
    const value12 = (x) => { const k = `${toHex(Uint8Array.from(x.txid).reverse())}:${x.vout}`; if (k === `${COIN12.tx_hash}:0`) return COIN12.value
      for (const b of broadcasts) { const t = Tx.parse(b.hex); if (t.txid() === k.split(':')[0]) return t.outputs[x.vout].value } return undefined }
    const caseOf = (tx, lockHex) => [{ tx: tx.hex(), input: 0, lock: lockHex, amount: 1, unlock: toHex(tx.inputs[0].script) },
      ...tx.inputs.slice(1).map((x, k) => ({ tx: tx.hex(), input: 1 + k, lock: walletLock, amount: value12(x), unlock: toHex(x.script) }))]
    const cases = [...caseOf(g12.tx, toGive.lockHex), ...caseOf(l12, toList.lockHex), ...caseOf(c12.tx, toCopy.lockHex), ...caseOf(e12.tx, toHex(theirEgg12)),
      ...pub12.inputs.map((x, k) => ({ tx: pub12.hex(), input: k, lock: walletLock, amount: value12(x), unlock: toHex(x.script) }))]
    const v = JSON.parse(execFileSync('php', [JUDGE, 'judge'], { input: JSON.stringify(cases), maxBuffer: 1 << 28 }).toString())
    ok(cases.every(c => c.amount > 0) && v.every(x => x.ok), `★★★ the note's publish and the four spends, judged whole: ${v.filter(x => x.ok).length} of ${v.length} inputs accepted`)
  }

  console.log("13 · copies of one egg in one card, as a collection's copies")
  const COIN13 = { tx_hash: sha('the coin for the copies'), tx_pos: 0, value: 200000, height: 980000 }
  coins = [COIN13]
  values.set(`${COIN13.tx_hash}:0`, COIN13.value)
  const C1 = record('a copy born in block 979,171', F.foenxyzScript(anEgg({ born: Buffer.from(birth, 'hex').reverse() })))
  const C2 = record('a copy not yet mined', F.foenxyzScript(anEgg({})))
  const other13 = record('an egg of another family', F.foenxyzScript(anEgg({ traits: bred })))
  const bird13 = record('a phoenix beside them', F.foenxyzScript(bird({}, walletKey)))
  const twin13 = record('its twin, alike in all but its birth', F.foenxyzScript(bird({ born: Buffer.from(sha('the twin birth'), 'hex') }, walletKey)))
  for (const t of [C1, C2, other13, bird13, twin13]) scripts.set(`${t.txId}:0`, t.lockHex)
  await ev(`localStorage.setItem('p2:tokens', ${JSON.stringify(JSON.stringify([C1, C2, other13, bird13, twin13]))}), 1`)
  await go(BASE); await walletShown()
  await ev("document.querySelector('.tab[data-tab=\"tokens\"]').click(), 1")
  const group13 = () => ev(`(() => { const g = document.querySelector('#tokens .fx-section .fx-group'); return g && { title: g.querySelector('.token-group-head .token-name').textContent,
    open: !g.querySelector('.token-group-items').hidden, chev: g.querySelector('.token-group-head .chev').textContent, rows: [...g.querySelectorAll('.token-copy')].map(r => r.dataset.outpoint) } })()`)
  ok(await until("document.querySelectorAll('#tokens .fx-section .fx-group').length === 1 && document.querySelectorAll('#tokens .fx-section > .token-section-body > .fx-token').length === 3", 15000),
     'the two copies one card; the egg of another family a card, and each twin phoenix its own')
  let g13 = await group13()
  ok(g13?.title === 'Egg · generation 1 ×2' && !g13.open && g13.chev === '▸' && g13.rows.join() === [`${C1.txId}:0`, `${C2.txId}:0`].join(), `★ closed at first, a row for each copy: ${JSON.stringify(g13)}`)
  await ev("document.querySelector('#tokens .fx-group .token-group-head').click(), 1")
  g13 = await group13()
  ok(g13.open && g13.chev === '▾', 'its head opens it')
  if (SHOTS) { await until("document.getAnimations().every(a => a.playState !== 'running')"); await shot('foenxyz-copies-open.png') }
  ok(await until(`${cardOf(C1.txId)}?.querySelector('button[data-spend="hatch"]') != null`, 15000) && await buttonsOf(C2.txId) === 'replicate transfer burn',
     'each row its own buttons: the copy whose block is past can hatch, the one not yet mined cannot')
  await ev("document.getElementById('btnViewGrid').click(), document.getElementById('btnViewList').click(), 1")
  ok(await until("document.querySelector('#tokens .fx-group') != null") && (await group13()).open, '★ the wallet drawn again, it stays open')
  const copied13 = await spendVia(C2.txId, 0, 'replicate', [{ accept: true }])
  ok(copied13.tx != null && copied13.spentKey === `${C2.txId}:0` && await isSent(`${C2.txId}:0`) && !(await isSent(`${C1.txId}:0`)) && await isHeld(copied13.id, 0) && await isHeld(copied13.id, 1),
     `★★ a row's Replicate spends that row's copy, and no other (${copied13.status})`)
  ok(await until("(() => { const g = document.querySelector('#tokens .fx-group'); return g?.querySelector('.token-name').textContent === 'Egg · generation 1 ×3' && !g.querySelector('.token-group-items').hidden })()"),
     'the egg back and the new copy join the card: ×3, still open')
  await ev("document.querySelector('#tokens .fx-group .token-group-head').click(), 1")
  ok(!(await group13()).open, 'its head closes it again')
  if (canJudge && copied13.tx) {
    const t13 = sentTxs[sentTxs.length - 1]
    const cases = [{ tx: t13.hex, input: 0, lock: t13.lock, amount: 1, unlock: toHex(t13.tx.inputs[0].script) },
      ...t13.tx.inputs.slice(1).map((x, k) => ({ tx: t13.hex, input: 1 + k, lock: walletLock, amount: t13.coins[k], unlock: toHex(x.script) }))]
    const v = JSON.parse(execFileSync('php', [JUDGE, 'judge'], { input: JSON.stringify(cases), maxBuffer: 1 << 28 }).toString())
    ok(cases.every(c => c.amount > 0) && v.every(x => x.ok), `★★★ the row's replica, judged whole: ${v.filter(x => x.ok).length} of ${v.length} inputs accepted`)
  }

  const hashOf = (script) => Buffer.from(createHash('sha256').update(script).digest()).reverse().toString('hex')
  const wire = (label) => Uint8Array.from(Buffer.from(sha(label), 'hex'))
  const minted = (label, script) => { const tx = new Tx(2, [{ txid: wire(`${label}: its coin`), vout: 0, script: new Uint8Array(0), sequence: 0xffffffff }], [{ value: 1, script }], 0); raw.set(tx.txid(), tx.hex()); return tx }
  const lastSent = (since) => (broadcasts.length > since ? Tx.parse(broadcasts[broadcasts.length - 1].hex) : null)
  const spentFrom = (tx, k) => `${toHex(Uint8Array.from(tx.inputs[k].txid).reverse())}:${tx.inputs[k].vout}`
  const judged = (cases) => JSON.parse(execFileSync('php', [JUDGE, 'judge'], { input: JSON.stringify(cases), maxBuffer: 1 << 28 }).toString())
  const caseOf = (tx, k, lock, amount) => ({ tx: tx.hex(), input: k, lock, amount, unlock: toHex(tx.inputs[k].script) })
  const closeWindows = () => ev("document.querySelectorAll('.modal').forEach(m => m.remove()), 1")
  const linksShown = () => ev("[...document.querySelectorAll('.gift-modal-box .gift-link')].map(e => e.textContent)")
  const wifIn = (link) => new URLSearchParams(new URL(link).hash.slice(1)).get('g')
  const shotView = async (name) => {
    if (!SHOTS) return
    await until("document.getAnimations().every(a => a.playState !== 'running')")
    const s = await send('Page.captureScreenshot', { format: 'png' })
    await mkdir(SHOTS, { recursive: true }); await writeFile(join(SHOTS, name), Buffer.from(s.result.data, 'base64'))
  }

  console.log("14 · gift links for an egg, as a collection's: made, recovered from the chain, one claimed by a friend, the rest reclaimed")
  const COIN14 = { tx_hash: sha('the coin for the gift links'), tx_pos: 0, value: 200000, height: 980000 }
  coins = [COIN14]
  const giftEgg = record('an egg to give by links', F.foenxyzScript(anEgg({})))
  const otherEgg14 = record('an egg of another family, with no links', F.foenxyzScript(anEgg({ traits: bred })))
  await ev(`localStorage.setItem('p2:tokens', ${JSON.stringify(JSON.stringify([giftEgg, otherEgg14]))}), 1`)
  await go(BASE); await walletShown()
  await ev("document.querySelector('.tab[data-tab=\"tokens\"]').click(), 1")
  const actionsOn = (txId) => ev(`[...(${cardOf(txId)}?.querySelectorAll('button[data-action]') ?? [])].map(b => b.dataset.action).join(' ')`)
  const press = async (txId, action) => {
    const was = await statusNow()
    await ev(`${cardOf(txId)}.querySelector('button[data-action="${action}"]').click(), 1`)
    const done = /^(✅|♻|No |Its link|\d+ unclaimed|The gift could not|Your gift links could not|It could not|Nothing|Cancelled)/
    await until(`(() => { const t = document.getElementById('status').textContent; return t !== ${JSON.stringify(was)} && ${done}.test(t) })()`, 30000)
    return statusNow()
  }
  ok(await until(`${cardOf(giftEgg.txId)}?.querySelector('button[data-action="reclaim"]') != null`, 15000) && await actionsOn(giftEgg.txId) === 'gift giftlinks reclaim partner note',
     "★ an egg this wallet holds: 🎁 Gift, 📥 Gift links and ♻ Reclaim gifts, as a collection's copy has them")
  if (SHOTS) { await until("document.getAnimations().every(a => a.playState !== 'running')"); await shot('gift-buttons-egg.png') }
  ok(await press(giftEgg.txId, 'giftlinks') === 'No gift links for this egg yet.', '📥 Gift links before any: none yet')
  const each14 = await B.foenxyzGiftSats({ txId: giftEgg.txId, outputIndex: 0, satoshis: 1, lockBytes: Buffer.from(giftEgg.lockHex, 'hex') })
  replies = [{ accept: true, text: '2' }, { accept: true }]
  const sent14 = broadcasts.length, asked14 = dialogs.length
  await press(giftEgg.txId, 'gift')
  ok(await until("document.querySelectorAll('.gift-modal-box .gift-link').length === 2", 30000) &&
     (dialogs[asked14]?.message ?? '').includes(`How many? Each link holds ${each14.toLocaleString()} sats: enough to claim a copy of this egg and hatch it`),
     `🎁 Gift: asked how many, each link to hold ${each14} sats as the builder works it out; two made, and shown`)
  await shotView('gift-links-egg.png')
  const links14 = await linksShown(), funded14 = lastSent(sent14)
  const vouchers14 = links14.map(l => Signer.fromWif(wifIn(l)))
  const at14 = (v) => funded14.outputs.findIndex(o => o.value === each14 && toHex(o.script) === toHex(v.lockingScript()))
  ok(funded14 != null && links14.every(l => l.startsWith(`${new URL(BASE).origin}/#fx=${giftEgg.txId}:0&g=`)) && vouchers14.every(v => at14(v) >= 0) &&
     toHex(funded14.outputs[funded14.outputs.length - 1].script) === walletLock,
     "★★ each link the egg's own link and a key of its own, all funded in one transaction from this wallet, the change back")
  await closeWindows()
  for (const v of vouchers14) {
    unspent.set(hashOf(v.lockingScript()), [{ tx_hash: funded14.txid(), tx_pos: at14(v), value: each14, height: 0 }])
    addrHistory.set(v.address(), [{ tx_hash: funded14.txid(), height: 980002 }])
  }
  ok(await press(otherEgg14.txId, 'giftlinks') === 'No gift links for this egg yet.', "★ another egg's 📥 Gift links: none of this egg's, each egg's links its own")
  const friend = Signer.fromPrivateKey(new Uint8Array(32).fill(28))
  const eggToken14 = { txId: giftEgg.txId, outputIndex: 0, satoshis: 1, lockBytes: Buffer.from(giftEgg.lockHex, 'hex') }
  const friendClaim = await B.buildFoenxyzSpendTx({ spend: 'replicate', token: eggToken14, key: vouchers14[0], newHolderPubKey: friend.publicKey(), changeAddress: friend.address(),
    funding: [{ utxo: { txId: funded14.txid(), outputIndex: at14(vouchers14[0]), satoshis: each14, script: '' } }] })
  unspent.delete(hashOf(vouchers14[0].lockingScript()))
  const recovered14 = await press(giftEgg.txId, 'giftlinks')
  ok(recovered14 === '1 unclaimed gift link (1 claimed).' && await until("document.querySelectorAll('.gift-modal-box .gift-link').length === 1") && (await linksShown())[0] === links14[1],
     `★★ one claimed by a friend: 📥 Gift links, reading the chain, shows the other, as it was made (${recovered14})`)
  await closeWindows()
  replies = [{ accept: true }]
  const before14 = broadcasts.length
  const reclaimed14 = await press(giftEgg.txId, 'reclaim')
  ok(/^♻ 1 link reclaimed/.test(reclaimed14), `★★ ♻ Reclaim gifts: ${reclaimed14}`)
  const swept14 = lastSent(before14)
  ok(swept14 != null && swept14.inputs.length === 1 && spentFrom(swept14, 0) === `${funded14.txid()}:${at14(vouchers14[1])}` && toHex(swept14.outputs[0].script) === walletLock,
     'the unclaimed link swept back to this wallet, and only it')
  if (canJudge && funded14 && swept14) {
    const v = judged([...funded14.inputs.map((x, k) => caseOf(funded14, k, walletLock, COIN14.value)),
      caseOf(friendClaim.tx, 0, giftEgg.lockHex, 1), caseOf(friendClaim.tx, 1, toHex(vouchers14[0].lockingScript()), each14),
      caseOf(swept14, 0, toHex(vouchers14[1].lockingScript()), each14)])
    ok(v.every(x => x.ok), `★★★ the links' funding, a friend's claim paid by a link alone, and the reclaim, judged whole: ${v.filter(x => x.ok).length} of ${v.length} inputs accepted`)
  }

  console.log("15 · a gift link opened in this wallet: an egg's and a bird's, claimed with 🎁 Claim, paid by the link alone")
  const giver = Signer.fromPrivateKey(new Uint8Array(32).fill(29))
  const theirEgg15 = F.foenxyzScript(egg({ fee: 500, reward: 200, laid: B979.time - 86400 }, giver.publicKey()))
  const eggTx15 = minted("the giver's egg", theirEgg15)
  const eggVoucher = Signer.fromPrivateKey(new Uint8Array(32).fill(30))
  const eggEach = await B.foenxyzGiftSats({ txId: eggTx15.txid(), outputIndex: 0, satoshis: 1, lockBytes: theirEgg15 })
  const fund15 = new Tx(2, [{ txid: wire("the giver's coin for its link"), vout: 0, script: new Uint8Array(0), sequence: 0xffffffff }], [{ value: eggEach, script: eggVoucher.lockingScript() }], 0)
  raw.set(fund15.txid(), fund15.hex())
  unspent.set(hashOf(eggVoucher.lockingScript()), [{ tx_hash: fund15.txid(), tx_pos: 0, value: eggEach, height: 980003 }])
  const eggLink15 = (n) => `${BASE}?gift=${n}#fx=${eggTx15.txid()}:0&g=${eggVoucher.toWif()}`
  const modalButtons = () => ev("[...document.querySelectorAll('#tokenModalBody .fx-token .actions button')].map(b => b.dataset.action ?? b.dataset.spend).join(' ')")
  const claimIt = async (since) => {
    replies = [{ accept: true }]
    await ev("document.querySelector('#tokenModalBody button[data-action=\"claim\"]').click(), 1")
    await until("document.querySelector('.seed-done') != null || /^(✅|The gift could not)/.test(document.getElementById('status').textContent)", 30000)
    if (await ev("document.querySelector('.seed-done') != null")) await ev("document.querySelector('.seed-done').click(), 1")
    await until("/^(✅|The gift could not)/.test(document.getElementById('status').textContent)", 30000)
    return { status: await statusNow(), tx: lastSent(since) }
  }
  let sent15 = broadcasts.length
  await go(eggLink15(1)); await walletShown()
  ok(await until(`document.querySelector('#tokenModalBody .fx-token')?.dataset.outpoint === '${eggTx15.txid()}:0'`, 20000) && await modalButtons() === 'claim' &&
     await statusNow() === '🎁 A gift: a copy of this egg is yours to claim, with no BSV of your own.',
     "★ an egg's gift link opened: its card with 🎁 Claim and nothing else, and the status says it is a gift")
  ok(await until("/tracing/.test(document.querySelector('#tokenModalBody .fx-walk')?.textContent ?? '') === false", 30000) && await modalButtons() === 'claim',
     'its walk run and the card drawn again: still 🎁 Claim')
  await shotView('gift-claim-egg.png')
  const e15 = await claimIt(sent15)
  const c15 = e15.tx && F.parseFoenxyzScript(e15.tx.outputs[1].script)
  ok(e15.status === '✅ Your egg is in your wallet.' && c15 != null && toHex(c15.holder) === toHex(walletKey) && e15.tx.inputs.length === 2 &&
     spentFrom(e15.tx, 0) === `${eggTx15.txid()}:0` && spentFrom(e15.tx, 1) === `${fund15.txid()}:0` &&
     toHex(e15.tx.outputs[e15.tx.outputs.length - 1].script) === walletLock && await isHeld(e15.tx.txid(), 1) &&
     await ev("document.getElementById('tokenModal').style.display") === 'none',
     `★★★ 🎁 Claim: a copy of the giver's egg, paid by the link's coin alone, the copy and the change this wallet's, kept in My NFTs (${e15.status})`)
  unspent.delete(hashOf(eggVoucher.lockingScript()))
  sent15 = broadcasts.length
  await go(eggLink15(2)); await walletShown()
  await until(`document.querySelector('#tokenModalBody button[data-action="claim"]') != null`, 20000)
  const again15 = await claimIt(sent15)
  ok(again15.status === 'The gift could not be claimed: This gift has already been claimed.' && again15.tx == null, `the same link again: ${again15.status}`)

  const theirBird15 = F.foenxyzScript(bird({ stage: 4 }, giver.publicKey()))
  const birdTx15 = minted("the giver's phoenix", theirBird15)
  const birdVoucher = Signer.fromPrivateKey(new Uint8Array(32).fill(31))
  const birdEach = await B.foenxyzGiftSats({ txId: birdTx15.txid(), outputIndex: 0, satoshis: 1, lockBytes: theirBird15 })
  const giverCoin = { utxo: { txId: sha("the giver's coin for the bird's link"), outputIndex: 0, satoshis: 100000, script: '' } }
  const gaveBird = await B.buildFoenxyzSpendTx({ spend: 'transfer', token: { txId: birdTx15.txid(), outputIndex: 0, satoshis: 1, lockBytes: theirBird15 }, key: giver,
    funding: [giverCoin], newHolderPubKey: birdVoucher.publicKey(), noticeSats: birdEach })
  raw.set(gaveBird.txId, gaveBird.tx.hex())
  unspent.set(hashOf(birdVoucher.lockingScript()), [{ tx_hash: gaveBird.txId, tx_pos: 1, value: birdEach, height: 980004 }])
  const birdLink15 = (n) => `${BASE}?gift=${n}#fx=${gaveBird.txId}:0&g=${birdVoucher.toWif()}`
  sent15 = broadcasts.length
  await go(birdLink15(3)); await walletShown()
  ok(await until(`document.querySelector('#tokenModalBody .fx-token')?.dataset.outpoint === '${gaveBird.txId}:0'`, 20000) && await modalButtons() === 'claim' &&
     await statusNow() === '🎁 A gift: this phoenix is yours to claim, with no BSV of your own.', "★ a bird's gift link opened: the bird at the link's key, with 🎁 Claim")
  const b15 = await claimIt(sent15)
  const bb15 = b15.tx && F.parseFoenxyzScript(b15.tx.outputs[0].script)
  ok(b15.status === '✅ Your phoenix is in your wallet.' && bb15 != null && toHex(bb15.holder) === toHex(walletKey) && spentFrom(b15.tx, 0) === `${gaveBird.txId}:0` &&
     spentFrom(b15.tx, 1) === `${gaveBird.txId}:1` && b15.tx.inputs.length === 2 && await isHeld(b15.tx.txid(), 0),
     `★★★ 🎁 Claim: the bird this wallet's, paid by the sats its notice brought, kept in My NFTs (${b15.status})`)
  spentBy.set(`${gaveBird.txId}:0`, b15.tx?.txid() ?? '')
  raw.set(b15.tx?.txid() ?? '', b15.tx?.hex() ?? '')
  await go(birdLink15(4)); await walletShown()
  ok(await until("document.getElementById('status').textContent === 'That gift has been claimed already, or taken back.'", 20000), "the bird's link again, the bird gone from the link's key: it says so")
  if (canJudge && e15.tx && b15.tx) {
    const v = judged([caseOf(e15.tx, 0, toHex(theirEgg15), 1), caseOf(e15.tx, 1, toHex(eggVoucher.lockingScript()), eggEach),
      caseOf(gaveBird.tx, 0, toHex(theirBird15), 1), caseOf(gaveBird.tx, 1, toHex(giver.lockingScript()), 100000),
      caseOf(b15.tx, 0, toHex(gaveBird.tx.outputs[0].script), 1), caseOf(b15.tx, 1, toHex(birdVoucher.lockingScript()), birdEach)])
    ok(v.every(x => x.ok), `★★★ both claims the page broadcast, and the bird's gift they claim, judged whole: ${v.filter(x => x.ok).length} of ${v.length} inputs accepted`)
  }

  console.log('16 · a bird given by a link from this wallet: its card kept, marked given; its link shown again; taken back')
  const COIN16 = { tx_hash: sha('the coin for the bird link'), tx_pos: 0, value: 200000, height: 980000 }
  coins = [COIN16]
  const myBird16 = record('a phoenix to give by a link', F.foenxyzScript(bird({ stage: 6 }, walletKey)))
  await ev(`localStorage.setItem('p2:tokens', ${JSON.stringify(JSON.stringify([myBird16]))}), 1`)
  await go(BASE); await walletShown()
  await ev("document.querySelector('.tab[data-tab=\"tokens\"]').click(), 1")
  ok(await until(`${cardOf(myBird16.txId)}?.querySelector('button[data-action="gift"]') != null`, 15000) && await actionsOn(myBird16.txId) === 'gift',
     'a phoenix this wallet holds: its card offers 🎁 Gift')
  const each16 = await B.foenxyzGiftSats({ txId: myBird16.txId, outputIndex: 0, satoshis: 1, lockBytes: Buffer.from(myBird16.lockHex, 'hex') })
  replies = [{ accept: true }]
  const sent16 = broadcasts.length, asked16 = dialogs.length
  const gaveSaid = await press(myBird16.txId, 'gift')
  ok(gaveSaid === '✅ Given by a link: whoever opens it first gets the bird.' && await until("document.querySelectorAll('.gift-modal-box .gift-link').length === 1", 30000) &&
     (dialogs[asked16]?.message ?? '').startsWith(`Give this phoenix by a link?\n\nIt moves to the link now, with ${each16.toLocaleString()} sats to claim it.`),
     `🎁 Gift: its confirm says it moves to the link with ${each16} sats to claim it; its one link shown (${gaveSaid}; asked: ${JSON.stringify(dialogs.slice(asked16).map(d => d.message.slice(0, 90)))})`)
  const link16 = (await linksShown())[0], gave16 = lastSent(sent16)
  const voucher16 = Signer.fromWif(wifIn(link16))
  ok(gave16 != null && toHex(F.parseFoenxyzScript(gave16.outputs[0].script).holder) === toHex(voucher16.publicKey()) && gave16.outputs[1].value === each16 &&
     toHex(gave16.outputs[1].script) === toHex(voucher16.lockingScript()) && link16 === `${new URL(BASE).origin}/#fx=${gave16.txid()}:0&g=${voucher16.toWif()}`,
     "★★ given by a link: the bird moved to the link's key, its notice carrying the claim's sats; the link the bird's own, with that key")
  await closeWindows()
  ok(await until(`${cardOf(gave16.txid())} != null`) && /🎁 Given by a link, not yet claimed/.test(await ev(`${cardOf(gave16.txid())}.textContent`)) &&
     await actionsOn(gave16.txid()) === 'giftlinks reclaim' && !(await ev(`${cardOf(myBird16.txId)} != null`)),
     '★ its card kept, marked given by a link and not yet claimed, offering 📥 Gift link and ♻ Reclaim gift')
  if (SHOTS) { await until("document.getAnimations().every(a => a.playState !== 'running')"); await shot('gift-bird-given.png') }
  unspent.set(hashOf(voucher16.lockingScript()), [{ tx_hash: gave16.txid(), tx_pos: 1, value: each16, height: 0 }])
  addrHistory.set(voucher16.address(), [{ tx_hash: gave16.txid(), height: 980005 }])
  ok(await press(gave16.txid(), 'giftlinks') === 'Its link, not yet claimed.' && await until("document.querySelectorAll('.gift-modal-box .gift-link').length === 1") &&
     (await linksShown())[0] === link16, '📥 Gift link: the same link, recovered from the chain')
  await closeWindows()
  replies = [{ accept: true }]
  const before16 = broadcasts.length
  const back16Said = await press(gave16.txid(), 'reclaim')
  const back16 = lastSent(before16)
  ok(/^♻ Taken back/.test(back16Said) && back16 != null && toHex(F.parseFoenxyzScript(back16.outputs[0].script).holder) === toHex(walletKey) && spentFrom(back16, 0) === `${gave16.txid()}:0` &&
     spentFrom(back16, 1) === `${gave16.txid()}:1` && await isHeld(back16.txid(), 0) && await isSent(`${gave16.txid()}:0`),
     `★★ ♻ Reclaim gift: the bird back in this wallet, paid by the link's own sats; the given card gone (${back16Said})`)
  if (canJudge && gave16 && back16) {
    const v = judged([caseOf(gave16, 0, myBird16.lockHex, 1), ...gave16.inputs.slice(1).map((x, k) => caseOf(gave16, 1 + k, walletLock, COIN16.value)),
      caseOf(back16, 0, toHex(gave16.outputs[0].script), 1), caseOf(back16, 1, toHex(voucher16.lockingScript()), each16)])
    ok(v.every(x => x.ok), `★★★ the bird given by a link and taken back, judged whole: ${v.filter(x => x.ok).length} of ${v.length} inputs accepted`)
  }

  console.log("17 · Threads: a room for each egg family held; an egg's line back through the bird that laid its family, to the genesis egg")
  const GEN = Signer.fromPrivateKey(new Uint8Array(32).fill(50)), LAYER = Signer.fromPrivateKey(new Uint8Array(32).fill(51))
  const FC = W.FOENXYZ_COLLECTION
  const p2pkhOf = (h160) => toHex(Uint8Array.from([0x76, 0xa9, 0x14, ...h160, 0x88, 0xac]))
  let nCoin17 = 0
  const spend17 = async (spend, token, key, o = {}) => {
    const r = await B.buildFoenxyzSpendTx({ spend, token, key, funding: [{ utxo: { txId: sha(`a coin for the messaging test, ${nCoin17++}`), outputIndex: 0, satoshis: 100000, script: '' } }], ...o })
    raw.set(r.txId, r.tx.hex())
    return r
  }
  const at17 = (r, v) => ({ txId: r.txId, outputIndex: v, satoshis: r.tx.outputs[v].value, lockBytes: r.tx.outputs[v].script })
  const m17 = minted('the genesis egg of the messaging test', F.foenxyzScript(egg({ owner: GEN.publicKey(), fee: 500, reward: 200, laid: B979.time - 86400 }, GEN.publicKey())))
  const r17 = await spend17('replicate', { txId: m17.txid(), outputIndex: 0, satoshis: 1, lockBytes: m17.outputs[0].script }, LAYER)
  let grown17 = await spend17('hatch', at17(r17, 1), LAYER, { header: HEADER, lockTime: B979.time + 2040 })
  for (let k = 1; k <= 21; k++) grown17 = await spend17('advance', at17(grown17, 0), LAYER, { lockTime: B979.time + 2040 + k * 75600 })
  const s17 = await spend17('burst', at17(grown17, 0), LAYER, { lockTime: B979.time + 2040 + 21 * 75600, newFee: 700, newReward: 300 })
  const q17 = await spend17('replicate', at17(s17, 0), LAYER, { newHolderPubKey: walletKey })
  const g17 = await spend17('replicate', at17(r17, 0), GEN, { newHolderPubKey: walletKey })
  const heldAt = (label, r, v) => ({ ...record(label, r.tx.outputs[v].script), txId: r.txId, outputIndex: v })
  const inBirdsFamily = heldAt("the wallet's egg in the bird's family", q17, 1), inGenesisFamily = heldAt("the wallet's egg in the genesis family", g17, 1)
  const COIN17 = { tx_hash: sha('the coin for the posts'), tx_pos: 0, value: 50000, height: 980000 }
  coins = [COIN17]
  await ev(`localStorage.setItem('p2:tokens', ${JSON.stringify(JSON.stringify([inBirdsFamily, inGenesisFamily]))}), 1`)
  await go(BASE); await walletShown()
  await ev("document.querySelector('.tab[data-tab=\"discussions\"]').click(), 1")
  const roomNames = () => ev("[...document.querySelectorAll('#discRooms .disc-room-name')].map(e => e.textContent)")
  ok(await until("document.querySelectorAll('#discRooms .disc-room').length === 2", 20000) &&
     (await roomNames()).map(n => n.replace(/laid by .*/, 'laid by')).sort().join(' | ') === 'foenxyz · generation 1, laid by | foenxyz · generation 2, laid by',
     `★ Threads: a room for each family the wallet's eggs are in, the bird's family's and the genesis family's (${(await roomNames()).join(' | ')})`)
  const enter = async (generation) => {
    await ev(`[...document.querySelectorAll('#discRooms .disc-room')].find(r => r.textContent.includes('generation ${generation},')).click(), 1`)
    await until("document.querySelector('#discThread .disc-feed') != null && !/Loading corridor/.test(document.querySelector('#discThread .disc-feed').textContent)", 20000)
    return ev("[...document.querySelectorAll('#discThread .disc-target option')].map(o => o.textContent)")
  }
  const targets17 = await enter(2)
  ok(targets17.length === 4 && targets17[0] === 'your line' && targets17.slice(1).every(t => t.startsWith('⬆ reply to ')) && !targets17.some(t => t.includes('📣')),
     `★★ its room: post to its line, or reply up it to each egg's first holder back to the genesis egg: the egg the bird's family came from, its first egg and the genesis egg; no 📣 everyone, the wallet not the family's owner (${targets17.join(' · ')})`)
  await shotView('threads-room.png')
  const sent17 = broadcasts.length
  await ev("(() => { const t = document.querySelector('#discThread'); t.querySelector('.disc-text').value = 'Mine hatched on a full moon'; t.querySelector('.disc-target').value = '0'; t.querySelector('.disc-send').click(); return 1 })()")
  await until("/^(✅ Posted|Post failed)/.test(document.querySelector('#discThread .disc-status')?.textContent ?? '')", 30000)
  const post17 = lastSent(sent17)
  const node17 = [[m17.txid(), 0], [r17.txId, 1], [s17.txId, 0], [q17.txId, 1]]
  const msg17 = post17 && TC.parseMessageScript(LockingScript.fromBinary(post17.outputs[0].script))
  const wantDowns = [p2pkhOf(DS.rootDownFeedHash160(s17.txId)), ...node17.slice(0, 3).map(([t, v]) => p2pkhOf(DS.downFeedHash160(FC, t, v)))]
  ok(post17 != null && msg17?.fields.ref === DS.nodeRef(FC, q17.txId, 1) && toHex(post17.outputs[1].script) === p2pkhOf(DS.nodeFeedHash160(FC, q17.txId, 1)) &&
     post17.outputs.slice(2, 6).map(o => toHex(o.script)).join() === wantDowns.join() && post17.outputs.slice(1, 6).every(o => o.value === 1) &&
     toHex(post17.outputs[post17.outputs.length - 1].script) === walletLock,
     "★★★ posted to its line: the post on its own egg's feed, and a 1-sat trail up the line for those above to find it: the family's owner, the burst egg, the egg the bird hatched from, the genesis egg")
  if (post17) for (let k = 1; k < 6; k++) unspent.set(hashOf(post17.outputs[k].script), [{ tx_hash: post17.txid(), tx_pos: k, value: 1, height: 0 }])
  await ev("document.querySelector('#discThread .disc-reload').click(), 1")
  ok(await until("/Mine hatched on a full moon/.test(document.querySelector('#discThread .disc-feed').textContent) && document.querySelector('#discThread .disc-badge.self') != null", 20000),
     'read back in its room, marked your line')
  await ev("document.querySelector('#discThread .disc-back').click(), 1")
  const targetsG = await enter(1)
  ok(targetsG.length === 2 && targetsG[0] === 'your line' && /No posts yet/.test(await ev("document.querySelector('#discThread .disc-feed').textContent")),
     "★ the genesis family's room: its own short line, and the post not in it: the wallet's egg there is a cousin of the posting egg's line, not on it")
  if (canJudge && post17) {
    const v = judged([caseOf(post17, 0, walletLock, COIN17.value)])
    ok(v.every(x => x.ok), `★★ the post the page broadcast, judged whole: ${v.filter(x => x.ok).length} of ${v.length} inputs accepted`)
  }

  console.log("18 · the family's owner: 📤 laid by you, 📣 Broadcast and 👥 Buyers on its eggs, its sales in the Sales tab, 📣 everyone in its room")
  const BUYER18 = Signer.fromPrivateKey(new Uint8Array(32).fill(52))
  const own18 = minted("the wallet's own egg", F.foenxyzScript(egg({ owner: walletKey, fee: 400, reward: 100, laid: B979.time - 86400 }, walletKey)))
  const sold18 = await spend17('replicate', { txId: own18.txid(), outputIndex: 0, satoshis: 1, lockBytes: own18.outputs[0].script }, BUYER18)
  const kept18 = heldAt("the wallet's own egg, kept", sold18, 0)
  const COIN18 = { tx_hash: sha('the coin for the announcements'), tx_pos: 0, value: 50000, height: 980000 }
  coins = [COIN18]
  history = [{ tx_hash: sold18.txId, height: 980010 }]
  addrHistory.set(walletAddress, history)
  await ev(`localStorage.setItem('p2:tokens', ${JSON.stringify(JSON.stringify([kept18, inBirdsFamily]))}), 1`)
  await go(BASE); await walletShown()
  await ev("document.querySelector('.tab[data-tab=\"tokens\"]').click(), 1")
  const rowOf = (txId, i = 0) => ev(`${cardOf(txId, i)}?.querySelector('.token-publisher')?.textContent.trim() ?? ''`)
  ok(await until(`${cardOf(kept18.txId)}?.querySelector('button[data-action="buyers"]') != null`, 15000) &&
     await actionsOn(kept18.txId) === 'gift giftlinks reclaim partner note broadcast buyers' && await rowOf(kept18.txId) === '📤 laid by you',
     `★ an egg the wallet laid: 📤 laid by you, and 📣 Broadcast and 👥 Buyers after its other buttons, as a publisher's copy has them (${await actionsOn(kept18.txId)})`)
  const actionsAt = (txId, i) => ev(`[...(${cardOf(txId, i)}?.querySelectorAll('button[data-action]') ?? [])].map(b => b.dataset.action).join(' ')`)
  ok(/^laid by .+✉ Message$/.test(await rowOf(inBirdsFamily.txId, 1)) && await actionsAt(inBirdsFamily.txId, 1) === 'gift giftlinks reclaim partner note',
     `an egg another laid: laid by its owner, with ✉ Message, and no owner's buttons (${await rowOf(inBirdsFamily.txId, 1)})`)
  await ev(`${cardOf(kept18.txId)}.querySelector('button[data-action="buyers"]').click(), 1`)
  ok(await until("/^1 buyer/.test(document.querySelector('.buyers-status')?.textContent ?? '')", 30000) && await ev("document.querySelectorAll('.buyers-list .buyer-row').length") === 1 &&
     await ev("document.querySelector('.gift-modal-box .modal-head span').textContent") === '👥 Buyers of foenxyz · generation 1, laid by you',
     "★★ 👥 Buyers: the one who replicated the wallet's egg, found in the wallet's own history, with ✉ Message")
  await shotView('owner-buyers.png')
  await closeWindows()
  await ev("document.querySelector('.tab[data-tab=\"sales\"]').click(), 1")
  ok(await until("[...document.querySelectorAll('#salesBody .sales-group-name')].some(e => e.textContent === 'foenxyz · generation 1, laid by you')", 30000) &&
     /1 sale · 1 buyer · 500 sat/.test(await ev("document.querySelector('#salesBody .sales-group-meta').textContent")) &&
     await ev("document.querySelector('#salesBody .buyers-list button')?.textContent") === '✉ Message all 1',
     "★★ the Sales tab: the egg's sale under its family, the owner's fee and the holder's reward both the wallet's, with ✉ Message all")
  if (SHOTS) { await ev("document.querySelector('#salesBody .sales-group-head').click(), 1"); await shotView('owner-sales.png') }
  await ev("document.querySelector('.tab[data-tab=\"tokens\"]').click(), 1")
  replies = [{ accept: true, text: 'Hatch day is Friday' }]
  const sent18 = broadcasts.length
  await ev(`${cardOf(kept18.txId)}.querySelector('button[data-action="broadcast"]').click(), 1`)
  await until("/^(📣 Announcement published|Broadcast failed|Its line)/.test(document.getElementById('status').textContent)", 30000)
  const said18 = await statusNow(), cast18 = lastSent(sent18)
  const castMsg = cast18 && TC.parseMessageScript(LockingScript.fromBinary(cast18.outputs[0].script))
  ok(/^📣 Announcement published/.test(said18) && castMsg?.fields.ref === own18.txid() && castMsg.recipientPubKeyHex.toLowerCase() === toHex(walletKey) &&
     await until(`/📣 Hatch day is Friday/.test(${cardOf(kept18.txId)}?.textContent ?? '')`, 10000),
     `★★ 📣 Broadcast: one announcement keyed by the family, its first egg's birth; on the egg's card at once (${said18})`)
  if (SHOTS) { await until("document.getAnimations().every(a => a.playState !== 'running')"); await shot('owner-cards.png') }
  history = [...history, { tx_hash: cast18?.txid() ?? '', height: 980011 }]
  addrHistory.set(walletAddress, history)
  await ev("document.querySelector('.tab[data-tab=\"updates\"]').click(), 1")
  await ev("document.getElementById('btnCheckUpdates').click(), 1")
  ok(await until("/foenxyz · generation 1, laid by you/.test(document.getElementById('updatesFeed').textContent) && /Hatch day is Friday/.test(document.getElementById('updatesFeed').textContent)", 30000),
     "Updates: the family's announcement, under its family's name")
  await ev("document.querySelector('.tab[data-tab=\"discussions\"]').click(), 1")
  await until("document.querySelectorAll('#discRooms .disc-room').length === 2", 20000)
  const targetsOwn = await enter(1)
  ok(targetsOwn.join(' · ') === 'your line · 📣 everyone (family)', `★ the owner's room: 📣 everyone (family), the family's owner alone offered it (${targetsOwn.join(' · ')})`)
  const sentAll = broadcasts.length
  await ev("(() => { const t = document.querySelector('#discThread'); t.querySelector('.disc-text').value = 'Welcome, everyone'; t.querySelector('.disc-target').value = '1'; t.querySelector('.disc-send').click(); return 1 })()")
  await until("/^(✅ Posted|Post failed)/.test(document.querySelector('#discThread .disc-status')?.textContent ?? '')", 30000)
  const toAll = lastSent(sentAll)
  ok(toAll != null && TC.parseMessageScript(LockingScript.fromBinary(toAll.outputs[0].script))?.fields.ref === own18.txid() &&
     toHex(toAll.outputs[1].script) === p2pkhOf(DS.rootFeedHash160(own18.txid())) && toAll.outputs.length === 3,
     "★★ 📣 everyone: the post on the family's own feed, which every egg and bird of the family reads, and no trail")
  if (toAll) unspent.set(hashOf(toAll.outputs[1].script), [{ tx_hash: toAll.txid(), tx_pos: 1, value: 1, height: 0 }])
  await ev("document.querySelector('#discThread .disc-reload').click(), 1")
  ok(await until("/Welcome, everyone/.test(document.querySelector('#discThread .disc-feed').textContent)", 20000) &&
     await ev("[...document.querySelectorAll('#discThread .disc-post .disc-badge')].map(b => b.textContent).join(' ')") === '👑 owner 📣 everyone',
     "read back in the family's room: marked 📣 everyone, its author 👑 the family's owner")
  await shotView('owner-room.png')
  if (canJudge && cast18 && toAll) {
    const v = judged([caseOf(cast18, 0, walletLock, COIN18.value), caseOf(toAll, 0, walletLock, cast18.outputs[cast18.outputs.length - 1].value)])
    ok(v.every(x => x.ok), `★★ the announcement and the post to everyone, judged whole: ${v.filter(x => x.ok).length} of ${v.length} inputs accepted`)
  }
} catch (e) {
  fail++; console.log('  ✗ ' + e.message)
}
console.log(`\n${fail === 0 ? '✅' : '⚠'}  ${pass} passed · ${fail} failed   [foenxyz in My NFTs · in a browser${SHOTS ? `; pictures in ${SHOTS}` : ''}]`)
await done(fail === 0 ? 0 : 1)
