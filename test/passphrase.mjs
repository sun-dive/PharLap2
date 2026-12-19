// © 2026 sun-dive — Business Source License 1.1 (see LICENSE).
/**
 * The passphrase lock: a wallet made with a BIP39 passphrase is kept under it, its key and words locked together
 * (PBKDF2-SHA256 at 600,000 rounds, then AES-GCM). It is PrepSV's lock, so a text PrepSV locked opens here, and a
 * second PBKDF2, not the browser's, opens both: that pins the rounds, the hash and the form.
 *
 *   node test/passphrase.mjs
 */
import { link } from './link.mjs'
import { mkdtempSync, rmSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { pbkdf2 } from '../vendor/noble-hashes/pbkdf2.js'
import { sha256 } from '../vendor/noble-hashes/sha2.js'
import { fromHex } from '../impl/js/bytes.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
let pass = 0, fail = 0
const ok = (c, w) => { c ? pass++ : (fail++, console.log(`  ✗ ${w}`)) }
const refusal = async (f) => { try { await f(); return '' } catch (e) { return String(e.message) } }
const opened = async (f) => { try { return await f() } catch { return null } }

const tmp = mkdtempSync(join(tmpdir(), 'pp-'))
const out = join(tmp, 'keystore.mjs')
await link({ entryPoints: [join(HERE, '..', 'src', 'keystore.js')], outfile: out })
const K = await import(pathToFileURL(out).href)

// the test key of Signer.fromSeed(64 bytes of 71), never a real one; BIP39's own test words
const WIF = 'L2twZY3bH3ARUpS4mqpAKYSWQB89xghERLFzKuxt6Cqwq4kva9Fd'
const WORDS = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
const PASS = 'Café crème', SAME = 'Cafe\u0301 cre\u0300me'   // the same, its accents typed as separate marks
const WRONG = "That is not this wallet's passphrase."

/** decrypt a locked text with a key from a second PBKDF2 (noble's), at the rounds this lock must use */
async function openElsewhere(text, pp, rounds = 600000) {
  const [salt, iv, ct] = text.slice('passphrase:'.length).split('.').map(fromHex)
  const raw = pbkdf2(sha256, new TextEncoder().encode(pp.normalize('NFKD')), salt, { c: rounds, dkLen: 32 })
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt'])
  try { return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct)) } catch { return null }
}

// ── 1 · A TEXT LOCKED AND UNLOCKED ──────────────────────────────────────────────────────────────────
{
  const t = await K.lockText(WIF, PASS)
  ok(K.isLocked(t) && !t.includes(WIF) && !K.isLocked(WIF), 'a locked text does not carry the key in the clear')
  ok(/^passphrase:[0-9a-f]{32}\.[0-9a-f]{24}\.[0-9a-f]+$/.test(t), 'its form: passphrase:<salt>.<iv>.<ciphertext>, in hex')
  ok(await opened(() => K.unlockText(t, PASS)) === WIF, 'the passphrase unlocks it')
  ok(await opened(() => K.unlockText(t, SAME)) === WIF, 'typed with either form of its accents')
  ok(await refusal(() => K.unlockText(t, 'cafe creme')) === WRONG, `a wrong passphrase is refused: "${WRONG}"`)
  ok(await K.lockText(WIF, PASS) !== t, 'the same text locks differently each time: a fresh salt and iv')
}

// ── 2 · PREPSV'S LOCK ───────────────────────────────────────────────────────────────────────────────
// Made by PrepSV's own lockWif (prepsv.html, run in Node by its test/load.mjs), for this test key and passphrase.
const PREPSV = 'passphrase:976b1937a41351e4f447713f2723887d.b12a6062ab0f778caa467ab3.3951584f8a84ff036076db0066960111b5b34f05ad8ad97737753de0171f2811ded23d69ee9c82da38736aa20d9d34fdae76b1231d8d160d1b023969141448bddf0af6b0'
{
  ok(await opened(() => K.unlockText(PREPSV, PASS)) === WIF, 'a key PrepSV locked opens here')
  ok(await openElsewhere(PREPSV, PASS) === WIF, 'a second PBKDF2 at 600,000 rounds opens PrepSV\'s lock')
  const mine = await K.lockText(WIF, PASS)
  ok(await openElsewhere(mine, PASS) === WIF, '…and this one: the same rounds, hash and form')
  ok(await openElsewhere(mine, PASS, 599999) === null, 'one round fewer does not open it, so the count is pinned')
}

// ── 3 · A WALLET'S SECRET, KEY AND WORDS TOGETHER ───────────────────────────────────────────────────
{
  const locked = await K.lockSecret({ wif: WIF, words: WORDS }, PASS)
  ok(K.isLocked(locked.wif) && locked.words === null, 'kept as one locked text, the words inside it, so one check opens both')
  ok(!locked.wif.includes(WIF) && !locked.wif.includes('abandon'), 'neither the key nor the words in the clear')
  const back = await opened(() => K.unlockSecret(locked, PASS))
  ok(back?.wif === WIF && back?.words === WORDS, 'unlocked: the key and the words')
  const noWords = await K.lockSecret({ wif: WIF, words: null }, PASS)
  const fromWif = await opened(() => K.unlockSecret(noWords, PASS))
  ok(fromWif?.wif === WIF && fromWif?.words === null, 'a wallet with no words: the key alone')
  ok(await refusal(() => K.unlockSecret(locked, 'wrong')) === WRONG, 'a wrong passphrase is refused')
  ok(await refusal(() => K.unlockSecret({ wif: PREPSV, words: null }, PASS)) === 'The locked copy does not hold a wallet.',
     'a lock holding something other than a wallet\'s secret is refused')
}

rmSync(tmp, { recursive: true, force: true })
console.log(`\n${fail === 0 ? '✅' : '⚠'}  ${pass} passed · ${fail} failed   [passphrase lock · PrepSV's, the key and words together]`)
process.exit(fail === 0 ? 0 : 1)
