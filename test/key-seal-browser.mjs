// © 2026 sun-dive — Business Source License 1.1 (see LICENSE).
/**
 * The sealed key, in a real browser: every path that loads, moves, replaces or removes it (src/keystore.js and
 * the wallet section of src/app.js), run against the page as it is served.
 *
 * It serves this folder on a free local port, starts headless Chromium with a fresh profile and every outside host
 * unresolvable (nothing reaches a chain API), and removes both when done. The keys are throwaway ones the page
 * makes itself.
 *
 *   node test/key-seal-browser.mjs        (CHROMIUM=/path/to/chromium to choose the browser)
 */
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join, extname, normalize } from 'node:path'
import { tmpdir } from 'node:os'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const sleep = ms => new Promise(r => setTimeout(r, ms))
let pass = 0, fail = 0
const ok = (c, what) => { if (c) pass++; else { fail++; console.log('  ✗ ' + what) } }

// ── the page, served from this folder ──
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }
// The wallet page carries its script policy in index.html, so every check here runs under it.
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '')
  const file = path.endsWith('/') ? path + 'index.html' : path
  try {
    const body = await readFile(join(ROOT, file)), head = { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }
    res.writeHead(200, head); res.end(body)
  }
  catch { res.writeHead(404); res.end() }
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const URL_ = `http://127.0.0.1:${server.address().port}/`

// ── a fresh headless browser ──
const profile = await mkdtemp(join(tmpdir(), 'key-seal-'))
const browser = spawn(process.env.CHROMIUM ?? 'chromium', ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run',
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', 'about:blank'], { stdio: 'ignore' })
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
ws.onmessage = m => { const d = JSON.parse(m.data)
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id) }
  if (d.method) for (const w of [...waiters]) if (w.method === d.method) { waiters.splice(waiters.indexOf(w), 1); w.res(d) } }
const send = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })) })
const ev = async e => {
  const r = await Promise.race([send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }),
    sleep(20000).then(() => { throw new Error('page call hung: ' + e.slice(0, 80)) })])
  if (r.result?.exceptionDetails) throw new Error('page: ' + (r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text))
  return r.result?.result?.value
}
const event = method => new Promise(res => waiters.push({ method, res }))
await send('Page.enable'); await send('Runtime.enable')

/** Load (or reload) the page; wait until it shows a wallet ('wallet'), the "will not open" dialog ('modal'), or the
 *  passphrase dialog of a locked wallet ('locked'). A new wallet's dialog is answered (its words written down, three
 *  typed back, the passphrase `answer`, none by default) and the wallet waited for; with `answer` null it is left open
 *  and reported ('new'). */
async function load(answer = '', url = URL_) {
  const loaded = event('Page.loadEventFired'); await send('Page.navigate', { url }); await loaded
  for (let i = 0; i < 100; i++) { await sleep(100)
    const s = await ev("(document.querySelector('.modal .unr-secret') ? 'modal' : document.querySelector('.modal .lk-pass') ? 'locked' : document.querySelector('.modal .nw-written') ? 'new' : '') + '|' + (document.getElementById('address')?.textContent ?? '')")
    const [dialog, shown] = s.split('|')
    if (dialog === 'new' && answer != null) { await completeNew(answer); continue }
    if (dialog !== '') return dialog
    if (shown !== '') return 'wallet' }
  return 'timeout'
}
/** The words a new wallet's dialog shows, read off it as from paper. */
const newWordsShown = () => ev("[...document.querySelectorAll('.modal .nw-step1 .seed-word')].map(w => w.dataset.word).join(' ')")
/** The numbers of the words it asks back. */
const wordsAsked = () => ev("[...document.querySelectorAll('.modal .nw-check input')].map(i => Number(i.dataset.n))")
/** Type words back: those asked, from `words` (12, space-separated). */
const typeBack = (words) => ev(`(() => { const w = ${JSON.stringify(words)}.split(' '); for (const i of document.querySelectorAll('.modal .nw-check input')) i.value = w[Number(i.dataset.n) - 1]; return 1 })()`)
/** A new wallet's passphrase: both fields filled, as typed. */
const fillNew = (a, b) => ev(`document.querySelector('.modal .nw-pass1').value = ${JSON.stringify(a)}, document.querySelector('.modal .nw-pass2').value = ${JSON.stringify(b)}, 1`)
/** A new wallet's dialog, answered right through: written down, three typed back, the passphrase twice. Its 12 words. */
async function completeNew(pass = '') {
  const words = await newWordsShown()
  await click('.modal .nw-written'); await typeBack(words); await click('.modal .nw-checkgo')
  await fillNew(pass, pass); await click('.modal .nw-make')
  return words
}
/** Answer the dialog a button opened (New wallet, leaving watch-only, "Start a new wallet instead"): its 12 words. */
async function answerNew(pass = '') {
  if (!await until(() => ev("!!document.querySelector('.modal .nw-written')"))) throw new Error('no dialog for the new wallet')
  return completeNew(pass)
}
/** The key store, read and written directly, as another script on the site could. */
const IDB = `((op, argIn) => Promise.resolve(argIn).then(arg => new Promise((res, rej) => { const r = indexedDB.open('pharlap2-keys', 1)
  r.onupgradeneeded = () => r.result.createObjectStore('keys')
  r.onsuccess = () => { const db = r.result, ro = op === 'get' || op === 'count', tx = db.transaction('keys', ro ? 'readonly' : 'readwrite'), s = tx.objectStore('keys')
    const q = op === 'get' ? s.get('wallet') : op === 'count' ? s.count('wallet') : op === 'put' ? s.put(arg, 'wallet') : s.delete('wallet')
    if (ro) q.onsuccess = () => { db.close(); const v = q.result; res(op === 'count' ? v : v == null ? null :
      { key: v.key instanceof CryptoKey, extractable: v.key?.extractable, alg: v.key?.algorithm?.name, ct: v.ct ? [...v.ct].map(b => b.toString(16).padStart(2, '0')).join('') : null }) }
    else tx.oncomplete = () => { db.close(); res(true) } }
  r.onerror = () => rej(r.error) })))`
