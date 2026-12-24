// © 2026 sun-dive — Business Source License 1.1 (see LICENSE).
/**
 * No secret stays where a caller can read it back.
 *
 * ★★★ After each use of a secret (a public key worked out, a signature, a BIP-32 child, an ECIES shared
 *   secret), every export of every impl/js module is asked for what it holds: each value, and each reader
 *   that takes no arguments. None may hand back the private key or the nonce, as it is or plus a multiple
 *   of the order, as a number or as 32 bytes.
 * ⚠ Why: every script in the page can import these modules, so a reader of module state hands the
 *   secret to all of them, at any time after it was used.
 * ⛔ What it cannot see: a reader that takes an argument, a secret kept inside a closure, or one only
 *   multiplied by a blind. It catches a module that keeps the last secret it used and exports a reader.
 */
import { readdirSync } from 'node:fs'
import { N } from '../impl/js/secp256k1.mjs'
import { publicKey, sign } from '../impl/js/ecdsa.mjs'
import { rfc6979k } from '../impl/js/rfc6979.mjs'
import { fromSeed } from '../impl/js/bip32.mjs'
import { encrypt } from '../impl/js/ecies.mjs'
import { Signer } from '../impl/js/signer.mjs'

let pass = 0, fail = 0
const ok = (c, w) => { c ? pass++ : (fail++, console.log(`  ✗ ${w}`)) }

const DIR = new URL('../impl/js/', import.meta.url)
const modules = {}
for (const f of readdirSync(DIR).filter(f => f.endsWith('.mjs')).sort()) modules[f] = await import(new URL(f, DIR).href)

const D = BigInt('0x' + 'c0ffee'.padStart(64, '1'))
const DIGEST = new Uint8Array(32).fill(0x7f)
const hex32 = v => v.toString(16).padStart(64, '0')

/** every way an export of `mods` hands back one of `secrets` */
function readers(secrets, mods = modules) {
  const gives = v => Object.entries(secrets)
    .filter(([, s]) => (typeof v === 'bigint' && ((v % N) + N) % N === s)
      || (v instanceof Uint8Array && v.length === 32 && Buffer.from(v).toString('hex') === hex32(s)))
    .map(([what]) => what)
  const found = []
  for (const [file, m] of Object.entries(mods)) {
    for (const [name, v] of Object.entries(m)) {
      let got = v
      if (typeof v === 'function') {
        if (v.length !== 0 || /^class\b/.test(Function.prototype.toString.call(v))) continue
        try { got = v() } catch { continue }
      }
      for (const what of gives(got)) found.push(`${file} ${name}${typeof v === 'function' ? '()' : ''} gives the ${what}`)
    }
  }
  return found
}
const none = found => (found.length ? `: ${found.join(' · ')}` : '')

// ── ⛔ THE CONTROL ───────────────────────────────────────────────────────────────────────────────────
// Without it, a sweep that looked at nothing would pass everything. A planted reader of the kind this
// file guards against must be found, and so must a planted value.
{
  ok(Object.keys(modules).length >= 10, `⛔ the sweep sees every impl/js module (${Object.keys(modules).length})`)
  const planted = { 'planted.mjs': { lastScalar: () => D + 5n * N, LAST: D, noise: () => 7n } }
  const found = readers({ key: D }, planted)
  ok(found.length === 2, `⛔★ a planted reader and a planted value are both found (${found.length} of 2)`)
}

// ── ★★★ AFTER EACH USE OF A SECRET ─────────────────────────────────────────────────────────────────
{
  publicKey(D)
  const found = readers({ key: D })
  ok(found.length === 0, `★★★ after publicKey(), no export hands back the key${none(found)}`)
}
{
  sign(D, DIGEST, { lowS: true })
  const found = readers({ key: D, nonce: rfc6979k(N, D, DIGEST, 0) })
  ok(found.length === 0, `★★★ after sign(), no export hands back the key or the nonce${none(found)}`)
}
{
  const parent = fromSeed(new Uint8Array(64).fill(7))
  const child = parent.derive("m/0'")
  const found = readers({ 'parent key': parent.k, 'child key': child.k })
  ok(found.length === 0, `★★ after a BIP-32 child, no export hands back either key${none(found)}`)
}
{
  await encrypt(new Uint8Array(8), publicKey(12345n), D)
  const found = readers({ key: D })
  ok(found.length === 0, `★★ after an ECIES shared secret, no export hands back the key${none(found)}`)
}
{
  new Signer(D).publicKey()
  const found = readers({ key: D })
  ok(found.length === 0, `★★ after Signer.publicKey(), the last step of every P2PKH spend, no export hands back the key${none(found)}`)
}

console.log(`\n${fail === 0 ? '✅' : '⚠'}  ${pass} passed · ${fail} failed   [no residue · every impl/js export asked after each secret]`)
process.exit(fail === 0 ? 0 : 1)