const idb = (op, argExpr = 'undefined') => ev(`${IDB}('${op}', ${argExpr})`)
const address = () => ev("document.getElementById('address').textContent")
/** A sealed record opened by name, as the page's own code could: { wif, words }, or null. */
const openRecord = id => ev(`new Promise(res => { const r = indexedDB.open('pharlap2-keys', 1); r.onupgradeneeded = () => r.transaction.abort(); r.onerror = () => res(null)
  r.onsuccess = () => { const db = r.result, q = db.transaction('keys').objectStore('keys').get(${JSON.stringify(id)}); q.onsuccess = async () => { db.close(); const v = q.result
    if (v == null) return res(null); try { res(JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: v.iv }, v.key, v.ct)))) } catch { res('will not open') } } } })`)
/** Every Phar Lap 1 item (`p:`), less the picture caches both wallets share. */
const p1Items = () => ev("JSON.stringify(Object.keys(localStorage).filter(k => k.startsWith('p:') && !/^p:(mime|thumb)/.test(k)).sort().map(k => [k, localStorage.getItem(k)]))")
const resetAll = () => ev("new Promise(r => { localStorage.clear(); const q = indexedDB.deleteDatabase('pharlap2-keys'); q.onsuccess = q.onerror = q.onblocked = () => r(1) })")
const setItems = obj => ev(`(() => { const o = ${JSON.stringify(obj)}; for (const k in o) localStorage.setItem(k, o[k]); return 1 })()`)
const item = k => ev(`localStorage.getItem(${JSON.stringify(k)})`)
/** No Phar Lap 1 item written by this page since it loaded. */
const p1Untouched = async () => (await ev('JSON.stringify(window.__p1Writes ?? null)')) === '[]'
const plain = () => ev("JSON.stringify([localStorage.getItem('p2:wallet:wif'), localStorage.getItem('p2:wallet:mnemonic')])").then(JSON.parse)
const click = sel => ev(`document.querySelector('${sel}').click(), 1`)
const fieldVal = sel => ev(`document.querySelector('${sel}').value`)
async function revealWords() { await click('#btnSeedShow'); const w = await fieldVal('#seedPhrase'); await click('#btnSeedShow'); return w }
async function showWif() { await click('#btnWifShow'); const w = await fieldVal('#wif'); await click('#btnWifShow'); return w }
async function until(fn, ms = 8000) { const t = Date.now(); for (;;) { if (await fn()) return true; if (Date.now() - t > ms) return false; await sleep(100) } }
const anyStorageHolds = s => ev(`(() => { for (let i = 0; i < localStorage.length; i++) { if ((localStorage.getItem(localStorage.key(i)) ?? '').includes(${JSON.stringify(s)})) return localStorage.key(i) } return null })()`)

try {
  console.log('1 · first run: a new wallet, sealed')
  ok(await load() === 'wallet', 'the page shows a wallet')
  const A0 = await address()
  const rec = await idb('get')
  ok(rec != null && rec.key && rec.extractable === false && rec.alg === 'AES-GCM', `one sealed record under a non-extractable AES key: ${JSON.stringify(rec && { ...rec, ct: undefined })}`)
  ok(JSON.stringify(await plain()) === '[null,null]', 'no plain copies in localStorage')
  ok(await fieldVal('#wif') === '' && await fieldVal('#seedPhrase') === '', 'the WIF and the words are not in the page')
  ok((await ev("document.getElementById('keySealNote').textContent")).startsWith('🔒'), 'the note says sealed')
  const W0 = await revealWords(), WIF0 = await showWif()
  ok(W0.split(' ').length === 12, 'Reveal shows 12 words')
  ok(/^[KL][1-9A-HJ-NP-Za-km-z]{51}$/.test(WIF0), 'Show shows the WIF')
  ok(await fieldVal('#wif') === '' && await fieldVal('#seedPhrase') === '', 'Hide takes them out of the page again')
  ok(await anyStorageHolds(WIF0) == null && await anyStorageHolds(W0) == null, 'no localStorage item holds the WIF or the words')
  ok(!rec.ct.includes(Buffer.from(WIF0).toString('hex')), 'the record does not hold the WIF in the clear')

  console.log('2 · reload: the same wallet, from the seal')
  ok(await load() === 'wallet' && await address() === A0, 'same address after a reload')

  console.log('3 · a browser from before the seal: plain copies are moved in')
  await ev("new Promise(r => { const q = indexedDB.deleteDatabase('pharlap2-keys'); q.onsuccess = q.onerror = q.onblocked = () => r(1) })")
  await ev(`localStorage.setItem('p2:wallet:wif', ${JSON.stringify(WIF0)}); localStorage.setItem('p2:wallet:mnemonic', ${JSON.stringify(W0)}); 1`)
  ok(await load() === 'wallet' && await address() === A0, 'same address from the plain copy')
  ok(await idb('count') === 1, 'now sealed')
  ok(JSON.stringify(await plain()) === '[null,null]', 'plain copies deleted once sealed')
  ok(await revealWords() === W0, 'the words moved too')

  console.log('4 · New wallet replaces it; a plain copy of a DIFFERENT key is left alone')
  await ev('window.confirm = () => true, 1'); await click('#btnNewWallet'); const W4 = await answerNew()
  ok(await until(async () => (await address()) !== A0), 'a new address')
  const A1 = await address()
  ok(W4.split(' ').length === 12 && await revealWords() === W4, 'its 12 words were shown to write down before it was made')
  await ev("document.querySelector('.modal .seed-done')?.click(), 1")
  const WIF1 = await showWif()
  await ev(`localStorage.setItem('p2:wallet:wif', ${JSON.stringify(WIF0)}); 1`)
  ok(await load() === 'wallet' && await address() === A1, 'the sealed wallet loads')
  ok((await plain())[0] === WIF0, 'the plain copy of the other key is still there')
  await ev("localStorage.removeItem('p2:wallet:wif'), 1")

  console.log('5 · a record the browser will not open (Safari: reads back null): never written over')
  await idb('put', 'null')
  ok(await load() === 'modal', 'the "will not open" dialog')
  ok(await idb('count') === 1 && await idb('get') === null, 'the record is untouched')
  ok(JSON.stringify(await plain()) === '[null,null]', 'no new wallet kept in localStorage')
  await click('.modal .unr-new')
  ok(await ev("document.querySelector('.modal .unr-new').textContent") === 'Yes, replace the saved wallet' && await ev("!!document.querySelector('.modal .unr-secret')"), 'Start a new wallet asks again first')
  ok(await idb('get') === null, 'still untouched')
  await ev("document.querySelector('.modal .unr-secret').value = 'not a key', 1"); await click('.modal .unr-restore')
  ok(await ev("!document.querySelector('.modal .unr-err').hidden"), 'a wrong entry is refused')
  ok(await idb('get') === null, 'still untouched')
  await ev(`document.querySelector('.modal .unr-secret').value = ${JSON.stringify(W0)}, 1`); await click('.modal .unr-restore')
  ok(await until(async () => (await ev("!document.querySelector('.modal .unr-secret')")) && (await address()) === A0), 'restored from the words')
  ok(await until(async () => (await idb('get'))?.key === true), 'and kept sealed')
  ok(await load() === 'wallet' && await address() === A0, 'the restored wallet loads after a reload')

  console.log('6 · a record that will not decrypt: never written over; restore by WIF')
  await idb('put', "(async () => { const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); return { v: 1, key, iv: new Uint8Array(12), ct: crypto.getRandomValues(new Uint8Array(64)) } })()")
  const badCt = (await idb('get')).ct
  ok(await load() === 'modal', 'the "will not open" dialog')
  ok((await idb('get')).ct === badCt, 'the record is untouched')
  await ev(`document.querySelector('.modal .unr-secret').value = ${JSON.stringify(WIF1)}, 1`); await click('.modal .unr-restore')
  ok(await until(async () => (await address()) === A1), 'restored from the WIF')
  ok(await until(async () => (await idb('get'))?.ct !== badCt), 'and kept sealed')
  ok(await load() === 'wallet' && await address() === A1, 'loads after a reload')
  ok(await revealWords() === '', 'a WIF wallet has no words')

  console.log('7 · the store fails once while loading: never a new wallet, and nothing sealed is written over')
  const sealedCt = (await idb('get')).ct
  const { result: { identifier } } = await send('Page.addScriptToEvaluateOnNewDocument', { source:
    "{ const o = IDBFactory.prototype.open; let n = 0; IDBFactory.prototype.open = function (...a) { if (a[0] === 'pharlap2-keys' && n++ === 0) throw new Error('test: one failed open'); return o.apply(this, a) } }" })
  ok(await load() === 'modal', 'the "will not open" dialog, not a new wallet')
  ok(await ev("!!document.querySelector('.modal .unr-reload')"), 'it offers Reload')
  ok(JSON.stringify(await plain()) === '[null,null]', 'no new wallet kept')
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier })
  const reloaded = event('Page.loadEventFired'); await click('.modal .unr-reload'); await reloaded
  ok(await until(async () => (await ev("document.getElementById('address')?.textContent ?? ''")) === A1), 'Reload opens the sealed wallet, unharmed')
  ok((await idb('get')).ct === sealedCt, 'the sealed record was never written')

  console.log('7b · the same in a browser sealed before the flag existed: the sealed record is still never written')
  await ev("localStorage.removeItem('p2:wallet:sealed'), 1")
  const { result: { identifier: id7b } } = await send('Page.addScriptToEvaluateOnNewDocument', { source:
    "{ const o = IDBFactory.prototype.open; let n = 0; IDBFactory.prototype.open = function (...a) { if (a[0] === 'pharlap2-keys' && n++ === 0) throw new Error('test: one failed open'); return o.apply(this, a) } }" })
  ok(await load() === 'wallet', 'a wallet opens for this load')
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: id7b })
  ok(await load() === 'wallet' && await address() === A1, 'next load: the sealed wallet')
  ok((await idb('get')).ct === sealedCt, 'the sealed record was never written')
  ok(await item('p2:wallet:sealed') === '1', 'and the flag is set again')
  await ev("localStorage.removeItem('p2:wallet:wif'); localStorage.removeItem('p2:wallet:mnemonic'), 1")

  console.log('8 · watch-only removes the key; leaving it makes a new sealed one')
  const pub = await ev("document.getElementById('pubkey').textContent")
  await ev(`document.getElementById('watchPubKey').value = ${JSON.stringify(pub)}, 1`); await click('#btnWatchLoad')
  ok(await until(async () => (await idb('count')) === 0), 'the sealed key is removed')
  ok(JSON.stringify(await plain()) === '[null,null]', 'no plain copies')
  ok(await load() === 'wallet' && await ev("document.body.classList.contains('watch-only')") && await address() === A1, 'reload: watch-only, same address')
  await ev('window.confirm = () => true, 1'); await click('#btnWatchExit'); await answerNew()
  ok(await until(async () => (await idb('count')) === 1 && (await address()) !== A1), 'leaving watch-only makes a new sealed wallet')
  await ev("document.querySelector('.modal .seed-done')?.click(), 1")

  console.log('9 · Restore from WIF: kept sealed, and the field is cleared')
  await ev(`document.getElementById('restoreWif').value = ${JSON.stringify(WIF0)}, 1`); await click('#btnRestore')
  ok(await until(async () => (await address()) === A0), 'restored')
  ok(await fieldVal('#restoreWif') === '', 'the WIF is not left in the field')
  ok(await load() === 'wallet' && await address() === A0, 'loads after a reload')

  console.log('10 · a browser with only a Phar Lap 1 wallet: imported, and Phar Lap 1 left as it was')
  // From here on, every page records each write to a Phar Lap 1 item, even one that writes the same value.
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "{ const s = Storage.prototype.setItem, r = Storage.prototype.removeItem; window.__p1Writes = []; const p1 = k => /^p:/.test(k) && !/^p:(mime|thumb)/.test(k); Storage.prototype.setItem = function (k, v) { if (p1(String(k))) window.__p1Writes.push(String(k)); return s.call(this, k, v) }; Storage.prototype.removeItem = function (k) { if (p1(String(k))) window.__p1Writes.push('-' + k); return r.call(this, k) } }" })
  await resetAll()
  const fakeToken = JSON.stringify([{ txId: 'ab'.repeat(32), outputIndex: 1, collectionId: 'cd'.repeat(32), status: 'active', addedAt: 1, heightHint: 900000, stateData: '' }])
  await setItems({ 'p:wallet:wif': WIF1, 'p:tokens': fakeToken, 'p:contacts': '{"02aa":"alice"}', 'p:myalias': 'tester', 'p:aliases': '{"02bb":"bob"}', 'p:nftview': 'grid', 'p:wallet:backedUp': '1' })
  const p1Before = await p1Items()
  ok(await load() === 'wallet' && await address() === A1, 'Phar Lap 1\'s wallet opens')
  ok((await openRecord('wallet'))?.wif === WIF1, 'its key is sealed as Phar Lap 2\'s')
  ok(await item('p2:tokens') === fakeToken, 'its token list is copied')
  ok(await item('p2:contacts') === '{"02aa":"alice"}' && await item('p2:myalias') === 'tester' && await item('p2:nftview') === 'grid', 'its contacts, name and settings are copied')
  ok(await item('p2:wallet:importedFrom1') === A1, 'recorded as imported')
  ok(await p1Items() === p1Before, 'every Phar Lap 1 item is unchanged'); ok(await p1Untouched(), 'and none was written')
  ok(await load() === 'wallet' && await address() === A1, 'a reload opens it again')

  console.log('11 · a wallet chosen in Phar Lap 2 afterwards is never replaced by the import again')
  await ev('window.confirm = () => true, 1'); await click('#btnNewWallet'); await answerNew()
  ok(await until(async () => (await address()) !== A1), 'a new wallet')
  const A2 = await address()
  await ev("document.querySelector('.modal .seed-done')?.click(), 1")
  const WIF2 = await showWif()
  ok(await load() === 'wallet' && await address() === A2, 'it stays after a reload')
  ok(await p1Items() === p1Before, 'every Phar Lap 1 item is unchanged'); ok(await p1Untouched(), 'and none was written')

  console.log('12 · a different Phar Lap 1 wallet, not yet imported: it opens; the Phar Lap 2 wallet is kept aside')
  await setItems({ 'p:wallet:wif': WIF0 })
  const p1Before12 = await p1Items()
  ok(await load() === 'wallet' && await address() === A0, 'Phar Lap 1\'s wallet opens')
  ok((await openRecord('aside:' + A2))?.wif === WIF2, 'the Phar Lap 2 wallet is kept aside, sealed')
  ok(await item('p2:tokens') === fakeToken, 'the token list is Phar Lap 1\'s')
  ok(await p1Items() === p1Before12, 'every Phar Lap 1 item is unchanged'); ok(await p1Untouched(), 'and none was written')

  console.log('13 · the same key in both: nothing changes; a failing store offers the original wallet')
  ok(await load() === 'wallet' && await address() === A0, 'opens as it was')
  const { result: { identifier: id13 } } = await send('Page.addScriptToEvaluateOnNewDocument', { source:
    "{ const o = IDBFactory.prototype.open; let n = 0; IDBFactory.prototype.open = function (...a) { if (a[0] === 'pharlap2-keys' && n++ === 0) throw new Error('test: one failed open'); return o.apply(this, a) } }" })
  ok(await load() === 'modal', 'the "will not open" dialog')
  ok(await ev("!!document.querySelector('.modal .unr-p1')"), 'it offers the original wallet')
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: id13 })
  await click('.modal .unr-p1')
  ok(await until(async () => (await ev("!document.querySelector('.modal .unr-secret')")) && (await address()) === A0), 'the original wallet opens')
  ok(await p1Untouched(), 'opening it wrote no Phar Lap 1 item')
  ok(await load() === 'wallet' && await address() === A0, 'and after a reload')
  ok(await p1Items() === p1Before12, 'every Phar Lap 1 item is unchanged'); ok(await p1Untouched(), 'and none was written')

  console.log('14 · a Phar Lap 1 watch-only wallet and nothing here: imported as watch-only')
  const pubA0 = await ev("document.getElementById('pubkey').textContent")
  await resetAll(); await setItems({ 'p:wallet:watch': pubA0 })
  const p1Before14 = await p1Items()
  ok(await load() === 'wallet' && await ev("document.body.classList.contains('watch-only')") && await address() === A0, 'watch-only, same address')
  ok(await idb('count') === 0 && JSON.stringify(await plain()) === '[null,null]', 'no key on this box')
  ok(await p1Items() === p1Before14, 'every Phar Lap 1 item is unchanged'); ok(await p1Untouched(), 'and none was written')

  console.log('15 · a Phar Lap 1 key that does not parse: left alone, never imported')
  await resetAll(); await setItems({ 'p:wallet:wif': 'not a key' })
  ok(await load() === 'wallet' && (await item('p2:wallet:importedFrom1')) == null, 'a wallet opens; nothing imported')
  ok(await item('p:wallet:wif') === 'not a key', 'the Phar Lap 1 item is unchanged')
  ok(await p1Untouched(), 'and was not written')

  console.log('16 · Restore from seed phrase with a passphrase: PrepSV\'s wallet for those words, kept locked')
  // BIP39's own test words. Each address and key is PrepSV's for them (prepsv.html fromWords, run in Node).
  const TW = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
  const PP = { address: '12yH5TC7wt7vKrRmhfYNegvV5cKXxPMj6p', wif: 'L3JRyFgqxiDQtMXuJfeBFnydVGwmWnuvixaz4Xd7PUH5dpJhcxCF' }
  const NOPP = { address: '1K6LZdwpKT5XkEZo2T2kW197aMXYbYMc4f', wif: 'KxU83MzcLXP1WJtoFJXMDMcN3z5ykAa9xLdFTDY5XpV4e6Zit9BA' }
  await resetAll(); ok(await load() === 'wallet', 'a fresh wallet')
  await ev(`document.getElementById('restoreSeed').value = ${JSON.stringify(TW)}, document.getElementById('restorePass').value = ${JSON.stringify('Café crème')}, 1`)
  await click('#btnRestorePassShow')
  ok(await ev("document.getElementById('restorePass').type") === 'text', 'Show shows the passphrase as typed')
  await click('#btnRestoreSeed')
  ok(await until(async () => (await address()) === PP.address), `the words and the passphrase open PrepSV's wallet for them, ${PP.address}`)
  ok(await fieldVal('#restoreSeed') === '' && await fieldVal('#restorePass') === '', 'neither the words nor the passphrase is left in its field')
  ok(await ev("document.getElementById('restorePass').type") === 'password', 'the passphrase field is masked again')
  const locked = await openRecord('wallet')
  ok(typeof locked?.wif === 'string' && locked.wif.startsWith('passphrase:') && locked.words === null, 'kept sealed, and locked under the passphrase inside the seal')
  ok(!locked.wif.includes(PP.wif) && !locked.wif.includes('abandon'), 'the kept copy holds neither the key nor the words in the clear')
  ok(JSON.stringify(await plain()) === '[null,null]' && await anyStorageHolds(PP.wif) === null && await anyStorageHolds('abandon') === null,
     'no plain copy of either anywhere in localStorage')
  ok(await revealWords() === TW && await showWif() === PP.wif, 'while it is open, Reveal and Show give its words and its key')
  await ev(`document.getElementById('restoreSeed').value = ${JSON.stringify(TW)}, 1`); await click('#btnRestoreSeed')
  ok(await until(async () => (await address()) === NOPP.address), `the same words with no passphrase open a different wallet, ${NOPP.address}`)
  ok((await openRecord('wallet'))?.wif === NOPP.wif, 'kept sealed as before, not locked')

  console.log('17 · a locked wallet: its passphrase asked at every load; restored only as itself; set aside, never lost')
  const typeLocked = (sel, v) => ev(`document.querySelector('.modal ${sel}').value = ${JSON.stringify(v)}, 1`)
  const lockErr = () => ev("(() => { const e = document.querySelector('.modal .lk-err'); return e && !e.hidden ? e.textContent : '' })()")
  await ev(`document.getElementById('restoreSeed').value = ${JSON.stringify(TW)}, document.getElementById('restorePass').value = ${JSON.stringify('Café crème')}, 1`)
  await click('#btnRestoreSeed')
  ok(await until(async () => (await address()) === PP.address), 'a passphrase wallet is open')
  const rec17 = await openRecord('wallet')
  ok(rec17?.address === PP.address && rec17.wif.startsWith('passphrase:') && rec17.words === null, 'its locked copy names its address beside the lock')
  ok((await ev("document.getElementById('keySealNote').textContent")).includes('locked under its passphrase'), 'the Backup note says it is locked')
  ok(await load() === 'locked', 'a reload asks for its passphrase before anything opens')
  const dialog17 = await ev("document.querySelector('.modal .lk-pass').closest('.modal').textContent")
  ok(dialog17.includes(PP.address.slice(0, 6)), `the dialog names the wallet: "${dialog17.slice(0, 110)}"`)
  await typeLocked('.lk-pass', 'cafe creme'); await click('.modal .lk-open')
  ok(await until(async () => (await lockErr()) === "That is not this wallet's passphrase."), 'a wrong passphrase is refused, in PrepSV\'s words')
  ok(await address() === '' && await ev("!!document.querySelector('.modal .lk-pass')"), 'nothing opens, and the dialog stays')
  await typeLocked('.lk-pass', 'Café crème'); await click('.modal .lk-open')
  ok(await until(async () => (await address()) === PP.address), 'the passphrase opens it, its accents typed either way')
  ok(await revealWords() === TW && await showWif() === PP.wif, 'once open, Reveal and Show give its words and its key')
  ok(JSON.stringify(await openRecord('wallet')) === JSON.stringify(rec17), 'its locked copy is left exactly as it was')
  ok(JSON.stringify(await plain()) === '[null,null]' && await anyStorageHolds(PP.wif) === null, 'and no plain copy anywhere')
  ok(await load() === 'locked', 'the next load asks again')
  await typeLocked('.lk-secret', NOPP.wif); await click('.modal .lk-restore')
  ok(await until(async () => (await lockErr()).startsWith('Those open a different wallet')), 'restoring there with another wallet\'s WIF is refused')
  await typeLocked('.lk-secret', PP.wif); await click('.modal .lk-restore')
  ok(await until(async () => (await address()) === PP.address), 'its own WIF opens it')
  ok(JSON.stringify(await openRecord('wallet')) === JSON.stringify(rec17), 'and its locked copy is kept, never a plain one')
  ok(await load() === 'locked', 'so the next load still asks')
  await typeLocked('.lk-secret', TW); await typeLocked('.lk-pass', 'Café crème'); await click('.modal .lk-restore')
  ok(await until(async () => (await address()) === PP.address), 'its 12 words with the passphrase open it too')
  ok(await load() === 'locked', 'asked again')
  await click('.modal .lk-new')
  ok(await ev("document.querySelector('.modal .lk-new').textContent") === 'Yes, keep this wallet aside and start a new one' && await address() === '',
     'a new wallet needs a second tap')
  await click('.modal .lk-new'); await answerNew()
  ok(await until(async () => { const a = await address(); return a !== '' && a !== PP.address }), 'then a new wallet opens')
  await ev("document.querySelector('.modal .seed-done')?.click(), 1")
  ok(JSON.stringify(await openRecord('aside:' + PP.address)) === JSON.stringify(rec17), 'the locked wallet is kept aside, still locked, as it was')
  ok(await load() === 'wallet', 'after a reload the new wallet opens, nothing asked')
  await idb('delete')
  await ev(`localStorage.removeItem('p2:wallet:sealed'), localStorage.setItem('p2:wallet:wif', ${JSON.stringify(rec17.wif)}), localStorage.removeItem('p2:wallet:mnemonic'), 1`)
  ok(await load() === 'locked', 'a locked plain copy, where nothing was sealed, asks for its passphrase too')
  ok(await ev("!document.querySelector('.modal .lk-restore')"), 'with no address beside it, the dialog offers only the passphrase or a new wallet')
  await typeLocked('.lk-pass', 'Café crème'); await click('.modal .lk-open')
  ok(await until(async () => (await address()) === PP.address), 'the passphrase opens it')
  const resealed = await openRecord('wallet')
  ok(resealed?.wif?.startsWith('passphrase:') && resealed.address === PP.address && JSON.stringify(await plain()) === '[null,null]',
     'and it is sealed, still locked, with no plain copy left')

  console.log('18 · every new wallet is written down and offered a passphrase first: a first visit, New wallet, a gift link')
  const newErr = () => ev("(() => { const e = document.querySelector('.modal .nw-err'); return e && !e.hidden ? e.textContent : '' })()")
  const checkErr = () => ev("(() => { const e = document.querySelector('.modal .nw-err2'); return e && !e.hidden ? e.textContent : '' })()")
  const stepShown = () => ev("[1, 2, 3].find(n => document.querySelector('.modal .nw-step' + n) && !document.querySelector('.modal .nw-step' + n).hidden) ?? 0")
  await resetAll()
  ok(await load(null) === 'new', 'a first visit shows a new wallet before any wallet is made')
  ok(await idb('count') === 0 && await address() === '', 'nothing is made yet')
  const W18 = await newWordsShown()
  ok(W18.split(' ').length === 12 && await stepShown() === 1, 'first its 12 words, to write on paper')
  await click('.modal .nw-written')
  const asked18 = await wordsAsked()
  ok(await stepShown() === 2 && asked18.length === 3 && new Set(asked18).size === 3 && asked18.every(n => n >= 1 && n <= 12),
     `then three of them asked back by number: ${asked18.join(', ')}`)
  const wrongWords = W18.split(' ').map((w, i) => i + 1 === asked18[1] ? (w === 'abandon' ? 'ability' : 'abandon') : w).join(' ')
  await typeBack(wrongWords); await click('.modal .nw-checkgo')
  ok(await until(async () => (await checkErr()) === `Word ${asked18[1]} does not match. Check your paper and type it again. No wallet exists until all three match.`),
     'a wrong word is refused by its number, in PrepSV\'s words')
  ok(await stepShown() === 2 && await idb('count') === 0, 'and nothing is made')
  await ev("document.querySelectorAll('.modal .nw-check input').forEach(i => { i.value = 'xxxx' }), 1"); await click('.modal .nw-checkgo')
  ok(await until(async () => (await checkErr()) === `Words ${asked18[0]}, ${asked18[1]} and ${asked18[2]} do not match. Check your paper and type them again. No wallet exists until all three match.`),
     'several wrong: each one named')
  await click('.modal .nw-back')
  ok(await stepShown() === 1 && await newWordsShown() === W18, 'the same 12 words can be shown again')
  await click('.modal .nw-written'); await typeBack(W18.toUpperCase()); await click('.modal .nw-checkgo')
  ok(await stepShown() === 3, 'all three right, in any case: on to the passphrase')
  ok((await ev("document.querySelector('.modal .nw-step3').textContent")).includes('Set a passphrase: strongly advised'), 'strongly advised, in PrepSV\'s words')
  await fillNew('Café crème', 'Cafe creme'); await click('.modal .nw-make')
  ok(await until(async () => (await newErr()) === 'The two passphrases are not the same.'), 'two different passphrases are refused')
  ok(await idb('count') === 0 && await address() === '', 'and nothing is made')
  await fillNew('Café crème', 'Café crème'); await click('.modal .nw-make')
  ok(await until(async () => (await address()) !== ''), 'the same passphrase twice makes the wallet')
  const A18 = await address(), r18 = await openRecord('wallet')
  ok(r18?.wif?.startsWith('passphrase:') && r18.address === A18 && r18.words === null, 'kept locked under it, its address beside the lock')
  ok(JSON.stringify(await plain()) === '[null,null]', 'no plain copy')
  ok(await revealWords() === W18, 'the words written down are its words')
  ok(await item('p2:wallet:backedUp') === '1', 'and marked written down, so nothing asks for them again')
  ok(await load() === 'locked', 'a reload asks for the passphrase')
  await typeLocked('.lk-pass', 'Café crème'); await click('.modal .lk-open')
  ok(await until(async () => (await address()) === A18), 'which opens it')
  await ev(`document.getElementById('restoreSeed').value = ${JSON.stringify(W18)}, 1`); await click('#btnRestoreSeed')
  ok(await until(async () => { const a = await address(); return a !== A18 && a !== '' }), 'its words alone open a different wallet: the passphrase is part of it')
  await resetAll()
  ok(await load(null) === 'new', 'another first visit asks again')
  await completeNew('')
  ok(await until(async () => (await address()) !== ''), 'with no passphrase, a wallet is made')
  ok(!(await openRecord('wallet'))?.wif?.startsWith('passphrase:'), 'kept sealed as before')
  ok(await load() === 'wallet', 'a reload opens it, nothing asked')
  const A18b = await address()
  await ev('window.confirm = () => true, 1'); await click('#btnNewWallet')
  ok(await until(() => ev("!!document.querySelector('.modal .nw-cancel')")), 'New wallet shows its words too, with Cancel')
  await click('.modal .nw-cancel'); await sleep(300)
  ok(await address() === A18b && await ev("!document.querySelector('.modal .nw-written')"), 'Cancel changes nothing')
  await click('#btnNewWallet'); await answerNew('Café crème')
  ok(await until(async () => { const a = await address(); return a !== A18b && a !== '' }), 'with a passphrase, a new wallet opens')
  ok((await openRecord('wallet'))?.wif?.startsWith('passphrase:'), 'kept locked')
  ok(await ev("!document.querySelector('.modal .seed-grid')"), 'its words are not shown a second time')
  await resetAll()
  const giftUrl = URL_ + '?gift#c=' + 'ab'.repeat(32) + '&g=' + NOPP.wif
  ok(await load(null, giftUrl) === 'new', 'a gift link\'s first visit shows the new wallet first')
  ok(await ev("document.getElementById('collectionView').style.display !== 'flex'"), 'the gift waits for the wallet')
  await completeNew('')
  ok(await until(() => ev("document.getElementById('collectionView').style.display === 'flex'")), 'once the wallet is made, the gift\'s collection opens, as before')

  console.log('19 · opened from its WIF, a locked wallet keeps its locked copy, never a plain one')
  const seedHint = () => ev("document.getElementById('seedPhrase').placeholder")
  await resetAll(); ok(await load() === 'wallet', 'a fresh wallet')
  await ev(`document.getElementById('restoreSeed').value = ${JSON.stringify(TW)}, document.getElementById('restorePass').value = ${JSON.stringify('Café crème')}, 1`)
  await click('#btnRestoreSeed')
  ok(await until(async () => (await address()) === PP.address), 'a passphrase wallet is open')
  const rec19 = await openRecord('wallet')
  await ev(`document.getElementById('restoreWif').value = ${JSON.stringify(PP.wif)}, 1`); await click('#btnRestore')
  ok(await until(async () => (await seedHint()) !== 'Tap Reveal to show the 12 words'), 'Restore from WIF, with its own WIF')
  ok(await address() === PP.address, 'the same wallet stays open')
  ok(JSON.stringify(await openRecord('wallet')) === JSON.stringify(rec19), 'its locked copy is kept exactly as it was, never a plain one')
  ok(JSON.stringify(await plain()) === '[null,null]' && await anyStorageHolds(PP.wif) === null, 'no plain copy anywhere')
  ok((await ev("document.getElementById('keySealNote').textContent")).includes('locked under its passphrase'), 'Backup still says it is locked')
  ok((await seedHint()).includes('kept locked'), 'and that its words are kept locked, not missing')
  ok(await load() === 'locked', 'the next load still asks for the passphrase')
  await typeLocked('.lk-pass', 'Café crème'); await click('.modal .lk-open')
  ok(await until(async () => (await address()) === PP.address) && await revealWords() === TW, 'which opens it, its words there again')
  await ev(`document.getElementById('restoreWif').value = ${JSON.stringify(NOPP.wif)}, 1`); await click('#btnRestore')
  ok(await until(async () => (await address()) === NOPP.address), 'another wallet\'s WIF opens that wallet, as before')
  ok((await openRecord('wallet'))?.wif === NOPP.wif, 'kept sealed in place of the open one, as Restore from WIF always has')

  console.log('20 · Restore keeps the wallet it replaces aside, locked or not, never deleted')
  const asideOf = a => openRecord('aside:' + a)
  await resetAll(); ok(await load() === 'wallet', 'a fresh wallet')
  const A20 = await address(), rec20 = await openRecord('wallet')
  await ev(`document.getElementById('restoreSeed').value = ${JSON.stringify(TW)}, document.getElementById('restorePass').value = ${JSON.stringify('Café crème')}, 1`)
  await click('#btnRestoreSeed')
  ok(await until(async () => (await address()) === PP.address), 'Restore from seed phrase opens another wallet')
  ok(JSON.stringify(await asideOf(A20)) === JSON.stringify(rec20), 'the wallet it replaced is kept aside, exactly as it was')
  const recPP = await openRecord('wallet')
  await ev(`document.getElementById('restoreWif').value = ${JSON.stringify(NOPP.wif)}, 1`); await click('#btnRestore')
  ok(await until(async () => (await address()) === NOPP.address), 'Restore from WIF opens another')
  ok(recPP?.wif?.startsWith('passphrase:') && JSON.stringify(await asideOf(PP.address)) === JSON.stringify(recPP),
     'the locked wallet it replaced is kept aside, still locked, exactly as it was')
  ok(JSON.stringify(await asideOf(A20)) === JSON.stringify(rec20), 'and the first one is still there')
  await ev(`document.getElementById('restoreWif').value = ${JSON.stringify(NOPP.wif)}, 1`); await click('#btnRestore'); await sleep(1500)
  ok(await address() === NOPP.address && await asideOf(NOPP.address) == null, 'restoring the open wallet itself keeps nothing aside')

  console.log('21 · a record that will not decrypt is kept aside, whichever way the dialog replaces it')
  const inStore = (expr) => ev(`new Promise(res => { const r = indexedDB.open('pharlap2-keys', 1); r.onsuccess = () => { const db = r.result, s = db.transaction('keys').objectStore('keys'); const q = ${expr}; q.onsuccess = () => { db.close(); res(q.result) } } })`)
  const unreadableAside = async () => (await inStore('s.getAllKeys()')).filter(k => String(k).startsWith('aside:unreadable:'))
  const rawCt = async (id) => { const v = await ev(`new Promise(res => { const r = indexedDB.open('pharlap2-keys', 1); r.onsuccess = () => { const db = r.result, q = db.transaction('keys').objectStore('keys').get(${JSON.stringify(id)}); q.onsuccess = () => { db.close(); const v = q.result; res(v?.ct ? [...v.ct].map(b => b.toString(16).padStart(2, '0')).join('') : null) } } })`); return v }
  const BAD = "(async () => { const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); return { v: 1, key, iv: new Uint8Array(12), ct: crypto.getRandomValues(new Uint8Array(64)) } })()"
  await resetAll(); ok(await load() === 'wallet', 'a fresh wallet')
  await idb('put', BAD); const bad21 = (await idb('get')).ct
  ok(await load() === 'modal', 'a record that will not decrypt: the "will not open" dialog')
  await click('.modal .unr-new')
  ok(await until(async () => (await ev("document.querySelector('.modal .unr-new').textContent")) === 'Yes, start a new wallet: the saved one is kept aside'),
     'Start a new wallet says the saved one is kept aside')
  const keys21 = await unreadableAside()
  ok(keys21.length === 1 && await rawCt(keys21[0]) === bad21, 'and it is: the record copied aside exactly as it was stored')
  await click('.modal .unr-new'); await answerNew()
  ok(await until(async () => (await address()) !== ''), 'a new wallet opens')
  ok((await idb('get'))?.ct !== bad21 && await rawCt(keys21[0]) === bad21, 'the saved record is replaced, its copy aside untouched')
  await idb('put', BAD); const bad21b = (await idb('get')).ct
  ok(await load() === 'modal', 'another record that will not decrypt')
  await ev(`document.querySelector('.modal .unr-secret').value = ${JSON.stringify(TW)}, document.querySelector('.modal .unr-pass').value = ${JSON.stringify('Café crème')}, 1`)
  await click('.modal .unr-restore')
  ok(await until(async () => (await address()) === PP.address), 'Restore there takes a passphrase: PrepSV\'s wallet for the words')
  ok(await until(async () => (await openRecord('wallet'))?.wif?.startsWith('passphrase:')), 'kept locked under it')
  const keys21b = await unreadableAside()
  ok(keys21b.length === 2 && (await Promise.all(keys21b.map(rawCt))).includes(bad21b), 'the record it replaced is kept aside too, beside the first')
} catch (e) { fail++; console.log('  ✗ stopped: ' + e.message) }

console.log(`\n${fail === 0 ? '✅' : '⚠'}  ${pass} passed · ${fail} failed   [key-seal-browser · the sealed key in Chromium]`)
await done(fail === 0 ? 0 : 1)
